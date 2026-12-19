"""
MuHae Discord Rich Presence (Desktop IPC)
Connects directly to Discord Desktop client on Windows named pipe,
specifically targeting the user profile (e.g. fxra_heyj).
Displays Listening to {artist} / {title} with album art & live countdown.
"""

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


class DiscordIPCClient:
    def __init__(self, client_id: str = DEFAULT_CLIENT_ID, target_user: str = DEFAULT_TARGET_USER):
        self.client_id = client_id
        self.target_user = target_user.lower()
        self.target_user_id: Optional[str] = None
        self.pipe_file: Optional[Any] = None
        self.connected_user: Optional[Dict[str, Any]] = None
        self.connected_pipe_path: Optional[str] = None
        self.enabled = True
        self.button_enabled = True
        self.button_label = "Listen To This Song"
        self.small_badge_enabled = True
        self.use_gateway = True        # kirim lewat gateway akun (tetap tampil walau 'Display current activity' dimatikan)
        self._ipc_active = False
        self._asset_cache: Dict[str, str] = {}
        self._lock = threading.Lock()
        self._last_track_id: Optional[str] = None
        self._last_playing_state: bool = False
        self._last_sync_time: float = 0
        self._last_track_data: Optional[Dict[str, Any]] = None
        self._last_position: float = 0
        self._last_duration: float = 0
        self._album_cache: Dict[str, str] = {}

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
            if connected and self._last_track_data and self._last_playing_state:
                self._update_presence_locked(self._last_track_data, self._last_playing_state, self._last_position, self._last_duration)
            return connected

    def update_settings(self, settings: Dict[str, Any]) -> Dict[str, Any]:
        """Updates RPC settings (enabled, button_enabled, button_label, small_badge_enabled, target_user_id)."""
        with self._lock:
            if "enabled" in settings:
                self.enabled = bool(settings["enabled"])
            if "button_enabled" in settings:
                self.button_enabled = bool(settings["button_enabled"])
            if "button_label" in settings and settings["button_label"]:
                self.button_label = str(settings["button_label"]).strip()[:32]
            if "small_badge_enabled" in settings:
                self.small_badge_enabled = bool(settings["small_badge_enabled"])
            if "use_gateway" in settings:
                self.use_gateway = bool(settings["use_gateway"])
            if "target_user_id" in settings and settings["target_user_id"]:
                self.target_user_id = str(settings["target_user_id"]).strip()
            if "target_user" in settings and settings["target_user"]:
                self.target_user = str(settings["target_user"]).strip().lower()

            if not self.enabled:
                self._clear_presence_locked()
            elif self._last_track_data and self._last_playing_state:
                self._update_presence_locked(self._last_track_data, self._last_playing_state, self._last_position, self._last_duration)

            return self.get_status()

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

    def update_presence(
        self,
        track: Dict[str, Any],
        is_playing: bool,
        position: float = 0,
        duration: float = 0,
    ) -> bool:
        """Updates Discord Rich Presence to show track playback."""
        with self._lock:
            self._last_track_data = track
            self._last_playing_state = is_playing
            self._last_position = position
            self._last_duration = duration

            if not self.enabled:
                return False

            if not track or not is_playing:
                return self._clear_presence_locked()

            return self._update_presence_locked(track, is_playing, position, duration)

    def _update_presence_locked(
        self,
        track: Dict[str, Any],
        is_playing: bool,
        position: float = 0,
        duration: float = 0,
    ) -> bool:
        title = (track.get("title") or "Unknown Track").strip()
        artist = (track.get("artist") or "YouTube Music").strip()
        raw_thumb = track.get("thumbnail") or ""

        # Ensure valid full HTTPS URL for Discord external proxy
        if raw_thumb.startswith("//"):
            thumb_url = f"https:{raw_thumb}"
        elif raw_thumb.startswith("http"):
            thumb_url = raw_thumb
        else:
            thumb_url = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80"

        now = time.time()
        timestamps: Dict[str, int] = {}
        if is_playing and duration > 0:
            # Remaining time countdown
            start_ts = int(now - max(0, position))
            end_ts = int(start_ts + duration)
            timestamps = {"start": start_ts, "end": end_ts}
        elif is_playing:
            timestamps = {"start": int(now)}

        # Resolve album name for details line
        album = (track.get("album") or "").strip()
        track_id = track.get("id") or ""
        if not album and track_id in self._album_cache:
            album = self._album_cache[track_id]
        elif not album and artist and title:
            try:
                from ytmusicapi import YTMusic
                ytm = YTMusic()
                res = ytm.search(f"{artist} {title}", filter="songs", limit=1)
                if res:
                    alb = res[0].get("album")
                    album_val = alb.get("name") if isinstance(alb, dict) else (alb or "")
                    if album_val:
                        album = str(album_val).strip()
                        self._album_cache[track_id] = album
            except Exception:
                pass

        if not album:
            album = title

        ICON_WAWAN_URL = "https://i.imgur.com/YIYlHqN.png"

        import urllib.parse

        track_id = track.get("id") or ""
        song_url = f"https://music.youtube.com/watch?v={track_id}" if track_id else f"https://music.youtube.com/search?q={urllib.parse.quote(f'{artist} {title}')}"

        buttons = []
        button_urls = []
        if self.button_enabled:
            label = (self.button_label or "Listen To This Song")[:32]
            buttons.append({"label": label, "url": song_url})
            button_urls.append(song_url)

        assets: Dict[str, Any] = {
            "large_image": thumb_url,
            "large_text": album[:128],  # Hover cover: nama album
        }
        if self.small_badge_enabled:
            assets["small_image"] = ICON_WAWAN_URL
            assets["small_text"] = "JoeeJu Music Player"

        activity: Dict[str, Any] = {
            "type": 2,  # 2 = Listening to
            "name": artist[:128],  # Sets "Listening to {artist}"
            "details": title[:128],  # Baris details: judul lagu
            "state": artist[:128],  # Baris state: {artist}
            "assets": assets,
        }
        if buttons:
            activity["buttons"] = buttons
            activity["metadata"] = {"button_urls": button_urls}

        if timestamps:
            activity["timestamps"] = timestamps

        frame = {
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": os.getpid(),
                "activity": activity,
            },
            "nonce": str(uuid.uuid4()),
        }

        if self.use_gateway and self._gateway_set(activity):
            if self._ipc_active and self.pipe_file:  # hindari dobel: matikan versi IPC
                self._send(1, {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": None}, "nonce": str(uuid.uuid4())})
                self._ipc_active = False
            self._last_track_id = track.get("id")
            self._last_playing_state = is_playing
            self._last_sync_time = now
            return True
        resp = self._send(1, frame)
        if resp:
            self._ipc_active = True
            self._last_track_id = track.get("id")
            self._last_playing_state = is_playing
            self._last_sync_time = now
            return True
        return False

    # ------------------------------------------------------------------
    # Presence lewat gateway akun (seperti Spotify): tidak disaring setelan "Display current activity"
    # ------------------------------------------------------------------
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
                    type=discord.ActivityType.listening,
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
            if not enabled:
                self._clear_presence_locked()
            elif self._last_track_data and self._last_playing_state:
                self._update_presence_locked(self._last_track_data, self._last_playing_state, self._last_position, self._last_duration)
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
                "button_enabled": self.button_enabled,
                "button_label": self.button_label,
                "small_badge_enabled": self.small_badge_enabled,
                "last_track_id": self._last_track_id,
                "is_playing": self._last_playing_state,
            }


# Singleton instance
muhae_rpc = DiscordIPCClient()
