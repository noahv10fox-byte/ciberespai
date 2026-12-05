$ErrorActionPreference = 'Stop'
$exe = 'release\win-unpacked\Ciberespai.exe'
$shot = 'C:\Temp\shots\ciberespai-panel.png'
New-Item -ItemType Directory -Path (Split-Path $shot) -Force | Out-Null
$env:CIBERESPAI_NO_TRAY = '1'
$proc = Start-Process -FilePath $exe -ArgumentList "--shot=$shot" -PassThru
$proc | Wait-Process -Timeout 30
if (-not (Test-Path $shot)) { throw "no shot: $shot" }
