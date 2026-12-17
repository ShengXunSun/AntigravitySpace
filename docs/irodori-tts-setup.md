# Irodori-TTS v5 local voice engine setup

AntigravitySpace bundles and manages `speech.cpp` (`v0.19.0`, Windows x64 Vulkan, MIT license, https://github.com/nyosegawa/speech.cpp) over loopback HTTP (`http://127.0.0.1:8088`). It runs offline with no Python, no PyTorch, and no writes to `C:\`.

## Default bundled model and voices

Inside the self-contained portable folder (`D:\AI Projects\AntigravitySpace-Portable\`), the voice engine lives under `resources\speech-cpp\`:

- `speech.exe` and ggml Vulkan/CPU DLLs (about 55 MB)
- `models\Irodori-TTS-1.3B-v5-F16.gguf` (2.56 GiB, full 40-step Rectified Flow teacher of `Aratako/Irodori-TTS-v5-Small` plus bundled 48 kHz `F32` DACVAE codec)
- `voices\*.voice.gguf` (5 pre-encoded Fujita Kotone emotion sets, 615 KB total: `kotone`, `kotone_happy`, `kotone_excited`, `kotone_gentle`, `kotone_soft`)

## Tuning speed and quality

Open **Tweaks** in the right navigation rail and select the **Voice** tab:

- **Sampling steps** controls Rectified Flow `Irodori-TTS-v5-Small` (default `40` for highest quality; drop to `16` for faster replies). Distilled 4-step models (`MF`, `PDD4`) automatically use 4 steps.
- **GGUF model file** lists every `.gguf` inside `models\`. Drop in `Irodori-TTS-1.3B-MF-v5-Q8_0.gguf`, `Irodori-TTS-1.3B-MF-v5-F16.gguf`, or `Irodori-TTS-1.3B-PDD-4step-v5-F16.gguf`, pick it, save, and click **Restart**.
- **Compute device** switches between `Auto`, `Vulkan0` (RTX 5080), `Vulkan1` (integrated GPU), and `cpu` (0 VRAM).
- **Auto-start with AntigravitySpace** starts `speech.exe` when the app opens and stops only its spawned PID when the app closes.

## Automatic emotion steering

Every companion turn outputs `[mood:...]`, `[cue:...]`, `[style:...]`, and a leading plain-English Irodori delivery tag inside Japanese `[SPEAK]` text (for example `[cheerful, animated]` or `[shy, flustered]`), plus optional scoped tags (`<whisper>`, `<emphasis>`, `<soft>`, `<fast>`, `<slow>`, `<stress>`, `<forceful>`). AntigravitySpace routes the line to the matching `kotone_*` voice when the selected voice is `kotone`, forwards `[style:...]` as `instructions`, and strips tags from the visible speech bubble.

## Optional external Python server

If you prefer running `Aratako/Irodori-TTS-Server` directly, switch **Local runtime backend** to **Python server** in Tweaks, set **Engine folder** to your checkout, and save. Keep `IRODORI_HOST=127.0.0.1` so the server stays off your LAN.
