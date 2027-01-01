"""Reads playlists and Liked Songs from Spotify's own web player, in a window of this app where the user signed in.

The page is only watched (DevTools events of our own WebView2): MuHae sees which request the page sent for a list and asks, inside that same page, for
the next pages of it. No password, captcha, audio or write request is touched, nothing of the session is stored or logged, and the window is closed after."""
from __future__ import annotations

import json
import random
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import quote

import requests

WEB = "https://open.spotify.com/"
LOGIN = "https://accounts.spotify.com/login?continue=" + quote(WEB, safe="")
PAGE, PAUSE = 50, (0.7, 1.4)            # songs per request (the page's own number) and seconds between requests
NO_ANSWER = "Spotify did not show this list. Connect Spotify again and retry."


class Stop(Exception):
    """A reason to show the user ('' = cancelled)."""


# ---- what the answers look like ----
def track(item: Any) -> Optional[Dict[str, Any]]:
    d = item.get("itemV2") or item.get("track") or {} if isinstance(item, dict) else {}
    uri, d = d.get("_uri"), d.get("data") or d
    names = [(a.get("profile") or {}).get("name") for a in (d.get("artists") or {}).get("items") or []]
    if d.get("__typename") != "Track" or not d.get("name") or not any(names):
        return None
    ms = (d.get("trackDuration") or d.get("duration") or {}).get("totalMilliseconds") or 0
    return {"uri": d.get("uri") or uri or "", "title": d["name"], "artists": [n for n in names if n], "album": (d.get("albumOfTrack") or {}).get("name") or "", "duration": round(ms / 1000)}


def playlist(item: Any) -> Optional[Dict[str, str]]:
    d = item.get("item") or {} if isinstance(item, dict) else {}
    uri, d = d.get("_uri"), d.get("data") or {}
    uri = d.get("uri") or uri or ""
    if d.get("__typename") != "Playlist" or not uri.startswith("spotify:playlist:"):
        return None
    pics = [s.get("url") for i in (d.get("images") or {}).get("items") or [] for s in i.get("sources") or []]
    return {"uri": uri, "name": d.get("name") or "Playlist", "owner": ((d.get("ownerV2") or {}).get("data") or {}).get("name") or "", "image": next((p for p in pics if p), "")}


def rows(answer: Any, of: Callable) -> Optional[Tuple[List[Any], int]]:
    """The list in an answer whose items are of the wanted kind: (items, size of the whole list). None when there is no such list."""
    todo, empty = [answer], None
    while todo:
        d = todo.pop(0)
        if isinstance(d, dict):
            items, total = d.get("items"), d.get("totalCount")
            if isinstance(items, list) and isinstance(total, int):
                got = [of(i) for i in items]
                if any(got):
                    return got, total
                empty = ([], 0) if total == 0 and empty is None else empty
            todo += d.values()
    return empty


# ---- the window ----
def cdp(win: Any, method: str, params: Optional[dict] = None, wait: float = 30) -> Dict[str, Any]:
    from System import Action
    made: List[Any] = []
    win.native.Invoke(Action(lambda: made.append(win.native.webview.CoreWebView2.CallDevToolsProtocolMethodAsync(method, json.dumps(params or {})))))
    end = time.time() + wait
    while not made[0].IsCompleted:
        if time.time() > end:
            raise TimeoutError(method)
        time.sleep(0.01)
    return json.loads(made[0].Result)


class Player:
    def __init__(self, title: str, url: str, hidden: bool):
        import webview
        from System import Action
        self.asked: Dict[str, dict] = {}        # request id -> request, until its answer arrived
        self.ready: List[str] = []
        self.keep: List[Any] = []
        self.closed = threading.Event()
        self.win = webview.create_window(title, html="<html></html>", width=1000, height=760, hidden=hidden, background_color="#121212")
        self.win.events.closed += self.closed.set
        try:
            self.win.events.loaded.wait(20)

            def listen():
                core = self.win.native.webview.CoreWebView2
                for name, fn in (("Network.requestWillBeSent", self._asked), ("Network.loadingFinished", self._ready)):
                    ev = core.GetDevToolsProtocolEventReceiver(name)
                    on = (lambda f: lambda _, a: f(a.ParameterObjectAsJson))(fn)
                    ev.DevToolsProtocolEventReceived += on
                    self.keep.append((ev, on))
            self.win.native.Invoke(Action(listen))
            cdp(self.win, "Network.enable", {"maxPostDataSize": 65536})
            self.win.load_url(url)
        except Exception:
            self.close()
            raise

    def _asked(self, text: str) -> None:
        if "/pathfinder/" in text:
            p = json.loads(text)
            if p["request"].get("postData"):
                self.asked[p["requestId"]] = p["request"]

    def _ready(self, text: str) -> None:
        rid = json.loads(text)["requestId"]
        if rid in self.asked:
            self.ready.append(rid)

    def close(self) -> None:
        try:
            self.win.destroy()
        except Exception:
            pass

    def answers(self):
        """(request, variables, answer) for everything the page loaded since the last call."""
        while self.ready:
            rid = self.ready.pop(0)
            req = self.asked.pop(rid)
            try:
                yield req, json.loads(req["postData"]).get("variables") or {}, json.loads(cdp(self.win, "Network.getResponseBody", {"requestId": rid})["body"])
            except Exception:
                continue                        # the page moved on before it could be read

    def wait_for(self, test: Callable, seconds: float):
        end = time.time() + seconds
        while time.time() < end:
            if self.closed.wait(0.25):
                raise Stop("The Spotify window was closed.")
            for req, var, answer in self.answers():
                if got := test(var, answer):
                    return req, got, answer
        return None

    def ask(self, req: dict, change: dict, note: Callable[[str], None]) -> Any:
        """The page's own request with other variables, sent by the page."""
        body = json.loads(req["postData"])
        body["variables"].update(change)
        skip = ("sec-", "user-agent", "referer", "origin", "cookie", "accept-language")
        opts = {"method": "POST", "headers": {k: v for k, v in req["headers"].items() if not k.lower().startswith(skip)}, "body": json.dumps(body)}
        js = f"fetch({json.dumps(req['url'])},{json.dumps(opts)}).then(async r=>JSON.stringify([r.status,+r.headers.get('retry-after')||0,r.ok?await r.json():null]))"
        for _ in range(3):
            r = cdp(self.win, "Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True}, 60)
            if "exceptionDetails" in r:
                raise Stop("The connection to Spotify was lost. Try again.")
            code, wait, answer = json.loads(r["result"]["value"])
            if code == 200:
                return answer
            if code != 429:
                raise Stop("Spotify ended the session. Connect again." if code in (401, 403) else f"Spotify answered with error {code}. Try again later.")
            wait = wait or 30
            if wait > 300:
                raise Stop(f"Spotify asks to wait {wait // 60 + 1} minutes before reading more.")
            note(f"Spotify asked for a pause of {wait} seconds.")
            if self.closed.wait(wait):
                raise Stop("The Spotify window was closed.")
            note("")
        raise Stop("Spotify is limiting requests. Try again later.")

    def rest(self, req: dict, first: Tuple[List[Any], int], of: Callable, change: dict, note: Callable[[str], None]):
        """Every page of a list, the one already loaded included: (items, total)."""
        items, total = first
        at = 0
        while True:
            at += len(items)
            yield items, total, at
            if at >= total or not items:
                return
            if self.closed.wait(random.uniform(*PAUSE)):
                raise Stop("The Spotify window was closed.")
            got = rows(self.ask(req, change | {"offset": at, "limit": PAGE}, note), of)
            items, total = got if got else ([None] * min(PAGE, total - at), total)      # a page with podcasts only


def connect(post: Callable) -> Dict[str, Any]:
    """The user signs in on Spotify's page; the names of the playlists are kept for the import dialog."""
    p = Player("Sign in to Spotify", LOGIN, hidden=False)
    try:
        who = []

        def library(var, answer):
            me = (answer.get("data") or {}).get("me") if isinstance(answer, dict) else None
            name = ((me or {}).get("profile") or {}).get("name") if isinstance(me, dict) else None
            if name:
                who[:] = [name]
            return rows(answer, playlist) if isinstance(me, dict) and me.get("libraryV3") else None
        seen = p.wait_for(library, 600)
        if not seen:
            raise Stop("The sign-in took too long. Try again.")
        req, first, _ = seen
        p.win.hide()
        var = json.loads(req["postData"])["variables"]
        change = {k: v for k, v in {"flatten": True, "filters": ["Playlists"], "textFilter": ""}.items() if k in var}      # also the playlists inside folders
        lists: Dict[str, dict] = {}
        try:
            first = rows(p.ask(req, change | {"offset": 0, "limit": PAGE}, lambda _: None), playlist) or first
        except Stop:
            change = {}
        for items, _, _ in p.rest(req, first, playlist, change, lambda _: None):
            lists.update({x["uri"]: x for x in items if x})
        if not who:
            p.wait_for(library, 3)
        post("account", {"user": who[0] if who else "", "lists": list(lists.values())})
        return {"success": True}
    except Stop as e:
        return {"success": False, "error": str(e)}
    finally:
        p.close()


def read(uris: List[str], post: Callable) -> Dict[str, Any]:
    """Sends the songs of each list to the backend, page by page, until it says stop."""
    p, error = None, ""

    def send(**d):
        if not post("feed", d).get("go"):
            raise Stop("")
    try:
        for uri in uris:
            liked, of = uri == "liked", (lambda var, a, u=uri: rows(a, track) if var.get("offset") == 0 and var.get("uri") == u else None)
            if liked:
                of = lambda var, a: rows(a, track) if var.get("offset") == 0 and "uri" not in var and ((a.get("data") or {}).get("me") or {}).get("library") else None      # noqa: E731
            url = WEB + ("collection/tracks" if liked else "playlist/" + uri.rsplit(":", 1)[-1])
            if p is None:
                p = Player("MuHae", url, hidden=True)
            else:
                time.sleep(random.uniform(*PAUSE))
                p.win.load_url(url)
            seen = p.wait_for(of, 40)
            if not seen:
                raise Stop(NO_ANSWER)
            req, first, answer = seen
            name = ((answer.get("data") or {}).get("playlistV2") or {}).get("name") or ""
            note = lambda text, u=uri: send(uri="", note=text)      # noqa: E731
            for items, total, at in p.rest(req, first, track, {}, note):
                send(uri=uri, name=name, tracks=items, read=at, total=total, last=at >= total or not items)
    except Stop as e:
        error = str(e)
    except (requests.RequestException, TimeoutError, KeyError, ValueError):
        error = "Spotify could not be read. Try again."
    finally:
        if p:
            p.close()
        try:
            post("feed", {"end": True, "error": error})
        except requests.RequestException:
            pass
    return {"success": not error, "error": error}


def forget(win: Any) -> None:
    """Signs the app's windows out of Spotify: its cookies and stored data."""
    for c in cdp(win, "Network.getAllCookies")["cookies"]:
        if ("." + c["domain"].lstrip(".")).endswith(".spotify.com"):
            cdp(win, "Network.deleteCookies", {"name": c["name"], "domain": c["domain"], "path": c["path"]})
    for host in ("open", "accounts", "www"):
        cdp(win, "Storage.clearDataForOrigin", {"origin": f"https://{host}.spotify.com", "storageTypes": "all"})
