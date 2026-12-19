# PyInstaller: onedir, windowed. Build: .\build.ps1
from PyInstaller.utils.hooks import collect_submodules, collect_data_files

hidden = (collect_submodules("yt_dlp") + collect_submodules("ytmusicapi") + collect_submodules("webview.platforms")
          + ["pystray._win32", "simple_websocket", "engineio.async_drivers.threading", "PIL._tkinter_finder"])
hidden = [h for h in hidden if "_tkinter" not in h]

a = Analysis(
    ["webview_app.py"],
    pathex=["."],
    datas=[("templates", "templates"), ("static", "static")]
    + sum((collect_data_files(m) for m in ("ytmusicapi", "pykakasi", "kroman", "webview", "yt_dlp", "certifi")), []),
    hiddenimports=hidden + ["server", "routes", "library", "muhae_engine", "muhae_google_oauth",
                            "muhae_discord_rpc", "muhae_lyrics_ttml", "muhae_lyrics_hub", "muhae_account", "updater", "muhae_motion", "muhae_care", "ytdlp_compat", "muhae_paths"],
    excludes=["tkinter", "test", "unittest", "pytest", "numpy", "matplotlib", "discord", "web_dashboard", "IPython"],
    noarchive=False,   # bytecode di PYZ, tanpa .py
)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="MuHae", console=False,
          icon="static/icons/app.ico", version="version_info.txt", upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name="MuHae", upx=False)


