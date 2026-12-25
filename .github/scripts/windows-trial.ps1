# The installer on a clean Windows: it installs, the app starts, and nothing stays behind after uninstalling but the pictures.
# How the app works inside is tried by app/test/drive.py.
param([string]$Setup)
$ErrorActionPreference = "Stop"
function Fail($m) { echo "::error title=Installer::$m"; exit 1 }
function Until($seconds, [scriptblock]$cond) {
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $seconds) { if (& $cond) { return $true }; Start-Sleep -Milliseconds 300 }
  return $false
}
$dir = Join-Path $env:LOCALAPPDATA "Perecix Capture"
$exe = Join-Path $dir "perecix-capture.exe"
$link = Join-Path ([Environment]::GetFolderPath("Programs")) "Perecix Capture.lnk"
$pictures = Join-Path ([Environment]::GetFolderPath("MyPictures")) "Perecix Capture"

$p = Start-Process $Setup -ArgumentList "/S" -Wait -PassThru
if ($p.ExitCode) { Fail "the installer's exit code is $($p.ExitCode)" }
if (-not (Test-Path $exe)) { Fail "the app is not here: $exe" }
if (-not (Test-Path $link)) { Fail "there is no shortcut in the Start menu" }
$kind = (Get-ItemProperty "HKCU:\Software\Classes\.pcapture" -ErrorAction SilentlyContinue)."(default)"
if (-not $kind) { Fail "its files do not open with it" }

$app = Start-Process $exe -PassThru
Start-Sleep 8
if ($app.HasExited) { Fail "the app has quit: $($app.ExitCode)" }
$again = Start-Process $exe -PassThru
if (-not (Until 15 { $again.HasExited })) { Fail "a second one is running" }
if ($app.HasExited) { Fail "starting it again has stopped it" }
New-Item -ItemType Directory -Force (Join-Path $pictures "Library") | Out-Null
Set-Content (Join-Path $pictures "Library\kept.txt") "kept"

$p = Start-Process (Join-Path $dir "uninstall.exe") -ArgumentList "/S" -Wait -PassThru
if (-not (Until 30 { -not (Test-Path $exe) })) { Fail "the app is still there after uninstalling" }
if (Test-Path $link) { Fail "the shortcut is still there after uninstalling" }
if (Get-Process perecix-capture -ErrorAction SilentlyContinue) { Fail "it still runs after uninstalling" }
if (-not (Test-Path (Join-Path $pictures "Library\kept.txt"))) { Fail "uninstalling has deleted the pictures" }
echo "::notice title=Installer::installed, started, uninstalled, the pictures are kept"
