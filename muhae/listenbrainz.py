"""Scrobbling to ListenBrainz (https://listenbrainz.readthedocs.io): the user's own token, now playing, and a queue on disk for plays without a connection."""
from __future__ import annotations

import base64
import json
import logging
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional

import requests
from flask import jsonify, request

from muhae import net, paths
from muhae.connect import own_page, protect, unprotect

logger = logging.getLogger("MuHae.listenbrainz")
API = "https://api.listenbrainz.org/1/"
STATE_FILE = os.path.join(paths.DATA_DIR, "listenbrainz.json")
QUEUE_FILE = os.path.join(paths.DATA_DIR, "listenbrainz_queue.json")
BATCH, KEEP = 50, 5000
RETRY = (30, 1800)                           # seconds before the first retry, and at most
RECONNECT = "ListenBrainz no longer accepts your token. Connect again with a new one."

_lock = threading.RLock()
_sending = threading.Lock()
_st: Optional[Dict[str, Any]] = None         # scrobble, user, problem, token (encrypted on disk)
_queue: List[Dict[str, Any]] = []
_timer: Optional[threading.Timer] = None
_wait = 0
_closed = 0.0                                # the server takes no request before this time


class Refused(Exception):
    def __init__(self, code: int):
        super().__init__(f"HTTP {code}")
        self.code = code


def _write(path: str, data: Any) -> None:
    try:
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
        os.replace(path + ".tmp", path)
    except OSError as e:
        logger.warning("%s not saved: %s", os.path.basename(path), e)


def _read(path: str, kind: type) -> Any:
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, kind) else kind()
    except (OSError, ValueError):
        return kind()


def _state() -> Dict[str, Any]:
    global _st
    with _lock:
        if _st is None:
            d, token = _read(STATE_FILE, dict), ""
            try:
                token = unprotect(base64.b64decode(d["token"])).decode() if d.get("token") else ""
            except (OSError, ValueError):
                logger.warning("the saved ListenBrainz token cannot be read on this PC")
            _st = {"scrobble": d.get("scrobble", True), "user": d.get("user", ""), "problem": d.get("problem", ""), "token": token}
            _queue[:] = _read(QUEUE_FILE, list)
        return _st


def _save() -> None:
    with _lock:
        s = _state()
        _write(STATE_FILE, {**s, "token": base64.b64encode(protect(s["token"].encode())).decode()})


def call(method: str, path: str, token: str, body: Any = None) -> requests.Response:
    """One request. Anything but 200 raises Refused; a pause the server asks for is kept in _closed."""
    global _closed
    r = net.request(method, API + path, json=body, headers={"Authorization": "Token " + token, "User-Agent": "MuHae"}, timeout=15, allow_redirects=False)
    _closed = time.time() + _pause(r)
    if r.status_code != 200:
        raise Refused(r.status_code)
    return r


def _pause(r: requests.Response) -> float:
    """Seconds until the server takes another request (0 = now)."""
    try:
        if r.status_code == 429 or int(r.headers.get("X-RateLimit-Remaining", 1)) <= 0:
            return min(max(1.0, float(r.headers.get("X-RateLimit-Reset-In") or r.headers.get("Retry-After") or 10)), 3600)
    except ValueError:
        return 10
    return 0


# ---- account ----
def connect(token: str) -> Dict[str, Any]:
    if not re.fullmatch(r"[0-9a-fA-F-]{30,40}", token):
        return {"success": False, "error": "That does not look like a ListenBrainz token. Copy it again from your settings page."}
    try:
        d = call("GET", "validate-token", token).json()
    except Refused as e:
        return {"success": False, "error": "ListenBrainz does not know this token." if e.code in (400, 401) else "ListenBrainz is busy. Try again in a minute."}
    except (requests.RequestException, ValueError):
        return {"success": False, "error": "ListenBrainz did not answer. Check your connection and try again."}
    if not isinstance(d, dict) or not d.get("valid") or not d.get("user_name"):
        return {"success": False, "error": "ListenBrainz does not know this token."}
    with _lock:
        s = _state()
        if s["user"] and s["user"] != d["user_name"]:
            _queue.clear()                      # those plays belong to the previous account
            _write(QUEUE_FILE, _queue)
        s.update(user=str(d["user_name"]), problem="", token=token)
        _save()
    _kick()
    return status()


def disconnect() -> None:
    global _st
    with _lock:
        _queue.clear()
        _st = None
        for f in (STATE_FILE, QUEUE_FILE):
            try:
                os.remove(f)
            except FileNotFoundError:
                pass
        _state()


def status() -> Dict[str, Any]:
    with _lock:
        s = _state()
        return {"success": True, "connected": bool(s["token"]), "user": s["user"], "scrobble": s["scrobble"], "problem": s["problem"], "waiting": len(_queue)}


# ---- plays ----
def listen(track: Any, duration: float) -> Optional[Dict[str, Any]]:
    """Title, artist and album as ListenBrainz wants them; None when the song has no usable name."""
    from muhae.discord_rpc import clean_text
    from muhae.lyrics_ttml import clean_artist, clean_title
    from muhae.updater import current_version
    t = track if isinstance(track, dict) else {}
    title, artist, album = (clean_text(x, 500) for x in (clean_title(str(t.get("title") or "")), clean_artist(str(t.get("artist") or "")), t.get("album")))
    if not title or not artist:
        return None
    info = {"media_player": "MuHae", "submission_client": "MuHae", "submission_client_version": current_version(), "music_service": "music.youtube.com"}
    if duration > 0:
        info["duration_ms"] = int(duration * 1000)
    if re.fullmatch(r"[\w-]{11}", str(t.get("id") or "")):
        info["origin_url"] = "https://music.youtube.com/watch?v=" + t["id"]
    return {"artist_name": artist, "track_name": title, **({"release_name": album} if album else {}), "additional_info": info}


def counts(played: float, duration: float) -> bool:
    """A play: the song is longer than 30 s, and half of it or 4 minutes were heard."""
    return duration > 30 and played >= min(duration / 2, 240)


def _on() -> bool:
    s = _state()
    return bool(s["token"] and s["scrobble"])


def playing(track: Any, duration: float) -> None:
    meta = listen(track, duration)
    if not _on() or _state()["problem"] or _closed > time.time() or not meta:
        return

    def go():
        try:
            call("POST", "submit-listens", _state()["token"], {"listen_type": "playing_now", "payload": [{"track_metadata": meta}]})
        except Refused as e:
            _failed(e)
        except requests.RequestException:
            pass                                # only a hint for the profile page: not worth a retry
    threading.Thread(target=go, daemon=True).start()


def scrobble(track: Any, started: float, played: float, duration: float) -> bool:
    meta, now = listen(track, duration), time.time()
    if not _on() or not meta or not counts(played, duration) or not now - 86400 < started <= now + 60:
        return False
    with _lock:
        _queue.append({"listened_at": int(started), "track_metadata": meta})
        del _queue[:-KEEP]
        _write(QUEUE_FILE, _queue)
    _kick()
    return True


def _kick(delay: float = 0) -> None:
    global _timer
    delay = max(delay, _closed - time.time())
    with _lock:
        if _timer:
            _timer.cancel()
        _timer = threading.Timer(delay, flush)
        _timer.daemon = True
        _timer.start()


def _failed(e: Refused) -> bool:
    """True when only a new token can help."""
    if e.code != 401:
        return False
    with _lock:
        if _state()["token"]:
            _state()["problem"] = RECONNECT
            _save()
    logger.warning("ListenBrainz refused the token")
    return True


def flush() -> None:
    """Sends what is waiting, oldest first. What could not be sent stays on disk."""
    global _wait
    with _sending:
        size = BATCH
        while True:
            with _lock:
                s = _state()
                if not _queue or not s["token"] or s["problem"]:
                    return
                token, part = s["token"], _queue[:size]
            try:
                call("POST", "submit-listens", token, {"listen_type": "import" if len(part) > 1 else "single", "payload": part})
            except Refused as e:
                if _failed(e):
                    return
                if e.code != 400:
                    return _later()
                if len(part) > 1:               # one of them is not acceptable: find it by sending them one by one
                    size = 1
                    continue
                logger.warning("ListenBrainz did not accept one play")
            except requests.RequestException:
                return _later()
            _wait = 0
            with _lock:
                if _state()["token"] != token:      # signed out meanwhile
                    return
                del _queue[:len(part)]
                _write(QUEUE_FILE, _queue)
                if _queue and _closed > time.time():
                    return _kick()


def _later() -> None:
    global _wait
    _wait = min(_wait * 2, RETRY[1]) if _wait else RETRY[0]
    _kick(_wait)


def register(app) -> None:
    if _state()["token"] and _queue:
        _kick(10)

    def num(d: Dict[str, Any], k: str) -> float:
        try:
            return min(max(0.0, float(d.get(k) or 0)), 1e11)
        except (TypeError, ValueError):
            return 0.0

    @app.route("/api/muhae/listenbrainz/status")
    @own_page
    def listenbrainz_status():
        return jsonify(status())

    @app.route("/api/muhae/listenbrainz/<any(connect, set, disconnect, playing, scrobble):what>", methods=["POST"])
    @own_page
    def listenbrainz_do(what: str):
        d = request.get_json(silent=True)
        d = d if isinstance(d, dict) else {}
        if what == "connect":
            return jsonify(connect(str(d.get("token") or "").strip()))
        if what == "set":
            with _lock:
                _state()["scrobble"] = bool(d.get("scrobble"))
                _save()
        elif what == "disconnect":
            disconnect()
        elif what == "playing":
            playing(d.get("track"), num(d, "duration"))
        else:
            scrobble(d.get("track"), num(d, "started"), num(d, "played"), num(d, "duration"))
        return jsonify(status())
