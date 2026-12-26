# PyInstaller: onedir, windowed. Build: .\packaging\build.ps1
import os
import sys
from PyInstaller.utils.hooks import collect_submodules, collect_data_files

ROOT = os.path.dirname(SPECPATH)
sys.path.insert(0, ROOT)   # so collect_submodules("muhae") finds the package

hidden = (collect_submodules("yt_dlp") + collect_submodules("ytmusicapi") + collect_submodules("webview.platforms")
          + ["pystray._win32", "simple_websocket", "engineio.async_drivers.threading", "PIL._tkinter_finder"])
hidden = [h for h in hidden if "_tkinter" not in h]

a = Analysis(
    [os.path.join(ROOT, "webview_app.py")],
    pathex=[ROOT],
    datas=[(os.path.join(ROOT, "templates"), "templates"), (os.path.join(ROOT, "static"), "static")]
    + sum((collect_data_files(m) for m in ("ytmusicapi", "pykakasi", "kroman", "webview", "yt_dlp", "certifi")), []),
    hiddenimports=hidden + collect_submodules("muhae") + ["server"],
    excludes=["tkinter", "test", "unittest", "pytest", "numpy", "matplotlib", "discord", "web_dashboard", "IPython"],
    noarchive=False,   # bytecode di PYZ, tanpa .py
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="MuHae", console=False,
          icon=os.path.join(ROOT, "static", "icons", "app.ico"), version=os.path.join(SPECPATH, "version_info.txt"), upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="MuHae", upx=False)


