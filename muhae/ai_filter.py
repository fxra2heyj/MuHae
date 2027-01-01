"""Anti-AI songs (Settings, Content). Two signals: a community list of AI artists, and YouTube's own "Made with AI" label on a song.
The page sends the chosen mode in the `aiSongs` cookie, so one hook can clean every discovery response."""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from typing import Any, Dict, Iterable, Set

from flask import has_request_context, jsonify, request

from muhae import engine, hidden, meta, net, paths

logger = logging.getLogger("MuHae.ai")

LIST_URL = "https://raw.githubusercontent.com/CappyT/ammit/HEAD/extension/data/blocklist-bundle.json"      # GPL-3.0, like MuHae
LIST_FILE = os.path.join(paths.DATA_DIR, "ai_artists.json")
LIST_TTL = 7 * 86400
LABEL_LINK = "15447836"      # YouTube's help article on altered content: the label's text is translated, this link is not
# Places that suggest music. The user's own library and playlists are never touched: they are edited by sending the list back.
DISCOVER = ("/api/muhae/search", "/api/muhae/home", "/api/muhae/algorithm/", "/api/muhae/category", "/api/library/new")

_sets: Dict[str, Set[str]] = {}      # confirmed: curated by people; likely: guessed from how an artist releases music; names: of the confirmed ones
_tried = 0.0
_lock = threading.Lock()
_labels = meta.Cache("ai_label", 60 * 86400, cap=4000)
_artists = meta.Cache("ai_credits", 60 * 86400, cap=1000, disk=False)


def mode() -> str:
    m = request.cookies.get("aiSongs", "") if has_request_context() else ""
    return m if m in ("standard", "strict") else ""


def _name(s: Any) -> str:
    """YouTube gives one artist several channels, so a confirmed artist is also known by name, if the name is unlikely to be shared."""
    n = " ".join(str(s or "").casefold().split())
    return n if " " in n and len(n) >= 9 else ""


def _pack(raw: Any) -> Dict[str, list]:
    out: Dict[str, list] = {"confirmed": [], "likely": [], "names": []}
    for a in raw["artists"]:
        cid = a.get("channelId")
        if isinstance(cid, str) and cid.startswith("UC"):
            guess = a.get("confidence") == "heuristic"
            out["likely" if guess else "confirmed"].append(cid)
            if not guess and _name(a.get("name")):
                out["names"].append(_name(a["name"]))
    if len(out["confirmed"]) < 1000:
        raise ValueError("the list looks incomplete")
    return out


def _refresh() -> None:
    try:
        r = net.get(LIST_URL, timeout=30)
        r.raise_for_status()
        data = _pack(r.json())
        with open(LIST_FILE + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(LIST_FILE + ".tmp", LIST_FILE)
        _sets.update({k: set(v) for k, v in data.items()})
    except Exception as e:
        logger.warning("AI artist list: %s", e)


def load() -> None:
    """Reads the saved list; a missing or week-old one is fetched in the background, at most once an hour."""
    global _tried
    with _lock:
        if not _sets:
            try:
                with open(LIST_FILE, "r", encoding="utf-8") as f:
                    _sets.update({k: set(v) for k, v in json.load(f).items()})
            except Exception:
                pass
        now = time.time()
        if now - _tried < 3600:
            return
        _tried = now
        if not os.path.isfile(LIST_FILE) or now - os.path.getmtime(LIST_FILE) > LIST_TTL:
            threading.Thread(target=_refresh, daemon=True).start()


def _listed(ids: Iterable[str], m: str) -> bool:
    return any(i in _sets.get("confirmed", ()) or (m == "strict" and i in _sets.get("likely", ())) for i in ids if i)


def _credits(item: Dict[str, Any]) -> list:
    return [a.get("id") for a in item.get("artists") or [] if isinstance(a, dict)] + [item.get("artist_id")]


def blocked(item: Dict[str, Any], m: str = "") -> bool:
    """A song, album or artist that is known to be AI. Never goes online."""
    m = m or mode()
    vid = item.get("id")
    if not m or not isinstance(vid, str):
        return False
    names = [a.get("name") for a in item.get("artists") or [] if isinstance(a, dict)] + ([item.get("name")] if vid.startswith("UC") else [])
    return _listed(_credits(item) + [vid], m) or any(_name(n) in _sets.get("names", ()) for n in names if n) or _labels.get(vid) == 1


def prune(obj: Any, m: str, hide: bool = False) -> Any:
    """Drops AI songs (m: the mode, "" = off) and what the user marked "Not interested" (hide)."""
    if isinstance(obj, dict):
        return {k: prune(v, m, hide) for k, v in obj.items()}
    if isinstance(obj, list):
        return [prune(x, m, hide) for x in obj if not (isinstance(x, dict) and ((m and blocked(x, m)) or (hide and hidden.hides(x))))]
    return obj


def labelled(vid: str) -> bool:
    """YouTube's own "Made with AI" label. Only the website's `next` answer carries it."""
    hit = _labels.get(vid)
    if hit is None:
        r = net.post("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", timeout=12, json={
            "videoId": vid, "context": {"client": {"clientName": "WEB", "clientVersion": "2.20261201.00.00", "hl": "en"}}})
        r.raise_for_status()
        hit = int(LABEL_LINK in r.text)
        _labels.put(vid, hit)
    return hit == 1


def _song_artists(vid: str) -> list:
    hit = _artists.get(vid)
    if hit is None:
        t = ((engine.get_ytmusic_client().get_watch_playlist(videoId=vid, limit=1) or {}).get("tracks") or [{}])[0]
        hit = [a.get("id") for a in t.get("artists") or [] if a.get("id")]
        _artists.put(vid, hit)
    return hit


def register(app) -> None:
    @app.after_request
    def _clean(resp):
        m = mode() if request.path.startswith(DISCOVER) else ""
        hide = hidden.applies(request) and hidden.active()
        if (m or hide) and resp.status_code == 200 and resp.is_json:
            if m:
                load()
            j = resp.get_json()
            if request.path.startswith(hidden.ARTIST_PAGE):      # a page you opened yourself: only its suggestions are cleaned
                j["related"] = prune(j.get("related"), m, hide)
            else:
                j = prune(j, m, hide)
            resp.set_data(app.json.dumps(j))
        return resp

    @app.route("/api/muhae/ai/check", methods=["POST"])
    def ai_check():
        """Is this one song made with AI? Asked for the song that plays next, so it can be skipped in time."""
        t = (request.get_json(silent=True) or {}).get("track") or {}
        vid, m = str(t.get("id") or ""), mode()
        if not m or not re.fullmatch(r"[\w-]{6,20}", vid):
            return jsonify({"success": False})
        load()
        try:
            ai = blocked(t, m) or (not any(_credits(t)) and _listed(_song_artists(vid), m)) or labelled(vid)
            return jsonify({"success": True, "ai": ai})
        except Exception as e:
            logger.info("ai check %s: %s", vid, e)
            return jsonify({"success": False})
