# Fujita Kotone voice references for Irodori-TTS

Irodori-TTS v5 clones speakers directly from short `.wav` clips at inference time. It does not load GPT-SoVITS `.ckpt` or `.pth` checkpoints (`kotone.ckpt` and `kotone.pth` stay unused and out of git).

Keep extracted `.wav` clips inside your local `Irodori-TTS-Server/voices/` directory. AntigravitySpace ignores `*.wav` in `.gitignore`.

## Curated clips from `参考音频.zip`

These five clean neutral and bright clips stay well inside Irodori-TTS v5's 120-second combined reference limit and match its concatenated short-clip training format.

| Target file | Source entry inside `参考音频.zip` | Bytes |
| --- | --- | --- |
| `kotone_01_neutral.wav` | `参考音频/无特殊感情/オーディションに合格できなかった日々のこと、忘れられません。.wav` | 485,172 |
| `kotone_02_neutral.wav` | `参考音频/无特殊感情/ステージの上に立っているときは、ちゃんとわかっているのに。.wav` | 426,130 |
| `kotone_03_bright.wav` | `参考音频/轻快/さっそく練習しよっか～。じゃ、リーリヤちゃんどーぞっ！.wav` | 392,008 |
| `kotone_04_bright.wav` | `参考音频/轻快/咲季のおかげでぇ、すっごい元気出た！だからもうだいじょ～ぶっ！.wav` | 539,700 |
| `kotone_05_happy.wav` | `参考音频/欣喜/あたしぃ、夢をちょっぴりだ～け、更新しようと思うんです。.wav` | 493,404 |

## Extract with PowerShell

Run from your `Irodori-TTS-Server` folder after replacing `$zipPath` if you moved the archive.

```powershell
$zipPath = 'D:\AI Projects\Antigravity\学马仕13小偶像GSV模型+参考音频等39个文件\学马仕13小偶像GSV模型+参考音频\VoiceModels\藤田琴音\参考音频.zip'
$outDir = Join-Path (Get-Location) 'voices'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$map = @{
  '参考音频/无特殊感情/オーディションに合格できなかった日々のこと、忘れられません。.wav' = 'kotone_01_neutral.wav'
  '参考音频/无特殊感情/ステージの上に立っているときは、ちゃんとわかっているのに。.wav' = 'kotone_02_neutral.wav'
  '参考音频/轻快/さっそく練習しよっか～。じゃ、リーリヤちゃんどーぞっ！.wav' = 'kotone_03_bright.wav'
  '参考音频/轻快/咲季のおかげでぇ、すっごい元気出た！だからもうだいじょ～ぶっ！.wav' = 'kotone_04_bright.wav'
  '参考音频/欣喜/あたしぃ、夢をちょっぴりだ～け、更新しようと思うんです。.wav' = 'kotone_05_happy.wav'
}
foreach ($pair in $map.GetEnumerator()) {
  $entry = $zip.GetEntry($pair.Key)
  if ($entry) {
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $outDir $pair.Value), $true)
    Write-Host "Extracted $($pair.Value)"
  }
}
$zip.Dispose()
```

## `voices/voices.json`

Save this file inside `Irodori-TTS-Server/voices/voices.json` to register all five clips under one `kotone` voice ID.

```json
{
  "kotone": {
    "ref_wavs": [
      "kotone_01_neutral.wav",
      "kotone_02_neutral.wav",
      "kotone_03_bright.wav",
      "kotone_04_bright.wav",
      "kotone_05_happy.wav"
    ]
  }
}
```
