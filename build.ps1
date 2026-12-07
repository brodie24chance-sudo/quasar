# Builds Moku.exe, the single-file installer and the drag-in update zip.
#   installer\Orlune-Setup.exe         new installs (app inside, downloads the model)
#   installer\Moku-Update-vX.Y.Z.zip   existing installs: drag onto the Moku window
# Bump VERSION in version.py before building a new update.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File build.ps1
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
$py = ".\venv\Scripts\python.exe"
$ver = (& $py -c "from version import VERSION; print(VERSION)").Trim()
"building Orlune v$ver"

Get-Process Moku, Orlune, Moku-Setup, Quasar-Setup, Orlune-Setup -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# 1. the app (keeps dist\Orlune\resources so the 5.6 GB model is not copied again)
Remove-Item -Recurse -Force build, dist_tmp -ErrorAction SilentlyContinue
& $py -m PyInstaller --log-level ERROR --noconfirm --onedir --noconsole --name Orlune --icon app.ico --distpath dist_tmp --add-data "ui;ui" --collect-all webview --collect-all ddgs --collect-all primp --collect-submodules lxml --collect-submodules pypdf --exclude-module numpy --exclude-module PIL app.py
New-Item -ItemType Directory -Force dist\Orlune | Out-Null
Remove-Item -Recurse -Force dist\Orlune\_internal, dist\Orlune\Moku.exe, dist\Orlune\Orlune.exe -ErrorAction SilentlyContinue
Move-Item dist_tmp\Orlune\* dist\Orlune\ -Force
# pywebview looks for the WebView2 loader of every architecture (win-x64, win-x86, win-arm64) and fails to start without them: make sure all three are in the build
$rt = ".\venv\Lib\site-packages\webview\lib\runtimes"
New-Item -ItemType Directory -Force dist\Orlune\_internal\webview\lib\runtimes | Out-Null
Copy-Item "$rt\*" dist\Orlune\_internal\webview\lib\runtimes\ -Recurse -Force
# (the old-name copy Moku.exe is added only inside the update zips by make_release.py, never in this folder)
Remove-Item -Recurse -Force dist_tmp
New-Item -ItemType Directory -Force dist\Orlune\resources | Out-Null
# engines and DLLs (never the models): text engine in resources\, image engine in resources\sd\
Get-ChildItem resources -File | Where-Object { $_.Extension -ne '.gguf' } | Copy-Item -Destination dist\Orlune\resources\ -Force
# every engine folder (resources\sd image engine, resources\python code runner, ...), never model files
Get-ChildItem resources -Directory | ForEach-Object { Copy-Item $_.FullName dist\Orlune\resources\ -Recurse -Force }
foreach ($need in 'resources\sd\sd-server.exe', 'resources\python\python.exe', 'resources\python\moku_boot.py', 'resources\python\Lib\site-packages\sympy\__init__.py', '_internal\ui\vendor\katex\katex.min.js', '_internal\ui\vendor\mermaid\mermaid.min.js', '_internal\ui\fc.css', 'Orlune.exe') {
    if (-not (Test-Path "dist\Orlune\$need")) { throw "build is missing $need" }
}
if (-not (Test-Path dist\Orlune\resources\BODDA-1.gguf)) { Copy-Item resources\BODDA-1.gguf dist\Orlune\resources\ }

# 2. the installer: a small single exe (also used as Uninstall.exe). It downloads the app from the GitHub release.
Copy-Item ui\icon.png setup_ui\ -Force
Copy-Item ui\agent-mascots\cobalt\still.png setup_ui\mascot.png -Force
& $py -m PyInstaller --log-level ERROR --noconfirm --onefile --noconsole --name Orlune-Setup --icon app.ico --distpath dist_tmp --add-data "setup_ui;setup_ui" --collect-all webview setup.py
Remove-Item -Recurse -Force installer -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force installer | Out-Null
Move-Item dist_tmp\Orlune-Setup.exe installer\ -Force
Remove-Item -Recurse -Force dist_tmp

# 3. the release files: full update zip, a small "changed files only" delta, and their checksums (see make_release.py)
& $py -I make_release.py

Get-ChildItem installer | Select-Object Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB, 1) } }
