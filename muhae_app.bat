@echo off
rem Buka MuHae sebagai aplikasi desktop. Memasang dependensi yang kurang, lalu membuka tanpa jendela konsol.
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -c "import webview, pystray, PIL, flask, yt_dlp, ytmusicapi" 2>nul
if errorlevel 1 (
    echo Memasang dependensi MuHae, mohon tunggu...
    "%PY%" -m pip install -q -r requirements.txt
    if errorlevel 1 (
        echo.
        echo [GAGAL] Tidak bisa memasang dependensi. Jalankan: "%PY%" -m pip install -r requirements.txt
        pause
        exit /b 1
    )
)
if exist ".venv\Scripts\pythonw.exe" (
    start "" ".venv\Scripts\pythonw.exe" webview_app.py
) else (
    start "" pythonw webview_app.py
)
