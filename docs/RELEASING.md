# Merilis MuHae
1. Naikkan versi di `static/js/util.js`, `packaging/muhae.iss` (2 tempat), dan `packaging/version_info.txt` (4 tempat, termasuk angka `filevers` dan `prodvers`); tulis isi rilis di `static/whatsnew.md` (singkat: yang baru dulu, lalu ringkasan sejak 0.7.0).
2. Jalankan `.\packaging\build.ps1` (butuh Python 3.14 + Inno Setup 6: `winget install JRSoftware.InnoSetup`).
3. Hasil: `dist\installer\MuHae-Setup-<versi>.exe`; uji pasang dan hapus di mesin bersih.
4. GitHub: `gh release create v0.6.0 dist/installer/MuHae-Setup-0.6.0.exe --target main --latest --title "MuHae v0.6.0"` dengan catatan dari `static/whatsnew.md` (tanpa baris judul).
Installer belum ditandatangani: SmartScreen akan memperingatkan, pilih "More info > Run anyway".
