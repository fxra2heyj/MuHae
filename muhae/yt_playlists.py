"""Changes to the signed-in user's own YouTube Music playlists: add, remove, create (always private)."""
from __future__ import annotations

import logging
from typing import Any, Dict, List

from flask import jsonify, request

from muhae import engine

logger = logging.getLogger("MuHae.yt_playlists")
CHUNK = 50


class Refused(Exception):
    """A reason the user can act on."""


def _client() -> Any:
    if not engine.get_google_account_status().get("logged_in"):
        raise Refused("Sign in to YouTube Music first, under Settings, Account & Integrations.")
    return engine.get_ytmusic_client()


def _ok(res: Any) -> bool:
    return "SUCCEEDED" in str(res.get("status") if isinstance(res, dict) else res)


def _ids(items: Any) -> List[str]:
    return list(dict.fromkeys(str(t["id"]) for t in items or [] if isinstance(t, dict) and t.get("id")))


def _put(ytm: Any, pid: str, ids: List[str]) -> int:
    """Adds in order, in parts; returns how many went in before YouTube refused."""
    done = 0
    for i in range(0, len(ids), CHUNK):
        part = ids[i:i + CHUNK]
        if not _ok(ytm.add_playlist_items(pid, part, duplicates=True)):
            break
        done += len(part)
    return done


def add(pid: str, ids: List[str]) -> Dict[str, Any]:
    ytm = _client()
    if len(ids) <= CHUNK and _ok(ytm.add_playlist_items(pid, ids, duplicates=False)):
        return {"success": True, "added": len(ids), "skipped": 0}
    # YouTube refuses the whole request when one song is already there: look, then send only the missing ones
    have = {t.get("videoId") for t in ytm.get_playlist(pid, limit=None).get("tracks") or []}
    new = [i for i in ids if i not in have]
    done = _put(ytm, pid, new)
    if done < len(new):
        raise Refused(f"YouTube took {done} of {len(new)} songs. Try the rest again later." if done else "YouTube did not accept this song for that playlist.")
    return {"success": True, "added": done, "skipped": len(ids) - len(new)}


def remove(pid: str, ids: List[str]) -> Dict[str, Any]:
    ytm = _client()
    rows = [t for t in ytm.get_playlist(pid, limit=None).get("tracks") or [] if t.get("videoId") in set(ids) and t.get("setVideoId")]
    if not rows:
        raise Refused("This song is no longer in the playlist, or the playlist is not yours.")
    if not _ok(ytm.remove_playlist_items(pid, rows)):
        raise Refused("YouTube did not remove the song. Try again.")
    return {"success": True, "removed": len(rows)}


def create(title: str, ids: List[str]) -> Dict[str, Any]:
    title = title.replace("<", "").replace(">", "").strip()[:150]
    if not title:
        raise Refused("Give the playlist a name.")
    ytm = _client()
    pid = ytm.create_playlist(title, "", privacy_status="PRIVATE")
    if not isinstance(pid, str):
        raise Refused("YouTube did not create the playlist. Try again.")
    return {"success": True, "playlist": {"id": pid, "title": title}, "added": _put(ytm, pid, ids), "total": len(ids)}


def register(app) -> None:
    def run(fn):
        try:
            return jsonify(fn())
        except Refused as e:
            return jsonify({"success": False, "error": str(e)})
        except Exception as e:
            logger.warning("%s: %s", request.path, e)
            return jsonify({"success": False, "error": "YouTube Music did not accept the change. Try again, or sign in again in Settings."})

    @app.route("/api/muhae/yt/playlist/<any(add, remove):what>", methods=["POST"])
    def yt_playlist_edit(what: str):
        d = request.get_json(silent=True) or {}
        pid, ids = str(d.get("playlist_id") or ""), _ids(d.get("tracks"))
        if not pid or not ids:
            return jsonify({"success": False, "error": "Nothing to change."}), 400
        return run(lambda: {"add": add, "remove": remove}[what](pid, ids))

    @app.route("/api/muhae/yt/playlist/create", methods=["POST"])
    def yt_playlist_create():
        """`from` copies a playlist on this PC."""
        d = request.get_json(silent=True) or {}
        tracks = d.get("tracks")
        if d.get("from"):
            tracks = next((p.get("tracks") for p in engine._load_local_playlists() if p.get("id") == d["from"]), [])
        return run(lambda: create(str(d.get("title") or ""), _ids(tracks)))
