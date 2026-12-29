# Build MuHae: dist\MuHae\MuHae.exe lalu installer dist\installer\MuHae-Setup-<versi>.exe
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)   # repo root: build\ dan dist\ tetap di sana
if (-not (Test-Path .venv\Scripts\python.exe)) { python -m venv .venv }
$py = ".venv\Scripts\python.exe"
& $py -m pip install -q -r requirements.txt -r requirements-build.txt
$env:PYINSTALLER_ZLIB_COMPRESSION_LEVEL = "0"   # store the bytecode: the installer's LZMA packs it far better than zlib, and MuHae starts without unpacking it
& $py -m PyInstaller packaging\muhae.spec --noconfirm --clean
if ($LASTEXITCODE) { throw "PyInstaller gagal" }
$iscc = @((Get-Command iscc -ErrorAction SilentlyContinue).Source,
          "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup tidak ada: winget install --id JRSoftware.InnoSetup -e" }
& $iscc packaging\muhae.iss
if ($LASTEXITCODE) { throw "Inno Setup gagal" }
Get-ChildItem dist\installer\*.exe | ForEach-Object { "{0}  {1:N1} MB" -f $_.Name, ($_.Length / 1MB) }
