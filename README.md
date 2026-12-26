<div align="center">

<img src="static/icons/icon-512.png" alt="MuHae" width="96" height="96">

# MuHae

YouTube Music for your Windows desktop, with synced lyrics and an Apple Music feel.

[![Release](https://img.shields.io/github/v/release/fxra2heyj/MuHae?include_prereleases&style=flat-square&label=release&color=fa2d48&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/fxra2heyj/MuHae/total?style=flat-square&label=downloads&color=2c2c2e&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2c2c2e?style=flat-square&labelColor=1c1c1e)
[![License](https://img.shields.io/badge/license-MIT-2c2c2e?style=flat-square&labelColor=1c1c1e)](LICENSE)

<br>

<img src="docs/screenshots/home.jpg" alt="MuHae Home" width="860">

</div>

<br>

> MuHae is still in alpha. It is usable day to day, but some parts are rough and may change.

## Install

1. Download `MuHae-Setup-0.2.2-alpha.exe` from the [Releases](https://github.com/fxra2heyj/MuHae/releases/latest) page.
2. Run it. No admin rights and no Python needed.
3. Open MuHae from the Start menu and play something.

Windows SmartScreen may warn about the installer because it is not code-signed yet. Choose **More info**, then **Run anyway**. MuHae uses Microsoft Edge WebView2, which comes with Windows 11 and is checked for on Windows 10.

## What it does

**Listening**
- A floating mini player and a full-screen player with a background that follows the album colors.
- An audio visualizer around the cover in full screen that follows the kick drum: nine styles, presets including **Bass**, a live preview and its own settings page.
- A compact mini player with its own options (tint, cover pulse and compact mode are off by default).
- Queue, shuffle, repeat, autoplay, sleep timer, crossfade, a 10-band equalizer and loudness normalization.
- Artist, album and playlist pages, a command palette on **Ctrl+K**, and offline downloads.

**Artist pages**
- The artist's own name logo and a moving background from Apple Music, when it has them.
- A soft ambient light in the artist's colors that carries into the sidebar.

**Lyrics**
- Syllable-synced lyrics that are ready as soon as a song starts, from 14 providers that you can order in Settings.
- Translation, and romanization for Korean and Japanese.
- A **Lyric Sources** menu in the player, and romanization shown only for non-Latin lines.
- Lyrics and the queue open in a side panel over the page, so the layout behind it stays put.

**Your account**
- Sign in with Google to bring your playlists and library.
- Discord Rich Presence with a template editor and presets.

**Appearance and performance**
- Gray and OLED black themes, SF Pro Display, an optional liquid glass effect, and your own app name and logo.
- A performance mode (Auto, Full, Balanced, Lite) and a frame rate setting, from 30 fps up to your display's refresh rate. Auto lowers effects by itself on slower machines.

**Recovery**
- If the app freezes or fails to start, it offers to reload, restart in safe mode, or reset the session. You can also reach these under Settings, Recovery, or on the `/recovery` page.

## Getting started

1. Search for a song, or start from Home.
2. Click the cover in the bottom bar to open the full-screen player and lyrics.
3. Sign in with Google under Settings, Account and Integrations to bring your playlists.
4. Adjust the look under Settings, Appearance.

## FAQ

<details>
<summary>Is MuHae free?</summary>

Yes. It is free and open source under the MIT license. It plays music from YouTube Music and sells nothing.
</details>

<details>
<summary>Where is my data stored?</summary>

Settings, your login session and caches stay on your computer, in `%LOCALAPPDATA%\MuHae`. Nothing is sent to a MuHae server.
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

Requires Python 3.10 or newer and the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```

Dependencies install on first launch. To run without the desktop window, use `python server.py` and open `http://127.0.0.1:5001`. See [RELEASING.md](docs/RELEASING.md) to build the installer.

```
webview_app.py         desktop window, tray and watchdog (app entry point)
server.py              Flask app entry point: pages and API
muhae/                 backend package
  engine.py            YouTube Music engine (yt-dlp, ytmusicapi, lyrics)
  routes.py            search, stream, lyrics, playlists, RPC
  library.py           Recently Played, Artists, Albums, New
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
| [am-lyrics](https://github.com/uimaxbai/am-lyrics) | Lyrics view | MPL-2.0 |
| [hls.js](https://github.com/video-dev/hls.js) | HLS playback | Apache-2.0 |
| [SF Pro Display](https://developer.apple.com/fonts/) | Interface typeface (used from your system fonts) | Apple Inc. |

MuHae is not affiliated with YouTube, Google, Apple or Discord. Please use it in line with each service's terms.

## Contributors

[JoeeJu](https://github.com/fxra2heyj) owns and develops MuHae. [Claude](https://claude.com) (Anthropic) helps as an AI pair programmer.

<div align="center">

[![Star History Chart](https://api.star-history.com/chart?repos=fxra2heyj/MuHae&type=date&legend=top-left)](https://www.star-history.com/?repos=fxra2heyj%2FMuHae&type=date&legend=top-left)

MIT License · [JoeeJu](https://github.com/fxra2heyj)

</div>
