"""Desktop shell side of the recovery system: watches the page heartbeat and, when the page freezes or never boots,
asks the user what to do with a native dialog that does not depend on the frozen page."""
from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import json
import os
import subprocess
import threading
import time
import urllib.request

from muhae import paths as muhae_paths
from muhae import recovery as muhae_recovery

FREEZE_S = float(os.environ.get("MUHAE_FREEZE_S", "12"))      # no heartbeat this long while the window is visible = frozen
BOOT_S = float(os.environ.get("MUHAE_BOOT_S", "20"))          # app scripts did not finish booting this long after the page loaded
RELOAD, SAFE, RESET, WAIT = 101, 102, 103, 104
AUTO = {"reload": RELOAD, "safe": SAFE, "reset": RESET, "wait": WAIT}


def log(msg: str) -> None:
    try:
        with open(os.path.join(muhae_paths.LOG_DIR, "recovery.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("[%Y-%m-%d %H:%M:%S] ") + msg + "\n")
    except OSError:
        pass


def fetch_state(base: str) -> dict | None:
    try:
        with urllib.request.urlopen(base + "api/muhae/health/state", timeout=1.5) as r:
            return json.loads(r.read())
    except Exception:
        return None


# ---------------------------------------------------------------- native dialog (TaskDialog with MessageBox fallback)
class _BTN(ctypes.Structure):
    _pack_ = 1
    _fields_ = [("id", ctypes.c_int), ("text", ctypes.c_wchar_p)]


class _CFG(ctypes.Structure):
    _pack_ = 1
    _fields_ = [("cbSize", ctypes.c_uint), ("hwndParent", ctypes.c_void_p), ("hInstance", ctypes.c_void_p), ("dwFlags", ctypes.c_uint),
                ("dwCommonButtons", ctypes.c_uint), ("pszWindowTitle", ctypes.c_wchar_p), ("hMainIcon", ctypes.c_void_p),
                ("pszMainInstruction", ctypes.c_wchar_p), ("pszContent", ctypes.c_wchar_p), ("cButtons", ctypes.c_uint),
                ("pButtons", ctypes.POINTER(_BTN)), ("nDefaultButton", ctypes.c_int), ("cRadioButtons", ctypes.c_uint),
                ("pRadioButtons", ctypes.c_void_p), ("nDefaultRadioButton", ctypes.c_int), ("pszVerificationText", ctypes.c_wchar_p),
                ("pszExpandedInformation", ctypes.c_wchar_p), ("pszExpandedControlText", ctypes.c_wchar_p),
                ("pszCollapsedControlText", ctypes.c_wchar_p), ("hFooterIcon", ctypes.c_void_p), ("pszFooter", ctypes.c_wchar_p),
                ("pfCallback", ctypes.c_void_p), ("lpCallbackData", ctypes.c_ssize_t), ("cxWidth", ctypes.c_uint)]


_CB = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t, ctypes.c_ssize_t)


def prompt(title: str, head: str, body: str, still_frozen, auto_after: float = 90.0) -> int:
    """Four-choice dialog. Closes itself (as Keep waiting) when the page comes back or nobody answers for auto_after seconds."""
    t = os.environ.get("MUHAE_WATCHDOG_AUTO")
    if t in AUTO:                                         # test hook: skip the dialog
        return AUTO[t]
    started = time.time()

    def cb(hwnd, msg, wparam, lparam, data):
        if msg == 0:                                      # TDN_CREATED: keep it above the (frozen) app window
            ctypes.windll.user32.SetWindowPos(hwnd, ctypes.c_void_p(-1), 0, 0, 0, 0, 0x0001 | 0x0002)
        elif msg == 4 and (not still_frozen() or time.time() - started > auto_after):     # TDN_TIMER
            ctypes.windll.user32.SendMessageW(hwnd, 0x466, WAIT, 0)                    # TDM_CLICK_BUTTON
        return 0
    try:
        labels = [(RELOAD, "Reload app\nTry the page again. Recommended."), (SAFE, "Restart in safe mode\nOpen MuHae with effects and your last queue off."),
                  (RESET, "Reset session and restart\nForget the saved queue and current song. Playlists and likes stay."), (WAIT, "Keep waiting\nGive the app more time.")]
        btns = (_BTN * 4)(*[_BTN(i, s) for i, s in labels])
        cfg = _CFG()
        cfg.cbSize = ctypes.sizeof(cfg)
        cfg.dwFlags = 0x8 | 0x10 | 0x800                   # allow cancel, command links, timer callback
        cfg.pszWindowTitle, cfg.pszMainInstruction, cfg.pszContent = title, head, body
        cfg.hMainIcon = 0xFFFF                             # TD_WARNING_ICON
        cfg.cButtons, cfg.pButtons, cfg.nDefaultButton = 4, btns, RELOAD
        cbf = _CB(cb)                                      # must stay referenced while the dialog is open
        cfg.pfCallback = ctypes.cast(cbf, ctypes.c_void_p).value
        out = ctypes.c_int(0)
        hr = ctypes.windll.comctl32.TaskDialogIndirect(ctypes.byref(cfg), ctypes.byref(out), None, None)
        if hr == 0 and out.value in (RELOAD, SAFE, RESET, WAIT):
            return out.value
        if hr == 0:
            return WAIT
    except Exception:
        pass
    r = ctypes.windll.user32.MessageBoxW(0, f"{head}\n\n{body}\n\nYes: Reload app\nNo: Restart in safe mode\nCancel: Keep waiting", title, 0x3 | 0x30 | 0x1000 | 0x40000)
    return {6: RELOAD, 7: SAFE}.get(r, WAIT)


# ---------------------------------------------------------------- helpers for the reload ladder
def renderer_pids(profile_dir: str) -> list[int]:
    """WebView2 renderer processes that belong to this app's profile folder."""
    needle = profile_dir.replace("'", "''")
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -like '*--type=renderer*' "
          f"-and $_.CommandLine -like '*{needle}*' }} | ForEach-Object {{ $_.ProcessId }}")
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps], capture_output=True, text=True, timeout=15,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
        return [int(x) for x in out.split() if x.isdigit()]
    except Exception:
        return []


def kill_pids(pids: list[int]) -> None:
    log(f"killing renderer processes {pids}")
    for p in pids:
        subprocess.run(["taskkill", "/PID", str(p), "/F"], capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


class Watchdog:
    """h: object with base (URL), visible(), navigate(url), restart(safe), quitting(), kill_renderers()."""

    def __init__(self, h):
        self.h, self.load_t, self.on_recovery, self.boot_flagged, self.visible_since, self.rec_gen = h, time.time(), False, False, None, None

    def note_load(self, recovery_page: bool = False) -> None:
        self.load_t, self.on_recovery, self.boot_flagged, self.visible_since = time.time(), recovery_page, False, None
        self.rec_gen = (fetch_state(self.h.base) or {}).get("gen") if recovery_page else None

    def _age(self, st: dict) -> float:
        now = time.time()
        a = st.get("hb_age")
        return min(now - self.load_t, a if a is not None else 1e9)

    def _recovered(self, gen0) -> bool:
        st = fetch_state(self.h.base)
        return bool(st) and st.get("hb_age") is not None and st["hb_age"] < 4 and st.get("gen") != gen0

    def _fresh_url(self) -> str:
        return f"{self.h.base}?r={int(time.time())}"     # WebView2 ignores a navigation to the exact URL it already has

    def _alive(self) -> bool:
        st = fetch_state(self.h.base)
        return bool(st) and st.get("hb_age") is not None and st["hb_age"] < 4

    def _wait_recovered(self, gen0, secs: float) -> bool:
        end = time.time() + secs
        while time.time() < end:
            if self._recovered(gen0):
                return True
            time.sleep(0.5)
        return False

    def reload(self) -> None:
        """Reload ladder: navigate again, then kill the page's renderer process, then restart the whole app in safe mode."""
        st = fetch_state(self.h.base) or {}
        gen0 = st.get("gen")
        log("reload: navigating again")
        self.h.navigate(self._fresh_url())
        self.note_load()
        if self._wait_recovered(gen0, 8):
            return
        log("reload: still stuck, killing the renderer process")
        self.h.kill_renderers()
        time.sleep(1.0)
        self.h.navigate(self._fresh_url())
        self.note_load()
        if self._wait_recovered(gen0, 10):
            return
        log("reload: still stuck, restarting the app in safe mode")
        self.h.restart(True)

    def handle(self, choice: int) -> None:
        if choice == RELOAD:
            muhae_recovery.mark_frozen()                           # the song being restored (if any) is skipped by the reloaded page
            self.reload()
        elif choice == SAFE:
            muhae_recovery.mark_frozen()
            muhae_recovery.update(lambda s: s.update(safe=True, why="frozen"))
            self.h.restart(True)
        elif choice == RESET:
            muhae_recovery.mark_frozen()
            muhae_recovery.do_action("reset_session")
            self.h.restart(False)

    def tick(self) -> None:
        st = fetch_state(self.h.base)
        now = time.time()
        if not st:
            return
        if self.on_recovery:             # the plain recovery page does not beat: resume watching once the app page is back
            if st.get("hb_age") is not None and st["hb_age"] < 3 and st.get("gen") != self.rec_gen:
                self.note_load()
            return
        if not st.get("ready") and not st.get("booted") and not self.boot_flagged and now - self.load_t > BOOT_S:
            self.boot_flagged = True
            log("page did not finish booting: opening the recovery page")
            muhae_recovery.mark_frozen(False)
            self.h.navigate(self.h.base + "recovery?why=boot")
            self.note_load(True)
            return
        if not self.h.visible():
            self.visible_since = None
            return
        self.visible_since = self.visible_since or now
        if self._age(st) > FREEZE_S and now - self.visible_since > FREEZE_S + 2:
            muhae_recovery.mark_frozen(False)
            log(f"page frozen: no heartbeat for {self._age(st):.0f}s")
            choice = prompt("MuHae", "MuHae stopped responding", "The window is not answering. Nothing is lost: pick how to get it back.",
                            lambda: not self._alive() and not self.h.quitting())
            if choice == WAIT:
                if self._alive() and st.get("booted"):
                    muhae_recovery.mark_ready()                       # it came back by itself: this run is healthy after all
                time.sleep(FREEZE_S)
                self.visible_since = time.time() - FREEZE_S           # ask again if it is still frozen after a short grace
            else:
                self.handle(choice)

    def run(self) -> None:
        time.sleep(5)
        while not self.h.quitting():
            time.sleep(2)
            try:
                self.tick()
            except Exception:
                pass
