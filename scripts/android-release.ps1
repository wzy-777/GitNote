# GitNote Android Release entry (Windows -> WSL).
# Usage: powershell -ExecutionPolicy Bypass -File scripts/android-release.ps1
# Optional: -Target universal / -SkipSync / -OutDir <dir>
param(
  [string]$Distro = 'Ubuntu-24.04',
  [string]$LinuxUser = 'zhiyuan',
  [string]$LinuxRepo = '/home/zhiyuan/GitNote',
  [string]$SourceRepo = (Split-Path $PSScriptRoot -Parent),
  [string]$OutDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'android-dist'),
  [string]$Target = 'aarch64',
  [switch]$SkipSync
)

$ErrorActionPreference = 'Stop'
$wsl = Join-Path $env:SystemRoot 'System32\wsl.exe'

function Convert-ToWslPath([string]$Path) {
  $full = (Resolve-Path -LiteralPath $Path).Path
  $drive = $full.Substring(0, 1).ToLowerInvariant()
  return "/mnt/$drive/" + $full.Substring(3).Replace('\', '/')
}

function Invoke-WslBash([string]$Script) {
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Script))
  $ErrorActionPreference = 'Continue'
  & $wsl -d $Distro -u $LinuxUser --exec bash -lc "echo $b64 | base64 -d | bash" 2>&1
  $code = $LASTEXITCODE
  if ($code -ne 0) { throw "WSL command failed (exit $code)" }
}

$SourceRepo = (Resolve-Path -LiteralPath $SourceRepo).Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$wslSource = Convert-ToWslPath $SourceRepo
$wslOut = Convert-ToWslPath $OutDir

if (-not $SkipSync) {
  Write-Host '[android-release] Syncing workspace to WSL'
  $syncCmd = @(
    'set -e',
    "mkdir -p '$LinuxRepo'",
    "cd '$wslSource'",
    "tar --exclude=.git --exclude=node_modules --exclude=dist --exclude=src-tauri/target --exclude=src-tauri/gen/android/app/build --exclude=src-tauri/gen/android/.gradle --exclude=android-dist -cf - . | tar -C '$LinuxRepo' -xf -"
  ) -join "`n"
  Invoke-WslBash $syncCmd
}

$buildCmd = @(
  'set -e',
  "sed -i 's/\r`$//' '$LinuxRepo/scripts/android-release.sh' '$LinuxRepo/scripts/openssl-src-perl-wrapper.sh' '$LinuxRepo/src-tauri/gen/android/gradlew'",
  "chmod +x '$LinuxRepo/scripts/android-release.sh' '$LinuxRepo/scripts/openssl-src-perl-wrapper.sh' '$LinuxRepo/src-tauri/gen/android/gradlew'",
  "OUT_DIR='$wslOut' TARGET='$Target' bash '$LinuxRepo/scripts/android-release.sh'"
) -join "`n"

Write-Host "[android-release] Building (target=$Target)"
Invoke-WslBash $buildCmd

$version = (Get-Content (Join-Path $SourceRepo 'package.json') -Raw | ConvertFrom-Json).version
Write-Host ''
Write-Host '[android-release] Windows artifacts:'
Write-Host "  $OutDir\GitNote-${version}-${Target}-release.apk"
Write-Host "  $OutDir\GitNote-${version}-${Target}-release.aab"
