from __future__ import annotations

import ctypes
import ctypes.wintypes
import os
import subprocess
import sys
import threading
import time
import urllib.request

if sys.argv[1:2] == ["--karaoke-worker"]:   # the exe starts itself for the vocal separation: no window, tray or single-instance check
    from muhae.karaoke import worker
    worker(*sys.argv[2:4])
    os._exit(0)

from muhae import paths as muhae_paths
from muhae import recovery as muhae_recovery
from muhae import watchdog as muhae_watchdog

FROZEN = muhae_paths.FROZEN
if FROZEN:   # exe tanpa konsol: stdout/stderr kosong; arahkan ke log agar print/yt-dlp tidak crash
    _lf = open(os.path.join(muhae_paths.LOG_DIR, "muhae.log"), "a", encoding="utf-8", buffering=1)
    sys.stdout = sys.stdout or _lf
    sys.stderr = sys.stderr or _lf

import faulthandler
import json
import traceback

import webview

try:   # crash log: native crashes (faulthandler) and uncaught exceptions on any thread
    _crash = open(os.path.join(muhae_paths.LOG_DIR, "crash.log"), "a", encoding="utf-8", buffering=1)
    faulthandler.enable(_crash)
    def _hook(t, v, tb):
        _crash.write(time.strftime("[%Y-%m-%d %H:%M:%S] ") + "".join(traceback.format_exception(t, v, tb)) + "\n")
    sys.excepthook = _hook
    threading.excepthook = lambda a: _hook(a.exc_type, a.exc_value, a.exc_traceback)
except Exception:
    pass

BASE = muhae_paths.RES_DIR
PORT = int(os.environ.get("MUHAE_PORT", "5001"))
URL = f"http://127.0.0.1:{PORT}/"
BACKEND = os.environ.get("MUHAE_BACKEND_SCRIPT") or os.path.join(BASE, "server.py")
LOG = os.path.join(muhae_paths.LOG_DIR, "muhae_backend.log" if not FROZEN else "muhae.log")
DATA = os.path.join(muhae_paths.DATA_DIR, "webview_data")      # profil WebView2 permanen: tema, sesi musik, dan setelan localStorage tersimpan
MIN_W, MIN_H = 560, 640

_backend: subprocess.Popen | None = None
_window: webview.Window | None = None
_tray = None
_quitting = False
_state: dict = {}            # last MuHae.state() snapshot, refreshed by _watch_state
_state_at = 0.0
_server_error = False        # True while the error page is shown (pauses the watchdog)
START_MIN = "--minimized" in sys.argv
FORCE_SAFE = "--safe" in sys.argv or os.environ.get("MUHAE_SAFE") == "1"
os.environ["MUHAE_SHELL"] = "1"      # the backend (own process or in-process) knows a shell does the crash-loop bookkeeping

# ---- desktop preferences (read by Python at startup, so they live in DATA_DIR and not in localStorage) ----
PREFS_FILE = os.path.join(muhae_paths.DATA_DIR, "desktop.json")
PREF_DEFAULTS = {"start_min": False, "close_tray": True, "notify": False, "on_top": False}
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"


def _load_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _save_json(path: str, data: dict) -> None:
    try:
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, path)
    except Exception as e:
        print("Could not save", path, e)


def _prefs() -> dict:
    d = _load_json(PREFS_FILE)
    return {k: bool(d.get(k, v)) for k, v in PREF_DEFAULTS.items()}


def _startup_cmd() -> str:
    return f'"{sys.executable}" --minimized'


def _startup_enabled() -> bool:
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            winreg.QueryValueEx(k, "MuHae")
            return True
    except OSError:
        return False


def _set_startup(on: bool) -> None:
    import winreg
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
        if on:
            winreg.SetValueEx(k, "MuHae", 0, winreg.REG_SZ, _startup_cmd())
        else:
            try:
                winreg.DeleteValue(k, "MuHae")
            except OSError:
                pass


def _sync_startup_path() -> None:
    """After an update the install folder can change: keep the Run entry pointing at the current exe."""
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as k:
            if winreg.QueryValueEx(k, "MuHae")[0] != _startup_cmd():
                _set_startup(True)
    except OSError:
        pass

SPLASH = """<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;height:100%%;background:#0b0b0d;color:#f2f2f4;font:15px -apple-system,'Segoe UI',Inter,sans-serif;display:grid;place-items:center}
.b{text-align:center}.s{width:34px;height:34px;margin:0 auto 18px;border:3px solid #2c2c31;border-top-color:#0a84ff;border-radius:50%%;animation:r .8s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}small{color:#8e8e93}pre{text-align:left;max-width:80vw;white-space:pre-wrap;color:#ff453a;font-size:12px}
</style><div class="b"><div class="s" style="%(spin)s"></div><div>%(msg)s</div><small>%(sub)s</small>%(extra)s</div>"""


def _splash(msg: str, sub: str = "", extra: str = "", spin: bool = True) -> str:
    return SPLASH % {"msg": msg, "sub": sub, "extra": extra, "spin": "" if spin else "display:none"}


def _listening() -> bool:
    """Is something on our port? Windows retries a refused connection for 2 s, so a closed port is given 0.15 s (a local server accepts in under 1 ms)."""
    import socket
    with socket.socket() as s:
        s.settimeout(0.15)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def _up() -> bool:
    if not _listening():
        return False
    try:
        with urllib.request.urlopen(URL + "api/health", timeout=1.5):
            return True
    except Exception:
        return False


def _same_folder() -> bool:
    try:
        with urllib.request.urlopen(URL + "api/health", timeout=3) as r:
            return os.path.normcase(json.load(r).get("dir", "")) == os.path.normcase(BASE)
    except Exception:
        return False


def _python_exe() -> str:
    exe = sys.executable
    return exe[:-len("pythonw.exe")] + "python.exe" if exe.lower().endswith("pythonw.exe") else exe


def _free_port() -> int:
    import socket
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def _start_backend() -> None:
    global _backend, PORT, URL
    if FROZEN:   # server Flask di thread dalam proses ini (tanpa subprocess python); port bebas bila 5001 dipakai
        from werkzeug.serving import make_server
        if _listening():
            PORT = _free_port()
            URL = f"http://127.0.0.1:{PORT}/"
        import server
        srv = make_server("127.0.0.1", PORT, server.create_app(), threaded=True)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return
    if _listening():
        if _same_folder():
            return                   # sudah berjalan (mis. dari terminal): pakai itu dan jangan dimatikan saat keluar
        PORT = _free_port()          # another program, or a MuHae running from another folder
        URL = f"http://127.0.0.1:{PORT}/"
    log = open(LOG, "ab")
    _backend = subprocess.Popen(
        [_python_exe(), BACKEND], cwd=BASE, stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "MUHAE_PORT": str(PORT)},
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0),
    )


def _stop_backend() -> None:
    if _backend is None or _backend.poll() is not None:
        return
    try:
        subprocess.run(["taskkill", "/PID", str(_backend.pid), "/T", "/F"], capture_output=True, timeout=3,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired):
        _backend.kill()


def _open_recovery() -> None:
    _show()
    _window.load_url(URL + "recovery")
    _wd.note_load(True)


def _hwnd() -> int:
    return int(_window.native.Handle.ToInt32()) if _window and _window.native else 0


class Api:
    def notify_update(self, version):
        _notify(f"MuHae {str(version)[:40]} is available", "Open MuHae to update")

    """Dipanggil dari JS: pywebview.api.<nama>()."""

    def minimize(self):
        _window.minimize()

    def toggle_maximize(self):
        user32 = ctypes.windll.user32
        if user32.IsZoomed(_hwnd()):
            _window.restore()
        else:
            _window.maximize()
        return self.is_maximized()

    def is_maximized(self):
        return bool(ctypes.windll.user32.IsZoomed(_hwnd()))

    def close(self):
        if _prefs()["close_tray"] and _tray:
            self.close_to_tray()     # music keeps playing
        else:
            _exit()

    def close_to_tray(self):
        _save_geometry()
        _window.hide()               # first: the page may need a moment to answer
        _flush_state()

    def desktop_get(self):
        return {"prefs": _prefs(), "startup": _startup_enabled() if FROZEN else False, "frozen": FROZEN, "tray": bool(_tray)}

    def desktop_set(self, key, value):
        value = bool(value)
        if key == "startup":
            if not FROZEN:
                return False
            _set_startup(value)
        elif key in PREF_DEFAULTS:
            d = _load_json(PREFS_FILE)
            d[key] = value
            _save_json(PREFS_FILE, d)
            if key == "on_top":
                _apply_on_top()
        return True

    def watch_fullscreen(self, on):
        global _fs_watch, _fs_full
        _fs_watch, _fs_full = bool(on), False

    def toggle_mini(self):
        _toggle_mini()

    def retry(self):
        threading.Thread(target=_boot, daemon=True).start()

    def restart(self, safe=False):
        threading.Thread(target=_restart, args=(bool(safe),), daemon=True).start()

    def open_recovery(self):
        _open_recovery()

    def quit(self):
        _exit()

    def show_menu(self):
        _toggle_popup()

    def google_login(self):
        """Jendela masuk Google di dalam aplikasi (seperti BitChord): cookie YouTube Music ditangkap otomatis lalu disimpan."""
        from urllib.parse import urlparse
        import requests
        login = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F"
        win = webview.create_window("Masuk ke YouTube Music", login, width=520, height=720, resizable=True, background_color="#ffffff")
        closed = threading.Event()
        win.events.closed += closed.set
        result = {"success": False, "error": "Jendela masuk ditutup sebelum selesai."}
        deadline = time.time() + 600
        while time.time() < deadline and not closed.is_set():
            time.sleep(1.2)
            try:
                if urlparse(win.get_current_url() or "").hostname != "music.youtube.com":
                    continue
                pairs = {}
                for c in win.get_cookies() or []:
                    for name, morsel in c.items():
                        pairs[name] = morsel.value
                if not any(k in pairs for k in ("__Secure-3PAPISID", "SAPISID")):
                    continue                      # halaman music.youtube.com terbuka tapi belum login
                header = "; ".join(f"{k}={v}" for k, v in pairs.items())
                result = requests.post(URL + "api/muhae/google/connect", json={"headers_raw": "cookie: " + header + "\nx-goog-authuser: 0"}, timeout=60).json()
                break
            except Exception as e:
                result = {"success": False, "error": str(e)[:160]}
        try:
            win.destroy()
        except Exception:
            pass
        return {"success": bool(result.get("success")), "error": result.get("error") or result.get("message") or ""}

    def google_refresh_cookies(self):
        """Silent: load music.youtube.com in a hidden window sharing the persistent WebView2 jar (the source of truth; the page itself
        rotates the PSIDTS cookies), then hand the fresh cookies to the backend, which only keeps them if they validate."""
        from urllib.parse import urlparse
        import requests
        if getattr(self, "_g_refreshing", False):
            return {"success": False, "error": "busy"}
        self._g_refreshing = True
        win = None
        try:
            win = webview.create_window("MuHae", "https://music.youtube.com/", width=400, height=300, hidden=True)
            deadline, pairs = time.time() + 40, {}
            time.sleep(8)                                    # let the page load and rotate cookies
            while time.time() < deadline:
                if urlparse(win.get_current_url() or "").hostname == "music.youtube.com":
                    pairs = {n: m.value for c in (win.get_cookies() or []) for n, m in c.items()}
                    if any(k in pairs for k in ("__Secure-3PAPISID", "SAPISID")):
                        break
                time.sleep(2)
            if not any(k in pairs for k in ("__Secure-3PAPISID", "SAPISID")):
                return {"success": False, "error": "no session cookies in the WebView2 jar"}
            header = "; ".join(f"{k}={v}" for k, v in pairs.items())
            r = requests.post(URL + "api/muhae/google/connect", json={"headers_raw": "cookie: " + header + "\nx-goog-authuser: 0"}, timeout=60).json()
            return {"success": bool(r.get("success")), "error": r.get("error") or ""}
        except Exception as e:
            return {"success": False, "error": str(e)[:160]}
        finally:
            self._g_refreshing = False
            try:
                win and win.destroy()
            except Exception:
                pass

    # --- Spotify import: the window exists only while it is needed (muhae/spotify_window.py) ---
    def spotify_connect(self):
        return self._spotify(lambda sw, post: sw.connect(post))

    def spotify_read(self, uris):
        return self._spotify(lambda sw, post: sw.read([str(u) for u in uris], post))

    def spotify_forget(self):
        return self._spotify(lambda sw, post: sw.forget(_window) or {"success": True})

    _spotify_busy = threading.Lock()

    def _spotify(self, job):
        import requests
        from muhae import spotify_window
        if not self._spotify_busy.acquire(blocking=False):
            return {"success": False, "error": "The Spotify window is still busy. Try again in a moment."}
        try:
            return job(spotify_window, lambda what, d: requests.post(f"{URL}api/muhae/spotify/{what}", json=d, timeout=60).json())
        except Exception as e:
            print("spotify:", type(e).__name__)
            return {"success": False, "error": "That did not work. Try again."}
        finally:
            self._spotify_busy.release()

    # --- ubah ukuran dengan handle JS (jendela tanpa bingkai tidak punya tepi sistem) ---
    def get_rect(self):
        r = ctypes.wintypes.RECT()
        ctypes.windll.user32.GetWindowRect(_hwnd(), ctypes.byref(r))
        return [r.left, r.top, r.right - r.left, r.bottom - r.top]

    def set_rect(self, x, y, w, h):
        scale = _scale()
        w, h = max(int(w), int(MIN_W * scale)), max(int(h), int(MIN_H * scale))
        ctypes.windll.user32.SetWindowPos(_hwnd(), 0, int(x), int(y), w, h, 0x0004 | 0x0010)   # NOZORDER | NOACTIVATE


class _MARGINS(ctypes.Structure):
    _fields_ = [("l", ctypes.c_int), ("r", ctypes.c_int), ("t", ctypes.c_int), ("b", ctypes.c_int)]


def _style(hwnd: int, shadow: bool = True) -> None:
    """Sudut membulat (Windows 11), bayangan, dan tema gelap lewat DWM untuk jendela tanpa bingkai."""
    try:
        dwm = ctypes.windll.dwmapi
        for attr, val in ((33, 2), (20, 1)):            # DWMWA_WINDOW_CORNER_PREFERENCE = ROUND, USE_IMMERSIVE_DARK_MODE
            v = ctypes.c_int(val)
            dwm.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(v), 4)
        if shadow:
            dwm.DwmExtendFrameIntoClientArea(hwnd, ctypes.byref(_MARGINS(1, 1, 1, 1)))   # bayangan sistem
    except Exception:
        pass


class _THUMBBUTTON(ctypes.Structure):
    _fields_ = [("mask", ctypes.c_uint), ("id", ctypes.c_uint), ("bitmap", ctypes.c_uint), ("icon", ctypes.c_void_p),
                ("tip", ctypes.c_wchar * 260), ("flags", ctypes.c_uint)]


_THUMB_KEYS = ("prev", "play_pause", "next")
_thumb: dict = {"icons": {}, "list": None, "shown": None}


def _thumb_icon(kind: str, light: bool) -> int:
    """HICON of a transport glyph: dark on a light taskbar, white on a dark one."""
    if (kind, light) not in _thumb["icons"]:
        import io
        from PIL import Image, ImageDraw
        im = Image.new("RGBA", (128, 128))
        d, c = ImageDraw.Draw(im), (28, 28, 30, 255) if light else (255, 255, 255, 255)
        if kind == "pause":
            d.rounded_rectangle((32, 24, 54, 104), 7, fill=c)
            d.rounded_rectangle((74, 24, 96, 104), 7, fill=c)
        elif kind == "play":
            d.polygon(((38, 20), (106, 64), (38, 108)), fill=c)
        else:
            d.polygon(((20, 26), (80, 64), (20, 102)), fill=c)
            d.rounded_rectangle((86, 26, 102, 102), 6, fill=c)
            if kind == "prev":
                im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        b = io.BytesIO()
        im.resize((32, 32), Image.Resampling.LANCZOS).save(b, "PNG")
        make = ctypes.windll.user32.CreateIconFromResourceEx
        make.restype = ctypes.c_void_p
        _thumb["icons"][kind, light] = make(b.getvalue(), len(b.getvalue()), 1, 0x30000, 32, 32, 0)
    return _thumb["icons"][kind, light]


def _light_taskbar() -> bool:
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as k:
            return bool(winreg.QueryValueEx(k, "SystemUsesLightTheme")[0])
    except OSError:
        return False


def _thumb_buttons(add: bool = False) -> None:
    """Previous / play / next under the taskbar thumbnail. UI thread only. `add` after Windows (re)created the taskbar button."""
    playing, ready = bool(_state and _state.get("playing")), bool(_state and _state.get("title"))
    want = (playing, ready, _light_taskbar())
    if not add and want == _thumb["shown"]:
        return
    ole = ctypes.windll.ole32
    if not _thumb["list"]:
        def guid(text):
            g = (ctypes.c_byte * 16)()
            ole.CLSIDFromString(text, g)
            return g
        ptr = ctypes.c_void_p()
        if ole.CoCreateInstance(guid("{56FDF344-FD6D-11D0-958A-006097C9A090}"), None, 1, guid("{EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF}"), ctypes.byref(ptr)) or not ptr:
            return
        _thumb["list"] = ptr
        ctypes.WINFUNCTYPE(ctypes.c_long)(3, "HrInit")(ptr)
    buttons = (_THUMBBUTTON * 3)()
    for i, (b, kind, tip) in enumerate(zip(buttons, ("prev", "pause" if playing else "play", "next"), ("Previous", "Pause" if playing else "Play", "Next"))):
        b.mask, b.id, b.icon, b.tip, b.flags = 0x2 | 0x4 | 0x8, i, _thumb_icon(kind, want[2]), tip, 0 if ready else 1      # icon | tooltip | flags; 1 = disabled
    put = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p)
    hr = put(15, "ThumbBarAddButtons")(_thumb["list"], _hwnd(), 3, buttons) if add else 0
    if not add or hr:
        hr = put(16, "ThumbBarUpdateButtons")(_thumb["list"], _hwnd(), 3, buttons)
    _thumb["shown"] = None if hr else want


def _thumb_sync() -> None:
    from System import Action
    if _SUBCLASS:
        _window.native.BeginInvoke(Action(_thumb_buttons))


def _thumb_click(key: str) -> None:
    global _state, _state_at
    PopupApi()._run(key)
    time.sleep(0.2)
    _state, _state_at = _read_state(), time.time()
    _thumb_sync()


_SUBCLASS = None        # keeps the ctypes callback alive


def _native_frame() -> None:
    """Windows only animates minimize / maximize / restore for windows with a caption, so give the window one and hide it (no non-client area)."""
    global _SUBCLASS
    from System import Action
    user32, com = ctypes.windll.user32, ctypes.windll.comctl32
    ptr = ctypes.c_ssize_t
    proc_t = ctypes.WINFUNCTYPE(ptr, ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ptr, ctypes.c_size_t, ctypes.c_size_t)
    com.DefSubclassProc.argtypes, com.DefSubclassProc.restype = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ptr], ptr
    com.SetWindowSubclass.argtypes = [ctypes.c_void_p, proc_t, ctypes.c_size_t, ctypes.c_size_t]
    user32.MonitorFromRect.restype = ctypes.c_void_p
    created = user32.RegisterWindowMessageW("TaskbarButtonCreated")      # also sent again after a hide / show and when Explorer restarts

    def proc(hwnd, msg, wp, lp, _id, _data):
        try:
            if msg == 0x83 and wp:                       # WM_NCCALCSIZE
                if user32.IsZoomed(ctypes.c_void_p(hwnd)):      # a maximized captioned window hangs over the screen edges
                    rc, mi = ctypes.wintypes.RECT.from_address(lp), _MONINFO()
                    mi.cb = ctypes.sizeof(mi)
                    if user32.GetMonitorInfoW(ctypes.c_void_p(user32.MonitorFromRect(ctypes.byref(rc), 2)), ctypes.byref(mi)):
                        rc.left, rc.top, rc.right, rc.bottom = mi.work.left, mi.work.top, mi.work.right, mi.work.bottom
                return 0
            if msg == 0x13:                              # WM_QUERYOPEN: page visible before the restore animation, not after it
                _wv_visible(_window, True)
            if msg == created:
                _thumb_buttons(add=True)
            elif msg == 0x111 and (wp >> 16) & 0xFFFF == 0x1800 and wp & 0xFFFF < 3:      # WM_COMMAND, THBN_CLICKED
                threading.Thread(target=_thumb_click, args=(_THUMB_KEYS[wp & 0xFFFF],), daemon=True).start()      # not here: the page answers on this thread
                return 0
        except Exception as e:
            print("window frame:", e)
        return com.DefSubclassProc(hwnd, msg, wp, lp)

    def apply():
        global _SUBCLASS
        hwnd = _hwnd()
        cb = proc_t(proc)
        if com.SetWindowSubclass(hwnd, cb, 1, 0):
            _SUBCLASS = cb
            user32.SetWindowLongW(hwnd, -16, user32.GetWindowLongW(hwnd, -16) | 0x00CF0000)    # WS_OVERLAPPEDWINDOW
            user32.SetWindowPos(hwnd, 0, 0, 0, 0, 0, 0x0037)      # NOSIZE | NOMOVE | NOZORDER | NOACTIVATE | FRAMECHANGED
            try:
                _thumb_buttons(add=True)
            except Exception as e:
                print("Taskbar buttons not added:", e)
    _window.native.Invoke(Action(apply))


class _BLURBEHIND(ctypes.Structure):
    _fields_ = [("flags", ctypes.c_ulong), ("enable", ctypes.c_int), ("rgn", ctypes.c_void_p), ("maximized", ctypes.c_int)]


def _see_through(win) -> None:
    """Per-pixel transparent window (black = clear), so the page draws its own corners and shadow; Windows only offers an 8 px corner."""
    from System import Action
    from System.Drawing import Color
    form, gdi, dwm, user32 = win.native, ctypes.windll.gdi32, ctypes.windll.dwmapi, ctypes.windll.user32
    hwnd = form.Handle.ToInt32()

    def paint_black():      # the form must paint under the page too (no WS_CLIPCHILDREN), or old screen contents show through as a box
        user32.SetWindowLongW(hwnd, -16, user32.GetWindowLongW(hwnd, -16) & ~0x02000000)
        form.BackColor = Color.Black
        form.Refresh()
    form.Invoke(Action(paint_black))
    gdi.CreateRectRgn.restype = ctypes.c_void_p
    rgn = gdi.CreateRectRgn(0, 0, -1, -1)                       # empty region: alpha is honoured, nothing is blurred
    dwm.DwmEnableBlurBehindWindow(ctypes.c_void_p(hwnd), ctypes.byref(_BLURBEHIND(3, 1, rgn, 0)))
    gdi.DeleteObject(ctypes.c_void_p(rgn))
    for attr, val in ((33, 1), (34, 0xFFFFFFFE), (38, 1)):      # corner DONOTROUND, border NONE, backdrop NONE (pywebview turns Mica on: a box around the menu)
        v = ctypes.c_uint(val)
        dwm.DwmSetWindowAttribute(ctypes.c_void_p(hwnd), attr, ctypes.byref(v), 4)


def _repaint() -> None:
    """WebView2 can stay black after minimize / restore: nudge the page inside the window (not the window itself, that would cut the animation)."""
    try:
        from System import Action
        from System.Windows.Forms import Padding
        form = _window.native

        def nudge():
            form.Padding = Padding(0, 0, 0, 1)
            form.Padding = Padding(0)
        form.Invoke(Action(nudge))
        _window.evaluate_js("window.dispatchEvent(new Event('resize'))")
    except Exception:
        pass


_wv_vis: dict = {}


def _wv_visible(win, on: bool) -> None:
    """ShowWindow(SW_HIDE) and minimize leave WebView2 'visible' (rAF, CSS animations and compositing keep burning a core).
    CoreWebView2Controller.IsVisible=False makes the page hidden (document.hidden), so Chromium stops painting and throttles timers.
    The WinForms control keeps its controller in a private field (no public accessor in this SDK)."""
    try:
        if win is None or not win.native or _wv_vis.get(id(win)) == on:
            return
        _wv_vis[id(win)] = on
        from System import Action
        from System.Reflection import BindingFlags
        wv = win.native.webview

        def apply():
            c = wv.GetType().GetField("_coreWebView2Controller", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(wv)
            if c is not None:
                c.IsVisible = _wv_vis.get(id(win), on)      # the latest wish: a restore may overtake a queued "hide"
        win.native.Invoke(Action(apply))
    except Exception as e:
        _wv_vis.pop(id(win), None)
        print("webview visibility not applied:", e)


def _wv_memory(win, low: bool) -> None:
    """Ask Chromium to give back caches and decoded pictures (they come back by themselves when needed). Scripts and the music keep running."""
    try:
        from System import Action
        from Microsoft.Web.WebView2.Core import CoreWebView2MemoryUsageTargetLevel as Level

        def apply():
            win.native.webview.CoreWebView2.MemoryUsageTargetLevel = Level.Low if low else Level.Normal
        win.native.Invoke(Action(apply))
    except Exception as e:      # an older WebView2 runtime does not have it
        print("webview memory target not applied:", e)

LOW_MEM_AFTER = 20      # seconds hidden before the page gives its caches back: a quick minimize / restore must stay instant

def _win_shown(hwnd: int) -> bool:
    u = ctypes.windll.user32
    return bool(hwnd) and bool(u.IsWindowVisible(hwnd)) and not u.IsIconic(hwnd)


_fs_watch = _fs_full = False      # power saver: on in the settings / another program fills a screen


def _fills_screen(hwnd: int) -> bool:
    """A borderless window as large as its monitor: a game, a video or a presentation. Not the desktop, not a maximized window."""
    user32, r, name = ctypes.windll.user32, ctypes.wintypes.RECT(), ctypes.create_unicode_buffer(64)
    user32.MonitorFromWindow.restype = ctypes.c_void_p
    user32.GetClassNameW(hwnd, name, 64)
    if not hwnd or name.value in ("Progman", "WorkerW") or user32.IsZoomed(hwnd) or not user32.GetWindowRect(hwnd, ctypes.byref(r)):
        return False
    m = _MONINFO(cb=ctypes.sizeof(_MONINFO))
    if not user32.GetMonitorInfoW(ctypes.c_void_p(user32.MonitorFromWindow(hwnd, 2)), ctypes.byref(m)):
        return False
    return r.left <= m.rc.left and r.top <= m.rc.top and r.right >= m.rc.right and r.bottom >= m.rc.bottom


def _other_fullscreen() -> bool:
    user32, pid = ctypes.windll.user32, ctypes.c_ulong()
    hwnd = user32.GetForegroundWindow()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value != os.getpid() and _fills_screen(hwnd)       # MuHae's own full screen does not count


def _watch_restore() -> None:
    """Deteksi keluar dari keadaan minimize (restore dari taskbar/tray) lalu gambar ulang; sinkronkan visibilitas WebView2 semua jendela."""
    user32 = ctypes.windll.user32
    global _fs_full
    was_min = low = False
    seen = looked = time.monotonic()
    full = False
    while True:
        time.sleep(0.25)
        try:
            hwnd = _hwnd()
            if not hwnd:
                continue
            now_min = bool(user32.IsIconic(hwnd))
            if was_min and not now_min:
                _wv_visible(_window, True)
                time.sleep(0.12)
                _repaint()
            was_min = now_min
            if _win_shown(hwnd):
                seen = time.monotonic()
            if low != (time.monotonic() - seen > LOW_MEM_AFTER):
                low = not low
                _wv_memory(_window, low)
            if _fs_watch and time.monotonic() - looked > 2 and _win_shown(hwnd):
                looked, was = time.monotonic(), full
                full = _other_fullscreen()
                if full != _fs_full and (was or not full):      # twice in a row before it counts: Alt+Tab and Task View also fill the screen for a moment
                    _fs_full = full
                    _js(_window, "window.MH&&MH.saverFull&&MH.saverFull(%s)" % str(full).lower())
            for w, h in ((_window, hwnd), (_popup, _popup_hwnd()), (_mini, _mini_hwnd())):
                if w is not None and h:
                    _wv_visible(w, _win_shown(h))
        except Exception:
            pass


def _scale() -> float:
    try:
        return ctypes.windll.user32.GetDpiForWindow(_hwnd()) / 96.0
    except Exception:
        return 1.0


GEOM_FILE = os.path.join(muhae_paths.DATA_DIR, "window.json")
MAIN_PROP = "MuHae.Main"      # window property used to find the main window whatever its title is


class _MONINFO(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_uint), ("rc", ctypes.wintypes.RECT), ("work", ctypes.wintypes.RECT), ("flags", ctypes.c_uint)]


def _monitors() -> list:
    """Work areas of all monitors (physical px)."""
    out = []
    cb_t = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(ctypes.wintypes.RECT), ctypes.c_void_p)

    def cb(hm, _dc, _rc, _d):
        mi = _MONINFO(); mi.cb = ctypes.sizeof(mi)
        if ctypes.windll.user32.GetMonitorInfoW(hm, ctypes.byref(mi)):
            w = mi.work
            out.append((w.left, w.top, w.right, w.bottom))
        return 1
    ctypes.windll.user32.EnumDisplayMonitors(None, None, cb_t(cb), 0)
    return out


def _setup_key(mons: list) -> str:
    return ";".join(",".join(map(str, m)) for m in sorted(mons))


def _save_geometry() -> None:
    """Remember size/position/maximized for the current monitor layout."""
    try:
        hwnd = _hwnd()
        user32 = ctypes.windll.user32
        if not hwnd or user32.IsIconic(hwnd) or not user32.IsWindowVisible(hwnd):
            return
        zoomed = bool(user32.IsZoomed(hwnd))
        data = _load_json(GEOM_FILE)
        entry = data.get(_setup_key(_monitors()), {})
        if not zoomed:   # keep the last normal rect so un-maximizing after a restart is sane
            r = ctypes.wintypes.RECT()
            user32.GetWindowRect(hwnd, ctypes.byref(r))
            entry["rect"] = [r.left, r.top, r.right - r.left, r.bottom - r.top]
        entry["max"] = zoomed
        data[_setup_key(_monitors())] = entry
        _save_json(GEOM_FILE, data)
    except Exception:
        pass


def _restore_geometry() -> None:
    try:
        data = _load_json(GEOM_FILE)
        fixed = muhae_recovery.fix_geometry(data, _monitors())     # unreadable or (almost) off-screen rects are dropped: default centered placement
        if fixed != data:
            _save_json(GEOM_FILE, fixed)
        entry = fixed.get(_setup_key(_monitors()))
        if not entry or "rect" not in entry:
            return                                   # new monitor layout: keep the default placement
        x, y, w, h = entry["rect"]
        s = _scale()
        w, h = max(w, int(MIN_W * s)), max(h, int(MIN_H * s))
        mons = _monitors()
        # clamp into the nearest work area so the window can never end up off-screen
        mon = min(mons, key=lambda m: abs(x + w // 2 - (m[0] + m[2]) // 2) + abs(y + h // 2 - (m[1] + m[3]) // 2))
        w, h = min(w, mon[2] - mon[0]), min(h, mon[3] - mon[1])
        x, y = min(max(x, mon[0]), mon[2] - w), min(max(y, mon[1]), mon[3] - h)
        ctypes.windll.user32.SetWindowPos(_hwnd(), 0, x, y, w, h, 0x0004 | 0x0010)
        if entry.get("max"):
            _window.maximize()
    except Exception as e:
        print("Window geometry not restored:", e)


def _find_main() -> int:
    """HWND of a running MuHae main window (any process), found by window property, not by title."""
    found = []
    cb_t = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)

    def cb(hw, _):
        if ctypes.windll.user32.GetPropW(hw, MAIN_PROP):
            found.append(hw)
            return 0
        return 1
    ctypes.windll.user32.EnumWindows(cb_t(cb), 0)
    return found[0] if found else 0


def _apply_on_top() -> None:
    hwnd = _hwnd()
    if hwnd:
        ctypes.windll.user32.SetWindowPos(hwnd, ctypes.c_void_p(-1 if _prefs()["on_top"] else -2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010)   # NOSIZE|NOMOVE|NOACTIVATE


def _show() -> None:
    if _window:
        _wv_visible(_window, True)
        _window.show()
        if ctypes.windll.user32.IsIconic(_hwnd()):
            ctypes.windll.user32.ShowWindow(_hwnd(), 9)      # SW_RESTORE: back to maximized if it was
        threading.Thread(target=lambda: (time.sleep(0.2), _repaint()), daemon=True).start()


def _js(win, code: str) -> None:
    """Run code in a page without waiting for it: evaluate_js() never returns when the page is frozen or its process is gone."""
    from System import Action

    def go():
        try:
            win.native.webview.ExecuteScriptAsync(code)
        except Exception:
            pass
    try:
        win.native.BeginInvoke(Action(go))
    except Exception:
        pass


def _flush_state() -> None:
    """Simpan sesi musik/tema sekarang dan beri WebView2 waktu menulisnya ke disk."""
    def go():
        try:
            _window.evaluate_js("try{window.MuHae&&MuHae.save&&MuHae.save();window.MHRecovery&&MHRecovery.snapshot()}catch(e){}")
        except Exception:
            pass
    t = threading.Thread(target=go, daemon=True)     # a frozen page never answers: never let that block quitting
    t.start()
    t.join(1.5)
    if not t.is_alive():
        time.sleep(0.5)


def _exit() -> None:
    global _quitting
    if _quitting:
        return
    _quitting = True
    _quit_deadline()
    _save_geometry()
    for h in (_popup_hwnd(), _mini_hwnd(), _hwnd()):       # everything disappears at once, the rest happens out of sight
        if h:
            ctypes.windll.user32.ShowWindowAsync(ctypes.c_void_p(h), 0)
    jobs = [_flush_state, _stop_tray, muhae_recovery.mark_clean]
    if "muhae.discord_rpc" in sys.modules:       # in-process backend (installed app): drop the Discord presence
        jobs.append(sys.modules["muhae.discord_rpc"].muhae_rpc.clear_presence)
    _together(jobs, 2)
    _together([_stop_backend, _window.destroy], 1.5)       # destroy() lets WebView2 write its storage
    _die()


def _die() -> None:
    """os._exit() with .NET loaded waits 2 more seconds for it to shut down. Everything is saved by now."""
    k = ctypes.windll.kernel32
    k.TerminateProcess(ctypes.c_void_p(-1), 0)       # -1: this process
    os._exit(0)


def _quit_deadline() -> None:
    """Whatever hangs (a frozen page, Discord, the window thread): MuHae is gone after 5 seconds."""
    def go():
        time.sleep(5)
        if _backend is not None:
            _backend.kill()
        _die()
    threading.Thread(target=go, daemon=True).start()


def _together(jobs, secs: float) -> None:
    """Run the jobs side by side and wait for them, but not longer than secs in total."""
    def safe(job):
        try:
            job()
        except Exception:
            pass
    ts, end = [threading.Thread(target=safe, args=(j,), daemon=True) for j in jobs], time.time() + secs
    for t in ts:
        t.start()
    for t in ts:
        t.join(max(0, end - time.time()))


def _stop_tray() -> None:
    if _tray:
        _tray.visible = False        # otherwise a dead icon stays until the mouse passes over it
        _tray.stop()


def _restart(safe: bool) -> None:
    """Start a fresh MuHae process and quit this one without touching the page (it may be frozen)."""
    global _quitting
    if _quitting:
        return
    _quitting = True
    try:
        if safe:
            muhae_recovery.update(lambda s: s.update(safe=True, why=s.get("why") or "restart"))
        muhae_recovery.mark_clean()
        _save_geometry()
        args = ([sys.executable] if FROZEN else [sys.executable, os.path.abspath(__file__)]) + [a for a in sys.argv[1:] if a not in ("--safe", "--minimized")]
        subprocess.Popen(args, cwd=BASE, env={**os.environ, "MUHAE_RESTART_PID": str(os.getpid())}, close_fds=True,
                         creationflags=getattr(subprocess, "DETACHED_PROCESS", 8) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    except Exception as e:
        print("restart failed:", e)
        _quitting = False
        return
    _quit_deadline()
    _together([_stop_tray, _stop_backend], 3)
    _die()


def _wait_prev_instance() -> None:
    """A restarted MuHae waits (max 10 s) for the process that started it to be gone, so the single-instance lock is free."""
    pid = int(os.environ.get("MUHAE_RESTART_PID") or 0)
    if not pid:
        return
    h = ctypes.windll.kernel32.OpenProcess(0x100000, False, pid)      # SYNCHRONIZE
    if h:
        ctypes.windll.kernel32.WaitForSingleObject(h, 10000)
        ctypes.windll.kernel32.CloseHandle(h)


class _Host:
    """What the watchdog needs from this shell."""

    @property
    def base(self):
        return URL

    visible = staticmethod(lambda: _win_shown(_hwnd()))
    quitting = staticmethod(lambda: _quitting)
    restart = staticmethod(lambda safe: _restart(safe))

    @staticmethod
    def navigate(url):
        _window.load_url(url)

    @staticmethod
    def kill_renderers():
        muhae_watchdog.kill_pids(muhae_watchdog.renderer_pids(DATA))


_wd = muhae_watchdog.Watchdog(_Host())


POPUP_PAD = 18                       # transparent margin around the menu: room for its shadow
POPUP_W, POPUP_H = 232 + 2 * POPUP_PAD, 351 + 2 * POPUP_PAD
_popup: webview.Window | None = None
_popup_shown_at = 0.0
_popup_alive = 0.0                   # when the menu page last asked for the song

POPUP_HTML = """<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}html,body{height:100%;background:transparent;overflow:hidden;user-select:none;font:13px 'SF Pro Text','SF Pro Display',-apple-system,'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;color:#f4f4f6;-webkit-font-smoothing:antialiased}
:root{--c1:40,40,46;--deep:12,12,15}body{padding:18px}
.m{position:relative;height:100%;padding:6px;border-radius:18px;corner-shape:superellipse(1.4);overflow:hidden;background:#1b1b1e}
.sh{height:100%;border-radius:18px;corner-shape:superellipse(1.4);box-shadow:0 0 0 .5px rgba(0,0,0,.6),0 3px 12px rgba(0,0,0,.36);transform-origin:50% 100%;opacity:0;will-change:transform,opacity}
.open{animation:pop .2s cubic-bezier(.16,1,.3,1) both}.out{opacity:0;transform:scale(.98);transition:opacity .11s ease-in,transform .11s ease-in}
@keyframes pop{from{opacity:0;transform:translateY(6px) scale(.96)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.open{animation-duration:1ms}}
.m::after{content:'';position:absolute;inset:0;border-radius:inherit;corner-shape:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.13);pointer-events:none;z-index:3}
.bgimg{position:absolute;inset:-40px;background:center/cover no-repeat;filter:blur(30px) saturate(1.6);opacity:.45}
.bgtint{position:absolute;inset:0;background:linear-gradient(170deg,rgba(var(--c1),.5) 0%,rgba(var(--deep),.86) 55%,rgba(var(--deep),.94) 100%);transition:background .6s}
.m>*:not(.bgimg):not(.bgtint){position:relative;z-index:2}
button{all:unset;box-sizing:border-box;cursor:default;display:grid;place-items:center;border-radius:8px;transition:background .12s}button:hover{background:rgba(255,255,255,.12)}button:active{background:rgba(255,255,255,.2)}.it:focus-visible{background:rgba(255,255,255,.12)}
svg{width:16px;height:16px;flex:none}
.np{display:flex;gap:10px;align-items:center;padding:4px 2px 4px 4px}.cv{width:42px;height:42px;border-radius:9px;corner-shape:superellipse(1.4);background:rgba(255,255,255,.1) center/cover;flex:none;display:grid;place-items:center;color:rgba(255,255,255,.5)}.cv.has svg{display:none}
.t{min-width:0;flex:1}.t b,.t span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.t b{font-weight:600}.t span{font-size:12px;color:rgba(255,255,255,.6);margin-top:1px}
.np button{width:30px;height:30px;color:rgba(255,255,255,.75)}.np .act{color:#ff375f}.np .act svg{fill:currentColor}
.tr{display:flex;justify-content:space-between;align-items:center;padding:0 4px 4px}.tr button{width:32px;height:32px;color:#e8e8ec}.tr .pp{width:34px;height:34px;border-radius:50%;background:#fff;color:#000}.tr .pp:hover{background:#e4e4e8}.tr .pp svg{width:17px;height:17px}.tr .act{color:#ff375f}
.off{opacity:.4;pointer-events:none}
.sep{height:1px;background:rgba(255,255,255,.1);margin:4px 8px}
.it{display:flex;align-items:center;gap:10px;height:28px;padding:0 8px;width:100%}.it svg{opacity:.85}.it.q{color:#ff6961}
</style><div class="sh open" id="s"><div class="m"><div class="bgimg" id="bgimg"></div><div class="bgtint"></div>
<div class="np"><div class="cv" id="cv"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg></div><div class="t"><b id="ti">Nothing playing</b><span id="ar">MuHae</span></div><button id="lk" aria-label="Like song" title="Like song"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg></button></div>
<div class="tr" id="tr"><button id="sh" aria-label="Shuffle" title="Shuffle"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg></button><button id="pv" aria-label="Previous" title="Previous"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 6v12L2 12zM22 6v12l-9-6z"/></svg></button><button class="pp" id="pp" aria-label="Play or pause"><svg id="ppi" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4v16l13-8z"/></svg></button><button id="nx" aria-label="Next" title="Next"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 6v12l9-6zM2 6v12l9-6z"/></svg></button><button id="rp" aria-label="Repeat" title="Repeat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/></svg></button></div>
<div class="sep"></div>
<button class="it" data-nav="home"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18"/></svg>Open MuHae</button>
<button class="it" data-nav="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>Search</button>
<button class="it" id="mn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><rect x="12" y="12" width="6" height="5" rx="1"/></svg>Mini player</button>
<button class="it" id="mu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg><span id="mut">Mute</span></button>
<div class="sep"></div>
<button class="it" data-nav="settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>Settings</button>
<button class="it" data-nav="updates"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg>Check for updates</button>
<button class="it" id="rc"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4.5 3.2 7.7 8 9 4.8-1.3 8-4.5 8-9V6z"/></svg>Recovery</button>
<div class="sep"></div>
<button class="it q" id="qt"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v9M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>Quit MuHae</button>
</div></div>
<script>
const $=id=>document.getElementById(id),A=()=>window.pywebview&&window.pywebview.api;
const PLAY='M7 4v16l13-8z',PAUSE='M6 4h4v16H6zM14 4h4v16h-4z';
let asking=0;
async function tick(now){if(asking||!now&&document.hidden)return;asking=1;try{const s=await A().now_playing();if(!s)return;
 $('ti').textContent=s.title||'Nothing playing';$('ar').textContent=s.artist||'MuHae';
 const u=s.cover?'url('+s.cover+')':'';$('cv').style.backgroundImage=u;$('cv').classList.toggle('has',!!u);$('bgimg').style.backgroundImage=u;
 if(s.c1)document.documentElement.style.setProperty('--c1',s.c1);if(s.deep)document.documentElement.style.setProperty('--deep',s.deep);
 for(const id of ['lk','tr'])$(id).classList.toggle('off',!s.title);$('lk').classList.toggle('act',!!s.liked);
 $('ppi').innerHTML='<path d="'+(s.playing?PAUSE:PLAY)+'"/>';$('sh').classList.toggle('act',!!s.shuffle);$('rp').classList.toggle('act',!!s.repeat&&s.repeat!=='off');
 $('mut').textContent=s.muted?'Unmute':'Mute';}catch(e){}finally{asking=0}}
const box=$('s').classList;
window.__close=()=>{box.remove('open');box.add('out')};
window.__open=()=>{box.remove('open','out');void $('s').offsetWidth;box.add('open');tick(1)};
window.addEventListener('pywebviewready',()=>{tick();setInterval(tick,1000)});
document.addEventListener('click',e=>{if(!e.target.closest('.m'))return A().close_popup();const b=e.target.closest('button');if(!b)return;const id=b.id,n=b.dataset.nav;
 if(n)return A().nav(n);
 const map={sh:'shuffle',pv:'prev',pp:'play_pause',nx:'next',rp:'repeat',mu:'mute',lk:'like',mn:'toggle_mini',rc:'recovery',qt:'quit'};
 if(map[id]){A()[map[id]]();if(['pp','sh','rp','mu','pv','nx','lk'].includes(id))setTimeout(tick,250);}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')return A().close_popup();
 const d={ArrowDown:1,ArrowUp:-1}[e.key];if(!d)return;e.preventDefault();const l=[...document.querySelectorAll('.it')],i=l.indexOf(document.activeElement);l[i<0?(d>0?0:l.length-1):(i+d+l.length)%l.length].focus()});
</script>"""

_MAIN_JS = {
    "now_playing": "(()=>{try{return JSON.stringify(window.MuHae?MuHae.state():{})}catch(e){return '{}'}})()",
    "play_pause": "window.MuHae&&MuHae.playPause()",
    "prev": "window.MuHae&&MuHae.prev()",
    "next": "window.MuHae&&MuHae.next()",
    "shuffle": "window.MuHae&&MuHae.toggleShuffle()",
    "repeat": "window.MuHae&&MuHae.toggleRepeat()",
    "mute": "window.MuHae&&MuHae.toggleMute()",
    "like": "window.MuHae&&MuHae.toggleLike&&MuHae.toggleLike()",
}


class PopupApi:
    """API untuk menu tray (jendela popup)."""

    def now_playing(self):
        global _popup_alive
        _popup_alive = time.time()
        return _state if time.time() - _state_at < 3 else (_read_state() or None)

    def like(self): self._run("like")

    def toggle_mini(self):
        _hide_popup()
        _toggle_mini()

    def _run(self, key):
        global _state_at
        _js(_window, _MAIN_JS[key])
        _state_at = 0.0                 # the cached state is old now: the menu's next look must be fresh

    def play_pause(self): self._run("play_pause")
    def prev(self): self._run("prev")
    def next(self): self._run("next")
    def shuffle(self): self._run("shuffle")
    def repeat(self): self._run("repeat")
    def mute(self): self._run("mute")

    def nav(self, tab):
        _hide_popup()
        _show()
        _js(_window, "location.hash='#/settings/about'" if tab == "updates" else "window.MuHae&&MuHae.go(%r)" % tab)

    def recovery(self):
        _hide_popup()
        _open_recovery()

    def hide_main(self):
        _hide_popup()
        Api().close()

    def close_popup(self):
        _hide_popup()

    def quit(self):
        _exit()


_popup_gen = 0


def _hide_popup(fade: bool = True) -> None:
    """Fade out (~110 ms), then hide; a re-show in between cancels the hide."""
    global _popup_gen
    if not _popup or not _popup_hwnd():
        return
    _popup_gen += 1
    gen = _popup_gen

    def run():
        if fade:
            _js(_popup, "window.__close&&window.__close()")
            time.sleep(0.12)
        if gen == _popup_gen:
            ctypes.windll.user32.ShowWindow(_popup_hwnd(), 0)       # SW_HIDE
    threading.Thread(target=run, daemon=True).start()


def _cursor_monitor():
    """Work area (px) and DPI scale of the monitor under the cursor."""
    user32 = ctypes.windll.user32
    pt = ctypes.wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(pt))
    mon = user32.MonitorFromPoint(pt, 2)                            # MONITOR_DEFAULTTONEAREST

    class MI(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("rc", ctypes.wintypes.RECT), ("wa", ctypes.wintypes.RECT), ("fl", ctypes.c_ulong)]
    mi = MI(ctypes.sizeof(MI))
    user32.GetMonitorInfoW(mon, ctypes.byref(mi))
    dx, dy = ctypes.c_uint(96), ctypes.c_uint(96)
    try:
        ctypes.windll.shcore.GetDpiForMonitor(mon, 0, ctypes.byref(dx), ctypes.byref(dy))
    except Exception:
        pass
    return pt, mi.wa, dx.value / 96.0


def _ensure_popup() -> None:
    """Create the menu window off-screen and hidden (called at start so the first right-click is instant)."""
    global _popup
    user32 = ctypes.windll.user32
    _popup = webview.create_window(
        "MuHae Menu", html=POPUP_HTML, js_api=PopupApi(), width=POPUP_W, height=POPUP_H, x=-32000, y=-32000,
        frameless=True, on_top=True, resizable=False, easy_drag=False, transparent=True, focus=False, shadow=False, background_color="#000000",
    )
    for _ in range(60):
        if _popup_hwnd():
            break
        time.sleep(0.1)
    hw = _popup_hwnd()
    ex = user32.GetWindowLongW(hw, -20)
    user32.SetWindowLongW(hw, -20, (ex | 0x80) & ~0x40000)   # WS_EX_TOOLWINDOW: no taskbar button
    _see_through(_popup)
    s = _cursor_monitor()[2]
    user32.SetWindowPos(ctypes.c_void_p(hw), None, 0, 0, int(POPUP_W * s), int(POPUP_H * s), 0x0016)     # NOMOVE | NOZORDER | NOACTIVATE: laid out at its real size before it is first shown
    time.sleep(0.5)                                          # let the menu page finish loading
    _hide_popup(fade=False)


def _toggle_popup() -> None:
    """Tampilkan menu di dekat kursor (tray) dan tutup otomatis saat kehilangan fokus."""
    global _popup_shown_at, _popup
    user32 = ctypes.windll.user32
    if time.time() - _popup_shown_at < 0.25:
        return
    if _popup is None:
        _ensure_popup()
    elif not _popup_hwnd():
        return                                                  # still being prepared
    elif user32.IsWindowVisible(_popup_hwnd()):
        _hide_popup()
        return
    global _popup_gen
    pt, wa, s = _cursor_monitor()
    w, h = int(POPUP_W * s), int(POPUP_H * s)
    edge = int((POPUP_PAD - 8) * s)                          # the visible menu stays 8 px from the screen edges
    x = min(max(pt.x - w // 2, wa.left - edge), wa.right - w + edge)
    y = min(max(pt.y - h, wa.top - edge), wa.bottom - h + edge)
    _popup_gen += 1                                          # cancel a pending fade-out hide
    hw = _popup_hwnd()
    _wv_visible(_popup, True)
    _js(_popup, "window.__close&&window.__close()")          # make sure it is transparent before it appears
    user32.SetWindowPos(ctypes.c_void_p(hw), ctypes.c_void_p(-1), int(x), int(y), w, h, 0x0040)     # HWND_TOPMOST, SWP_SHOWWINDOW: move+resize+show in one step
    _popup_shown_at = time.time()
    _js(_popup, "window.__open&&window.__open()")            # play the open animation
    user32.SetForegroundWindow(_popup_hwnd())
    threading.Thread(target=_watch_popup_focus, daemon=True).start()
    threading.Thread(target=_revive_popup, daemon=True).start()


def _popup_hwnd() -> int:
    return int(_popup.native.Handle.ToInt32()) if _popup and _popup.native else 0


def _revive_popup() -> None:
    """The menu page asks for the song as soon as it opens. When it does not, it is dead and its buttons do nothing: load it again."""
    shown = _popup_shown_at
    time.sleep(1.5)
    if _popup_alive < shown:
        _popup.load_html(POPUP_HTML)


def _watch_popup_focus() -> None:
    user32 = ctypes.windll.user32
    time.sleep(0.4)
    while user32.IsWindowVisible(_popup_hwnd()):
        if user32.GetForegroundWindow() != _popup_hwnd():
            _hide_popup()
            return
        time.sleep(0.05)


_asking = None                       # (thread, start) of the question the page is answering


def _read_state() -> dict:
    """Player state from the page; the last known one when the page does not answer in time."""
    global _asking
    if _asking and _asking[0].is_alive() and time.time() - _asking[1] < 20:
        return _state
    got = []

    def go():
        try:
            got.append(json.loads(_window.evaluate_js(_MAIN_JS["now_playing"]) or "{}") or {})
        except Exception:
            got.append({})
    t = threading.Thread(target=go, daemon=True)
    _asking = (t, time.time())
    t.start()
    t.join(1.5)
    return got[0] if got else _state


def _watch_state() -> None:
    """Every second: cache the player state, then update window title, tray tooltip, toast and saved geometry."""
    global _state, _state_at
    last_key, ticks = None, 0
    while not _quitting:
        time.sleep(1.0 if ctypes.windll.user32.IsWindowVisible(_hwnd()) else 3.0)    # tray-hidden: the tooltip/toast only need a slow refresh
        ticks += 1
        if not _window or not _hwnd() or _server_error:
            continue
        s = _read_state()
        _state, _state_at = s, time.time()
        title, artist, playing = s.get("title") or "", s.get("artist") or "", bool(s.get("playing"))
        label = f"{title} - {artist}" if title and artist else title
        key = (title, artist)
        try:
            _window.set_title(f"{label} - MuHae" if label and playing else "MuHae")
            if _tray:
                _tray.title = (label or "MuHae")[:120]
            _thumb_sync()
        except Exception:
            pass
        if key != last_key:
            if last_key is not None and title and _prefs()["notify"]:
                threading.Thread(target=_notify, args=(title, artist), daemon=True).start()
            last_key = key
        if ticks % 5 == 0:
            _save_geometry()


def _notify(title: str, artist: str) -> None:
    """Toast on track change (win11toast if installed, else a tray balloon). Skipped while MuHae is in front."""
    try:
        user32 = ctypes.windll.user32
        if user32.GetForegroundWindow() == _hwnd() and user32.IsWindowVisible(_hwnd()):
            return
        try:
            from win11toast import toast
            toast(title, artist or "MuHae", app_id="MuHae.App", duration="short")
        except ImportError:
            if _tray:
                _tray.notify(artist or "MuHae", title)
    except Exception:
        pass


# ---- mini player: small always-on-top window (templates/mini.html). It talks to the main page directly; Python only opens, moves and hides it. ----
MINI_PAD = 16                        # transparent margin around the card: room for its shadow
MINI_W, MINI_H = 1200, 440           # window: bigger than the card, which changes shape inside it (MiniGeo in miniwin_view.js)
MINI_CARD = (414, 157, 372, 126)     # the card before the page reports its shape
MINI_FILE = os.path.join(DATA, "mini.json")
_mini: webview.Window | None = None
_mini_url = ""
_mini_busy = threading.Lock()
_mini_box: tuple | None = None       # card inside the window (x, y, w, h) in px
_mini_top, _mini_snap = True, False  # from Settings, told by the mini page


class MiniApi:
    def hide(self):
        ctypes.windll.user32.ShowWindow(_mini_hwnd(), 0)

    def show_main(self):
        _show()
        ctypes.windll.user32.SetForegroundWindow(_hwnd())

    def shape(self, x, y, w, h):
        """Cut the window to the card and its shadow: the clear part around it must not take clicks meant for other apps."""
        global _mini_box
        _mini_box = (int(x), int(y), int(w), int(h))
        _mini_cut()
        _see_wake.set()

    def shift(self, dx, dy):
        r, hw = ctypes.wintypes.RECT(), ctypes.c_void_p(_mini_hwnd())
        ctypes.windll.user32.GetWindowRect(hw, ctypes.byref(r))
        ctypes.windll.user32.SetWindowPos(hw, None, r.left + round(dx), r.top + round(dy), 0, 0, 0x0015)      # NOSIZE | NOZORDER | NOACTIVATE

    def win(self, top, snap):
        global _mini_top, _mini_snap
        _mini_snap = bool(snap)
        if _mini_top != bool(top):
            _mini_top = bool(top)
            ctypes.windll.user32.SetWindowPos(ctypes.c_void_p(_mini_hwnd()), ctypes.c_void_p(-1 if top else -2), 0, 0, 0, 0, 0x0013)     # NOSIZE | NOMOVE | NOACTIVATE

    def see(self, on):
        """See-through glass: hand the page what is on the screen behind the window. False when this Windows cannot do it."""
        return _mini_see(bool(on))

    def drag(self):
        """Let Windows move the window: it follows the mouse without a round trip per step."""
        from System import Action
        user32, hwnd = ctypes.windll.user32, _mini_hwnd()

        def move():
            user32.ReleaseCapture()
            user32.SendMessageW(ctypes.c_void_p(hwnd), 0x112, 0xF012, 0)      # WM_SYSCOMMAND, SC_MOVE by mouse: returns when the button is released
        _mini.native.Invoke(Action(move))
        r = ctypes.wintypes.RECT()
        user32.GetWindowRect(ctypes.c_void_p(hwnd), ctypes.byref(r))
        s = _scale()
        bx, by, bw, bh = _mini_box or [v * s for v in MINI_CARD]
        x, y = r.left, r.top
        if _mini_snap:
            dx, dy = _mini_snap_by((x + bx, y + by, bw, bh), _monitors(), 32 * s, 12 * s)
            for i in range(1, 13) if dx or dy else ():                            # about 0.15 s, slowing down
                k = 1 - (1 - i / 12) ** 3
                user32.SetWindowPos(ctypes.c_void_p(hwnd), None, int(x + dx * k), int(y + dy * k), 0, 0, 0x0015)      # NOSIZE | NOZORDER | NOACTIVATE
                time.sleep(0.012)
            x, y = int(x + dx), int(y + dy)
        _save_json(MINI_FILE, {"x": int(x + bx - MINI_PAD * s), "y": int(y + by - MINI_PAD * s)})


def _mini_snap_by(card: tuple, mons: list, near: float, gap: float) -> tuple:
    """How far to move the card (x, y, w, h) so that a side close to the edge of its screen keeps the gap to it. (dx, dy), 0 = leave it."""
    x, y, w, h = card
    cx, cy = x + w / 2, y + h / 2
    m = min(mons, key=lambda m: max(m[0] - cx, cx - m[2], 0) + max(m[1] - cy, cy - m[3], 0))

    def axis(at, size, lo, hi):
        d = min((lo + gap - at, hi - gap - at - size), key=abs)
        return int(d) if abs(d) <= near or at < lo or at + size > hi else 0
    return axis(x, w, m[0], m[2]), axis(y, h, m[1], m[3])


_see_wake = threading.Event()
_see_run = 0                         # number of the running capture; another number ends it


def _mini_see(on: bool) -> bool:
    global _see_run
    _see_run += 1
    hw = ctypes.c_void_p(_mini_hwnd())
    # The window must not see itself: it is left out of every capture, which also hides it from screenshots and screen sharing.
    ok = bool(ctypes.windll.user32.SetWindowDisplayAffinity(hw, 0x11 if on else 0))       # WDA_EXCLUDEFROMCAPTURE: Windows 10 2004 or newer
    if on and ok:
        threading.Thread(target=_see_loop, args=(_see_run,), daemon=True).start()
    return on and ok


def _see_loop(run: int) -> None:
    """Copy the screen behind the card into memory shared with the page, only when it changed. Nothing is saved or sent anywhere."""
    from System import Action
    from Microsoft.Web.WebView2.Core import CoreWebView2SharedBufferAccess
    P, user32, gdi, msvc = ctypes.c_void_p, ctypes.windll.user32, ctypes.windll.gdi32, ctypes.cdll.msvcrt
    for f in (user32.GetDC, gdi.CreateCompatibleDC, gdi.CreateDIBSection, gdi.SelectObject):
        f.restype = P
    hwnd, s, wv = _mini_hwnd(), _scale(), _mini.native.webview
    W, H = int(MINI_W * s), int(MINI_H * s)
    row, made, at = W * 4, [], []

    def ui(fn):
        _mini.native.Invoke(Action(fn))

    def share():
        core = wv.CoreWebView2
        made.append(core.Environment.CreateSharedBuffer(row * H * 2))                     # two pictures: the page reads one while the other is written
        at.append(made[0].Buffer.ToInt64())                                               # COM object of the UI thread: only touched there
        core.PostSharedBufferToScript(made[0], CoreWebView2SharedBufferAccess.ReadOnly, '{"w":%d,"h":%d}' % (W, H))
    screen = user32.GetDC(None)
    dc, bits = gdi.CreateCompatibleDC(P(screen)), P()
    bmp = gdi.CreateDIBSection(P(dc), (ctypes.c_int32 * 10)(40, W, -H, 1 | 32 << 16), 0, ctypes.byref(bits), None, 0)
    old = gdi.SelectObject(P(dc), P(bmp))
    try:
        ui(share)
        mem = at[0]
        r, slot, last, still = ctypes.wintypes.RECT(), 0, None, 0
        while run == _see_run and not _quitting:
            if not user32.IsWindowVisible(P(hwnd)):
                last = None
                time.sleep(0.1)
                continue
            x, y, w, h = _mini_box or [int(v * s) for v in MINI_CARD]
            x, y, w, h = max(0, x), max(0, y), min(w, W - max(0, x)), min(h, H - max(0, y))
            user32.GetWindowRect(P(hwnd), ctypes.byref(r))
            gdi.BitBlt(P(dc), x, y, w, h, P(screen), r.left + x, r.top + y, 0x00CC0020)      # SRCCOPY
            a, n = y * row, h * row
            if last != (x, y, w, h) or msvc.memcmp(P(bits.value + a), P(mem + slot * row * H + a), ctypes.c_size_t(n)):
                slot, last, still = 1 - slot, (x, y, w, h), 0
                ctypes.memmove(mem + slot * row * H + a, bits.value + a, n)
                msg = "[%d,%d,%d,%d,%d]" % (slot, x, y, w, h)
                ui(lambda: wv.CoreWebView2.PostWebMessageAsJson(msg))
            else:
                still += 1
            _see_wake.wait(1 / 60 if still < 30 else 1 / 15)                                 # nothing moves behind it: look less often
            _see_wake.clear()
    except Exception as e:
        print("see-through glass stopped:", e)
    finally:
        gdi.SelectObject(P(dc), P(old)); gdi.DeleteObject(P(bmp)); gdi.DeleteDC(P(dc)); user32.ReleaseDC(None, P(screen))
        try:
            ui(lambda: [b.Dispose() for b in made])
        except Exception:
            pass


def _mini_hwnd() -> int:
    return int(_mini.native.Handle.ToInt32()) if _mini and _mini.native else 0


def _mini_cut() -> None:
    gdi, user32, pad = ctypes.windll.gdi32, ctypes.windll.user32, int(MINI_PAD * _scale())
    x, y, w, h = _mini_box or [int(v * _scale()) for v in MINI_CARD]
    gdi.CreateRectRgn.restype = ctypes.c_void_p
    user32.SetWindowRgn(ctypes.c_void_p(_mini_hwnd()), ctypes.c_void_p(gdi.CreateRectRgn(x - pad, y - pad, x + w + pad, y + h + pad)), True)      # Windows owns the region from here


def _mini_place() -> tuple:
    """Last position of the card with its margin, kept inside the nearest screen; bottom right of the main screen the first time. (x, y, w, h) in px."""
    s, mons, pos = _scale(), _monitors(), _load_json(MINI_FILE)
    bw, bh = (_mini_box or [v * s for v in MINI_CARD])[2:]
    pad = int(MINI_PAD * s)
    w, h = int(bw) + 2 * pad, int(bh) + 2 * pad
    try:
        x, y = int(pos["x"]), int(pos["y"])
    except (KeyError, TypeError, ValueError):
        wa = ctypes.wintypes.RECT()
        ctypes.windll.user32.SystemParametersInfoW(48, 0, ctypes.byref(wa), 0)
        return wa.right - w, wa.bottom - h, w, h
    m = min(mons, key=lambda m: abs(x + w // 2 - (m[0] + m[2]) // 2) + abs(y + h // 2 - (m[1] + m[3]) // 2))
    return min(max(x, m[0] - pad), m[2] - w + pad), min(max(y, m[1] - pad), m[3] - h + pad), w, h


def _toggle_mini() -> None:
    global _mini, _mini_url
    user32 = ctypes.windll.user32
    if not _mini_busy.acquire(blocking=False):      # still opening
        return
    try:
        if _mini is not None and user32.IsWindowVisible(_mini_hwnd()):
            _js(_mini, "window.__hide()")
            return
        if _mini is None:
            _mini_url = URL
            _mini = webview.create_window(
                "MuHae Mini", url=URL + "mini", js_api=MiniApi(), width=MINI_W, height=MINI_H, x=-32000, y=-32000,
                frameless=True, on_top=True, resizable=False, easy_drag=False, transparent=True, focus=False, shadow=False, background_color="#000000",
            )
            _mini.events.loaded.wait(8)
            hw = _mini_hwnd()
            ex = user32.GetWindowLongW(hw, -20)
            user32.SetWindowLongW(hw, -20, (ex | 0x80) & ~0x40000)   # tool window: no taskbar button
            _see_through(_mini)
            t = time.time() + 2
            while _mini_box is None and time.time() < t:       # the page tells its shape (Settings) first: it opens at the right place and size
                time.sleep(0.02)
        elif _mini_url != URL:                      # the server moved to another port
            _mini_url = URL
            _mini.load_url(URL + "mini")
            _mini.events.loaded.wait(8)
        _wv_visible(_mini, True)
        s = _scale()
        bx, by, bw, bh = _mini_box or [int(v * s) for v in MINI_CARD]
        r = ctypes.wintypes.RECT()
        user32.GetWindowRect(ctypes.c_void_p(_mini_hwnd()), ctypes.byref(r))
        cx, cy = r.left + bx + bw // 2, r.top + by + bh // 2
        if any(m[0] <= cx <= m[2] and m[1] <= cy <= m[3] for m in _monitors()):       # opened before: exactly where it was
            x, y = r.left, r.top
        else:
            x, y, *_ = _mini_place()
            x, y = x - bx + int(MINI_PAD * s), y - by + int(MINI_PAD * s)
        _mini_cut()
        user32.SetWindowPos(ctypes.c_void_p(_mini_hwnd()), ctypes.c_void_p(-1 if _mini_top else -2), x, y, int(MINI_W * s), int(MINI_H * s), 0x0050)     # HWND_TOPMOST or HWND_NOTOPMOST, SHOWWINDOW | NOACTIVATE
        _js(_mini, "window.__open()")
    finally:
        _mini_busy.release()


def _start_tray() -> None:
    global _tray
    try:
        import pystray
        import pystray._win32 as _w
        from pystray._util import win32
        from PIL import Image

        class TrayIcon(_w.Icon):
            def _on_notify(self, wparam, lparam):      # klik kiri atau kanan: menu kustom, bukan menu bawaan Windows
                if lparam == win32.WM_RBUTTONUP:
                    threading.Thread(target=_toggle_popup, daemon=True).start()     # menu hanya lewat klik kanan
                    return
                if lparam == win32.WM_LBUTTONUP:                                     # left click: toggle the main window
                    threading.Thread(target=Api().close_to_tray if _win_shown(_hwnd()) else _show, daemon=True).start()      # never on this thread: the icon would not react meanwhile
                    return
                if lparam == 0x208:                                                  # WM_MBUTTONUP: play/pause
                    PopupApi().play_pause()
                    return
                super()._on_notify(wparam, lparam)

        img = Image.open(os.path.join(BASE, "static", "icons", "icon-192.png"))
        _tray = TrayIcon("joju", img, "MuHae")
        _tray.run_detached()
        threading.Thread(target=lambda: (time.sleep(3), _ensure_popup() if _popup is None else None), daemon=True).start()
    except Exception as e:
        print("Tray not active:", e)


RETRY_BTN = ('<button onclick="pywebview.api.retry()" style="margin-top:16px;padding:8px 22px;border:0;border-radius:9px;'
             'background:#0a84ff;color:#fff;font:inherit;cursor:pointer">Retry</button>')


def _error_page(msg: str, sub: str, detail: str = "") -> None:
    global _server_error
    _server_error = True
    _window.load_html(_splash(msg, sub, detail + RETRY_BTN, spin=False))


def _wait_window() -> None:
    while _window is None:
        time.sleep(0.01)


def _boot(first: bool = False) -> None:
    """Thread: start the backend, wait until it answers, then load the app. Also used by the Retry button."""
    global _server_error
    if not first:                    # at launch the window opens with the splash already in it
        _window.load_html(_splash("Starting MuHae", "starting the backend..."))
    try:
        _start_backend()
    except Exception:
        _wait_window()
        _error_page("MuHae could not start its server", "", "<pre>" + traceback.format_exc()[-1500:].replace("<", "&lt;") + "</pre>")
        return
    deadline = time.time() + 120
    while time.time() < deadline:
        if _up():
            _wait_window()
            _window.load_url(URL)
            _wd.note_load()
            _server_error = False
            return
        if _backend is not None and _backend.poll() is not None:
            break
        time.sleep(0.03)
    _wait_window()
    tail = ""
    try:
        with open(LOG, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 1500))
            tail = f.read().decode("utf-8", "replace").replace("<", "&lt;")
    except Exception:
        pass
    _error_page("The backend is not responding", f"See {os.path.basename(LOG)}", f"<pre>{tail}</pre>")


def _watch_backend() -> None:
    """If the server dies after the app loaded, show an error page with Retry instead of a dead window."""
    fails = 0
    time.sleep(15)
    while not _quitting:
        time.sleep(3)
        if _server_error or not _hwnd():
            fails = 0
            continue
        fails = 0 if _up() else fails + 1
        if fails >= 4:
            fails = 0
            _error_page("MuHae lost its server", "The music backend stopped responding.")


ICON = os.path.join(BASE, "static", "icons", "app.ico")


def _set_icon() -> None:
    """Ikon jendela/taskbar dari repo (bukan ikon Python), lewat WM_SETICON agar pasti terpakai."""
    try:
        user32 = ctypes.windll.user32
        hwnd = _hwnd()
        _native_frame()
        _style(hwnd)
        user32.SetPropW(hwnd, MAIN_PROP, 1)                          # title-independent lookup for the single-instance check
        for kind, size in ((1, 32), (0, 16)):           # ICON_BIG, ICON_SMALL
            h = user32.LoadImageW(None, ICON, 1, size, size, 0x10)   # IMAGE_ICON, LR_LOADFROMFILE
            if h:
                user32.SendMessageW(hwnd, 0x80, kind, h)             # WM_SETICON
    except Exception as e:
        print("Window icon not set:", e)
    _restore_geometry()
    _apply_on_top()
    if (START_MIN or _prefs()["start_min"]) and _tray:
        _window.hide()


_MUTEX = None


def _single_instance() -> bool:
    """False bila MuHae lain sudah jalan; jendelanya ditampilkan ke depan."""
    global _MUTEX
    k32 = ctypes.windll.kernel32
    _MUTEX = k32.CreateMutexW(None, False, "Local\\MuHae.SingleInstance")
    if k32.GetLastError() != 183:    # ERROR_ALREADY_EXISTS
        return True
    u = ctypes.windll.user32
    hwnd = _find_main()
    if hwnd and not START_MIN:       # a second autostart (--minimized) must not pop the window up
        u.ShowWindow(hwnd, 5 if not u.IsIconic(hwnd) else 9)   # SW_SHOW / SW_RESTORE (also un-hides a tray-hidden window)
        u.SetForegroundWindow(hwnd)
    return False


def _webview2_ok() -> bool:
    import winreg
    guid = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    for root, sub in ((winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients" + "\\" + guid),
                      (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\EdgeUpdate\Clients" + "\\" + guid),
                      (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\EdgeUpdate\Clients" + "\\" + guid)):
        try:
            with winreg.OpenKey(root, sub) as k:
                if winreg.QueryValueEx(k, "pv")[0] not in ("", "0.0.0.0"):
                    return True
        except OSError:
            pass
    return False


def main() -> None:
    global _window
    _wait_prev_instance()
    if FROZEN:
        if not _single_instance():
            return
        if not _webview2_ok():
            ctypes.windll.user32.MessageBoxW(0, "MuHae needs the Microsoft Edge WebView2 Runtime.\n\nDownload it for free at:\nhttps://go.microsoft.com/fwlink/p/?LinkId=2124703\n\nThen open MuHae again.", "MuHae", 0x10)
            return
    try:   # kelompokkan di taskbar sebagai aplikasi sendiri, bukan "Python"
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("MuHae.App")
    except Exception:
        pass
    try:   # crash-loop bookkeeping and queued recovery actions must never be able to stop the app from opening
        muhae_recovery.begin_start(FORCE_SAFE)
        muhae_recovery.apply_shell_pending(DATA)
    except Exception:
        traceback.print_exc()
    threading.Thread(target=_boot, args=(True,), daemon=True).start()      # the server starts while the window is still being created
    webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True
    webview.settings["ALLOW_DOWNLOADS"] = True      # lyric card and settings export: opens a Save As dialog
    _window = webview.create_window(
        "MuHae", html=_splash("Starting MuHae", "starting the backend..."), js_api=Api(),
        width=1280, height=820, min_size=(MIN_W, MIN_H), frameless=True, easy_drag=False,
        background_color="#0b0b0d", text_select=True,
    )
    _window.events.closed += lambda: _exit()
    _window.events.shown += _set_icon
    if FROZEN:
        _sync_startup_path()
    _start_tray()
    threading.Thread(target=_watch_restore, daemon=True).start()
    threading.Thread(target=_watch_state, daemon=True).start()
    threading.Thread(target=_watch_backend, daemon=True).start()
    threading.Thread(target=_wd.run, daemon=True).start()
    os.makedirs(DATA, exist_ok=True)
    # appended to pywebview's own flags (last --disable-features wins, so ElasticOverscroll is repeated); no autofill/translate/SmartScreen/sync work for a music app
    extra = "--disable-features=ElasticOverscroll,Translate,msSmartScreenProtection,AutofillServerCommunication,msEdgeSync --disable-sync --no-pings"
    os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (os.environ.get("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "") + " " + extra).strip()
    # development build: DevTools on F12 / Ctrl+Shift+I; it only opens by itself with JOJU_DEBUG set. The exe stays locked.
    webview.settings["OPEN_DEVTOOLS_IN_DEBUG"] = bool(os.environ.get("JOJU_DEBUG"))
    webview.start(debug=not FROZEN or bool(os.environ.get("JOJU_DEBUG")), private_mode=False, storage_path=DATA)


def _report(err: str) -> None:
    """pythonw tidak punya konsol: tulis ke berkas dan tampilkan kotak pesan agar galat tidak senyap."""
    try:
        with open(os.path.join(muhae_paths.LOG_DIR, "webview_app_error.log"), "w", encoding="utf-8") as f:
            f.write(err)
        ctypes.windll.user32.MessageBoxW(0, err[-900:], "MuHae failed to open", 0x10)
    except Exception:
        pass


if __name__ == "__main__":
    try:
        main()
    except Exception:
        import traceback
        _report(traceback.format_exc())
        raise
