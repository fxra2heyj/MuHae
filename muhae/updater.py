"""Auto-update: cek rilis GitHub, unduh installer (diverifikasi SHA-256), jalankan secara senyap."""
from __future__ import annotations

import hashlib
import logging
import os
import re
import subprocess
import threading
import time
from urllib.parse import urlparse

import requests
from flask import jsonify, request

from muhae import paths as muhae_paths

logger = logging.getLogger("MuHae.updater")
REPO = "fxra2heyj/MuHae"
RELEASES_URL = f"https://api.github.com/repos/{REPO}/releases"
ASSET_RE = re.compile(r"^MuHae-Setup-.+\.exe$")
CACHE_TTL = 6 * 3600
UPDATES_DIR = os.path.join(muhae_paths.DATA_DIR, "updates")
UA = {"User-Agent": "MuHae-updater", "Accept": "application/vnd.github+json"}

_cache = {"at": 0.0, "val": None}
_dl = {"state": "idle", "done": 0, "total": 0, "error": "", "path": ""}
_lock = threading.Lock()


def parse_version(v: str):
    """Kunci urut semver: rilis penuh > pra-rilis; pra-rilis dibandingkan per bagian (alpha < beta < rc)."""
    m = re.match(r"^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?", (v or "").strip())
    if not m:
        return None
    pre = m.group(4)
    parts = tuple((0, int(p), "") if p.isdigit() else (1, 0, p) for p in pre.split(".")) if pre else ()
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)), 0 if pre else 1, parts)


def current_version() -> str:
    try:
        with open(os.path.join(muhae_paths.RES_DIR, "static", "js", "util.js"), encoding="utf-8") as f:
            return re.search(r"VERSION:\s*'([^']+)'", f.read()).group(1)
    except Exception:
        return "0.0.0"


def allowed_url(url: str) -> bool:
    """Hanya aset rilis repo ini di github.com (atau CDN githubusercontent.com hasil redirect-nya)."""
    u = urlparse(url or "")
    if u.scheme != "https":
        return False
    host = (u.hostname or "").lower()
    if host == "github.com":
        return u.path.startswith(f"/{REPO}/releases/download/")
    return host.endswith(".githubusercontent.com")


def pick_release(releases, current: str):
    """Rilis terbaru (bukan draft) yang punya installer dan lebih baru dari versi sekarang."""
    cur, best = parse_version(current), None
    for r in releases or []:
        if r.get("draft"):
            continue
        key = parse_version(r.get("tag_name", ""))
        asset = next((a for a in r.get("assets", []) if ASSET_RE.match(a.get("name", "")) and allowed_url(a.get("browser_download_url", ""))), None)
        if key and asset and cur and key > cur and (best is None or key > best[0]):
            best = (key, r, asset)
    if not best:
        return None
    _, r, a = best
    digest = a.get("digest") or ""
    return {
        "version": r["tag_name"].lstrip("v"), "notes": (r.get("body") or "").strip()[:12000], "page": r.get("html_url", ""),
        "asset": {"name": a["name"], "size": a.get("size", 0), "url": a["browser_download_url"],
                  "sha256": digest.split(":", 1)[1].lower() if digest.startswith("sha256:") else ""},
    }


def check(force: bool = False) -> dict:
    cur = current_version()
    now = time.time()
    c = _cache
    if not force and c["val"] and now - c["at"] < CACHE_TTL and c["val"].get("current") == cur:
        return c["val"]
    out = {"ok": True, "current": cur, "available": False, "frozen": muhae_paths.FROZEN}
    try:
        r = requests.get(RELEASES_URL, headers=UA, params={"per_page": 15}, timeout=6)
        r.raise_for_status()
        rel = pick_release(r.json(), cur)
        if rel:
            out.update(available=True, **rel)
    except Exception as e:
        logger.warning("update check failed: %s", e)
        out.update(ok=False, error="Could not reach GitHub")
        return out                       # kegagalan tidak di-cache
    c.update(at=now, val=out)
    return out


def _fetch(url: str, headers=None):
    """GET aliran dengan redirect manual; setiap lompatan divalidasi."""
    for _ in range(6):
        if not allowed_url(url):
            raise ValueError("download URL not allowed")
        r = requests.get(url, headers=headers or {"User-Agent": UA["User-Agent"]}, stream=True, timeout=15, allow_redirects=False)
        if r.is_redirect:
            url = r.headers.get("Location", "")
            r.close()
            continue
        r.raise_for_status()
        return r
    raise ValueError("too many redirects")


def _run_download(asset: dict) -> None:
    path = os.path.join(UPDATES_DIR, asset["name"])
    try:
        os.makedirs(UPDATES_DIR, exist_ok=True)
        for f in os.listdir(UPDATES_DIR):
            if f != asset["name"]:
                try:
                    os.remove(os.path.join(UPDATES_DIR, f))
                except OSError:
                    pass
        h = hashlib.sha256()
        with _fetch(asset["url"]) as r, open(path + ".part", "wb") as out:
            _dl["total"] = int(r.headers.get("Content-Length") or asset.get("size") or 0)
            for chunk in r.iter_content(256 * 1024):
                out.write(chunk)
                h.update(chunk)
                _dl["done"] += len(chunk)
        if asset.get("size") and _dl["done"] != asset["size"]:
            raise ValueError("incomplete download")
        if asset.get("sha256"):
            if h.hexdigest() != asset["sha256"]:
                raise ValueError("checksum mismatch")
        else:
            logger.warning("no digest for %s, skipping checksum verification", asset["name"])
        os.replace(path + ".part", path)
        _dl.update(state="ready", path=path)
    except Exception as e:
        logger.warning("update download failed: %s", e)
        try:
            os.remove(path + ".part")
        except OSError:
            pass
        _dl.update(state="error", error="Download failed. Try again later." if "checksum" not in str(e) else "The download was corrupted and was discarded.")


def download() -> dict:
    """Mulai unduhan di thread latar untuk rilis hasil check(); progres lewat status()."""
    with _lock:
        if _dl["state"] == "downloading":
            return status()
        info = check()
        if not info.get("available"):
            return {"state": "error", "error": "No update available"}
        _dl.update(state="downloading", done=0, total=info["asset"].get("size", 0), error="", path="")
        threading.Thread(target=_run_download, args=(info["asset"],), daemon=True).start()
    return status()


def status() -> dict:
    return {k: _dl[k] for k in ("state", "done", "total", "error")}


def install(frozen: bool | None = None) -> dict:
    """Jalankan installer Inno (senyap) lalu UI memanggil quit. Di mode dev hanya melapor."""
    if not (muhae_paths.FROZEN if frozen is None else frozen):
        return {"ok": False, "error": "Updates install only in the packaged app"}
    p = _dl["path"]
    if _dl["state"] != "ready" or not p or not os.path.isfile(p) or os.path.dirname(os.path.abspath(p)) != os.path.abspath(UPDATES_DIR):
        return {"ok": False, "error": "Update is not downloaded yet"}
    subprocess.Popen([p, "/SILENT", "/NORESTART", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"], close_fds=True,
                     creationflags=getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    return {"ok": True}


def register(app) -> None:
    @app.route("/api/muhae/update/check")
    def api_update_check():
        return jsonify(check(force=request.args.get("force") == "1"))

    @app.route("/api/muhae/update/download", methods=["POST"])
    def api_update_download():
        return jsonify(download())

    @app.route("/api/muhae/update/status")
    def api_update_status():
        return jsonify(status())

    @app.route("/api/muhae/update/install", methods=["POST"])
    def api_update_install():
        return jsonify(install())
