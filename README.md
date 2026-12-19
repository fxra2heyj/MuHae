<div align="center">
<img src="static/icons/icon-512.png" alt="MuHae" width="120" height="120">

# MuHae
### Pemutar YouTube Music untuk desktop

![versi](https://img.shields.io/badge/versi-v0.1--alpha-fa2d48) ![platform](https://img.shields.io/badge/platform-Windows%2010%2F11-2c2c2e) ![lisensi](https://img.shields.io/badge/lisensi-MIT-2c2c2e)

Tema abu-abu ala Apple Music, lirik tersinkron, pemutar layar penuh berwarna sampul album, dan kaca cair yang benar-benar live.

<img src="docs/screenshots/home.jpg" alt="MuHae Home" width="860">

</div>

> [!NOTE]
> MuHae masih **v0.1-alpha**. Fiturnya sudah bisa dipakai sehari-hari, tetapi masih ada bagian yang kasar dan bisa berubah.

## Unduh dan pasang
1. Buka halaman [Releases](https://github.com/fxra2heyj/MuHae/releases) dan unduh `MuHae-Setup-0.1.0-alpha.exe`.
2. Jalankan penginstal, lalu buka **MuHae** dari Start Menu atau ikon desktop.
3. Selesai. Tidak perlu memasang Python atau apa pun.

Windows mungkin menampilkan peringatan SmartScreen karena penginstal belum ditandatangani. Pilih **More info** lalu **Run anyway**. Aplikasi memakai Microsoft Edge WebView2 (sudah ada di Windows 11, penginstal akan memeriksanya di Windows 10).

## Fitur
- **Sidebar perpustakaan:** Search, Home, New, Recently Played, Artists, Albums, Songs, Made for You, Downloads, Liked Music, dan playlist.
- **Pemutar:** bar mini melayang dan layar penuh dengan latar blur mengikuti warna sampul, lirik tersinkron per kata (dengan romanisasi Korea dan Jepang), antrean, acak, ulang, dan autoplay.
- **Putar persis lagu yang dipilih:** lagu yang diklik selalu diputar apa adanya, bukan hasil pencarian lain.
- **Offline:** simpan lagu ke Downloads dan putar tanpa internet.
- **Akun Google:** masuk dari dalam aplikasi untuk playlist dan perpustakaan akun, lengkap dengan foto dan nama profil YouTube.
- **Discord Rich Presence:** "Listening to" di profil Discord.
- **Tampilan:** tema Gray (default) atau Black (OLED), font SF Pro Display bila terpasang (cadangan: Inter), animasi dan transisi halus, serta Liquid Glass live yang bisa diatur lewat slider.
- **Aplikasi desktop:** jendela tanpa bingkai dengan tombol sendiri, ikon tray, dan nama serta logo yang bisa diubah di Settings.

<div align="center">
<img src="docs/screenshots/settings.jpg" alt="Settings MuHae" width="760">
</div>

## Login Google
Buka **Settings, Account & Integrations** lalu pilih **Sign in with Google** dan masuk di jendela yang muncul. Setelah berhasil, foto dan nama profil YouTube Anda tampil di sidebar.

## Menjalankan dari kode sumber
Untuk pengembang. Butuh Python 3.10+ dan [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```
Dependensi dipasang otomatis pada peluncuran pertama. Tanpa jendela desktop: `python server.py`, lalu buka `http://127.0.0.1:5001`. Cara membuat penginstal ada di [RELEASING.md](RELEASING.md).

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
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) dan [ytmusicapi](https://github.com/sigma67/ytmusicapi) (MIT) untuk streaming dan katalog.
- [ybouane/liquidglass](https://github.com/ybouane/liquidglass) untuk mesin kaca cair opsional.
- [am-lyrics](https://github.com/uimaxbai/am-lyrics) (MPL-2.0) dan [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) di `static/vendor/`.
- [Inter](https://rsms.me/inter/) (SIL OFL) sebagai font cadangan. SF Pro adalah milik Apple dan tidak disertakan.

Proyek ini tidak berafiliasi dengan YouTube, Google, Apple, atau Discord. Gunakan sesuai ketentuan layanan masing-masing.

## Kontributor
<div align="center">
<table>
<tr>
<td align="center" valign="middle" width="170">
<a href="https://github.com/fxra2heyj"><img src="docs/contributors/fxra2heyj.png" width="96" height="96" alt="fxra2heyj"></a><br>
<a href="https://github.com/fxra2heyj"><b>JoeeJu</b></a><br><sub>Pemilik dan pengembang</sub>
</td>
<td align="center" valign="middle" width="170">
<a href="https://github.com/claude"><img src="docs/contributors/claude.png" width="96" height="96" alt="Claude"></a><br>
<a href="https://github.com/claude"><b>Claude</b></a><br><sub>Pair programmer AI (Anthropic)</sub>
</td>
</tr>
</table>
</div>

## Lisensi
[MIT](LICENSE)
