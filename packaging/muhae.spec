# PyInstaller: onedir, windowed. Build: .\packaging\build.ps1
import os
import sys
from PyInstaller.utils.hooks import collect_submodules, collect_data_files

ROOT = os.path.dirname(SPECPATH)
sys.path.insert(0, ROOT)   # so collect_submodules("muhae") finds the package

hidden = (collect_submodules("yt_dlp") + collect_submodules("ytmusicapi") + collect_submodules("webview.platforms")
          + ["pystray._win32", "simple_websocket", "engineio.async_drivers.threading", "PIL._tkinter_finder"])
# The karaoke engine downloads numpy and onnxruntime at run time: keep every stdlib module they import.
hidden += "ast compression.zstd contextvars ctypes datetime dis importlib.machinery importlib.util inspect numbers pickle platform sysconfig textwrap zipfile".split()
# MuHae only plays YouTube: leave yt-dlp's extractors for other sites out (its lazy_extractors list loads each site on demand).
KEEP = ("youtube", "generic", "common", "commonprotocols", "lazy_extractors", "extractors")
hidden = [h for h in hidden if "_tkinter" not in h and "__pyinstaller" not in h
          and not (h.startswith("yt_dlp.extractor.") and h.split(".")[2] not in KEEP)]

a = Analysis(
    [os.path.join(ROOT, "webview_app.py")],
    pathex=[ROOT],
    datas=[(os.path.join(ROOT, "templates"), "templates"), (os.path.join(ROOT, "static"), "static")]
    + sum((collect_data_files(m) for m in ("ytmusicapi", "pykakasi", "kroman", "webview", "yt_dlp", "certifi")), []),
    hiddenimports=hidden + collect_submodules("muhae") + ["server"],
    excludes=["tkinter", "test", "unittest", "pytest", "numpy", "matplotlib", "discord", "web_dashboard", "IPython",
              "yt_dlp.extractor._extractors", "setuptools", "pkg_resources", "PyInstaller", "pefile", "pydoc_data", "_pyrepl",
              "PIL._avif", "PIL._imagingcms"],   # covers are JPEG, PNG or WebP
    noarchive=False,   # bytecode di PYZ, tanpa .py
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="MuHae", console=False,
          icon=os.path.join(ROOT, "static", "icons", "app.ico"), version=os.path.join(SPECPATH, "version_info.txt"), upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="MuHae", upx=False)


