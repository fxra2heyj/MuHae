# Merilis MuHae
1. Naikkan versi di `packaging/muhae.iss` (`AppVersion`, `OutputBaseFilename`) dan `packaging/version_info.txt` (filevers/ProductVersion).
2. Jalankan `.\packaging\build.ps1` (butuh Python 3.14 + Inno Setup 6: `winget install JRSoftware.InnoSetup`).
3. Hasil: `dist\installer\MuHae-Setup-<versi>.exe`; uji pasang dan hapus di mesin bersih.
4. GitHub: `git tag v0.1.4-alpha && git push --tags`, lalu Releases > Draft new release, centang **Set as a pre-release**.
5. Unggah `MuHae-Setup-*.exe` sebagai asset (installer belum ditandatangani: SmartScreen akan memperingatkan, pilih "More info > Run anyway").
