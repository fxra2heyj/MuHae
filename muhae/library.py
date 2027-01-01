from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
import time
from collections import OrderedDict
from typing import Any, Dict, List

from flask import jsonify, request

from muhae import engine as muhae_engine
from muhae import meta as muhae_meta
from muhae.meta import best_thumb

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
        out.append({"id": vid, "title": it.get("title", ""), "artist": artists, "artists": _artists(it.get("artists")), "album": alb.get("name", "") if isinstance(alb, dict) else "",
                    "thumbnail": thumbs[-1]["url"] if thumbs else "", "duration": it.get("duration", "")})
    return out


def _artists(items) -> List[Dict[str, str]]:
    return [{"id": x.get("id") or "", "name": x.get("name", "")} for x in (items or []) if isinstance(x, dict) and x.get("name")]


def _logged_in() -> bool:
    try:
        return bool(muhae_engine.get_google_account_status().get("logged_in"))
    except Exception:
        return False


album_cache = muhae_meta.Cache("album", 3600, cap=60, disk=False)
artist_cache = muhae_meta.Cache("artist", 6 * 3600, cap=40)
meta_cache = muhae_meta.Cache("trackmeta", 30 * 24 * 3600, cap=1500)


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
        hit = album_cache.get(browse_id)
        if hit:
            return jsonify(hit)
        try:
            a = muhae_engine.get_ytmusic_client().get_album(browse_id)
            cover = best_thumb(a.get("thumbnails"), 800)
            alb_artists = _artists(a.get("artists"))
            tracks = []
            for t in a.get("tracks") or []:
                if not t.get("videoId"):
                    continue
                arts = _artists(t.get("artists")) or alb_artists
                tracks.append({"id": t["videoId"], "title": t.get("title", ""), "artist": ", ".join(x["name"] for x in arts),
                               "artists": arts, "album": a.get("title", ""), "albumId": browse_id, "thumbnail": cover,
                               "duration": t.get("duration", ""), "explicit": bool(t.get("isExplicit"))})
            out = {"success": True, "id": browse_id, "title": a.get("title", ""), "thumbnail": cover, "tracks": tracks, "artists": alb_artists,
                   "type": a.get("type", "Album"), "year": a.get("year", ""), "duration": a.get("duration", ""),
                   "audioPlaylistId": a.get("audioPlaylistId", ""), "description": a.get("description") or ""}
            album_cache.put(browse_id, out)
            return jsonify(out)
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500

    @app.route("/api/muhae/track-meta", methods=["GET"])
    def track_meta():
        """Album and artist browse ids for a videoId (search results often lack them). Cached; failure -> success False."""
        vid = request.args.get("id", "").strip()
        if not re.fullmatch(r"[\w-]{6,20}", vid):
            return jsonify({"success": False}), 400
        hit = meta_cache.get(vid)
        if hit:
            return jsonify(hit)
        try:
            wp = muhae_engine.get_ytmusic_client().get_watch_playlist(videoId=vid, limit=1) or {}
            t = (wp.get("tracks") or [{}])[0]
            alb = t.get("album") or {}
            out = {"success": True, "id": vid, "album": {"id": alb.get("id") or "", "name": alb.get("name") or ""} if isinstance(alb, dict) else {"id": "", "name": ""},
                   "artists": _artists(t.get("artists"))}
            if out["album"]["id"] or out["artists"]:
                meta_cache.put(vid, out)
            return jsonify(out)
        except Exception as e:
            logger.warning("track-meta %s: %s", vid, e)
            return jsonify({"success": False})

    # ---- artist page ----
    def _album_row(a: Dict[str, Any]) -> Dict[str, Any]:
        return {"id": a.get("browseId") or "", "title": a.get("title", ""), "thumbnail": best_thumb(a.get("thumbnails"), 544),
                "year": a.get("year", ""), "type": a.get("type", "") or "", "artist": ", ".join(x["name"] for x in _artists(a.get("artists")))}

    def _rich_tracks(items) -> List[Dict[str, Any]]:
        out = []
        for it in items or []:
            vid = it.get("videoId")
            if not vid:
                continue
            arts = _artists(it.get("artists"))
            alb = it.get("album") if isinstance(it.get("album"), dict) else {}
            out.append({"id": vid, "title": it.get("title", ""), "artist": ", ".join(x["name"] for x in arts), "artists": arts,
                        "album": (alb or {}).get("name", ""), "albumId": (alb or {}).get("id") or "",
                        "thumbnail": best_thumb(it.get("thumbnails"), 400), "duration": it.get("duration", "") or "", "views": it.get("views", "")})
        return out

    def _build_artist(ytm, bid: str) -> Dict[str, Any]:
        a = ytm.get_artist(bid)
        name = a.get("name", "")
        thumbs = [t for t in a.get("thumbnails") or [] if isinstance(t, dict) and t.get("url")]
        wide = [t for t in thumbs if (t.get("width") or 0) > (t.get("height") or 1) * 1.3]
        banner_raw = best_thumb(wide) if wide else ""
        banner = muhae_meta.fit_width(banner_raw, 1920)
        avatar = best_thumb(thumbs, 800) if thumbs else ""
        songs_blk = a.get("songs") or {}
        top = _rich_tracks(songs_blk.get("results"))
        jobs = {}
        with ThreadPoolExecutor(3) as ex:
            if songs_blk.get("browseId"):
                jobs["songs"] = ex.submit(lambda: ytm.get_playlist(songs_blk["browseId"], limit=20))
            if name:
                jobs["pls"] = ex.submit(lambda: ytm.search(name, filter="playlists", limit=12))
                jobs["live"] = ex.submit(lambda: ytm.search(name + " live", filter="videos", limit=15))
            res = {}
            for k, f in jobs.items():
                try:
                    res[k] = f.result(timeout=15)
                except Exception as e:
                    logger.info("artist %s: %s failed: %s", k, bid, e)
        if res.get("songs"):
            full = _rich_tracks(res["songs"].get("tracks"))
            if len(full) > len(top):
                top = full[:20]
        pls = []
        for p in res.get("pls") or []:
            if p.get("browseId"):
                pls.append({"id": str(p["browseId"]).removeprefix("VL"), "title": p.get("title", ""), "author": p.get("author", ""), "thumbnail": best_thumb(p.get("thumbnails"), 544)})
        live = [t for t in _rich_tracks(res.get("live")) if re.search(r"\blive\b|concert|performance|stage", t["title"], re.I)
                and name.lower().split()[0] in (t["artist"] + " " + t["title"]).lower()][:10]
        rel = [{"id": r.get("browseId") or "", "name": r.get("title", ""), "thumbnail": best_thumb(r.get("thumbnails"), 400), "subscribers": r.get("subscribers", "")}
               for r in (a.get("related") or {}).get("results") or [] if r.get("browseId")]
        albums = [_album_row(x) for x in (a.get("albums") or {}).get("results") or [] if x.get("browseId")]
        singles = [_album_row(x) for x in (a.get("singles") or {}).get("results") or [] if x.get("browseId")]
        newest = max(albums + singles, key=lambda x: str(x["year"] or "0"), default=None)
        return {"success": True, "id": bid, "name": name, "description": a.get("description") or "", "subscribers": a.get("subscribers") or "",
                "views": a.get("views") or "", "monthly": a.get("monthlyListeners") or "", "banner": banner, "bannerSmall": muhae_meta.fit_width(banner_raw, 320), "avatar": avatar,
                "shuffleId": a.get("shuffleId") or "", "radioId": a.get("radioId") or "", "songs": top, "albums": albums, "singles": singles,
                "videos": _rich_tracks((a.get("videos") or {}).get("results")), "related": rel, "playlists": pls, "live": live, "latest": newest}

    @app.route("/api/muhae/artist/<path:key>", methods=["GET"])
    def api_artist(key: str):
        """key = channel/browse id (UC...) or an artist name (resolved by search, first exact-ish match)."""
        hit = artist_cache.get(key)
        if hit:
            return jsonify(hit)
        try:
            ytm = muhae_engine.get_ytmusic_client()
            bid = key
            if not re.match(r"^(UC|MPLA)[\w-]{10,}$", key):
                found = ytm.search(key, filter="artists", limit=5) or []
                pick = next((x for x in found if (x.get("artist") or "").lower() == key.lower()), found[0] if found else None)
                if not pick:
                    return jsonify({"success": False, "error": f"No artist found for \"{key}\"."}), 404
                bid = pick["browseId"]
            out = artist_cache.get("id:" + bid) or _build_artist(ytm, bid)
            artist_cache.put("id:" + bid, out)
            artist_cache.put(key, out)
            return jsonify(out)
        except Exception as e:
            logger.warning("artist %s: %s", key, e)
            return jsonify({"success": False, "error": "Could not load this artist. Check your connection and retry."}), 500

    # ---- local playlist editing (rename / duplicate / reorder / bulk add / undo) ----
    def _edit(playlist_id: str, fn) -> Any:
        """Applies fn(playlist) to a user-editable local playlist and saves; fav-01 and history-01 only accept track edits via their own routes."""
        pls = muhae_engine._load_local_playlists()
        p = next((x for x in pls if x.get("id") == playlist_id), None)
        if p is None:
            return jsonify({"success": False, "error": "Playlist not found."}), 404
        fn(p)
        muhae_engine._save_local_playlists(pls)
        return jsonify({"success": True})

    @app.route("/api/muhae/playlist/rename", methods=["POST"])
    def pl_rename():
        d = request.get_json(silent=True) or {}
        title = (d.get("title") or "").strip()[:80]
        if not title or d.get("playlist_id") in ("fav-01", "history-01"):
            return jsonify({"success": False, "error": "Invalid name."}), 400
        return _edit(d.get("playlist_id"), lambda p: p.update(title=title))

    @app.route("/api/muhae/playlist/duplicate", methods=["POST"])
    def pl_duplicate():
        d = request.get_json(silent=True) or {}
        pls = muhae_engine._load_local_playlists()
        src = next((x for x in pls if x.get("id") == d.get("playlist_id")), None)
        if src is None:
            return jsonify({"success": False, "error": "Playlist not found."}), 404
        title = ("Liked Music" if src["id"] == "fav-01" else src.get("title", "Playlist")) + " copy"
        new = {"id": f"pl-{int(time.time() * 1000)}", "title": title[:80], "description": src.get("description", ""), "tracks": [dict(t) for t in src.get("tracks", [])]}
        pls.append(new)
        muhae_engine._save_local_playlists(pls)
        return jsonify({"success": True, "playlist": {"id": new["id"], "title": new["title"]}})

    @app.route("/api/muhae/playlist/add-tracks", methods=["POST"])
    def pl_add_tracks():
        d = request.get_json(silent=True) or {}
        tracks = [t for t in d.get("tracks") or [] if isinstance(t, dict) and t.get("id")]
        idx = d.get("index")

        def go(p):
            have = {t.get("id") for t in p["tracks"]}
            new = [t for t in tracks if t["id"] not in have]
            pos = idx if isinstance(idx, int) and 0 <= idx <= len(p["tracks"]) else len(p["tracks"])
            p["tracks"][pos:pos] = new
        return _edit(d.get("playlist_id"), go)

    @app.route("/api/muhae/playlist/set-tracks", methods=["POST"])
    def pl_set_tracks():
        d = request.get_json(silent=True) or {}
        tracks = [t for t in d.get("tracks") or [] if isinstance(t, dict) and t.get("id")]
        return _edit(d.get("playlist_id"), lambda p: p.update(tracks=tracks))

    @app.route("/api/muhae/playlist/reorder", methods=["POST"])
    def pl_reorder():
        d = request.get_json(silent=True) or {}
        order = {tid: n for n, tid in enumerate(d.get("order") or [])}
        return _edit(d.get("playlist_id"), lambda p: p.update(tracks=sorted(p["tracks"], key=lambda t: order.get(t.get("id"), len(order)))))

    @app.route("/api/muhae/playlist/restore", methods=["POST"])
    def pl_restore():
        p = (request.get_json(silent=True) or {}).get("playlist") or {}
        if not p.get("id") or p["id"] in ("fav-01", "history-01"):
            return jsonify({"success": False, "error": "Invalid playlist."}), 400
        pls = [x for x in muhae_engine._load_local_playlists() if x.get("id") != p["id"]]
        pls.append({"id": p["id"], "title": p.get("title") or "Playlist", "description": p.get("description", ""), "tracks": p.get("tracks") or []})
        muhae_engine._save_local_playlists(pls)
        return jsonify({"success": True})

    # ---- search: suggestions + grouped results ----
    suggest_cache: "OrderedDict[str, Any]" = OrderedDict()

    @app.route("/api/muhae/search/suggest", methods=["GET"])
    def search_suggest():
        q = request.args.get("q", "").strip().lower()[:80]
        if not q:
            return jsonify({"success": True, "suggestions": []})
        hit = suggest_cache.get(q)
        if hit and time.time() - hit[0] < 300:
            return jsonify({"success": True, "suggestions": hit[1]})
        try:
            out = [s for s in (muhae_engine.get_ytmusic_client().get_search_suggestions(q) or []) if isinstance(s, str)][:8]
        except Exception as e:
            logger.warning("suggest: %s", e)
            return jsonify({"success": False, "suggestions": []})
        suggest_cache[q] = (time.time(), out)
        while len(suggest_cache) > 200:
            suggest_cache.popitem(last=False)
        return jsonify({"success": True, "suggestions": out})

    @app.route("/api/muhae/search/all", methods=["GET"])
    def search_all():
        """Albums, artists, playlists and videos for a query (songs come from /api/muhae/search)."""
        q = request.args.get("q", "").strip()
        if not q:
            return jsonify({"success": True})
        try:
            raw = muhae_engine.get_ytmusic_client().search(q, limit=30) or []
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500
        out: Dict[str, List[Dict[str, Any]]] = {"albums": [], "artists": [], "playlists": [], "videos": []}
        for it in raw:
            kind, th = it.get("resultType"), it.get("thumbnails") or []
            cover = th[-1]["url"] if th else ""
            who = ", ".join(a.get("name", "") for a in (it.get("artists") or []) if isinstance(a, dict) and a.get("name"))
            if kind == "video" and it.get("videoId"):
                out["videos"].append({"id": it["videoId"], "title": it.get("title", ""), "artist": who, "artists": _artists(it.get("artists")), "album": "", "thumbnail": cover, "duration": it.get("duration", "")})
            elif kind == "album" and it.get("browseId"):
                out["albums"].append({"id": it["browseId"], "title": it.get("title", ""), "artist": who, "artists": _artists(it.get("artists")), "thumbnail": cover, "year": it.get("year", ""), "type": it.get("type", "Album")})
            elif kind == "artist":
                name = it.get("artist") or it.get("title") or who
                if name:
                    out["artists"].append({"id": it.get("browseId") or next((a["id"] for a in _artists(it.get("artists"))), ""), "name": name, "thumbnail": cover})
            elif kind == "playlist" and it.get("browseId"):
                out["playlists"].append({"id": str(it["browseId"]).removeprefix("VL"), "title": it.get("title", ""), "author": it.get("author", ""), "thumbnail": cover})
        return jsonify({"success": True, **out})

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
                           "artists": _artists(a.get("artists")), "thumbnail": th[-1]["url"] if th else "", "type": a.get("type", "")})
        top = _ytm_tracks((ex.get("top_songs") or {}).get("items") if isinstance(ex.get("top_songs"), dict) else ex.get("top_songs"))
        trending = _ytm_tracks((ex.get("trending") or {}).get("items") if isinstance(ex.get("trending"), dict) else ex.get("trending"))
        return jsonify({"success": True, "albums": albums, "top_songs": top, "trending": trending})
