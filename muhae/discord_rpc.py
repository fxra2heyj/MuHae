
from __future__ import annotations

import glob
import json
import logging
import os
import shutil
import struct
import subprocess
import threading
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("MuHaeDiscordRPC")

DEFAULT_CLIENT_ID = os.getenv("DISCORD_OAUTH_CLIENT_ID") or "1561399043169452042"
DEFAULT_TARGET_USER = os.getenv("MUHAE_DISCORD_RPC_USER", "fxra_heyj").lower()

# ---------------------------------------------------------------------------
# Presence settings + activity builder (pure functions: unit-testable, no I/O)
# ---------------------------------------------------------------------------
import re
import urllib.parse

from muhae import spotify_link

APP_NAME = "MuHae"
APP_ICON_URL = "https://i.imgur.com/YIYlHqN.png"
_RAW = "https://raw.githubusercontent.com/fxra2heyj/MuHae/main/static/icons/"
STATE_ICONS = {"play": _RAW + "rpc-play.png", "pause": _RAW + "rpc-pause.png"}
FALLBACK_COVER = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80"
ACTIVITY_TYPES = {"playing": 0, "listening": 2, "watching": 3, "competing": 5}
LYRIC_MIN_INTERVAL = 15.0   # Discord throttles presence updates to about one per 15 s
TEXT_LIMIT = 128
PLACEHOLDERS = ("title", "artist", "album", "duration", "position", "app")

GET_MUHAE = {"label": "Get MuHae Free", "url": "https://fxra2heyj.github.io/MuHae/"}
_OLD_SECOND = ("Open MuHae on GitHub", "https://github.com/fxra2heyj/MuHae")       # the second button before 0.9
DEFAULT_CFG: Dict[str, Any] = {
    "enabled": True,
    "use_gateway": True,
    "activity_type": "listening",
    "name_mode": "app",            # app | title | artist | custom
    "name_custom": APP_NAME,
    "details": "{title}",
    "state": "{artist}",
    "lyrics_state": False,
    "large_image": "cover",        # cover | app | custom
    "large_custom": "",
    "large_text": "{album}",
    "small_image": "app",          # none | app | state | custom
    "small_custom": "",
    "small_text": "{app}",
    "timestamps": "bar",           # bar | elapsed | none
    "hide_when_paused": True,
    "show_in_tray": True,
    "buttons": [
        {"enabled": True, "label": "Listen on YouTube Music", "url": "{music_url}"},
        {"enabled": True, **GET_MUHAE},
    ],
}
PRESETS: Dict[str, Dict[str, Any]] = {
    "default": {},
    "minimal": {"name_mode": "app", "details": "{title}", "state": "{artist}", "large_text": "", "small_image": "none", "small_text": "",
                "timestamps": "elapsed", "buttons": [{"enabled": False}, {"enabled": False}]},
    "lyrics": {"details": "{title} - {artist}", "state": "{title}", "lyrics_state": True, "small_image": "state", "small_text": "{app}",
               "buttons": [{"enabled": True}, {"enabled": True}]},
    "compact": {"name_mode": "title", "details": "{artist}", "state": "{album}", "large_text": "{title}", "small_image": "none",
                "timestamps": "bar", "buttons": [{"enabled": False}, {"enabled": False}]},
}
_CHOICES = {
    "activity_type": tuple(ACTIVITY_TYPES), "name_mode": ("app", "title", "artist", "custom"), "large_image": ("cover", "app", "custom"),
    "small_image": ("none", "app", "state", "custom"), "timestamps": ("bar", "elapsed", "none"),
}
_URL_PLACEHOLDERS = ("video_url", "music_url", "search_url", "spotify_url")
_CTRL = re.compile(r"[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]")


def clean_text(s: Any, limit: int = TEXT_LIMIT) -> str:
    """Single-line, control-char-free text cut to the limit (with an ellipsis)."""
    s = re.sub(r"\s+", " ", _CTRL.sub(" ", "" if s is None else str(s))).strip()
    return s if len(s) <= limit else s[: limit - 1].rstrip() + "\u2026"


def _fmt_time(sec: float) -> str:
    sec = max(0, int(sec or 0))
    return f"{sec // 60}:{sec % 60:02d}"


def render_template(tpl: Any, ctx: Dict[str, str], limit: int = TEXT_LIMIT) -> str:
    """Fill {placeholders} (unknown ones are kept as typed), clean and truncate."""
    out = re.sub(r"\{(\w+)\}", lambda m: str(ctx[m.group(1)]) if m.group(1) in ctx and ctx[m.group(1)] is not None else m.group(0), str(tpl or ""))
    return clean_text(out, limit)


def _url_ok(u: str) -> bool:
    p = urllib.parse.urlparse(u)
    return p.scheme in ("http", "https") and bool(p.netloc) and len(u) <= 512


def sanitize_cfg(raw: Any, base: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Merge a (possibly hostile) partial settings dict over base; always returns a complete valid config."""
    cfg = json.loads(json.dumps(base or DEFAULT_CFG))
    raw = raw if isinstance(raw, dict) else {}
    for k in ("enabled", "use_gateway", "lyrics_state", "hide_when_paused", "show_in_tray"):
        if k in raw:
            cfg[k] = bool(raw[k])
    for k, ok in _CHOICES.items():
        if raw.get(k) in ok:
            cfg[k] = raw[k]
    for k, n in (("name_custom", 32), ("details", TEXT_LIMIT), ("state", TEXT_LIMIT), ("large_text", TEXT_LIMIT), ("small_text", TEXT_LIMIT)):
        if k in raw and isinstance(raw[k], (str, int, float)):
            cfg[k] = clean_text(raw[k], n)
    for k in ("large_custom", "small_custom"):
        if k in raw and isinstance(raw[k], str):
            u = raw[k].strip()
            cfg[k] = u if (not u or (u.startswith("https://") and _url_ok(u))) else cfg[k]
    if isinstance(raw.get("buttons"), list):
        for i, b in enumerate(raw["buttons"][:2]):
            if not isinstance(b, dict):
                continue
            t = cfg["buttons"][i]
            if "enabled" in b:
                t["enabled"] = bool(b["enabled"])
            if isinstance(b.get("label"), str):
                t["label"] = clean_text(b["label"], 32)
            if isinstance(b.get("url"), str):
                t["url"] = b["url"].strip()[:512]
    # backward-compatible flat keys from older builds
    if "button_enabled" in raw:
        cfg["buttons"][0]["enabled"] = bool(raw["button_enabled"])
    if raw.get("button_label"):
        cfg["buttons"][0]["label"] = clean_text(raw["button_label"], 32)
    if "small_badge_enabled" in raw:
        cfg["small_image"] = "app" if raw["small_badge_enabled"] else "none"
    return cfg


def _wants_spotify(cfg: Dict[str, Any]) -> bool:
    return any(b.get("enabled") and "{spotify_url}" in (b.get("url") or "") for b in cfg["buttons"])


def build_activity(cfg: Dict[str, Any], track: Dict[str, Any], is_playing: bool, position: float = 0, duration: float = 0,
                   album: str = "", lyric: str = "", now: Optional[float] = None, local_icons: bool = False) -> Optional[Dict[str, Any]]:
    """Render the Discord activity dict from settings; None when nothing should be shown."""
    if not track or (not is_playing and cfg["hide_when_paused"]):
        return None
    now = time.time() if now is None else now
    title = clean_text(track.get("title") or "Unknown Track")
    artist = clean_text(track.get("artist") or "YouTube Music")
    album = clean_text(album or track.get("album") or "") or title
    ctx = {"title": title, "artist": artist, "album": album, "app": APP_NAME,
           "duration": _fmt_time(duration), "position": _fmt_time(position)}
    name = {"title": title, "artist": artist, "custom": cfg["name_custom"]}.get(cfg["name_mode"]) or APP_NAME
    name = render_template(name, ctx, 32) if cfg["name_mode"] == "custom" else clean_text(name, 128)
    details = render_template(cfg["details"], ctx)
    state = clean_text(lyric) if (cfg["lyrics_state"] and is_playing and clean_text(lyric)) else render_template(cfg["state"], ctx)
    if not is_playing:
        state = "Paused"
    act: Dict[str, Any] = {"type": ACTIVITY_TYPES.get(cfg["activity_type"], 2), "name": name or APP_NAME}
    if len(details) >= 2:      # Discord rejects 1-char strings
        act["details"] = details
    if len(state) >= 2:
        act["state"] = state

    thumb = str(track.get("thumbnail") or "")
    thumb = "https:" + thumb if thumb.startswith("//") else thumb
    large = {"cover": thumb if thumb.startswith("http") else FALLBACK_COVER, "app": APP_ICON_URL}.get(cfg["large_image"], cfg["large_custom"] or APP_ICON_URL)
    assets: Dict[str, str] = {"large_image": large}
    lt = render_template(cfg["large_text"], ctx)
    if len(lt) >= 2:
        assets["large_text"] = lt
    icons = {k: ("/static/icons/" + v.rsplit("/", 1)[1] if local_icons else v) for k, v in STATE_ICONS.items()}
    small = {"app": APP_ICON_URL, "state": icons["play" if is_playing else "pause"], "custom": cfg["small_custom"]}.get(cfg["small_image"], "")
    if small:
        assets["small_image"] = small
        st = render_template(cfg["small_text"], ctx)
        if len(st) >= 2:
            assets["small_text"] = st
    act["assets"] = assets

    if is_playing and cfg["timestamps"] != "none":
        start = int(now - max(0, position))
        act["timestamps"] = {"start": start, "end": int(start + duration)} if cfg["timestamps"] == "bar" and duration > 0 else {"start": start}

    tid = track.get("id") or ""
    urls = {"video_url": f"https://www.youtube.com/watch?v={tid}" if tid else "",
            "music_url": f"https://music.youtube.com/watch?v={tid}" if tid else "",
            "search_url": "https://music.youtube.com/search?q=" + urllib.parse.quote(f"{artist} {title}")}
    if not urls["video_url"]:
        urls["video_url"], urls["music_url"] = urls["search_url"], urls["search_url"]
    btns = []
    spotify = spotify_link.cached(track) or ""
    urls["spotify_url"] = spotify
    for b in cfg["buttons"][:2]:
        label = clean_text(b.get("label"), 32)
        url = re.sub(r"\{(\w+)\}", lambda m: urls.get(m.group(1), m.group(0)), b.get("url") or "")
        if not spotify and "{spotify_url}" in (b.get("url") or ""):      # not on Spotify (or not found yet): YouTube Music, and the button says so
            label, url = "Listen on YouTube Music", urls["music_url"]
            if any(o.get("enabled") and "{music_url}" in (o.get("url") or "") for o in cfg["buttons"]):
                continue
        if b.get("enabled") and len(label) >= 1 and _url_ok(url):
            btns.append({"label": label, "url": url})
    if btns:
        act["buttons"] = btns
    return act



class DiscordIPCClient:
    def __init__(self, client_id: str = DEFAULT_CLIENT_ID, target_user: str = DEFAULT_TARGET_USER):
        self.client_id = client_id
        self.target_user = target_user.lower()
        self.target_user_id: Optional[str] = None
        self.pipe_file: Optional[Any] = None
        self.connected_user: Optional[Dict[str, Any]] = None
        self.connected_pipe_path: Optional[str] = None
        self.cfg: Dict[str, Any] = self._load_cfg()
        self.last_error = ""
        self._via = ""
        self._last_probe = 0.0
        self._hidden = False
        self._last_lyric = ""
        self._last_send = 0.0
        self._ipc_active = False
        self._asset_cache: Dict[str, str] = {}
        self._lock = threading.RLock()
        self._q_lock = threading.Lock()
        self._q_next: Optional[Dict[str, Any]] = None
        self._q_busy = False
        self._last_track_id: Optional[str] = None
        self._last_playing_state: bool = False
        self._last_sync_time: float = 0
        self._last_track_data: Optional[Dict[str, Any]] = None
        self._last_position: float = 0
        self._last_state_at: float = 0
        self._spotify_busy: Optional[str] = None
        self._last_duration: float = 0
        self._album_cache: Dict[str, str] = {}

    @staticmethod
    def _cfg_path() -> str:
        from muhae.paths import DATA_DIR
        return os.path.join(DATA_DIR, "muhae_discord_rpc.json")

    def _load_cfg(self) -> Dict[str, Any]:
        try:
            with open(self._cfg_path(), "r", encoding="utf-8") as f:
                cfg = sanitize_cfg(json.load(f))
            first, second = cfg["buttons"]
            if not second["enabled"] and (second["label"], second["url"]) == _OLD_SECOND:      # never touched: the new default, unless the look has no buttons
                second.update(GET_MUHAE, enabled=first["enabled"])
            return cfg
        except Exception:
            return sanitize_cfg({})

    def _save_cfg(self) -> None:
        path = self._cfg_path()
        try:
            tmp = f"{path}.{os.getpid()}.tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.cfg, f, indent=1)
            os.replace(tmp, path)
        except Exception as e:
            logger.warning("RPC settings not saved: %s", e)

    @property
    def enabled(self) -> bool:
        return bool(self.cfg["enabled"])

    @enabled.setter
    def enabled(self, v: bool) -> None:
        self.cfg["enabled"] = bool(v)
        self._save_cfg()

    @property
    def use_gateway(self) -> bool:
        return bool(self.cfg["use_gateway"])

    def scan_available_accounts(self) -> List[Dict[str, Any]]:
        """Scans all active Discord IPC pipes concurrently with strict timeout to prevent blocking."""
        import concurrent.futures
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.windll.kernel32

        pipes = sorted(glob.glob(r"\\.\pipe\discord-ipc-*"))
        if not pipes:
            return []

        def _probe_pipe(pipe_path: str) -> Optional[Dict[str, Any]]:
            # If this pipe is already connected by our current RPC session, reuse cached user data
            if self.connected_pipe_path == pipe_path and self.connected_user:
                u = self.connected_user
                avatar_hash = u.get("avatar")
                user_id = u.get("id")
                avatar_url = f"https://cdn.discordapp.com/avatars/{user_id}/{avatar_hash}.png?size=128" if avatar_hash and user_id else "https://cdn.discordapp.com/embed/avatars/0.png"
                return {
                    "pipe": pipe_path,
                    "id": user_id,
                    "username": u.get("username", "Unknown"),
                    "discriminator": u.get("discriminator", "0"),
                    "global_name": u.get("global_name") or u.get("username"),
                    "avatar_url": avatar_url,
                    "is_current": True
                }

            # Non-blocking check whether pipe is available or busy
            try:
                if hasattr(kernel32, "WaitNamedPipeW"):
                    # Wait max 150ms to ensure we do not block if pipe is busy
                    if not kernel32.WaitNamedPipeW(pipe_path, 150):
                        logger.debug("Pipe %s is busy or waiting, skipping probe", pipe_path)
                        return None
            except Exception:
                pass

            f = None
            try:
                f = open(pipe_path, "r+b", buffering=0)
                payload = json.dumps({"v": 1, "client_id": self.client_id}).encode("utf-8")
                f.write(struct.pack("<II", 0, len(payload)) + payload)
                resp_hdr = f.read(8)
                if len(resp_hdr) >= 8:
                    op, length = struct.unpack("<II", resp_hdr)
                    data = json.loads(f.read(length).decode("utf-8"))
                    u = data.get("data", {}).get("user", {})
                    if u:
                        avatar_hash = u.get("avatar")
                        user_id = u.get("id")
                        avatar_url = f"https://cdn.discordapp.com/avatars/{user_id}/{avatar_hash}.png?size=128" if avatar_hash and user_id else "https://cdn.discordapp.com/embed/avatars/0.png"
                        is_current = bool(self.connected_user and str(self.connected_user.get("id")) == str(user_id))
                        return {
                            "pipe": pipe_path,
                            "id": user_id,
                            "username": u.get("username", "Unknown"),
                            "discriminator": u.get("discriminator", "0"),
                            "global_name": u.get("global_name") or u.get("username"),
                            "avatar_url": avatar_url,
                            "is_current": is_current
                        }
            except Exception as e:
                logger.debug("Scan error pipe %s: %s", pipe_path, e)
            finally:
                if f:
                    try:
                        f.close()
                    except Exception:
                        pass
            return None

        accounts = []
        executor = concurrent.futures.ThreadPoolExecutor(max_workers=max(1, len(pipes)))
        try:
            future_to_pipe = {executor.submit(_probe_pipe, p): p for p in pipes}
            for fut in future_to_pipe:
                try:
                    res = fut.result(timeout=0.6)
                    if res:
                        accounts.append(res)
                except Exception as e:
                    logger.debug("Pipe probe timed out or failed: %s", e)
        finally:
            # wait=False ensures executor shutdown never blocks HTTP response
            try:
                executor.shutdown(wait=False, cancel_futures=True)
            except TypeError:
                executor.shutdown(wait=False)

        return accounts

    def _get_running_process_names(self) -> List[str]:
        """Fast enumeration of running process names via Win32 Toolhelp32 (10ms) with fallback to tasklist."""
        import ctypes
        from ctypes import wintypes

        try:
            kernel32 = ctypes.windll.kernel32
            TH32CS_SNAPPROCESS = 0x00000002

            class PROCESSENTRY32(ctypes.Structure):
                _fields_ = [
                    ("dwSize", wintypes.DWORD),
                    ("cntUsage", wintypes.DWORD),
                    ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t),
                    ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD),
                    ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", wintypes.LONG),
                    ("dwFlags", wintypes.DWORD),
                    ("szExeFile", ctypes.c_char * 260)
                ]

            h_snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
            if h_snap != -1:
                entry = PROCESSENTRY32()
                entry.dwSize = ctypes.sizeof(PROCESSENTRY32)
                procs = []
                if kernel32.Process32First(h_snap, ctypes.byref(entry)):
                    while True:
                        name = entry.szExeFile.decode("utf-8", errors="ignore").lower()
                        procs.append(name)
                        if not kernel32.Process32Next(h_snap, ctypes.byref(entry)):
                            break
                kernel32.CloseHandle(h_snap)
                return procs
        except Exception:
            pass

        # Fallback to tasklist if ctypes fails
        procs = []
        try:
            out = subprocess.check_output(["tasklist", "/fo", "csv"], stderr=subprocess.DEVNULL).decode("utf-8", errors="ignore")
            for line in out.splitlines():
                parts = [p.strip('"') for p in line.split(",")]
                if parts:
                    procs.append(parts[0].lower())
        except Exception:
            pass
        return procs

    def detect_discord_installations(self) -> Dict[str, Any]:
        """Detects installed Discord client flavors, process status, and update state."""
        local_app = os.environ.get("LOCALAPPDATA", "")
        flavors = {
            "Discord": "Discord (Stable)",
            "DiscordPTB": "Discord PTB",
            "DiscordCanary": "Discord Canary",
            "DiscordDevelopment": "Discord Development",
        }

        running_procs = self._get_running_process_names()
        has_update_proc = any("update" in p for p in running_procs)

        clients = {}
        is_any_updating = False

        for flavor, display_name in flavors.items():
            base_dir = os.path.join(local_app, flavor)
            if not os.path.isdir(base_dir):
                continue

            installing_dirs = glob.glob(os.path.join(base_dir, ".app-*.installing"))
            has_journal = os.path.exists(os.path.join(base_dir, "installer.db-journal"))
            is_running = any(flavor.lower() in p for p in running_procs)

            app_folders = [f for f in os.listdir(base_dir) if f.startswith("app-") and os.path.isdir(os.path.join(base_dir, f))]
            current_version = app_folders[-1].replace("app-", "") if app_folders else "Unknown"

            updating = bool(installing_dirs or has_journal or (has_update_proc and is_running))
            is_stuck = bool(installing_dirs and not has_update_proc)

            if updating:
                is_any_updating = True

            status_text = "Aktif berjalan" if is_running else "Tidak aktif"
            if is_stuck:
                status_text = "Update tertahan (.installing)"
            elif updating:
                status_text = "Sedang proses update..."

            clients[flavor] = {
                "name": display_name,
                "flavor": flavor,
                "installed": True,
                "running": is_running,
                "updating": updating,
                "stuck": is_stuck,
                "version": current_version,
                "status_text": status_text,
                "installing_dirs": [os.path.basename(d) for d in installing_dirs]
            }

        return {
            "clients": clients,
            "is_any_updating": is_any_updating,
            "active_update_process": has_update_proc
        }

    def repair_stuck_update(self, flavor: str) -> Dict[str, Any]:
        """Cleans stuck .app-*.installing folders or locks for a given Discord flavor."""
        local_app = os.environ.get("LOCALAPPDATA", "")
        allowed = ["Discord", "DiscordPTB", "DiscordCanary", "DiscordDevelopment"]
        if flavor not in allowed:
            return {"success": False, "error": "Invalid client flavor"}

        base_dir = os.path.join(local_app, flavor)
        if not os.path.isdir(base_dir):
            return {"success": False, "error": f"Folder {flavor} tidak ditemukan"}

        cleaned = []
        errors = []

        installing_dirs = glob.glob(os.path.join(base_dir, ".app-*.installing"))
        for d in installing_dirs:
            try:
                shutil.rmtree(d, ignore_errors=True)
                cleaned.append(os.path.basename(d))
            except Exception as e:
                errors.append(str(e))

        journal = os.path.join(base_dir, "installer.db-journal")
        if os.path.exists(journal):
            try:
                os.remove(journal)
                cleaned.append("installer.db-journal")
            except Exception as e:
                errors.append(str(e))

        if cleaned:
            return {
                "success": True,
                "cleaned": cleaned,
                "message": f"Berhasil membersihkan file update tertahan: {', '.join(cleaned)}. Silakan buka kembali aplikasi Discord."
            }
        return {"success": True, "cleaned": [], "message": "Tidak ditemukan file update tertahan."}

    def select_account(self, user_id: Optional[str] = None, username: Optional[str] = None) -> bool:
        """Selects a specific Discord account as target and reconnects immediately."""
        with self._lock:
            if user_id:
                self.target_user_id = str(user_id).strip()
            if username:
                self.target_user = str(username).strip().lower()

            # Disconnect current and reconnect
            if self.pipe_file:
                try:
                    self.pipe_file.close()
                except Exception:
                    pass
                self.pipe_file = None
                self.connected_user = None
                self.connected_pipe_path = None

            connected = self._find_and_connect_pipe()
            # If we had track playing, re-sync presence immediately
            if connected and self.enabled and self._last_track_data:
                self._send_locked(self._last_track_data, self._last_playing_state, self._last_position, self._last_duration)
            return connected

    def probe(self) -> None:
        """Open the Discord IPC pipe (at most every 10 s) so Settings can show 'Connected' before the first song."""
        with self._lock:
            if not self.enabled or self.pipe_file or time.time() - self._last_probe < 10:
                return
            self._last_probe = time.time()
            try:
                self._find_and_connect_pipe()
            except Exception as e:
                logger.debug("probe failed: %s", e)

    def update_settings(self, settings: Dict[str, Any]) -> Dict[str, Any]:
        """Apply a partial settings dict (also accepts {"preset": name} / {"reset": true}); persists and re-renders the live presence."""
        with self._lock:
            settings = settings if isinstance(settings, dict) else {}
            keep = {k: self.cfg[k] for k in ("enabled", "use_gateway")}
            if settings.get("reset") or settings.get("preset") in PRESETS:
                over = {} if settings.get("reset") else PRESETS[settings["preset"]]
                self.cfg = sanitize_cfg({**keep, **over})
            else:
                self.cfg = sanitize_cfg(settings, self.cfg)
            if settings.get("target_user_id"):
                self.target_user_id = str(settings["target_user_id"]).strip()
            if settings.get("target_user"):
                self.target_user = str(settings["target_user"]).strip().lower()
            self._save_cfg()
            self._resync_locked()
            return self.get_status()

    def _resync_locked(self) -> None:
        if not self.enabled:
            self._clear_presence_locked()
        elif self._last_track_data:
            self._send_locked(self._last_track_data, self._last_playing_state, self._last_position, self._last_duration)

    def preview(self, settings: Optional[Dict[str, Any]], track: Dict[str, Any], is_playing: bool = True, position: float = 0, duration: float = 0, lyric: str = "") -> Dict[str, Any]:
        """Render what would be sent, without sending (same code path as the real presence)."""
        cfg = sanitize_cfg(settings, self.cfg) if settings else self.cfg
        if track and _wants_spotify(cfg):
            spotify_link.find(track)
        return build_activity(cfg, track or {}, bool(is_playing), position, duration, album=(track or {}).get("album") or "", lyric=lyric, local_icons=True) or {}

    def _find_and_connect_pipe(self) -> bool:
        """Finds open Discord IPC pipe matching target user ID/username, or fallback."""
        if self.pipe_file:
            try:
                self.pipe_file.close()
            except Exception:
                pass
            self.pipe_file = None
            self.connected_user = None
            self.connected_pipe_path = None

        pipes = sorted(glob.glob(r"\\.\pipe\discord-ipc-*"))
        if not pipes:
            return False

        matching_pipe = None
        matching_user = None
        matching_pipe_path = None
        fallback_pipe = None
        fallback_user = None
        fallback_pipe_path = None

        for p in pipes:
            try:
                f = open(p, "r+b", buffering=0)
                # Send Handshake
                payload = json.dumps({"v": 1, "client_id": self.client_id}).encode("utf-8")
                f.write(struct.pack("<II", 0, len(payload)) + payload)

                resp_hdr = f.read(8)
                if len(resp_hdr) < 8:
                    f.close()
                    continue
                op, length = struct.unpack("<II", resp_hdr)
                resp_body = f.read(length)
                data = json.loads(resp_body)
                user = data.get("data", {}).get("user", {})
                user_id = str(user.get("id") or "")
                username = (user.get("username") or "").lower()

                # Prioritize target_user_id match, then target_user name match
                is_match = False
                if self.target_user_id and user_id == self.target_user_id:
                    is_match = True
                elif not self.target_user_id and self.target_user and (self.target_user in username):
                    is_match = True

                if is_match:
                    matching_pipe = f
                    matching_user = user
                    matching_pipe_path = p
                    break
                elif not fallback_pipe:
                    fallback_pipe = f
                    fallback_user = user
                    fallback_pipe_path = p
                else:
                    f.close()
            except Exception as e:
                logger.debug("Failed checking pipe %s: %s", p, e)

        if matching_pipe:
            if fallback_pipe and fallback_pipe != matching_pipe:
                try:
                    fallback_pipe.close()
                except Exception:
                    pass
            self.pipe_file = matching_pipe
            self.connected_user = matching_user
            self.connected_pipe_path = matching_pipe_path
            logger.info("Connected to Discord IPC pipe %s for user: %s (%s)", matching_pipe_path, matching_user.get("username"), matching_user.get("id"))
            return True
        elif fallback_pipe:
            self.pipe_file = fallback_pipe
            self.connected_user = fallback_user
            self.connected_pipe_path = fallback_pipe_path
            logger.info("Connected to fallback Discord IPC pipe %s for user: %s (%s)", fallback_pipe_path, fallback_user.get("username"), fallback_user.get("id"))
            return True

        return False

    def _send(self, op: int, payload: Dict[str, Any], _retry: bool = True) -> Optional[Dict[str, Any]]:
        """Sends an opcode and JSON payload over the connected pipe. Pipe basi (Discord direstart) -> sambung ulang sekali."""
        if not self.pipe_file:
            if not self._find_and_connect_pipe():
                return None

        try:
            body = json.dumps(payload).encode("utf-8")
            header = struct.pack("<II", op, len(body))
            self.pipe_file.write(header + body)

            resp_hdr = self.pipe_file.read(8)
            if len(resp_hdr) < 8:
                raise ConnectionResetError("Short read from Discord IPC pipe")
            res_op, res_len = struct.unpack("<II", resp_hdr)
            resp_body = self.pipe_file.read(res_len)
            return json.loads(resp_body)
        except Exception as e:
            logger.info("Discord IPC pipe putus (%s), menyambung ulang...", e)
            try:
                if self.pipe_file:
                    self.pipe_file.close()
            except Exception:
                pass
            self.pipe_file = None
            self.connected_user = None
            if _retry and self._find_and_connect_pipe():
                return self._send(op, payload, _retry=False)
            return None

    def queue_presence(self, **state: Any) -> None:
        """update_presence() in the background, newest state wins. Discord can take 20 s to answer; a web request that waits
        for it holds one of the browser's 6 connections, and a few song changes then block animated covers, lyrics and audio."""
        with self._q_lock:
            self._q_next = state
            if self._q_busy:
                return
            self._q_busy = True
        threading.Thread(target=self._drain_presence, daemon=True).start()

    def _drain_presence(self) -> None:
        while True:
            with self._q_lock:
                state, self._q_next = self._q_next, None
                if state is None:
                    self._q_busy = False
                    return
            try:
                self.update_presence(**state)
            except Exception as e:
                logger.warning("Discord presence: %s", e)

    def update_presence(
        self,
        track: Dict[str, Any],
        is_playing: bool,
        position: float = 0,
        duration: float = 0,
        lyric: str = "",
        hidden: bool = False,
    ) -> bool:
        """Updates Discord Rich Presence to show track playback."""
        with self._lock:
            lyric = clean_text(lyric)
            same = track is not None and self._last_track_data and track.get("id") == self._last_track_data.get("id") and is_playing == self._last_playing_state
            changed_lyric = lyric != self._last_lyric
            self._last_lyric = lyric
            self._last_track_data = track
            self._last_playing_state = is_playing
            self._last_position = position
            self._last_state_at = time.time()
            self._last_duration = duration
            self._hidden = bool(hidden)
            if not self.enabled:
                return False
            # lyric-only change inside Discord's rate window: wait for the next line/periodic sync
            if same and changed_lyric and self.cfg["lyrics_state"] and time.time() - self._last_send < LYRIC_MIN_INTERVAL:
                return True
            return self._send_locked(track, is_playing, position, duration)

    def _send_locked(self, track, is_playing, position, duration) -> bool:
        act = None if (getattr(self, "_hidden", False) and not self.cfg["show_in_tray"]) else self._build(track, is_playing, position, duration)
        if act is None:
            return self._clear_presence_locked()
        return self._update_presence_locked(act, track, is_playing)

    def _build(self, track, is_playing, position, duration) -> Optional[Dict[str, Any]]:
        if not track:
            return None
        title = (track.get("title") or "").strip()
        artist = (track.get("artist") or "").strip()
        album = (track.get("album") or "").strip()
        tid = track.get("id") or ""
        if not album and tid in self._album_cache:
            album = self._album_cache[tid]
        elif not album and artist and title and "{album}" in (self.cfg["large_text"] + self.cfg["details"] + self.cfg["state"]):
            try:
                from muhae import engine
                res = engine.Client().search(f"{artist} {title}", filter="songs", limit=1)
                alb = res[0].get("album") if res else None
                album = str((alb.get("name") if isinstance(alb, dict) else alb) or "").strip()
                if album:
                    self._album_cache[tid] = album
            except Exception:
                pass
        if _wants_spotify(self.cfg) and spotify_link.cached(track) is None and self._spotify_busy != tid:
            self._spotify_busy = tid
            threading.Thread(target=self._find_spotify, args=(track,), daemon=True).start()
        return build_activity(self.cfg, track, is_playing, position, duration, album=album, lyric=self._last_lyric)

    def _find_spotify(self, track: Dict[str, Any]) -> None:
        url, t = spotify_link.find(track), time.time()
        with self._lock:
            last = self._last_track_data
            if url and last and last.get("id") == track.get("id"):      # still this song: send again with the real link
                if self._last_playing_state:
                    self._last_position += max(0.0, t - self._last_state_at)
                    self._last_state_at = t
                self._resync_locked()

    def _update_presence_locked(self, activity: Dict[str, Any], track: Dict[str, Any], is_playing: bool) -> bool:
        now = time.time()
        ipc_act = dict(activity)
        if activity.get("buttons"):
            ipc_act["metadata"] = {"button_urls": [b["url"] for b in activity["buttons"]]}
        frame = {
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": os.getpid(),
                "activity": ipc_act,
            },
            "nonce": str(uuid.uuid4()),
        }

        if self.use_gateway and self._gateway_set(activity):
            if self._ipc_active and self.pipe_file:  # hindari dobel: matikan versi IPC
                self._send(1, {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": None}, "nonce": str(uuid.uuid4())})
                self._ipc_active = False
            self._last_track_id = track.get("id")
            self._last_playing_state = is_playing
            self._last_sync_time = self._last_send = now
            self.last_error, self._via = "", "gateway"
            return True
        resp = self._send(1, frame)
        if resp and (resp.get("evt") != "ERROR"):
            self._ipc_active = True
            self._last_track_id = track.get("id")
            self._last_playing_state = is_playing
            self._last_sync_time = self._last_send = now
            self.last_error, self._via = "", "ipc"
            return True
        self.last_error = ((resp or {}).get("data") or {}).get("message") or "Discord is not reachable (is the Discord desktop app running?)"
        return False

    def _gateway_bot(self):
        try:
            from web_dashboard import dashboard_state
            bot = dashboard_state._bot
            if bot and getattr(bot, "loop", None) and bot.loop.is_running() and bot.is_ready():
                return bot
        except Exception:
            pass
        return None

    def _resolve_asset(self, bot, url: str) -> str:
        """URL gambar -> 'mp:external/...' lewat endpoint external-assets milik aplikasi."""
        if url in self._asset_cache:
            return self._asset_cache[url]
        try:
            import requests
            r = requests.post(
                f"https://discord.com/api/v9/applications/{self.client_id}/external-assets",
                json={"urls": [url]},
                headers={"Authorization": bot.http.token, "User-Agent": "Mozilla/5.0"},
                timeout=6,
            )
            if r.status_code == 200 and r.json():
                path = r.json()[0].get("external_asset_path")
                if path:
                    self._asset_cache[url] = "mp:" + path
                    return self._asset_cache[url]
        except Exception as e:
            logger.debug("external-assets gagal: %s", e)
        return ""

    def _gateway_set(self, activity: Optional[Dict[str, Any]]) -> bool:
        bot = self._gateway_bot()
        if not bot:
            return False
        try:
            import asyncio
            import discord
            if activity is None:
                coro = bot.change_presence(activities=[])
            else:
                assets = dict(activity.get("assets") or {})
                for key in ("large_image", "small_image"):
                    if assets.get(key, "").startswith("http"):
                        resolved = self._resolve_asset(bot, assets[key])
                        if resolved:
                            assets[key] = resolved
                        else:
                            assets.pop(key, None)
                ts = activity.get("timestamps") or {}
                act = discord.Activity(
                    type=getattr(discord.ActivityType, self.cfg["activity_type"], discord.ActivityType.listening),
                    name=activity.get("name") or "MuHae",
                    details=activity.get("details"),
                    state=activity.get("state"),
                    application_id=int(self.client_id),
                    timestamps={k: int(v) * 1000 for k, v in ts.items()},
                    assets=assets,
                )
                coro = bot.change_presence(activities=[act])
            asyncio.run_coroutine_threadsafe(coro, bot.loop).result(timeout=8)
            return True
        except Exception as e:
            logger.warning("Presence gateway gagal (%s), memakai IPC.", e)
            return False

    def _clear_presence_locked(self) -> bool:
        gw = self._gateway_set(None) if self.use_gateway else False
        if gw and not self._ipc_active:
            self._last_track_id = None
            self._last_playing_state = False
            return True
        if not self.pipe_file:
            return False
        frame = {
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": os.getpid(),
                "activity": None,
            },
            "nonce": str(uuid.uuid4()),
        }
        resp = self._send(1, frame)
        self._last_track_id = None
        self._last_playing_state = False
        return resp is not None

    def clear_presence(self) -> bool:
        with self._lock:
            return self._clear_presence_locked()

    def set_enabled(self, enabled: bool) -> bool:
        with self._lock:
            self.enabled = enabled
            self._resync_locked()
            return self.enabled

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            user_data = None
            if self.connected_user:
                avatar_hash = self.connected_user.get("avatar")
                uid = self.connected_user.get("id")
                user_data = {
                    "id": uid,
                    "username": self.connected_user.get("username"),
                    "discriminator": self.connected_user.get("discriminator", "0"),
                    "global_name": self.connected_user.get("global_name") or self.connected_user.get("username"),
                    "avatar_url": f"https://cdn.discordapp.com/avatars/{uid}/{avatar_hash}.png?size=128" if avatar_hash and uid else "https://cdn.discordapp.com/embed/avatars/0.png"
                }

            return {
                "enabled": self.enabled,
                "use_gateway": self.use_gateway,
                "connected": self.pipe_file is not None or (self.use_gateway and self._gateway_bot() is not None),
                "user": self.connected_user.get("username") if self.connected_user else None,
                "user_id": self.connected_user.get("id") if self.connected_user else None,
                "user_info": user_data,
                "pipe": self.connected_pipe_path,
                "target_user": self.target_user,
                "target_user_id": self.target_user_id,
                "button_enabled": self.cfg["buttons"][0]["enabled"],
                "button_label": self.cfg["buttons"][0]["label"],
                "small_badge_enabled": self.cfg["small_image"] != "none",
                "last_error": self.last_error,
                "via": self._via,
                "reconnecting": bool(self.enabled and self.last_error and not self.pipe_file),
                "lyric_min_interval": LYRIC_MIN_INTERVAL,
                "last_track_id": self._last_track_id,
                "is_playing": self._last_playing_state,
            }


# Singleton instance
muhae_rpc = DiscordIPCClient()
