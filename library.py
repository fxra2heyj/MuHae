"""Rute perpustakaan untuk sidebar MuHae: Recently Played, Songs, Artists, Albums, New, Liked.

Sumber data: riwayat dengar lokal (muhae_user_taste.json), playlist Liked (fav-01), dan, bila login Google,
perpustakaan akun YouTube Music. Tanpa login, Albums kosong dan New memakai halaman Explore publik.
"""
from __future__ import annotations

import logging
from collections import OrderedDict
from typing import Any, Dict, List

from flask import jsonify, request

import muhae_engine

logger = logging.getLogger("MuHae.library")


def _track(t: Dict[str, Any]) -> Dict[str, Any]:
    return {"id": t.get("id") or t.get("videoId"), "title": t.get("title") or "", "artist": t.get("artist") or "",
            "album": t.get("album") or "", "thumbnail": t.get("thumbnail") or "", "duration": t.get("duration") or ""}


def _ytm_tracks(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    for it in items or []:
        vid = it.get("videoId")
        if not vid:
            continue
        artists = ", ".join(a.get("name", "") for a in (it.get("artists") or []) if a.get("name"))
        alb = it.get("album") or {}
        thumbs = it.get("thumbnails") or []
        out.append({"id": vid, "title": it.get("title", ""), "artist": artists, "album": alb.get("name", "") if isinstance(alb, dict) else "",
                    "thumbnail": thumbs[-1]["url"] if thumbs else "", "duration": it.get("duration", "")})
    return out


def _logged_in() -> bool:
    try:
        return bool(muhae_engine.get_google_account_status().get("logged_in"))
    except Exception:
        return False


def register(app) -> None:
    @app.route("/api/library/recent", methods=["GET"])
    def lib_recent():
        h = muhae_engine._load_user_taste().get("history", [])
        return jsonify({"success": True, "tracks": [_track(x) for x in h]})

    @app.route("/api/library/songs", methods=["GET"])
    def lib_songs():
        tracks: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        if _logged_in():
            try:
                for t in _ytm_tracks(muhae_engine.get_ytmusic_client().get_library_songs(limit=200)):
                    tracks[t["id"]] = t
            except Exception as e:
                logger.warning("library songs: %s", e)
        try:
            for t in muhae_engine.get_playlist_tracks("fav-01") or []:
                tracks.setdefault(t.get("id"), _track(t))
        except Exception:
            pass
        for t in muhae_engine._load_user_taste().get("history", []):
            tracks.setdefault(t.get("id"), _track(t))
        return jsonify({"success": True, "tracks": [t for k, t in tracks.items() if k]})

    @app.route("/api/library/artists", methods=["GET"])
    def lib_artists():
        artists: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        if _logged_in():
            try:
                for a in muhae_engine.get_ytmusic_client().get_library_subscriptions(limit=100) or []:
                    th = a.get("thumbnails") or []
                    artists[a.get("artist", "")] = {"name": a.get("artist", ""), "thumbnail": th[-1]["url"] if th else "", "count": 0}
            except Exception as e:
                logger.warning("library artists: %s", e)
        taste = muhae_engine._load_user_taste()
        for t in taste.get("history", []):
            name = (t.get("artist") or "").split(",")[0].strip()
            if not name:
                continue
            a = artists.setdefault(name, {"name": name, "thumbnail": t.get("thumbnail", ""), "count": 0})
            a["count"] += 1
            a["thumbnail"] = a["thumbnail"] or t.get("thumbnail", "")
        out = sorted((a for a in artists.values() if a["name"]), key=lambda a: -a["count"])
        return jsonify({"success": True, "artists": out})

    @app.route("/api/library/albums", methods=["GET"])
    def lib_albums():
        albums: List[Dict[str, Any]] = []
        if _logged_in():
            try:
                for a in muhae_engine.get_ytmusic_client().get_library_albums(limit=100) or []:
                    th = a.get("thumbnails") or []
                    albums.append({"id": a.get("browseId"), "title": a.get("title", ""), "artist": ", ".join(x.get("name", "") for x in a.get("artists") or []),
                                   "thumbnail": th[-1]["url"] if th else "", "year": a.get("year", "")})
            except Exception as e:
                logger.warning("library albums: %s", e)
        return jsonify({"success": True, "albums": albums, "needs_login": not _logged_in()})

    @app.route("/api/library/album/<browse_id>", methods=["GET"])
    def lib_album_tracks(browse_id: str):
        try:
            a = muhae_engine.get_ytmusic_client().get_album(browse_id)
            th = a.get("thumbnails") or []
            cover = th[-1]["url"] if th else ""
            tracks = []
            for t in a.get("tracks") or []:
                if not t.get("videoId"):
                    continue
                tracks.append({"id": t["videoId"], "title": t.get("title", ""), "artist": ", ".join(x.get("name", "") for x in t.get("artists") or []),
                               "album": a.get("title", ""), "thumbnail": cover, "duration": t.get("duration", "")})
            return jsonify({"success": True, "title": a.get("title", ""), "thumbnail": cover, "tracks": tracks})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500

    @app.route("/api/library/new", methods=["GET"])
    def lib_new():
        """Rilis baru dan lagu populer dari halaman Explore YouTube Music."""
        try:
            ex = muhae_engine.get_ytmusic_client().get_explore() or {}
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500
        albums = []
        for a in ex.get("new_releases") or []:
            th = a.get("thumbnails") or []
            albums.append({"id": a.get("browseId"), "title": a.get("title", ""), "artist": ", ".join(x.get("name", "") for x in a.get("artists") or []),
                           "thumbnail": th[-1]["url"] if th else "", "type": a.get("type", "")})
        top = _ytm_tracks((ex.get("top_songs") or {}).get("items") if isinstance(ex.get("top_songs"), dict) else ex.get("top_songs"))
        trending = _ytm_tracks((ex.get("trending") or {}).get("items") if isinstance(ex.get("trending"), dict) else ex.get("trending"))
        return jsonify({"success": True, "albums": albums, "top_songs": top, "trending": trending})
