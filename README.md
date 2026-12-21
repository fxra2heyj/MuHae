<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=12,14,30&height=200&section=header&text=MuHae&fontSize=68&fontColor=ffffff&fontAlignY=36&desc=YouTube%20Music%20for%20desktop%2C%20with%20an%20Apple%20Music%20feel&descAlignY=58&descSize=18" alt="MuHae">

<img src="static/icons/icon-512.png" alt="MuHae logo" width="104" height="104">

<br>

[![Release](https://img.shields.io/github/v/release/fxra2heyj/MuHae?include_prereleases&style=for-the-badge&label=release&color=fa2d48&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/fxra2heyj/MuHae/total?style=for-the-badge&label=downloads&color=2c2c2e&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2c2c2e?style=for-the-badge&logo=windows&logoColor=fa2d48&labelColor=1c1c1e)
[![License](https://img.shields.io/badge/license-MIT-2c2c2e?style=for-the-badge&labelColor=1c1c1e)](LICENSE)

<br>

**[Download](#-⬇️-Download-and-install)** &nbsp;·&nbsp; **[Features](#-✨-Features)** &nbsp;·&nbsp; **[Screenshots](#-🎬-Highlights)** &nbsp;·&nbsp; **[FAQ](#-faq)** &nbsp;·&nbsp; **[Development](#-🛠️-Development)**

<br>

<img src="docs/screenshots/player.jpg" alt="MuHae full-screen player playing MANIAC by Stray Kids with synced lyrics" width="880">

<sub>The full-screen player with syllable-synced lyrics. Track: MANIAC, Stray Kids.</sub>

</div>

<br>

> [!NOTE]
> MuHae is still **alpha**. It is usable day to day, but some parts are rough and may change.

## ⬇️ Download and install

<table>
<tr>
<td width="60" align="center"><b>1</b></td>
<td>Open the <a href="https://github.com/fxra2heyj/MuHae/releases/latest"><b>Releases</b></a> page and download <code>MuHae-Setup-0.1.4-alpha.exe</code>.</td>
</tr>
<tr>
<td align="center"><b>2</b></td>
<td>Run the installer. No admin rights and no Python needed.</td>
</tr>
<tr>
<td align="center"><b>3</b></td>
<td>Open <b>MuHae</b> from the Start Menu or desktop shortcut and play your first song.</td>
</tr>
</table>

> [!TIP]
> Windows SmartScreen may show a warning because the installer is not code-signed yet. Choose **More info**, then **Run anyway**. MuHae uses Microsoft Edge WebView2, which ships with Windows 11. The installer checks for it on Windows 10.

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

#### 🎧 Player
A floating mini bar and a full-screen player whose blurred background follows the album's colors. Shuffle, repeat, queue and autoplay.

</td>
<td width="50%" valign="top">

#### 🎤 Synced lyrics
Apple Music style lyrics that fill syllable by syllable, ready the moment a song starts. Pick and order from 14 providers in Settings, Playback, Lyrics. Romanization for Korean and Japanese songs.

</td>
</tr>
<tr>
<td valign="top">

#### 🫧 Live Liquid Glass
Liquid glass with refraction and chromatic aberration that always follows what is underneath. Every parameter has a slider.

</td>
<td valign="top">

#### 🎨 Apple Music style
A **Gray** or **OLED black** theme, the SF Pro Display typeface, and smooth animations throughout.

</td>
</tr>
<tr>
<td valign="top">

#### 👤 Google account
Sign in inside the app for your playlists and library. Your YouTube profile photo and name show in the sidebar.

</td>
<td valign="top">

#### 💾 Offline
Save songs to Downloads and play them without internet.

</td>
</tr>
<tr>
<td valign="top">

#### 🎮 Discord Rich Presence
Show "Listening to" on your Discord profile.

</td>
<td valign="top">

#### 🖥️ A real desktop app
A frameless window with its own controls, a tray icon, and a name and logo you can change.

</td>
</tr>
</table>

## 🎬 Highlights

<table>
<tr>
<td width="50%" align="center" valign="top">
<img src="docs/media/lyrics-syllable.gif" alt="Syllable-synced lyrics" width="100%"><br>
<b>Syllable-synced lyrics</b><br><sub>Every syllable fills as it is sung, with smooth scrolling.</sub>
</td>
<td width="50%" align="center" valign="top">
<img src="docs/media/lyrics-panel.gif" alt="Lyrics side panel" width="100%"><br>
<b>Lyrics side panel</b><br><sub>Lyrics and Up Next dock to the right, and the page reflows.</sub>
</td>
</tr>
<tr>
<td align="center" valign="top">
<img src="docs/media/fullscreen-morph.gif" alt="Full-screen morph" width="100%"><br>
<b>Full-screen morph</b><br><sub>The cover flies from the mini player into the full-screen view (slowed down).</sub>
</td>
<td align="center" valign="top">
<img src="docs/media/equalizer-theme.gif" alt="Equalizer and themes" width="100%"><br>
<b>Equalizer and themes</b><br><sub>10-band EQ presets, then Gray to OLED black.</sub>
</td>
</tr>
<tr>
<td align="center" valign="top">
<img src="docs/media/liquid-glass.gif" alt="Live liquid glass" width="100%"><br>
<b>Live liquid glass</b><br><sub>The mini player blurs and refracts whatever scrolls behind it.</sub>
</td>
<td align="center" valign="top">
<img src="docs/media/mini-hover-fullscreen.gif" alt="Mini player hover" width="100%"><br>
<b>One-click full screen</b><br><sub>Hover the mini cover to reveal the full-screen button.</sub>
</td>
</tr>
</table>

## 🖼️ Screenshots

<div align="center">

<img src="docs/screenshots/home.jpg" alt="MuHae Home" width="880">

<sub><b>Home</b> with Recently Played, recommendations and the liquid glass mini bar.</sub>

<br><br>

<img src="docs/screenshots/appearance.jpg" alt="MuHae Appearance settings" width="880">

<sub><b>Settings</b> with tidy icons, theme options and Liquid Glass controls.</sub>

</div>

## 🚀 Quick start

1. **Find a song** with Search, or start from the recommendations on Home.
2. **Click the mini bar cover** to open the full-screen player and lyrics.
3. **Sign in with Google** in *Settings → Account & Integrations* to bring your playlists.
4. **Make it yours** in *Settings → Appearance*: theme, app name and logo, and Liquid Glass.

## ❓ FAQ

<details>
<summary><b>Is MuHae free?</b></summary>

Yes. MuHae is free and open source under the MIT license. It plays music from YouTube Music and sells nothing.
</details>

<details>
<summary><b>Why does Windows warn me during install?</b></summary>

The installer is not signed with a paid certificate yet. Choose **More info → Run anyway**. The full source code is in this repository so you can inspect it.
</details>

<details>
<summary><b>Where is my data stored?</b></summary>

Settings, your login session and caches live in `%LOCALAPPDATA%\MuHae` on your computer. Nothing is sent to a MuHae server.
</details>

<details>
<summary><b>A song fails to play. What can I do?</b></summary>

MuHae plays exactly the song you click. If YouTube changes how it serves audio, playback can fail until a new release is out. Check the [Releases](https://github.com/fxra2heyj/MuHae/releases) page for updates.
</details>

## 🛠️ Development

Requires Python 3.10+ and the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```

Dependencies are installed automatically on first launch. Without the desktop window: `python server.py`, then open `http://127.0.0.1:5001`. See [RELEASING.md](RELEASING.md) to build the installer.

<details>
<summary>Project structure</summary>

```
server.py            # Flask: pages and API
routes.py            # /api/muhae/*: search, stream, lyrics, playlists, RPC
library.py           # /api/library/*: Recently Played, Artists, Albums, New
muhae_engine.py      # YouTube Music engine (yt-dlp, ytmusicapi, lyrics, romanization)
muhae_discord_rpc.py # Discord Rich Presence
webview_app.py       # desktop window, tray and tray menu
templates/ static/   # interface (HTML, CSS, JS)
```
</details>

## 🙏 Credits

| Project | Used for | License |
|---|---|---|
| [SF Pro Display](https://developer.apple.com/fonts/) | Interface typeface | © Apple Inc. |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Audio streaming | Unlicense |
| [ytmusicapi](https://github.com/sigma67/ytmusicapi) | YouTube Music catalog and account | MIT |
| [ybouane/liquidglass](https://github.com/ybouane/liquidglass) | Optional liquid glass engine | MIT |
| [am-lyrics](https://github.com/uimaxbai/am-lyrics) | Lyrics view | MPL-2.0 |
| [hls.js](https://github.com/video-dev/hls.js) | HLS playback | Apache-2.0 |
| [Inter](https://rsms.me/inter/) | Fallback typeface | SIL OFL |

<sub>MuHae is not affiliated with YouTube, Google, Apple or Discord. Use it in line with each service's terms.</sub>

## 👥 Contributors

<div align="center">
<table>
<tr>
<td align="center" valign="middle" width="190">
<a href="https://github.com/fxra2heyj"><img src="docs/contributors/fxra2heyj.png" width="96" height="96" alt="fxra2heyj"></a><br>
<a href="https://github.com/fxra2heyj"><b>JoeeJu</b></a><br><sub>Owner and developer</sub>
</td>
<td align="center" valign="middle" width="190">
<a href="https://github.com/claude"><img src="docs/contributors/claude.png" width="96" height="96" alt="Claude"></a><br>
<a href="https://github.com/claude"><b>Claude</b></a><br><sub>AI pair programmer (Anthropic)</sub>
</td>
</tr>
</table>
</div>

<br>

<div align="center">

## Star History

[![Star History Chart](https://api.star-history.com/chart?repos=fxra2heyj/MuHae&type=date&legend=top-left)](https://www.star-history.com/?repos=fxra2heyj%2FMuHae&type=date&legend=top-left)

Made with ♥ by [JoeeJu](https://github.com/fxra2heyj) · [MIT](LICENSE)

<img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=12,14,30&height=110&section=footer" alt="">

</div>
