"""Spotify import: songs read from the user's own web player (spotify_window.py) become playlists on this PC, matched on YouTube Music."""
from __future__ import annotations

import json
import logging
import os
import queue
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional

from flask import jsonify, request

from muhae import paths
from muhae.connect import own_page

logger = logging.getLogger("MuHae.spotify")
ACCOUNT_FILE = os.path.join(paths.DATA_DIR, "spotify.json")      # account name and playlist names only; the sign-in itself stays in the WebView2 profile
LIKED = "liked"
URI = re.compile(r"spotify:playlist:([A-Za-z0-9]{10,40})")
LINK = re.compile(r"(?:spotify:playlist:|open\.spotify\.com/(?:intl-[\w-]+/)?playlist/)([A-Za-z0-9]{10,40})")
WORKERS, BACKOFF = 2, 2             # searches at once; seconds before the first retry

_lock = threading.Lock()
_save_lock = threading.Lock()
_job: Dict[str, Any] = {"state": "idle", "lists": []}


# ---- matching ----
_EXTRA = {"japanese", "english", "korean", "chinese", "mandarin", "spanish", "inst", "speed", "piano", "8d", "orchestra", "tribute", "rehearsal", "part", "pt"}
_SAME = re.compile(r"\b(single|album|original|remaster(?:ed)?)\s+(?:version|ver\b\.?)", re.I)
_CJK = "\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af"
_SCRIPTS = re.compile(rf"[{_CJK}][{_CJK}\W\d_]*|[^{_CJK}]+")
_FAKE = {"karaoke", "tribute", "cover", "covers", "nightcore"}


_TWICE = re.compile(r"^(.+?)((?:\s*\([^()]*\))?)\s*\(\1(?!\w).*\)$|^(.+?)(\s*\([^()]*\))\s*\3(?!\w).*$", re.I)      # "Song (feat. X) (Song (feat. X))"
_RATED = re.compile(r"\s*(?:-\s*|\(\s*)?\b(?:explicit|clean)\s+(?:version|ver\b\.?)\)?", re.I)


def _plain(title: str) -> str:
    title = _RATED.sub("", _TWICE.sub(lambda m: (m[1] or m[3]) + (m[2] or m[4] or ""), title))
    return re.sub(r"\bver\b\.?", "version", _SAME.sub(r"\1", title), flags=re.I)


def _tags(title: str) -> frozenset:
    """What makes it another recording: live, remix, Japanese version, Pt. 2..."""
    from muhae import lyrics_hub as hub
    T = hub.T
    title = T.clean_title(title)
    ctx = " ".join(T._BRACKETS.findall(title)) + " " + (title.split(" - ", 1)[1] if " - " in title else "")
    words = ["inst" if w == "instrumental" else w for w in T._norm(ctx).split()]
    return hub._version(title) - {"instrumental"} | {w for w in words if w in _EXTRA or (w.isdigit() and len(w) < 3)}


def _names(title: str) -> List[str]:
    """The title, plus the translation some services add in brackets or right after it ("너를 위해 For You")."""
    from muhae.lyrics_hub import T
    title = T.clean_title(title)
    if _tags(title):
        return [title]
    sides = [x.strip() for x in _SCRIPTS.findall(T._BRACKETS.sub(" ", title)) if len(T._norm(x)) > 1]
    sides += [re.sub(r"[()\[\]]", " ", title)] if len(sides) == 1 and "(" in title else []
    return [title] + [b[1:-1] for b in T._BRACKETS.findall(title) if len(b) > 3] + (list(dict.fromkeys((sides[0], sides[-1]))) if len(sides) > 1 else [])


def _translated(song: Dict[str, Any], hits: List[Dict[str, Any]], ids: frozenset) -> Optional[Dict[str, Any]]:
    """"Future" is "미래" there. Only the artist's best-ranked song counts, in the other script and with the same length."""
    cjk, latin = (re.compile(x) for x in (f"[{_CJK}]", "[A-Za-z]"))
    script = lambda t: (bool(cjk.search(t)), bool(latin.search(t)))
    top = next((h for h in hits if ids & {a.get("id") for a in h.get("artists") or []}), None)
    a, b = _plain(song["title"]), _plain((top or {}).get("title") or "")
    ok = top and song.get("duration") and abs(top["duration"] - song["duration"]) <= 1 and not (_tags(a) or _tags(b))
    return top if ok and {script(a), script(b)} == {(True, False), (False, True)} else None


def pick(song: Dict[str, Any], hits: List[Dict[str, Any]], ids: frozenset = frozenset()) -> Optional[Dict[str, Any]]:
    """The hit that is the same recording, or None. Order of `hits` (YouTube Music's own ranking) decides between equals.
    `ids`: the artist's YouTube Music pages, for names written another way (SHINHWA, 신화). With them, an OST under "Various Artists" counts too if its length fits."""
    from muhae import lyrics_hub as hub
    title, artist = _plain(song["title"]), ", ".join(song["artists"])
    q = {"artist": artist, "duration_s": song.get("duration") or 0}
    words, good = set(hub.T._norm(artist).split()), []
    for h in hits:
        name, by = _plain(h.get("title") or ""), h.get("artist") or ""
        if _tags(name) != _tags(title) or (_FAKE & set(hub.T._norm(by).split())) - words:
            continue
        gap = abs((h.get("duration") or 0) - q["duration_s"]) if q["duration_s"] else 0
        if ids & {a.get("id") for a in h.get("artists") or []} or (ids and q["duration_s"] and gap <= 2 and by in ("", "Various Artists")):
            by = artist
        if any(hub.same_song(a, by, h.get("duration") or None, q | {"title": b}) for i, a in enumerate(_names(name)) for j, b in enumerate(_names(title)) if not (i and j)):
            other = bool(song.get("album")) and hub.T._core(h.get("album") or "") != hub.T._core(song["album"])
            good.append(((gap // 2, other), h))
    return min(good, key=lambda g: g[0])[1] if good else None


def _search(ytm: Any, query: str) -> List[Dict[str, Any]]:
    """Official songs only. Errors are raised: a song is never called missing because the connection dropped."""
    from muhae import engine
    out = []
    for s in ytm.search(query, filter="songs", limit=10) or []:
        vid, by, alb = s.get("videoId"), engine._credits(s), s.get("album")
        if vid:
            out.append({"id": vid, "title": s.get("title") or "", "artist": ", ".join(a["name"] for a in by), "artists": by, "album": (alb.get("name") if isinstance(alb, dict) else alb) or "",
                        "duration": s.get("duration_seconds") or 0, "duration_str": str(s.get("duration") or "--:--").strip(), "thumbnail": engine._extract_thumbnail(s, vid)})
    return out


def _retry(fn: Any, *a: Any) -> Any:
    for n in range(3):
        try:
            return fn(*a)
        except Exception as e:
            logger.info("search failed: %s", type(e).__name__)
            if n == 2:
                raise
            time.sleep(BACKOFF * 3 ** n)


_pages: Dict[str, str] = {}         # artist name -> id of their YouTube Music page


def _page(ytm: Any, name: str) -> str:
    if name not in _pages:
        top = (_retry(lambda: ytm.search(name, filter="artists", limit=1)) or [{}])[0]
        _pages[name] = top.get("browseId") or ""
    return _pages[name]


def find(ytm: Any, song: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    from muhae.lyrics_hub import T
    first, seen = f"{T.clean_title(song['title'])} {song['artists'][0]}", []
    for query in dict.fromkeys((first, f"{song['title']} {' '.join(song['artists'][:3])}")):
        hits = _retry(_search, ytm, query)
        if hit := pick(song, hits):
            return hit
        seen.append(hits)
    ids = frozenset(filter(None, (_page(ytm, a) for a in song["artists"][:2])))
    return (pick(song, sum(seen, []), ids) or _translated(song, seen[0], ids)) if ids else None


# ---- playlists on this PC ----
def _known() -> Dict[str, Dict[str, Any]]:
    """Songs matched by an earlier import, by their Spotify address."""
    from muhae import engine
    return {t["sp"]: t for p in engine._load_local_playlists() for t in p.get("tracks") or [] if t.get("sp")}


def save(uri: str, name: str, tracks: List[Dict[str, Any]]) -> str:
    """Creates the playlist or updates the one from the last import: Spotify's order first, then songs the user added here."""
    from muhae import engine
    pid, rows = "sp-" + uri.rsplit(":", 1)[-1], list({t["id"]: t for t in reversed(tracks)}.values())[::-1]
    with _save_lock:
        pls = engine._load_local_playlists()
        if not pls and os.path.isfile(engine.LOCAL_PLAYLISTS_FILE) and os.path.getsize(engine.LOCAL_PLAYLISTS_FILE) > 4:
            raise OSError("The playlist file could not be read")      # saving now would erase every playlist
        p = next((x for x in pls if x.get("id") == pid), None)
        if p is None:
            p = {"id": pid, "title": name, "description": "Imported from Spotify", "tracks": []}
            pls.append(p)
        ids = {t["id"] for t in rows}
        p["tracks"] = rows + [t for t in p["tracks"] if not t.get("sp") and t.get("id") not in ids]
        if not engine._save_local_playlists(pls):
            raise OSError("The playlist could not be saved")
    return pid


# ---- the import job ----
def begin(lists: List[Dict[str, str]]) -> bool:
    global _job
    with _lock:
        if _job["state"] == "running":
            return False
        _job = {"state": "running", "error": "", "note": "", "stop": False, "at": time.time(), "inbox": queue.Queue(),
                "lists": [{"uri": x["uri"], "name": x["name"], "state": "waiting", "read": 0, "total": 0, "done": 0, "found": 0, "other": 0, "missing": [], "tracks": [], "id": ""} for x in lists]}
        threading.Thread(target=_work, args=(_job,), daemon=True, name="muhae-spotify").start()
        return True


def feed(d: Dict[str, Any]) -> bool:
    """Songs read by the Spotify window. False tells it to stop."""
    job = _job
    if job["state"] != "running" or job["stop"]:
        return False
    job["at"], job["note"] = time.time(), str(d.get("note") or "")[:200]
    row = next((x for x in job["lists"] if x["uri"] == d.get("uri") and x["state"] in ("waiting", "reading")), None)
    if row:
        for t in d.get("tracks") or []:
            if isinstance(t, dict) and t.get("title") and t.get("artists"):
                row["tracks"].append(t)
            else:
                row["other"] += 1
        row.update(state="reading", read=int(d.get("read") or 0), total=int(d.get("total") or 0), name=row["name"] or str(d.get("name") or "")[:80] or "Spotify playlist")
        if d.get("last"):
            row["state"] = "matching"
            job["inbox"].put(row)
    if d.get("end"):
        job["error"] = str(d.get("error") or "")[:200]
        job["inbox"].put(None)
    return True


def _work(job: Dict[str, Any]) -> None:
    from muhae import engine
    try:
        known, ytm = _known(), None
        while True:
            try:
                row = job["inbox"].get(timeout=2)
            except queue.Empty:
                if job["stop"] or time.time() - job["at"] > 180:       # the window went away without a word
                    job["error"] = job["error"] or ("" if job["stop"] else "Spotify stopped answering. Try again.")
                    break
                continue
            if row is None or job["stop"]:
                break
            ytm = ytm or engine.Client()                               # signed out on purpose: these searches stay out of the user's history
            got: Dict[int, Dict[str, Any]] = {}

            def one(item):
                i, song = item
                if job["stop"]:
                    return
                try:
                    hit = known.get(song.get("uri")) or find(ytm, song)
                except Exception:
                    job["stop"] = True          # the other songs would only wait for the same dead connection
                    raise
                if hit:
                    known[song.get("uri")] = got[i] = {**hit, "sp": song.get("uri") or ""}
                with _lock:
                    row["done"] += 1
                    row["found"] += bool(hit)
            with ThreadPoolExecutor(WORKERS) as ex:
                list(ex.map(one, enumerate(row["tracks"])))
            if job["stop"]:
                break
            row["missing"] = [{"title": s["title"], "artist": ", ".join(s["artists"])} for i, s in enumerate(row["tracks"]) if i not in got]
            if got:
                row["id"] = save(row["uri"], row["name"], [got[i] for i in sorted(got)])
            row["state"] = "done"
    except OSError as e:
        job["error"] = str(e)[:200] if type(e) is OSError else "YouTube Music did not answer. Check your connection and import again."
    except Exception as e:
        logger.warning("import stopped: %s: %s", type(e).__name__, e)
        job["error"] = "YouTube Music did not answer. Check your connection and import again."
    finally:
        job["stop"] = job["stop"] or bool(job["error"])
        for row in job["lists"]:
            row["tracks"] = []
            if row["state"] != "done":
                row["state"] = "stopped"
        job["state"] = "done"


def status() -> Dict[str, Any]:
    with _lock:
        job = {k: _job.get(k) for k in ("state", "error", "note")} | {"lists": [{k: v for k, v in x.items() if k != "tracks"} for x in _job["lists"]]}
    try:
        with open(ACCOUNT_FILE, encoding="utf-8") as f:
            acc = json.load(f)
    except (OSError, ValueError):
        acc = None
    return {"success": True, "connected": bool(acc), "account": acc, "job": job}


def register(app) -> None:
    @app.route("/api/muhae/spotify/status")
    @own_page
    def spotify_status():
        return jsonify(status())

    @app.route("/api/muhae/spotify/<any(account, import, link, feed, cancel, disconnect):what>", methods=["POST"])
    @own_page
    def spotify_do(what: str):
        global _job
        d = request.get_json(silent=True)
        d = d if isinstance(d, dict) else {}
        if what == "feed":
            return jsonify({"success": True, "go": feed(d)})
        if what == "account":
            rows = [{"uri": x["uri"], "name": str(x.get("name") or "Playlist")[:80], "owner": str(x.get("owner") or "")[:80], "image": str(x.get("image") or "")}
                    for x in d.get("lists") or [] if isinstance(x, dict) and URI.fullmatch(str(x.get("uri") or ""))]
            with open(ACCOUNT_FILE + ".tmp", "w", encoding="utf-8") as f:
                json.dump({"user": str(d.get("user") or "")[:80], "lists": rows, "at": int(time.time())}, f, ensure_ascii=False)
            os.replace(ACCOUNT_FILE + ".tmp", ACCOUNT_FILE)
        elif what in ("import", "link"):
            if what == "link":
                m = LINK.search(str(d.get("link") or ""))
                lists = [{"uri": "spotify:playlist:" + m[1], "name": ""}] if m else []
            else:
                lists = [{"uri": x["uri"], "name": "Liked on Spotify" if x["uri"] == LIKED else str(x.get("name") or "")[:80]} for x in d.get("lists") or []
                         if isinstance(x, dict) and (x.get("uri") == LIKED or URI.fullmatch(str(x.get("uri") or "")))]
            if not lists:
                return jsonify({"success": False, "error": "That is not a Spotify playlist link." if what == "link" else "Choose a playlist first."})
            if not begin(lists):
                return jsonify({"success": False, "error": "An import is already running."})
            return jsonify(status() | {"uris": [x["uri"] for x in lists]})
        else:
            _job["stop"] = True
            if what == "disconnect":
                _job = {"state": "idle", "lists": []}
                try:
                    os.remove(ACCOUNT_FILE)
                except FileNotFoundError:
                    pass
        return jsonify(status())
