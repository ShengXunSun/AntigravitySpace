<#
.SYNOPSIS
  Verifies SHA-256 checksums and assembles a self-contained AntigravitySpace portable folder
  from the GitHub Release files downloaded into the same directory.
#>
param(
  [string]$TargetDir = '',
  [switch]$SkipPause
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($TargetDir)) {
  $TargetDir = Join-Path $scriptDir 'AntigravitySpace-Portable'
}
$TargetDir = [System.IO.Path]::GetFullPath($TargetDir)

function Stop-WithError([string]$Message) {
  Write-Host ''
  Write-Host "[ERROR] $Message" -ForegroundColor Red
  if (-not $SkipPause) {
    Read-Host 'Press Enter to exit'
  }
  exit 1
}

function Expand-ZipClean([string]$ZipPath, [string]$DestDir) {
  New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
  $destPrefix = $DestDir.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    foreach ($entry in $archive.Entries) {
      $relPath = $entry.FullName -replace '/', [System.IO.Path]::DirectorySeparatorChar
      if ([string]::IsNullOrWhiteSpace($relPath)) { continue }
      $destPath = [System.IO.Path]::GetFullPath((Join-Path $DestDir $relPath))
      if (-not $destPath.StartsWith($destPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Unsafe archive entry path: $($entry.FullName)"
      }
      if ($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\')) {
        New-Item -ItemType Directory -Force -Path $destPath | Out-Null
        continue
      }
      $parent = Split-Path -Parent $destPath
      if (-not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
      }
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destPath, $true)
    }
  } finally {
    $archive.Dispose()
  }
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  AntigravitySpace Standalone Portable Assembler' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host "Source folder : $scriptDir"
Write-Host "Target folder : $TargetDir"
Write-Host ''

$sumsPath = Join-Path $scriptDir 'SHA256SUMS.txt'
if (-not (Test-Path -LiteralPath $sumsPath)) {
  Stop-WithError 'Missing SHA256SUMS.txt. Download all files from the GitHub Release into one folder.'
}

$expectedHashes = @{}
$reassembledHashes = @{}
foreach ($rawLine in (Get-Content -LiteralPath $sumsPath)) {
  $line = $rawLine.Trim()
  if (-not $line -or $line.StartsWith('#')) { continue }
  if ($line -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
    $hash = $Matches[1].ToLowerInvariant()
    $name = $Matches[2].Trim()
    if ($name.StartsWith('REASSEMBLED:')) {
      $reassembledHashes[$name.Substring('REASSEMBLED:'.Length)] = $hash
    } else {
      $expectedHashes[$name] = $hash
    }
  }
}

$appZip = Get-ChildItem -LiteralPath $scriptDir -Filter 'AntigravitySpace-v*-win-x64-app.zip' | Select-Object -First 1
$ttsZip = Get-ChildItem -LiteralPath $scriptDir -Filter 'AntigravitySpace-v*-tts-engine-and-voices.zip' | Select-Object -First 1
$pack3dZip = Get-ChildItem -LiteralPath $scriptDir -Filter 'AntigravitySpace-v*-gakumas-3d-pack.zip' | Select-Object -First 1
$modelParts = @(Get-ChildItem -LiteralPath $scriptDir -Filter 'Irodori-TTS-1.3B-v5-F16.gguf.part*' | Sort-Object Name)

if (-not $appZip) { Stop-WithError 'Missing AntigravitySpace-v*-win-x64-app.zip.' }
if (-not $ttsZip) { Stop-WithError 'Missing AntigravitySpace-v*-tts-engine-and-voices.zip.' }
if (-not $pack3dZip) { Stop-WithError 'Missing AntigravitySpace-v*-gakumas-3d-pack.zip.' }
if ($modelParts.Count -lt 2) { Stop-WithError 'Missing Irodori-TTS-1.3B-v5-F16.gguf.part1 / part2 files.' }

$filesToVerify = @($appZip, $ttsZip, $pack3dZip) + $modelParts
Write-Host '[1/5] Verifying SHA-256 checksums of downloaded release files...' -ForegroundColor Yellow
foreach ($f in $filesToVerify) {
  $expected = $expectedHashes[$f.Name]
  if (-not $expected) {
    Stop-WithError "No checksum entry in SHA256SUMS.txt for $($f.Name)."
  }
  Write-Host "  Checking $($f.Name) ($([math]::Round($f.Length / 1MB, 1)) MB)..."
  $actual = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actual -ne $expected) {
    Stop-WithError "SHA-256 mismatch for $($f.Name). Expected $expected, got $actual. Re-download this file."
  }
}
Write-Host '  All downloaded release files passed SHA-256 verification.' -ForegroundColor Green

Write-Host '[2/5] Extracting AntigravitySpace application...' -ForegroundColor Yellow
Expand-ZipClean -ZipPath $appZip.FullName -DestDir $TargetDir

Write-Host '[3/5] Extracting speech.cpp runtime and 63 idol voice presets...' -ForegroundColor Yellow
$speechDir = Join-Path $TargetDir 'resources\speech-cpp'
Expand-ZipClean -ZipPath $ttsZip.FullName -DestDir $speechDir

Write-Host '[4/5] Rejoining Irodori-TTS-1.3B-v5-F16.gguf model and verifying SHA-256...' -ForegroundColor Yellow
$modelsDir = Join-Path $speechDir 'models'
New-Item -ItemType Directory -Force -Path $modelsDir | Out-Null
$modelTarget = Join-Path $modelsDir 'Irodori-TTS-1.3B-v5-F16.gguf'
$modelTmp = "$modelTarget.tmp"
$buf = New-Object byte[] (4 * 1024 * 1024)
$outStream = [System.IO.File]::Create($modelTmp)
try {
  foreach ($part in $modelParts) {
    Write-Host "  Appending $($part.Name)..."
    $inStream = [System.IO.File]::OpenRead($part.FullName)
    try {
      while (($read = $inStream.Read($buf, 0, $buf.Length)) -gt 0) {
        $outStream.Write($buf, 0, $read)
      }
    } finally {
      $inStream.Dispose()
    }
  }
} finally {
  $outStream.Dispose()
}
Move-Item -LiteralPath $modelTmp -Destination $modelTarget -Force

$expectedModelHash = $reassembledHashes['resources/speech-cpp/models/Irodori-TTS-1.3B-v5-F16.gguf']
if ($expectedModelHash) {
  $actualModelHash = (Get-FileHash -LiteralPath $modelTarget -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualModelHash -ne $expectedModelHash) {
    Remove-Item -LiteralPath $modelTarget -Force -ErrorAction SilentlyContinue
    Stop-WithError "Reassembled GGUF SHA-256 mismatch. Expected $expectedModelHash, got $actualModelHash."
  }
  Write-Host '  Reassembled Irodori-TTS-1.3B-v5-F16.gguf verified.' -ForegroundColor Green
}

Write-Host '[5/5] Extracting 100% offline 3D Gakumas model and motion pack...' -ForegroundColor Yellow
$gakumasDir = Join-Path $TargetDir 'gakumas-cache'
Expand-ZipClean -ZipPath $pack3dZip.FullName -DestDir $gakumasDir

$exePath = Join-Path $TargetDir 'AntigravitySpace.exe'
$speechExe = Join-Path $speechDir 'speech.exe'
$voiceCount = @(Get-ChildItem -LiteralPath (Join-Path $speechDir 'voices') -Filter '*.voice.gguf' -ErrorAction SilentlyContinue).Count

if (-not (Test-Path -LiteralPath $exePath)) { Stop-WithError 'Assembly check failed: AntigravitySpace.exe missing.' }
if (-not (Test-Path -LiteralPath $speechExe)) { Stop-WithError 'Assembly check failed: speech.exe missing.' }
if ($voiceCount -lt 1) { Stop-WithError 'Assembly check failed: no .voice.gguf presets found.' }

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  AntigravitySpace is ready!' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host "Folder : $TargetDir"
Write-Host "Voices : $voiceCount pre-encoded idol presets"
Write-Host ''
Write-Host 'Next steps / 下一步:' -ForegroundColor Cyan
Write-Host '  1. Double-click AntigravitySpace.exe inside the folder above.'
Write-Host '     双击上方目录中的 AntigravitySpace.exe 启动应用。'
Write-Host '  2. If prompted, install Antigravity CLI (agy) once, then sign in with YOUR Google account.'
Write-Host '     如提示安装 Antigravity CLI (agy)，按指引安装一次后使用你自己的 Google 账号登录。'
Write-Host '  3. Open Tweaks -> Stage to switch between English and Simplified Chinese.'
Write-Host '     可在 设置 -> 舞台 中切换 English 与 简体中文（角色语音始终保持日语）。'
Write-Host ''
if (-not $SkipPause) {
  Read-Host 'Press Enter to close'
}
