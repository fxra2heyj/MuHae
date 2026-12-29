@echo off
rem Opens MuHae as a desktop app. First run creates .venv and installs what it needs; later runs only when requirements.txt changed.
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if exist "%PY%" goto deps

set "SYS="
py -3 -c "import sys" >nul 2>nul && set "SYS=py -3"
if not defined SYS python -c "import sys" >nul 2>nul && set "SYS=python"
if not defined SYS (
    echo Python was not found. Install Python 3.11 or newer from https://www.python.org/downloads/ and run this file again.
    goto fail
)
%SYS% -c "import sys; sys.exit(sys.version_info < (3, 11))"
if errorlevel 1 (
    echo MuHae needs Python 3.11 or newer. Get it from https://www.python.org/downloads/ and run this file again.
    goto fail
)
echo Creating the Python environment...
%SYS% -m venv .venv
if errorlevel 1 goto fail

:deps
fc /b requirements.txt .venv\requirements.installed >nul 2>nul
if not errorlevel 1 goto run
echo Installing dependencies, this can take a few minutes...
"%PY%" -m pip install -q --disable-pip-version-check -r requirements.txt
if errorlevel 1 (
    echo.
    echo Could not install the dependencies. Check your connection, then run this file again.
    goto fail
)
copy /y requirements.txt .venv\requirements.installed >nul

:run
start "" ".venv\Scripts\pythonw.exe" webview_app.py %*
exit /b 0

:fail
echo.
pause
exit /b 1
