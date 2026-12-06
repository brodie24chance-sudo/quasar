$ErrorActionPreference="Stop"
Get-Process Orlune -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2
powershell -ExecutionPolicy Bypass -File build.ps1
if ($LASTEXITCODE) { throw "build failed" }
Get-ChildItem .\dist\Orlune\_internal\webview\lib\runtimes | Select -Expand Name
Start-Process .\dist\Orlune\Orlune.exe -ArgumentList "--selftest `"$env:TEMP\orlune-selftest.json`"" -Wait
Get-Content "$env:TEMP\orlune-selftest.json" -Raw | Select -First 1 | % { $_.Substring(0,[Math]::Min(300,$_.Length)) }
powershell -ExecutionPolicy Bypass -File publish-release.ps1 -WithInstaller
if ($LASTEXITCODE) { throw "publish failed" }
git add -A; git reset -q -- .agents skills-lock.json
git commit -q -m "2.9.8: attached images reach the agent, mascot fail animation and load fallback" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
git tag v2.9.8
git push -q origin HEAD; git push -q origin v2.9.8
git log --oneline -1
Start-Process .\dist\Orlune\Orlune.exe
Start-Sleep 12
if (Get-Process Orlune -ErrorAction SilentlyContinue) { "RUNNING" } else { "NOT RUNNING" }
