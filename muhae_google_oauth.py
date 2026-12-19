"""Login Google / YouTube Music lewat OAuth device flow (authorize di tab Google, tanpa tempel cookie).

Alur: POST /start -> kode + URL Google -> pengguna menyetujui di tab baru -> /poll menukar kode jadi token
yang disimpan di muhae_google_auth.json (format OAuth ytmusicapi, di-refresh otomatis).
Client ID/secret (YouTube Data API v3 aktif) dibuat sekali di Google Cloud dan diisi di .env
(GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET).
"""
from __future__ import annotations

import json
import logging
import os
import time
from typing import Any, Dict, Optional

logger = logging.getLogger("TicketClaimer.MuhaeGoogleOAuth")
_pending: Dict[str, Any] = {}


def _creds(client_id: Optional[str] = None, client_secret: Optional[str] = None):
    from ytmusicapi.auth.oauth import OAuthCredentials
    # Client ID/secret hanya dari .env (GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET)
    cid = (client_id or os.environ.get("GOOGLE_OAUTH_CLIENT_ID") or "").strip()
    sec = (client_secret or os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET") or "").strip()
    return (OAuthCredentials(cid, sec), cid, sec) if cid and sec else (None, cid, sec)


def saved_credentials():
    """OAuthCredentials tersimpan (untuk YTMusic(..., oauth_credentials=...)) atau None."""
    return _creds()[0]


def is_oauth_file(path: str) -> bool:
    try:
        with open(path, "r", encoding="utf-8") as f:
            return "refresh_token" in json.load(f)
    except Exception:
        return False


def register_routes(app) -> None:
    from flask import jsonify, request
    import muhae_engine

    @app.route("/api/muhae/google/oauth/config", methods=["GET"])
    def google_oauth_config():
        return jsonify({"success": True, "has_credentials": saved_credentials() is not None})

    @app.route("/api/muhae/google/oauth/start", methods=["POST"])
    def google_oauth_start():
        data = request.get_json(silent=True) or {}
        creds, cid, sec = _creds(data.get("client_id"), data.get("client_secret"))
        if not creds:
            return jsonify({"success": False, "need_credentials": True,
                            "error": "GOOGLE_OAUTH_CLIENT_ID dan GOOGLE_OAUTH_CLIENT_SECRET belum diisi di .env."}), 400
        try:
            code = creds.get_code()
        except Exception as e:
            return jsonify({"success": False, "error": f"Google menolak client ini: {e}"}), 502
        if "device_code" not in code:
            return jsonify({"success": False, "error": code.get("error_description") or code.get("error") or "Respons Google tidak valid."}), 502
        _pending.clear()
        _pending.update(device_code=code["device_code"], interval=int(code.get("interval", 5)),
                        expires=time.time() + int(code.get("expires_in", 1800)))
        url = f"{code['verification_url']}?user_code={code['user_code']}"
        return jsonify({"success": True, "user_code": code["user_code"], "url": url,
                        "interval": _pending["interval"], "expires_in": int(code.get("expires_in", 1800))})

    @app.route("/api/muhae/google/oauth/poll", methods=["POST"])
    def google_oauth_poll():
        if not _pending:
            return jsonify({"success": False, "error": "Belum ada proses login. Klik Authorize lagi."}), 400
        if time.time() > _pending["expires"]:
            _pending.clear()
            return jsonify({"success": False, "expired": True, "error": "Kode kedaluwarsa. Klik Authorize lagi."})
        creds = saved_credentials()
        try:
            raw = creds.token_from_code(_pending["device_code"])
        except Exception as e:
            return jsonify({"success": False, "error": str(e)})
        err = raw.get("error")
        if err in ("authorization_pending", "slow_down"):
            return jsonify({"success": True, "pending": True, "slow_down": err == "slow_down"})
        if err or "access_token" not in raw:
            _pending.clear()
            return jsonify({"success": False, "error": raw.get("error_description") or err or "Login dibatalkan."})
        try:
            from ytmusicapi.auth.oauth import RefreshingToken
            tok = RefreshingToken(credentials=creds, access_token=raw["access_token"], refresh_token=raw["refresh_token"],
                                  scope=raw["scope"], token_type=raw["token_type"],
                                  expires_in=raw.get("refresh_token_expires_in", raw["expires_in"]))
            tok.update(raw)
            tmp = muhae_engine.GOOGLE_AUTH_FILE + ".tmp"
            tok.store_token(tmp)
            os.replace(tmp, muhae_engine.GOOGLE_AUTH_FILE)
        except Exception as e:
            logger.error("Gagal menyimpan token OAuth: %s", e)
            return jsonify({"success": False, "error": f"Gagal menyimpan token: {e}"})
        _pending.clear()
        return jsonify({"success": True, "done": True, "status": muhae_engine.get_google_account_status()})
