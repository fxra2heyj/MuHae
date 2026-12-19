<div align="center">
<img src="static/icons/icon-512.png" alt="MuHae" width="120" height="120">

# MuHae
### Pemutar YouTube Music untuk desktop

Streaming YouTube Music dengan lirik tersinkron, sidebar perpustakaan, pemutar layar penuh bertema warna album, dan Discord Rich Presence.

</div>

<div align="center"><img src="docs/screenshots/home.jpg" alt="MuHae Home" width="860"></div>

## Fitur
- **Sidebar perpustakaan:** Search, Home, New, Recently Played, Artists, Albums, Songs, Made for You, Downloads, serta Liked Music dan playlist.
- **Pemutar:** bar melayang dan layar penuh dengan latar blur warna sampul, lirik tersinkron (romanisasi Korea/Jepang), antrean, mode acak dan ulang, serta autoplay pintar.
- **Offline:** simpan lagu ke Downloads dan putar tanpa internet.
- **Akun:** login Google lewat OAuth (tab baru, tanpa tempel cookie) untuk playlist dan perpustakaan akun.
- **Discord Rich Presence:** "Listening to" di profil, tetap tampil walau *Display current activity* dimatikan.
- **Aplikasi desktop:** jendela WebView2 tanpa bingkai dengan bar sendiri, tray, dan ikon.

## Instalasi (Windows)
1. Pasang Python 3.10+ dan [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) (sudah ada di Windows 11).
2. Salin `.env.example` menjadi `.env` bila ingin login Google.
3. Jalankan `muhae_app.bat`. Dependensi dipasang otomatis pada peluncuran pertama.

Tanpa jendela desktop: `python server.py` lalu buka `http://127.0.0.1:5001`.

## Login Google
Isi `GOOGLE_OAUTH_CLIENT_ID` dan `GOOGLE_OAUTH_CLIENT_SECRET` di `.env` (OAuth client tipe *TVs and Limited Input devices*, YouTube Data API v3 aktif, akun Anda terdaftar sebagai *Test user*). Di **Settings, Integrations** klik **Authorize**.

## Struktur
```
server.py            # Flask: halaman dan API
routes.py            # /api/muhae/*: pencarian, stream, lirik, playlist, RPC
library.py           # /api/library/*: Recently Played, Artists, Albums, New
muhae_engine.py      # mesin YouTube Music (yt-dlp, ytmusicapi, lirik, romanisasi)
muhae_discord_rpc.py # Discord Rich Presence
webview_app.py       # jendela desktop, tray, dan menu tray
templates/ static/   # antarmuka (HTML, CSS, JS)
```

## Ucapan terima kasih
- Gagasan dan sebagian kode pemutar diadaptasi dari [BitChord-PC](https://github.com/TeamBitChord/BitChord-PC) (TeamBitChord, GPL-3.0), serta [am-lyrics](https://github.com/uimaxbai/am-lyrics) (MPL-2.0) dan [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) di `static/vendor/`.
- Proyek ini tidak berafiliasi dengan YouTube, Google, atau Discord. Gunakan sesuai ketentuan layanan masing-masing.

## Kontributor
<table>
<tr>
<td align="center" width="160"><a href="https://github.com/fxra2heyj"><img src="https://github.com/fxra2heyj.png?size=200" width="96" alt="fxra2heyj"><br><b>JoeeJu / Haeju</b></a><br><sub>pemilik dan pengembang</sub></td>
<td align="center" width="160"><a href="https://claude.com/claude-code"><img src="https://github.com/anthropics.png?size=200" width="96" alt="Claude"><br><b>Claude</b></a><br><sub>Claude Code, pair programmer AI</sub></td>
</tr>
</table>
