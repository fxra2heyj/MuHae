<div align="center">

<img src="static/icons/icon-512.png" alt="MuHae" width="96" height="96">

# MuHae

**Your music, your experience.**

A free YouTube Music desktop app for Windows 10 and 11, with synced lyrics, a karaoke mode and a look you can make your own.

[![Release](https://img.shields.io/github/v/release/fxra2heyj/MuHae?include_prereleases&style=flat-square&label=release&color=fa2d48&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/fxra2heyj/MuHae/total?style=flat-square&label=downloads&color=2c2c2e&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2c2c2e?style=flat-square&labelColor=1c1c1e)
[![License](https://img.shields.io/badge/license-GPLv3-2c2c2e?style=flat-square&labelColor=1c1c1e)](LICENSE)

<br>

<img src="docs/screenshots/home.webp" alt="MuHae Home with K-pop songs and the compact mini player" width="860">

</div>

<br>

> MuHae is still in development. It is usable day to day, but some parts are rough and may change.

## Lyrics on top of everything

<div align="center">
<img src="docs/screenshots/mini-lyrics.avif" alt="The always-on-top mini player as a glass capsule that changes shape with every lyrics line and bends the page behind it" width="860">
</div>

<br>

The mini player stays above your other windows and can turn into a liquid glass capsule with the line being sung. It grows and shrinks with every line, bends whatever is on the screen behind it, and switches to dark or light text so it stays readable. Point at it for the controls.

- **Open it** from the tray menu, then press the lyrics button.
- **Your screen stays on your PC.** The picture behind the glass is only used to draw it, never saved or sent.
- **Not in screenshots.** Windows leaves the see-through mini player out of screenshots and screen sharing. Turn off **See-through mini player** in Settings to show it there.

## Install

1. Download `MuHae-Setup-0.7.1.exe` from the [Releases](https://github.com/fxra2heyj/MuHae/releases/latest) page.
2. Run it. No admin rights and no Python needed.
3. Open MuHae from the Start menu and play something.

Windows SmartScreen may warn about the installer because it is not code-signed yet. Choose **More info**, then **Run anyway**. MuHae uses Microsoft Edge WebView2, which comes with Windows 11 and is checked for on Windows 10.

## Sing along

<div align="center">
<img src="docs/screenshots/karaoke.webp" alt="Karaoke mode in the full-screen player, with the microphone and the vocal slider above the lyrics" width="860">
</div>

<br>

Press the microphone in the full-screen player and MuHae lowers the lead vocals of the song that is playing. A slider sets how much of the voice stays, and the lyrics switch to the Karaoke style.

- **It runs on your PC.** An AI model separates the voice. The song is not uploaded anywhere.
- **The first time downloads 95 MB**, by itself or from Settings, Playback. It takes about 163 MB on disk and can be removed there.
- **The song keeps playing** while the voice is separated, then changes over without a break. The next song is prepared in advance.
- **What to expect:** vocals get much quieter but do not vanish, most of all in layered choruses. Songs can be up to 15 minutes long, and slow PCs use a lighter method that removes less.

## Make it yours

<div align="center">
<img src="docs/screenshots/lyrics.webp" alt="Six lyrics styles: Poster, Kinetic, Story, Karaoke, Neon and Handwritten" width="860">
</div>

<br>

| What | Your options |
|---|---|
| **Lyrics style** | Classic, Poster, Kinetic, Story, Handwritten, Typewriter, Karaoke, Neon and Chat. The color comes from the album cover. |
| **Lyrics text** | Size, spacing, alignment, romanization, translation and which lyrics source comes first. |
| **Visualizer** | Nine styles around the cover that follow the kick drum, with presets and a live preview. |
| **Mini player** | Floating or docked, compact, corner radius, tint and cover pulse. It can also stay on top of other windows and show the lyrics there. |
| **Theme** | Gray or OLED black, optional Liquid Glass, and your own app name and logo. |
| **Sound** | 10-band equalizer, crossfade, loudness normalization and Spatial Audio. |
| **Discord status** | Your own text with templates and presets. |
| **Performance** | Auto, Full, Balanced or Lite, and a frame rate from 30 fps up to your display's refresh rate. |

<div align="center">
<img src="docs/screenshots/styles.webp" alt="Choosing a lyrics style in the full-screen player" width="860">
</div>

## Features

<table>
<tr>
<td width="50%"><img src="docs/screenshots/player.webp" alt="Full-screen player with synced Korean lyrics"></td>
<td width="50%"><img src="docs/screenshots/category.webp" alt="The K-Pop category page, opened from Search"></td>
</tr>
<tr>
<td valign="top"><b>Lyrics that follow the singing</b><br>Syllable by syllable, from 14 sources, with translation and with romanization for Korean and Japanese.</td>
<td valign="top"><b>Something new to play</b><br>Genres, moods and moments, each with its own songs, playlists and albums.</td>
</tr>
</table>

- **Full-screen player** with a background in the album's colors, animated covers when the album has one, and the visualizer, sleep timer and equalizer behind one button.
- **Queue** with shuffle, repeat, autoplay and a sleep timer.
- **Artist pages** with the artist's own logo and moving background from Apple Music, when available.
- **Lyric cards** that turn lyric lines into a picture you can share.
- **Offline downloads**, and a command palette on **Ctrl+K**.
- **Windows taskbar buttons** for previous, play and next.
- **Google sign-in** to bring your playlists and library. MuHae also works without an account.
- **Recovery** when something goes wrong: reload, safe mode or a session reset, under Settings, Recovery.

## Getting started

1. Search for a song, or start from Home.
2. Click the cover in the bottom bar to open the full-screen player and lyrics.
3. Sign in with Google under Settings, Account and Integrations to bring your playlists.
4. Press the microphone above the lyrics in the full-screen player to sing along.
5. Pick a lyrics style with the sliders button above the lyrics, and change the rest under Settings, Appearance.

## FAQ

<details>
<summary>Is MuHae free?</summary>

Yes. It is free and open source under the GNU GPLv3. It plays music from YouTube Music and sells nothing.
</details>

<details>
<summary>Where is my data stored?</summary>

Settings, your login session and caches stay on your computer, in `%LOCALAPPDATA%\MuHae`. Nothing is sent to a MuHae server.
</details>

<details>
<summary>Karaoke mode is slow or uses a lot of disk space.</summary>

MuHae separates the voice on the graphics card when it is fast enough (DirectX 12), which takes well under a minute per song. Otherwise the processor does it, in about two minutes on a 12-thread PC and longer on older ones. Settings, Playback shows which one is used. Finished songs are kept, up to about 1.5 GB, so they start at once next time. Clear them or remove the AI model under Settings, Playback.
</details>

<details>
<summary>A song will not play. What can I do?</summary>

MuHae plays exactly the song you click. If YouTube changes how it serves audio, playback can fail until a new release is out. Check [Releases](https://github.com/fxra2heyj/MuHae/releases) for an update.
</details>

<details>
<summary>The app froze or will not open.</summary>

Open Settings, Recovery if you can reach it, or start MuHae with `--safe` (or choose Restart in safe mode from the tray menu). Safe mode skips the saved session and turns the heavy effects off. After three failed starts in a row, MuHae enters safe mode on its own.
</details>

## Development

### Requirements

- Windows 10 or 11
- [Python](https://www.python.org/downloads/) 3.11 to 3.15 (tick **Add python.exe to PATH** in the installer). Older versions get an outdated yt-dlp that can no longer play songs.
- [Git](https://git-scm.com/download/win)
- [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), only on Windows 10. Windows 11 already has it.

Node.js, FFmpeg and Discord are not needed. Node.js is only used by the `tests/check_*.js` scripts.

### Run the desktop app

```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```

The first run creates `.venv` and installs the dependencies, which can take a few minutes. After `git pull`, run the same file again: it installs anything new by itself. Add `--safe` to start in safe mode.

### Run in the browser

Without the desktop window, using the server directly:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py
```

Then open <http://127.0.0.1:5001>. Press **Ctrl+C** in the terminal to stop it. The window controls, tray and Google sign-in window only exist in the desktop app.

### Settings and data

Nothing needs configuring. To change a default, copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `MUHAE_PORT` | Server port, `5001` by default. Set it in the terminal instead of `.env` for the desktop app. |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Optional, for signing in with your own Google OAuth client. |

When run from source, settings, caches and logs are kept in the project folder and ignored by Git. Set `MUHAE_DATA` to keep them somewhere else.

### Tests

```powershell
.venv\Scripts\python tests\test_rpc_queue.py
node tests\check_settings.js
```

Each file in `tests/` is a plain script that runs on its own and fails with an error.

### Troubleshooting

| Problem | Fix |
|---|---|
| **Internal Server Error**, or changes do not show up | An older MuHae is still running, often from a folder you moved or deleted. Quit it from the tray, or end `python.exe` in Task Manager, then start again. |
| `port 5001 is already in use` | Same as above, or use another port: `$env:MUHAE_PORT=5055` before starting. |
| `The Python package '...' is missing` | Install the dependencies with the `.venv` command shown above, and start with `.venv\Scripts\python`, not `python`. |
| Songs do not play | Update yt-dlp: `.venv\Scripts\python -m pip install -U yt-dlp`. |
| The window does not open | Check `muhae_backend.log` and `webview_app_error.log` in the project folder. |

If it still fails, open an [issue](https://github.com/fxra2heyj/MuHae/issues) with the error text and your `python --version`.

### Build the installer

See [RELEASING.md](docs/RELEASING.md).

### Project layout

```
webview_app.py         desktop window, tray and watchdog (app entry point)
server.py              Flask app entry point: pages and API
muhae/                 backend package
  engine.py            YouTube Music engine (yt-dlp, ytmusicapi, lyrics)
  routes.py            search, stream, lyrics, playlists, RPC
  library.py           Recently Played, Artists, Albums, New
  motion.py            animated covers and artist visuals (Apple Music)
  karaoke.py           karaoke mode: downloads the AI model and separates vocals
  recovery.py          crash-loop detection, safe mode, self-repair
  discord_rpc.py       Discord Rich Presence
templates/ static/     interface (HTML, CSS, JS)
packaging/             PyInstaller spec, Inno Setup script, build.ps1
tests/                 tests (plain scripts)
```

## Credits

| Project | Used for | License |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Audio streaming | Unlicense |
| [ytmusicapi](https://github.com/sigma67/ytmusicapi) | YouTube Music catalog and account | MIT |
| [ybouane/liquidglass](https://github.com/ybouane/liquidglass) | Optional liquid glass engine | MIT |
| [UVR-MDX-NET Karaoke 2](https://huggingface.co/AI4future/RVC) | Vocal separation model, downloaded on first use | MIT |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | Runs the model, downloaded on first use | MIT |
| [NumPy](https://github.com/numpy/numpy) | Audio maths for the model, downloaded on first use | BSD-3-Clause |
| [am-lyrics](https://github.com/uimaxbai/am-lyrics) | Lyrics view | MPL-2.0 |
| [Ammit](https://github.com/CappyT/ammit) | List of AI artists, downloaded when the AI song filter is on | GPL-3.0 |
| [hls.js](https://github.com/video-dev/hls.js) | HLS playback | Apache-2.0 |
| [SF Pro Display](https://developer.apple.com/fonts/) | Interface typeface (used from your system fonts) | Apple Inc. |

MuHae is not affiliated with YouTube, Google, Apple or Discord. Please use it in line with each service's terms.

## Contributors

[JoeeJu](https://github.com/fxra2heyj) owns and develops MuHae. [Claude](https://claude.com) (Anthropic) helps as an AI pair programmer.

<div align="center">

[![Star History Chart](https://api.star-history.com/chart?repos=fxra2heyj/MuHae&type=date&legend=top-left)](https://www.star-history.com/?repos=fxra2heyj%2FMuHae&type=date&legend=top-left)

Copyright © 2026 [JoeeJu/Haeju](https://github.com/fxra2heyj). MuHae is free software under the [GNU General Public License v3.0](LICENSE), without any warranty. Versions up to 0.5.1 were released under the MIT License.

</div>
