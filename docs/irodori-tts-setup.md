# Irodori-TTS v5 local voice engine setup

AntigravitySpace bundles and manages `speech.cpp` (`v0.19.0`, Windows x64 Vulkan, MIT license, https://github.com/nyosegawa/speech.cpp) over loopback HTTP (`http://127.0.0.1:8088`). It runs offline with no Python, no PyTorch, and no writes to `C:\`.

## Default bundled model and voices

Inside the assembled portable folder (`AntigravitySpace-Portable\`), the voice engine lives under `resources\speech-cpp\`:

- `speech.exe` and ggml Vulkan/CPU DLLs (58.48 MB)
- `models\Irodori-TTS-1.3B-v5-F16.gguf` (2.56 GiB, full Rectified Flow teacher of `Aratako/Irodori-TTS-v5-Small` plus bundled 48 kHz `F32` DACVAE codec)
- `voices\*.voice.gguf` (70 pre-encoded idol emotion presets across 15 voiced characters, 7.65 MiB total)

## Tuning speed and quality

Open **Tweaks** in the right navigation rail and select the **Voice** tab:

- **Sampling steps and T2 synthesis tuning** controls Rectified Flow `Irodori-TTS-v5-Small` with T2 anti-artifact defaults (`steps: 64`, `cfg_guidance_mode: "alternating"`, `cfg_scale_text: 2.4`, `cfg_scale_speaker: 3.6`, `cfg_scale_instructions: 2.5`, `cfg_scale_tag: 2.5`, `truncation_factor: 0.85`, `keep_tail: true`). Drop steps to `16`–`32` for faster replies. Distilled 4-step models (`MF`, `PDD4`) automatically use 4 steps.
- **GGUF model file** lists every `.gguf` inside `models\`. Drop in `Irodori-TTS-1.3B-MF-v5-Q8_0.gguf`, `Irodori-TTS-1.3B-MF-v5-F16.gguf`, or `Irodori-TTS-1.3B-PDD-4step-v5-F16.gguf`, pick it, save, and click **Restart**.
- **Compute device** switches between `Auto`, `Vulkan0` (RTX 5080), `Vulkan1` (integrated GPU), and `cpu` (0 VRAM).
- **Auto-start with AntigravitySpace** starts `speech.exe` when the app opens and stops only its spawned PID when the app closes.

## Automatic emotion steering

Every companion turn outputs `[mood:...]`, `[cue:...]`, `[style:...]`, and a leading plain-English Irodori delivery tag inside Japanese `[SPEAK]` text (for example `[cheerful, animated]` or `[shy, flustered]`), plus optional scoped tags (`<whisper>`, `<emphasis>`, `<soft>`, `<fast>`, `<slow>`, `<stress>`, `<forceful>`). AntigravitySpace routes the line to the matching `kotone_*` voice when the selected voice is `kotone`, forwards `[style:...]` as `instructions`, and strips tags from the visible speech bubble.

## Optional external Python server

If you prefer running `Aratako/Irodori-TTS-Server` directly, switch **Local runtime backend** to **Python server** in Tweaks, set **Engine folder** to your checkout, and save. Keep `IRODORI_HOST=127.0.0.1` so the server stays off your LAN.
