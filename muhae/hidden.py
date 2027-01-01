"""Songs and artists marked "Not interested": kept on this PC only, never sent to YouTube.
ai_filter.py removes them from every response that suggests music; Search, playlists and the library keep them."""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from collections import Counter
from typing import Any, Dict, List, Tuple

from flask import jsonify, request

from muhae import engine, recovery

logger = logging.getLogger("MuHae.hidden")

FILE = recovery.HIDDEN
ARTIST_PAGE = "/api/muhae/artist/"
# RD...: a mix made by YouTube, unlike a playlist of the user
PLACES = ("/api/muhae/home", "/api/muhae/algorithm/", "/api/muhae/category", "/api/library/new", "/api/muhae/playlist/tracks/RD", ARTIST_PAGE)
DISLIKE = 5              # plays of the same artist that one hidden song cancels in the local taste
_CLUTTER = re.compile(r"[\[(]\s*(?:(?:official|music|lyrics?|video|audio|m/?v|visuali[sz]er|hd|4k)\s*)+[\])]|[\[(]\s*(?:feat|ft)\b[^\])]*[\])]", re.I)
_norm = engine._norm_text

_lock = threading.RLock()
_mtime: Any = -1         # of the file the lists below came from; recovery.py can replace it
_data: Dict[str, List[Dict[str, Any]]] = {"songs": [], "artists": []}
_ix: Dict[str, Any] = {}


def _credits(it: Dict[str, Any]) -> List[Tuple[str, str]]:
    """[(channel id or "", normalised name)], main artist first."""
    arts = [(a.get("id") or "", _norm(a["name"])) for a in it.get("artists") or [] if isinstance(a, dict) and isinstance(a.get("name"), str)]
    if arts:
        return arts
    if it.get("name") or re.fullmatch(r"UC.{22}", str(it.get("id") or "")):       # an artist
        return [(it.get("id") or "", _norm(str(it.get("name") or it.get("title") or "")))]
    vid = str(it.get("id") or "")
    if len(vid) > 11 and not vid.startswith("MPRE"):                           # a playlist: its text only lists some of the artists inside
        return []
    text = str(it.get("artist") or it.get("sub") or "")
    first, *rest = re.split(r",\s+| \u2022 ", text)
    return [(it.get("artist_id") or "", _norm(first))] + [("", _norm(x)) for x in (*rest, text)]


def _title(it: Dict[str, Any]) -> str:
    return _norm(_CLUTTER.sub("", str(it.get("title") or "")))


def _song_keys(it: Dict[str, Any]) -> List[Tuple[str, str]]:
    """Another upload has the same title and main artist. "(Live)" or "(Remix)" stay in the title: those are other songs."""
    t, who = _title(it), _credits(it)
    return [(t, x) for x in who[0] if x] if t and who else []


def _index(data: Dict[str, List[Dict[str, Any]]]) -> Dict[str, Any]:
    ix: Dict[str, Any] = {"ids": set(), "songs": set(), "artists": set(), "names": set(), "sure": set(), "disliked": Counter()}
    for s in data["songs"]:
        ix["ids"].add(s["id"])
        ix["songs"].update(_song_keys(s))
        ix["disliked"][_credits(s)[0][1]] += 1
    for a in data["artists"]:
        n = _norm(a["name"])
        if a["id"]:
            ix["artists"].add(a["id"])
        if n:
            ix["names"].add(n)
            if not a["id"] or (" " in n and len(n) >= 9):      # one artist can have several channels; a short name may belong to somebody else
                ix["sure"].add(n)
    return ix


def _tidy(raw: Any) -> Dict[str, List[Dict[str, Any]]]:
    def text(v, n=300):
        return v[:n] if isinstance(v, str) else ""

    def rows(k):
        v = raw.get(k)
        return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []

    def base(x):
        cover, at = text(x.get("thumbnail"), 1000), x.get("at")
        return {"id": text(x.get("id"), 64), "thumbnail": cover if cover.startswith("https://") else "", "at": int(at) if isinstance(at, (int, float)) else 0}
    songs = [{**base(x), "title": text(x.get("title")), "artist": text(x.get("artist")),
              "artists": [{"id": text(a.get("id"), 64), "name": text(a.get("name"))} for a in (x.get("artists") if isinstance(x.get("artists"), list) else []) if isinstance(a, dict) and text(a.get("name"))]}
             for x in rows("songs")]
    artists = [{**base(x), "name": text(x.get("name"))} for x in rows("artists")]
    return {"songs": [s for s in songs if s["id"]], "artists": [a for a in artists if a["name"]]}


def _stamp() -> Any:
    try:
        return os.stat(FILE).st_mtime_ns
    except OSError:
        return None


def _read() -> Any:
    try:
        with open(FILE, encoding="utf-8") as f:
            raw = json.load(f)
    except FileNotFoundError:
        return {}
    if not isinstance(raw, dict):
        raise ValueError("not a hidden list")
    return raw


def active() -> bool:
    """Is anything hidden? Also picks up a file that changed, so call it before hides() and weight()."""
    global _mtime, _data, _ix
    if _stamp() != _mtime or not _ix:
        with _lock:
            try:
                raw = _read()
            except ValueError:
                recovery.heal()                                # damaged: set aside, the newest good backup comes back
                try:
                    raw = _read()
                except (OSError, ValueError):
                    raw = {}
            except OSError as e:                               # locked for a moment: keep what is known
                logger.warning("hidden list: %s", e)
                raw = _data
            _data = _tidy(raw)
            _ix, _mtime = _index(_data), _stamp()
    return bool(_data["songs"] or _data["artists"])


def applies(req) -> bool:
    return req.path.startswith(PLACES) or (req.path == "/api/library/recent" and "home" in req.args)      # Home shows the history as a suggestion


def _by_hidden_artist(who: List[Tuple[str, str]]) -> bool:
    return any(cid in _ix["artists"] or n in _ix["sure"] or (not cid and n in _ix["names"]) for cid, n in who)


def hides(it: Dict[str, Any]) -> bool:
    """A song, album or artist. Never goes online."""
    vid = it.get("id")
    if not _ix or not (vid or it.get("name")):
        return False
    return vid in _ix["ids"] or _by_hidden_artist(_credits(it)) or (isinstance(vid, str) and len(vid) == 11 and any(k in _ix["songs"] for k in _song_keys(it)))


def weight(artist: str, plays: int) -> int:
    """How much the local taste likes an artist, after "Not interested"."""
    who = _credits({"artist": artist})
    return 0 if _by_hidden_artist(who) else plays - DISLIKE * _ix["disliked"][who[0][1]]


def _key(kind: str, x: Dict[str, Any]) -> str:
    return x["id"] if kind == "songs" else x["id"] or _norm(x["name"])


def _save(data: Dict[str, List[Dict[str, Any]]]) -> None:
    global _mtime
    with open(FILE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(FILE + ".tmp", FILE)
    _mtime = -1
    active()


def _edit(kind: str, key: str, new: Any = None) -> None:
    with _lock:
        active()
        rest = [x for x in _data[kind] if _key(kind, x) != key]
        _save({**_data, kind: ([new] if new else []) + rest})


def register(app) -> None:
    def rows(kind):
        return [{**x, "key": _key(kind, x)} for x in _data[kind]]

    @app.route("/api/muhae/hidden", methods=["GET"])
    def hidden_list():
        active()
        return jsonify({"success": True, "songs": rows("songs"), "artists": rows("artists")})

    @app.route("/api/muhae/hidden/add", methods=["POST"])
    def hidden_add():
        """{kind: songs | artists, item, among: what is on screen or waiting in the queue}; answers which of `among` are hidden now."""
        d = request.get_json(silent=True) or {}
        kind, among = d.get("kind"), d.get("among")
        new = (_tidy({kind: [d.get("item")]}).get(kind) if kind in ("songs", "artists") else None) or [None]
        if not new[0]:
            return jsonify({"success": False, "error": "Could not hide this."}), 400
        entry = {**new[0], "at": int(time.time())}
        _edit(kind, _key(kind, entry), entry)
        return jsonify({"success": True, "entry": {**entry, "key": _key(kind, entry)},
                        "hit": [i for i, x in enumerate(among if isinstance(among, list) else []) if isinstance(x, dict) and hides(x)]})

    @app.route("/api/muhae/hidden/remove", methods=["POST"])
    def hidden_remove():
        d = request.get_json(silent=True) or {}
        if d.get("kind") not in ("songs", "artists"):
            return jsonify({"success": False, "error": "Could not change this."}), 400
        _edit(d["kind"], str(d.get("key") or ""))
        return jsonify({"success": True})

    @app.route("/api/muhae/hidden/clear", methods=["POST"])
    def hidden_clear():
        if not request.is_json:                                # a JSON POST forces a CORS preflight: other sites cannot call this
            return jsonify({"success": False}), 415
        with _lock:
            _save({"songs": [], "artists": []})
        return jsonify({"success": True})
