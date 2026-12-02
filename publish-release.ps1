# Publishes the update you just built to GitHub Releases, so Moku's "Updates" button can find it.
#   1. Bump VERSION (and NOTES) in version.py and run build.ps1.
#   2. One-time: install the GitHub CLI (https://cli.github.com), run  gh auth login,  and make a repo.
#   3. powershell -ExecutionPolicy Bypass -File publish-release.ps1 -Repo yourname/moku
#      (add -WithInstaller to attach Orlune-Setup.exe for new installs too)
# The release carries Moku-Update-vX.Y.Z.zip and its .sha256; Moku refuses to install a download whose checksum differs.
param([string]$Repo = "", [switch]$WithInstaller, [switch]$Required)  # -Required: every older install must update before it can be used
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$py = ".\venv\Scripts\python.exe"
if (-not $Repo) { $Repo = (& $py -c "from version import UPDATE_REPO; print(UPDATE_REPO)").Trim() }
if (-not $Repo) { throw "Pass -Repo owner/name (or set UPDATE_REPO in version.py)." }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "The GitHub CLI (gh) is not installed. Get it from https://cli.github.com, then run: gh auth login" }
$ver = (& $py -c "from version import VERSION; print(VERSION)").Trim()
$zip = "installer\Moku-Update-v$ver.zip"
if (-not (Test-Path $zip) -or -not (Test-Path "$zip.sha256")) { throw "Build v$ver first (build.ps1): $zip or its .sha256 is missing." }
# the notes go through a file: quotes and other characters in them can never break the command
$notesFile = Join-Path $env:TEMP "orlune-release-notes.md"
& $py -c "from version import NOTES; open(r'$notesFile', 'w', encoding='utf-8').write(chr(10).join('- ' + n for n in NOTES))"
if ($Required) { Set-Content -Path $notesFile -Value ("[required]`n`n" + (Get-Content $notesFile -Raw)) -Encoding utf8 }
$files = @($zip, "$zip.sha256")
$files += @(Get-ChildItem installer -Filter "Moku-Delta-v*-to-v$ver.zip*" | ForEach-Object { $_.FullName })
if ($WithInstaller) { $files += "installer\Orlune-Setup.exe" }
gh release create "v$ver" @files --repo $Repo --title "Orlune v$ver" --notes-file $notesFile
if ($LASTEXITCODE -ne 0) { throw "GitHub did not accept the release (gh exit code $LASTEXITCODE). Nothing was published." }
gh release view "v$ver" --repo $Repo --json tagName | Out-Null
if ($LASTEXITCODE -ne 0) { throw "The release could not be found after publishing." }
"Published v$ver to https://github.com/$Repo/releases/tag/v$ver"
