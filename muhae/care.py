"""Diagnostics, cache size/clear and log-folder helpers for the Settings > About / Storage pages."""
from __future__ import annotations

import logging
import os
import platform
import re
import shutil
import sys
from importlib import metadata

from flask import jsonify, request

from muhae import paths as muhae_paths

logger = logging.getLogger("MuHae.care")

_HEADER = re.compile(r"\b(authorization|cookie|set-cookie)(\s*[:=]\s*)[^\n]*", re.I)
_SECRET = re.compile(r"\b(x-goog-[\w-]*|sapisid\w*|__secure-[\w-]*|sid|hsid|ssid|apisid|token|access_token|refresh_token|client_secret|api[_-]?key|password)(\s*[:=]\s*)[^\s;,&\"']+", re.I)


def redact(text: str) -> str:
    """Strip anything that looks like a cookie, token, auth header, email or long opaque key."""
    text = _SECRET.sub(r"\1\2[redacted]", _HEADER.sub(r"\1\2[redacted]", str(text)))
    text = re.sub(r"\bBearer\s+[\w.~+/-]+=*", "Bearer [redacted]", text, flags=re.I)
    text = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "[email]", text)
    text = re.sub(r"\b(ya29\.[\w-]+|AIza[\w-]{20,}|SAPISIDHASH\s+\S+|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*)", "[redacted]", text)
    text = re.sub(r"\b[A-Za-z0-9_-]{40,}\b", "[redacted]", text)
    home = os.path.expanduser("~")
    return text.replace(home, "~") if home and len(home) > 3 else text


def _ver(pkg: str) -> str:
    try:
        return metadata.version(pkg)
    except Exception:
        return "not installed"


def _dir_size(path: str) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


def _cache_dir() -> str:
    return os.path.join(muhae_paths.DATA_DIR, "lyrics_cache")


def _log_tail(n: int = 50) -> list[str]:
    path = os.path.join(muhae_paths.LOG_DIR, "muhae.log")
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 32768))
            lines = f.read().decode("utf-8", "replace").splitlines()[-n:]
    except OSError:
        return ["(no log file: logs go to the console in this run mode)"]
    return [redact(x)[:400] for x in lines]


def register_routes(app) -> None:
    @app.route("/api/muhae/diagnostics", methods=["GET"])
    def api_muhae_diagnostics():
        try:
            from muhae import engine as muhae_engine
            logged_in = bool(muhae_engine.get_google_account_status().get("logged_in"))
        except Exception:
            logged_in = False
        return jsonify({
            "success": True,
            "python": sys.version.split()[0],
            "os": f"{platform.system()} {platform.release()} ({platform.version()})",
            "frozen": muhae_paths.FROZEN,
            "yt_dlp": _ver("yt-dlp"),
            "ytmusicapi": _ver("ytmusicapi"),
            "flask": _ver("flask"),
            "google_signed_in": logged_in,
            "data_dir": redact(muhae_paths.DATA_DIR),
            "log_dir": redact(muhae_paths.LOG_DIR),
            "log_tail": _log_tail(50),
        })

    @app.route("/api/muhae/cache", methods=["GET"])
    def api_muhae_cache():
        return jsonify({"success": True, "bytes": _dir_size(_cache_dir())})

    @app.route("/api/muhae/cache/clear", methods=["POST"])
    def api_muhae_cache_clear():
        d = _cache_dir()
        freed = _dir_size(d)
        try:
            shutil.rmtree(d, ignore_errors=True)
            os.makedirs(d, exist_ok=True)
        except OSError as e:
            return jsonify({"success": False, "error": str(e)}), 500
        return jsonify({"success": True, "freed": freed})

    @app.route("/api/muhae/open-logs", methods=["POST"])
    def api_muhae_open_logs():
        # JSON POST triggers a CORS preflight, so other websites cannot call this.
        if not request.is_json:
            return jsonify({"success": False}), 415
        path = muhae_paths.LOG_DIR
        try:
            os.startfile(path)  # type: ignore[attr-defined]  # Windows only
            return jsonify({"success": True, "path": redact(path)})
        except Exception:
            return jsonify({"success": False, "path": redact(path)})
