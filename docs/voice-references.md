# Fujita Kotone voice references for Irodori-TTS v5

Irodori-TTS v5 clones speakers directly from short `.wav` recordings and does not load GPT-SoVITS `.ckpt` or `.pth` checkpoints. With `speech.cpp`, each emotion group is pre-encoded once on CPU (99 dB SNR against the official DACVAE encoder) into a compact `.voice.gguf` file so startup stays fast.

Both `.wav` and `.gguf` files are ignored by Git and blocked by `scripts/secret-scan.mjs`.

## Five emotion-grouped voice sets (33 clips, all 32 s or longer)

Extracted from `参考音频.zip` (48 kHz mono WAV):

| Voice ID | Source folders in `参考音频.zip` | Clips | Total length | Pre-encoded file |
| --- | --- | ---: | ---: | --- |
| `kotone` | `无特殊感情` | 8 | 44.3 s | `kotone.voice.gguf` (139.8 KB) |
| `kotone_happy` | `轻快`, `欣喜` | 6 | 36.4 s | `kotone_happy.voice.gguf` (114.8 KB) |
| `kotone_excited` | `欣喜+激动` | 6 | 38.1 s | `kotone_excited.voice.gguf` (120.0 KB) |
| `kotone_gentle` | `认真+倾诉` | 6 | 32.7 s | `kotone_gentle.voice.gguf` (103.4 KB) |
| `kotone_soft` | `迟疑` | 7 | 43.7 s | `kotone_soft.voice.gguf` (137.3 KB) |

## Re-encoding a `.voice.gguf`

```powershell
& .\speech.exe voice .\models\Irodori-TTS-1.3B-v5-F16.gguf clip1.wav clip2.wav .\voices\custom.voice.gguf --device cpu
```

Place the output `.voice.gguf` in `resources\speech-cpp\voices\` and restart the voice engine from **Tweaks** (`Voice` tab).
