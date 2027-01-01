# Developing MuHae

How to run MuHae from source, test it and build the installer. To just use the app, [download it](https://github.com/fxra2heyj/MuHae/releases/latest).

## Requirements

- Windows 10 or 11
- [Python](https://www.python.org/downloads/) 3.11 to 3.15 (tick **Add python.exe to PATH** in the installer). Older versions get an outdated yt-dlp that can no longer play songs.
- [Git](https://git-scm.com/download/win)
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), only on Windows 10. Windows 11 already has it.

Node.js, FFmpeg and Discord are not needed. Node.js is only used by the `tests/check_*.js` scripts.

## Run the desktop app

```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```

The first run creates `.venv` and installs the dependencies, which can take a few minutes. After `git pull`, run the same file again: it installs anything new by itself. Add `--safe` to start in safe mode.

## Run in the browser

Without the desktop window, using the server directly:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py
```

Then open <http://127.0.0.1:5001>. Press **Ctrl+C** in the terminal to stop it. The window controls, tray and Google sign-in window only exist in the desktop app.

## Settings and data

Nothing needs configuring. To change a default, copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `MUHAE_PORT` | Server port, `5001` by default. Set it in the terminal instead of `.env` for the desktop app. |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Optional, for signing in with your own Google OAuth client. |

When run from source, settings, caches and logs are kept in the project folder and ignored by Git. Set `MUHAE_DATA` to keep them somewhere else.

## Tests

```powershell
.venv\Scripts\python tests\test_rpc_queue.py
node tests\check_settings.js
```

Each file in `tests/` is a plain script that runs on its own and fails with an error.

## Troubleshooting

| Problem | Fix |
|---|---|
| **Internal Server Error**, or changes do not show up | An older MuHae is still running, often from a folder you moved or deleted. Quit it from the tray, or end `python.exe` in Task Manager, then start again. |
| `port 5001 is already in use` | Same as above, or use another port: `$env:MUHAE_PORT=5055` before starting. |
| `The Python package '...' is missing` | Install the dependencies with the `.venv` command shown above, and start with `.venv\Scripts\python`, not `python`. |
| Songs do not play | Update yt-dlp: `.venv\Scripts\python -m pip install -U yt-dlp`. |
| The window does not open | Check `muhae_backend.log` and `webview_app_error.log` in the project folder. |

If it still fails, open an [issue](https://github.com/fxra2heyj/MuHae/issues) with the error text and your `python --version`.

## Build the installer

See [RELEASING.md](RELEASING.md).

## Project layout

```
webview_app.py         desktop window, tray and watchdog (app entry point)
server.py              Flask app entry point: pages and API
muhae/                 backend package
  engine.py            YouTube Music engine (yt-dlp, ytmusicapi, lyrics)
  routes.py            search, stream, lyrics, playlists, RPC
  library.py           Recently Played, Artists, Albums, New
  ai_filter.py         hides and skips songs made with AI
  hidden.py            songs and artists marked "Not interested"
  yt_playlists.py      edits playlists in the YouTube Music account
  spotify.py           Spotify import: matches songs, writes local playlists
  spotify_window.py    reads playlists in Spotify's web player
  listenbrainz.py      scrobbling with an offline queue
  connect.py           encrypted secrets and same-origin check for both
  motion.py            animated covers and artist visuals (Apple Music)
  karaoke.py           karaoke mode: downloads the AI model and separates vocals
  recovery.py          crash-loop detection, safe mode, self-repair
  discord_rpc.py       Discord Rich Presence
templates/ static/     interface (HTML, CSS, JS)
packaging/             PyInstaller spec, Inno Setup script, build.ps1
tests/                 tests (plain scripts)
```
