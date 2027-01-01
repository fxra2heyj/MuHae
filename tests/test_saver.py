"""Power saver: what counts as another program in full screen. Run: python tests/test_saver.py   (Windows; its windows are never shown)"""
import ctypes
import os
import sys
import tempfile

os.environ.setdefault("MUHAE_DATA", tempfile.mkdtemp(prefix="muhae_test_"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import webview_app as w

u, POPUP, CAPTION = ctypes.windll.user32, 0x80000000, 0x00CF0000
x, y = u.GetSystemMetrics(0), u.GetSystemMetrics(1)


def check(style, *rect):
    h = u.CreateWindowExW(0, "Static", "t", style, *rect, None, None, None, None)
    try:
        return w._fills_screen(h)
    finally:
        u.DestroyWindow(h)


assert check(POPUP, 0, 0, x, y), "a borderless window over the whole screen"
assert not check(POPUP, 0, 0, x, y - 40), "the taskbar is still visible"
assert not check(CAPTION, 60, 60, 800, 600)
assert not w._fills_screen(u.FindWindowW("Progman", None)) and not w._fills_screen(0), "the desktop is not an app"
real = u.GetForegroundWindow
mine = u.CreateWindowExW(0, "Static", "t", POPUP, 0, 0, x, y, None, None, None, None)
try:
    u.GetForegroundWindow = lambda: mine
    assert not w._other_fullscreen(), "MuHae's own full screen"
finally:
    u.GetForegroundWindow = real
    u.DestroyWindow(mine)
print("PASS")
