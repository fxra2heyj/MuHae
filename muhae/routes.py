"""Rute API MuHae (diekstrak dari dashboard JoeeJu Suite)."""
from __future__ import annotations
import importlib

import logging
import os
import re
import time
from urllib.parse import urlparse

import requests
from flask import Response, jsonify, request

from muhae import account as muhae_account
from muhae import engine as muhae_engine
from muhae.discord_rpc import muhae_rpc, DEFAULT_CFG, PRESETS, TEXT_LIMIT

logger = logging.getLogger("MuHae.routes")


def register(app) -> None:
    # ----- MuHae: YouTube Music Player with Romanized Lyrics APIs -----

    @app.route("/api/muhae/search", methods=["GET"])
    def api_muhae_search():
        query = request.args.get("q", "").strip()
        limit = min(request.args.get("limit", default=20, type=int), 30)
        if not query:
            return jsonify({"success": True, "results": []})
        results = muhae_engine.search_youtube_music(query, limit=limit)
        return jsonify({"success": True, "results": results, "total": len(results)})

    @app.route("/api/muhae/curated", methods=["GET"])
    def api_muhae_curated():
        items = muhae_engine.get_curated_playlist()
        return jsonify({"success": True, "items": items})

    @app.route("/api/muhae/stream/<video_id>", methods=["GET"])
    def api_muhae_stream(video_id: str):
        fallback_q = request.args.get("q", "")
        info = muhae_engine.get_stream_info(video_id, fallback_query=fallback_q, quality=request.args.get("quality", "high"))
        if not info or not info.get("stream_url"):
            return jsonify({"error": "Stream tidak dapat dimuat."}), 404

        stream_url = info["stream_url"]

        # Support Range header for smooth seek & scrub
        range_header = request.headers.get("Range", None)
        req_headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Accept-Encoding": "identity"}  # tanpa gzip: Content-Length harus cocok dengan isi
        if range_header:
            req_headers["Range"] = range_header

        try:
            r = requests.get(stream_url, headers=req_headers, stream=True, timeout=15)
            if r.status_code in (403, 404, 410):            # URL kedaluwarsa: buang cache, resolusi ulang, coba sekali lagi
                muhae_engine.invalidate_stream(video_id)
                info = muhae_engine.get_stream_info(video_id, fallback_query=fallback_q, quality=request.args.get("quality", "high"))
                if info and info.get("stream_url"):
                    r = requests.get(info["stream_url"], headers=req_headers, stream=True, timeout=15)
            response_headers = {}
            for h in ["Content-Range", "Accept-Ranges", "Content-Length", "Content-Type"]:
                if h in r.headers:
                    response_headers[h] = r.headers[h]
            if "Content-Type" not in response_headers:
                response_headers["Content-Type"] = "audio/webm"

            return Response(
                r.iter_content(chunk_size=64 * 1024),
                status=r.status_code,
                headers=response_headers,
                direct_passthrough=True
            )
        except Exception as e:
            return jsonify({"error": f"Gagal streaming audio: {str(e)}"}), 500

    for _mod in ("lyrics_ttml", "lyrics_hub", "motion", "google_oauth", "care", "karaoke"):          # lirik per kata (am-lyrics) dan sampul bergerak
        try:
            importlib.import_module("muhae." + _mod).register_routes(app)
        except Exception as _e:                                  # modul opsional: dashboard tetap jalan tanpanya
            logger.warning("Modul %s tidak dimuat: %s", _mod, _e)

    @app.route("/api/muhae/stream-info/<video_id>", methods=["GET"])
    def api_muhae_stream_info(video_id: str):
        """Metadata kualitas (codec, bitrate) untuk lencana pemutar; juga memanaskan cache resolusi stream."""
        info = muhae_engine.get_stream_info(video_id, fallback_query=request.args.get("q", ""), quality=request.args.get("quality", "high"))
        if not info:
            return jsonify({"success": False, "error": "Stream tidak dapat dimuat."}), 404
        return jsonify({
            "success": True,
            "codec": info.get("codec"),
            "bitrate": info.get("bitrate"),
            "quality": info.get("quality"),
            "duration": info.get("duration"),
        })

    @app.route("/api/muhae/cover-color", methods=["GET"])
    def api_muhae_cover_color():
        """Warna dominan sampul (untuk latar ambient). Hanya host gambar yang dikenal, untuk mencegah SSRF."""
        from urllib.parse import urlparse
        url = request.args.get("url", "")
        host = (urlparse(url).hostname or "").lower()
        allowed = ("ytimg.com", "googleusercontent.com", "ggpht.com", "unsplash.com", "deezer.com", "dzcdn.net")
        if urlparse(url).scheme != "https" or not any(host == a or host.endswith("." + a) for a in allowed):
            return jsonify({"success": False}), 400
        try:
            from PIL import Image
            import io, colorsys
            r = requests.get(url, timeout=8, headers={"User-Agent": "Mozilla/5.0"})
            img = Image.open(io.BytesIO(r.content)).convert("RGB").resize((32, 32))
            px = list(img.getdata())
            # Palet dari warna DOMINAN cover: ember hue 12 arah (bobot saturasi x kecerahan), bukan rata-rata semua piksel
            # (rata-rata merah+biru jadi ungu). Cover hitam/putih/abu-abu menghasilkan palet netral tanpa rona.
            hsv = [colorsys.rgb_to_hsv(p[0] / 255.0, p[1] / 255.0, p[2] / 255.0) for p in px]
            colorful = [(h_, s_, v_) for h_, s_, v_ in hsv if s_ > 0.25 and 0.15 < v_ < 0.97]
            neutral = len(colorful) / max(1, len(hsv)) < 0.12
            lum = sum(v_ for _, _, v_ in hsv) / len(hsv)
            if neutral:
                h, sat = 0.0, 0.0
                lum_main = max(0.30, min(0.52, lum * 0.8 + 0.12))
            else:
                buckets = [[0.0, 0.0, 0.0, 0.0] for _ in range(12)]   # bobot, sin(h), cos(h), jumlah saturasi
                import math
                for h_, s_, v_ in colorful:
                    k = int(h_ * 12) % 12
                    w = s_ * v_
                    buckets[k][0] += w
                    buckets[k][1] += w * math.sin(h_ * 2 * math.pi)
                    buckets[k][2] += w * math.cos(h_ * 2 * math.pi)
                    buckets[k][3] += w * s_
                top = max(range(12), key=lambda k: buckets[k][0] + 0.5 * (buckets[(k - 1) % 12][0] + buckets[(k + 1) % 12][0]))
                w, sn, cs, ss_ = buckets[top]
                h = (math.atan2(sn, cs) / (2 * math.pi)) % 1.0
                sat = max(0.38, min(0.85, ss_ / max(w, 1e-6)))
                lum_main = 0.46

            def to_rgb(hh, ll, ss):
                return [int(round(v * 255)) for v in colorsys.hls_to_rgb(hh, ll, ss)]

            import base64
            buf = io.BytesIO()
            img.resize((20, 20), Image.LANCZOS).save(buf, format="PNG", optimize=True)   # latar buram murah: diperbesar browser
            return jsonify({
                "success": True,
                "tiny": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(),
                "rgb": to_rgb(h, lum_main, sat),        # warna utama (cukup gelap agar teks putih terbaca)
                "deep": to_rgb(h, 0.10 if neutral else 0.11, min(sat, 0.55)),  # latar dalam
                "accent": to_rgb(h, 0.80 if neutral else 0.78, 0.0 if neutral else min(1.0, sat + 0.1)),  # aksen terang
                "neutral": neutral,
            })
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 500

    @app.route("/api/muhae/lyrics", methods=["POST"])
    def api_muhae_lyrics():
        data = request.get_json(silent=True) or {}
        title = (data.get("title") or "").strip()
        artist = (data.get("artist") or "").strip()
        try:
            duration = float(data.get("duration") or 0)
        except (TypeError, ValueError):
            duration = 0
        video_id = (data.get("id") or data.get("videoId") or "").strip()
        if not title:
            return jsonify({"success": False, "error": "Title wajib diisi."}), 400
        from muhae import lyrics_hub as hub
        q = hub.make_query(title, artist, duration, video_id, data.get("album") or "")
        payload = hub.lookup(q, data.get("providers") if isinstance(data.get("providers"), list) else None, o=hub.opts_from(data.get("opts")), full=bool(data.get("full")))
        return jsonify(hub.response(payload, bool(data.get("include_ttml"))))

    @app.route("/api/muhae/romanize", methods=["POST"])
    def api_muhae_romanize():
        data = request.get_json(silent=True) or {}
        text = (data.get("text") or "").strip()
        if not text:
            return jsonify({"success": True, "romaji": "", "lang": "empty"})
        result = muhae_engine.romanize_text(text)
        return jsonify({"success": True, "result": result})

    # ----- MuHae: Beranda, Algoritma, Playlist & Google Account APIs -----

    @app.route("/api/muhae/home", methods=["GET"])
    def api_muhae_home():
        feed = muhae_engine.get_home_feed()
        return jsonify(feed)

    @app.route("/api/muhae/algorithm/next", methods=["POST"])
    def api_muhae_algorithm_next():
        data = request.get_json(silent=True) or {}
        current_track = data.get("current_track") or {}
        excluded = data.get("excluded_ids") or []
        next_track = muhae_engine.get_smart_autoplay_next(current_track, excluded)
        return jsonify({"success": True, "track": next_track})

    @app.route("/api/muhae/algorithm/radio/<video_id>", methods=["GET"])
    def api_muhae_algorithm_radio(video_id: str):
        limit = min(request.args.get("limit", default=15, type=int), 30)
        tracks = muhae_engine.get_radio_recommendations(video_id, limit=limit)
        return jsonify({"success": True, "tracks": tracks})

    @app.route("/api/muhae/taste/record", methods=["POST"])
    def api_muhae_taste_record():
        data = request.get_json(silent=True) or {}
        track = data.get("track")
        if track:
            muhae_engine.record_song_play(track)
        return jsonify({"success": True})

    @app.route("/api/muhae/taste/like", methods=["POST"])
    def api_muhae_taste_like():
        data = request.get_json(silent=True) or {}
        track = data.get("track")
        res = muhae_engine.toggle_liked_track(track)
        return jsonify(res)

    @app.route("/api/muhae/playlists", methods=["GET"])
    def api_muhae_playlists():
        pls = muhae_engine.get_all_playlists()
        return jsonify(pls)

    @app.route("/api/muhae/playlist/create", methods=["POST"])
    def api_muhae_playlist_create():
        data = request.get_json(silent=True) or {}
        title = (data.get("title") or "").strip()
        desc = (data.get("description") or "").strip()
        res = muhae_engine.create_local_playlist(title, desc, data.get("tracks"))
        return jsonify(res)

    @app.route("/api/muhae/playlist/tracks/<playlist_id>", methods=["GET"])
    def api_muhae_playlist_tracks(playlist_id: str):
        res = muhae_engine.get_playlist_tracks(playlist_id)
        return jsonify(res)

    @app.route("/api/muhae/playlist/add-track", methods=["POST"])
    def api_muhae_playlist_add_track():
        data = request.get_json(silent=True) or {}
        playlist_id = data.get("playlist_id")
        track = data.get("track")
        if not playlist_id or not track:
            return jsonify({"success": False, "error": "Parameter tidak lengkap."}), 400
        res = muhae_engine.add_track_to_local_playlist(playlist_id, track)
        return jsonify(res)

    @app.route("/api/muhae/playlist/remove-track", methods=["POST"])
    def api_muhae_playlist_remove_track():
        data = request.get_json(silent=True) or {}
        playlist_id = data.get("playlist_id")
        track_id = data.get("track_id")
        res = muhae_engine.remove_track_from_local_playlist(playlist_id, track_id)
        return jsonify(res)

    @app.route("/api/muhae/playlist/delete", methods=["POST"])
    def api_muhae_playlist_delete():
        data = request.get_json(silent=True) or {}
        playlist_id = data.get("playlist_id")
        res = muhae_engine.delete_local_playlist(playlist_id)
        return jsonify(res)

    @app.route("/api/muhae/google/status", methods=["GET"])
    def api_muhae_google_status():
        muhae_account.start_refresher()
        return jsonify({"success": True, "status": muhae_account.status()})

    @app.route("/api/muhae/google/connect", methods=["POST"])
    def api_muhae_google_connect():
        data = request.get_json(silent=True) or {}
        headers_raw = data.get("headers_raw", "")
        if not headers_raw.strip():
            return jsonify({"success": False, "error": "Header kosong."}), 400
        res = muhae_engine.save_google_auth_headers(headers_raw)
        if res.get("success"):          # only a validated replacement touches state; a failed attempt leaves the working login alone
            muhae_account.invalidate()
            st = muhae_account.check("connect")
            u = st.get("user") or {}
            res["user"] = u if u.get("avatar") else (muhae_account.get_profile(force=True, retries=3) or {"name": ""})
            res["status"] = muhae_account.status(_no_check=True)
        return jsonify(res)

    @app.route("/api/muhae/google/logout", methods=["POST"])
    def api_muhae_google_logout():
        muhae_engine.logout_google_account()
        return jsonify({"success": True, "message": "Berhasil logout dari Google."})

    # ----- MuHae Discord Rich Presence (RPC) APIs -----

    @app.route("/api/muhae/rpc/status", methods=["GET"])
    def api_muhae_rpc_status():
        muhae_rpc.probe()
        return jsonify({
            "success": True,
            "rpc": muhae_rpc.get_status(),
            "client_status": muhae_rpc.detect_discord_installations()
        })

    @app.route("/api/muhae/rpc/accounts", methods=["GET"])
    def api_muhae_rpc_accounts():
        accounts = muhae_rpc.scan_available_accounts()
        client_status = muhae_rpc.detect_discord_installations()
        return jsonify({
            "success": True,
            "accounts": accounts,
            "current": muhae_rpc.get_status(),
            "client_status": client_status
        })

    @app.route("/api/muhae/rpc/repair-client", methods=["POST"])
    def api_muhae_rpc_repair_client():
        data = request.get_json(silent=True) or {}
        flavor = data.get("flavor", "DiscordPTB")
        res = muhae_rpc.repair_stuck_update(flavor)
        return jsonify(res)

    @app.route("/api/muhae/rpc/select-account", methods=["POST"])
    def api_muhae_rpc_select_account():
        data = request.get_json(silent=True) or {}
        user_id = data.get("user_id")
        username = data.get("username")
        ok = muhae_rpc.select_account(user_id=user_id, username=username)
        return jsonify({"success": ok, "rpc": muhae_rpc.get_status()})

    @app.route("/api/muhae/rpc/settings", methods=["GET"])
    def api_muhae_rpc_settings_get():
        return jsonify({"success": True, "settings": muhae_rpc.cfg, "defaults": DEFAULT_CFG, "presets": list(PRESETS), "rpc": muhae_rpc.get_status()})

    @app.route("/api/muhae/rpc/settings", methods=["POST"])
    def api_muhae_rpc_settings():
        data = request.get_json(silent=True) or {}
        res = muhae_rpc.update_settings(data)
        return jsonify({"success": True, "rpc": res, "settings": muhae_rpc.cfg})

    @app.route("/api/muhae/rpc/preview", methods=["POST"])
    def api_muhae_rpc_preview():
        d = request.get_json(silent=True) or {}
        num = lambda k: max(0.0, min(float(d.get(k) or 0), 86400.0)) if str(d.get(k) or 0).replace(".", "", 1).isdigit() else 0.0
        act = muhae_rpc.preview(d.get("settings"), d.get("track") or {}, d.get("is_playing", True), num("position"), num("duration"), str(d.get("lyric") or ""))
        return jsonify({"success": True, "activity": act, "limit": TEXT_LIMIT})

    @app.route("/api/muhae/rpc/sync", methods=["POST"])
    def api_muhae_rpc_sync():
        data = request.get_json(silent=True) or {}
        track = data.get("track")
        is_playing = bool(data.get("is_playing", False))
        position = max(0.0, float(data.get("position") or 0))
        duration = max(0.0, float(data.get("duration") or 0))
        muhae_rpc.queue_presence(track=track, is_playing=is_playing, position=position, duration=duration, lyric=str(data.get("lyric") or ""), hidden=bool(data.get("hidden")))
        return jsonify({"success": True})

    @app.route("/api/muhae/rpc/toggle", methods=["POST"])
    def api_muhae_rpc_toggle():
        data = request.get_json(silent=True) or {}
        enabled = bool(data.get("enabled", True))
        muhae_rpc.set_enabled(enabled)
        return jsonify({"success": True, "rpc": muhae_rpc.get_status()})

