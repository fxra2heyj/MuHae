<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=12,14,30&height=200&section=header&text=MuHae&fontSize=68&fontColor=ffffff&fontAlignY=36&desc=YouTube%20Music%20untuk%20desktop%2C%20dengan%20rasa%20Apple%20Music&descAlignY=58&descSize=18" alt="MuHae">

<img src="static/icons/icon-512.png" alt="Logo MuHae" width="104" height="104">

<br>

[![Rilis](https://img.shields.io/github/v/release/fxra2heyj/MuHae?include_prereleases&style=for-the-badge&label=rilis&color=fa2d48&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
[![Unduhan](https://img.shields.io/github/downloads/fxra2heyj/MuHae/total?style=for-the-badge&label=unduhan&color=2c2c2e&labelColor=1c1c1e)](https://github.com/fxra2heyj/MuHae/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2c2c2e?style=for-the-badge&logo=windows&logoColor=fa2d48&labelColor=1c1c1e)
[![Lisensi](https://img.shields.io/badge/lisensi-MIT-2c2c2e?style=for-the-badge&labelColor=1c1c1e)](LICENSE)

<br>

**[Unduh](#-unduh-dan-pasang)** &nbsp;·&nbsp; **[Fitur](#-fitur)** &nbsp;·&nbsp; **[Tampilan](#-tampilan)** &nbsp;·&nbsp; **[Tanya jawab](#-tanya-jawab)** &nbsp;·&nbsp; **[Pengembang](#-untuk-pengembang)**

<br>

<img src="docs/screenshots/player.jpg" alt="Pemutar layar penuh MuHae memutar UP oleh ATEEZ dengan lirik tersinkron" width="880">

<sub>Pemutar layar penuh dengan lirik tersinkron per baris. Lagu: UP, ATEEZ.</sub>

</div>

<br>

> [!NOTE]
> MuHae masih **v0.1-alpha**. Sudah bisa dipakai sehari-hari, tetapi beberapa bagian masih kasar dan bisa berubah.

## ⬇️ Unduh dan pasang

<table>
<tr>
<td width="60" align="center"><b>1</b></td>
<td>Buka halaman <a href="https://github.com/fxra2heyj/MuHae/releases/latest"><b>Releases</b></a> lalu unduh <code>MuHae-Setup-0.1.0-alpha.exe</code>.</td>
</tr>
<tr>
<td align="center"><b>2</b></td>
<td>Jalankan penginstal. Tidak perlu admin dan tidak perlu memasang Python.</td>
</tr>
<tr>
<td align="center"><b>3</b></td>
<td>Buka <b>MuHae</b> dari Start Menu atau ikon desktop, lalu putar lagu pertama Anda.</td>
</tr>
</table>

> [!TIP]
> Windows SmartScreen mungkin menampilkan peringatan karena penginstal belum ditandatangani. Pilih **More info**, lalu **Run anyway**. MuHae memakai Microsoft Edge WebView2 yang sudah ada di Windows 11, dan penginstal akan memeriksanya di Windows 10.

## ✨ Fitur

<table>
<tr>
<td width="50%" valign="top">

#### 🎧 Pemutar
Bar mini melayang dan layar penuh dengan latar blur yang mengikuti warna sampul album. Acak, ulang, antrean, dan autoplay.

</td>
<td width="50%" valign="top">

#### 🎤 Lirik tersinkron
Lirik bergerak per baris dan per kata, dengan romanisasi untuk lagu Korea dan Jepang. Ukuran huruf bisa diubah.

</td>
</tr>
<tr>
<td valign="top">

#### 🫧 Liquid Glass live
Kaca cair dengan refraksi dan aberasi kromatik yang selalu mengikuti isi di bawahnya. Semua parameter bisa diatur lewat slider.

</td>
<td valign="top">

#### 🎨 Tema ala Apple Music
Abu-abu **Gray** atau hitam **OLED**, font SF Pro Display bila terpasang (cadangan Inter), dan animasi yang halus.

</td>
</tr>
<tr>
<td valign="top">

#### 👤 Akun Google
Masuk dari dalam aplikasi untuk playlist dan perpustakaan akun. Foto dan nama profil YouTube tampil di sidebar.

</td>
<td valign="top">

#### 💾 Offline
Simpan lagu ke Downloads dan putar tanpa internet.

</td>
</tr>
<tr>
<td valign="top">

#### 🎮 Discord Rich Presence
Tampilkan "Listening to" di profil Discord Anda.

</td>
<td valign="top">

#### 🖥️ Aplikasi desktop sungguhan
Jendela tanpa bingkai dengan tombol sendiri, ikon tray, serta nama dan logo yang bisa Anda ubah.

</td>
</tr>
</table>

## 🖼️ Tampilan

<div align="center">

<img src="docs/screenshots/home.jpg" alt="Halaman Home MuHae" width="880">

<sub><b>Home</b> dengan Recently Played, rekomendasi, dan bar mini kaca cair.</sub>

<br><br>

<img src="docs/screenshots/appearance.jpg" alt="Pengaturan Appearance MuHae" width="880">

<sub><b>Settings</b> dengan ikon yang rapi, pilihan tema, dan pengaturan Liquid Glass.</sub>

</div>

## 🚀 Mulai cepat

1. **Cari lagu** lewat Search, atau mulai dari rekomendasi di Home.
2. **Klik sampul bar mini** untuk membuka pemutar layar penuh dan lirik.
3. **Masuk dengan Google** di *Settings → Account & Integrations* untuk membawa playlist Anda.
4. **Ubah tampilan** di *Settings → Appearance*: tema, nama dan logo aplikasi, serta Liquid Glass.

## ❓ Tanya jawab

<details>
<summary><b>Apakah MuHae gratis?</b></summary>

Ya. MuHae gratis dan bersumber terbuka dengan lisensi MIT. Aplikasi ini memutar musik dari YouTube Music dan tidak menjual apa pun.
</details>

<details>
<summary><b>Kenapa Windows memperingatkan saat memasang?</b></summary>

Penginstal belum ditandatangani dengan sertifikat berbayar. Pilih **More info → Run anyway**. Kode sumber lengkap ada di repo ini untuk diperiksa.
</details>

<details>
<summary><b>Di mana data saya disimpan?</b></summary>

Pengaturan, sesi login, dan cache ada di `%LOCALAPPDATA%\MuHae` di komputer Anda. Tidak ada yang dikirim ke server MuHae.
</details>

<details>
<summary><b>Kenapa font-nya bukan SF Pro?</b></summary>

SF Pro adalah font milik Apple dan tidak boleh disertakan. MuHae memakainya jika sudah terpasang di komputer Anda, dan memakai Inter sebagai cadangan.
</details>

<details>
<summary><b>Lagu gagal diputar, bagaimana?</b></summary>

MuHae memutar persis lagu yang Anda klik. Jika YouTube mengubah sistemnya, pemutaran bisa gagal sampai ada rilis baru. Cek halaman [Releases](https://github.com/fxra2heyj/MuHae/releases) untuk pembaruan.
</details>

## 🛠️ Untuk pengembang

Butuh Python 3.10+ dan [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

```powershell
git clone https://github.com/fxra2heyj/MuHae.git
cd MuHae
.\muhae_app.bat
```

Dependensi dipasang otomatis pada peluncuran pertama. Tanpa jendela desktop: `python server.py`, lalu buka `http://127.0.0.1:5001`. Cara membuat penginstal ada di [RELEASING.md](RELEASING.md).

<details>
<summary>Struktur proyek</summary>

```
server.py            # Flask: halaman dan API
routes.py            # /api/muhae/*: pencarian, stream, lirik, playlist, RPC
library.py           # /api/library/*: Recently Played, Artists, Albums, New
muhae_engine.py      # mesin YouTube Music (yt-dlp, ytmusicapi, lirik, romanisasi)
muhae_discord_rpc.py # Discord Rich Presence
webview_app.py       # jendela desktop, tray, dan menu tray
templates/ static/   # antarmuka (HTML, CSS, JS)
```
</details>

## 🙏 Ucapan terima kasih

| Proyek | Dipakai untuk | Lisensi |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Streaming audio | Unlicense |
| [ytmusicapi](https://github.com/sigma67/ytmusicapi) | Katalog dan akun YouTube Music | MIT |
| [ybouane/liquidglass](https://github.com/ybouane/liquidglass) | Mesin kaca cair opsional | MIT |
| [am-lyrics](https://github.com/uimaxbai/am-lyrics) | Tampilan lirik | MPL-2.0 |
| [hls.js](https://github.com/video-dev/hls.js) | Pemutaran HLS | Apache-2.0 |
| [Inter](https://rsms.me/inter/) | Font cadangan | SIL OFL |

<sub>MuHae tidak berafiliasi dengan YouTube, Google, Apple, atau Discord. Gunakan sesuai ketentuan layanan masing-masing.</sub>

## 👥 Kontributor

<div align="center">
<table>
<tr>
<td align="center" valign="middle" width="190">
<a href="https://github.com/fxra2heyj"><img src="docs/contributors/fxra2heyj.png" width="96" height="96" alt="fxra2heyj"></a><br>
<a href="https://github.com/fxra2heyj"><b>JoeeJu</b></a><br><sub>Pemilik dan pengembang</sub>
</td>
<td align="center" valign="middle" width="190">
<a href="https://github.com/claude"><img src="docs/contributors/claude.png" width="96" height="96" alt="Claude"></a><br>
<a href="https://github.com/claude"><b>Claude</b></a><br><sub>Pair programmer AI (Anthropic)</sub>
</td>
</tr>
</table>
</div>

<br>

<div align="center">

[![Riwayat bintang](https://api.star-history.com/svg?repos=fxra2heyj/MuHae&type=Date&theme=dark)](https://star-history.com/#fxra2heyj/MuHae&Date)

Dibuat dengan ♥ oleh [JoeeJu](https://github.com/fxra2heyj) · [MIT](LICENSE)

<img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=12,14,30&height=110&section=footer" alt="">

</div>
