# Irodori-TTS v5 local setup guide

AntigravitySpace calls the official OpenAI-compatible server `Irodori-TTS-Server` (https://github.com/Aratako/Irodori-TTS-Server) over loopback HTTP only.

## 1. Clone and install with `uv` (NVIDIA CUDA 12.8)

```powershell
git clone https://github.com/Aratako/Irodori-TTS-Server.git
cd Irodori-TTS-Server
uv sync --extra cu128
Copy-Item .env.example .env
```

## 2. Configure `.env` for low-latency MeanFlow (4 steps)

Edit `.env` in `Irodori-TTS-Server` with these values. Leave `IRODORI_DEFAULT_NUM_STEPS` unset or commented out so the server uses the MeanFlow default of 4 steps.

```env
IRODORI_HOST=127.0.0.1
IRODORI_PORT=8088
IRODORI_HF_CHECKPOINT=Aratako/Irodori-TTS-v5-Small-MF
IRODORI_MODEL_PRECISION=bf16
IRODORI_CODEC_PRECISION=bf16
IRODORI_SDPA_CUDNN=0
IRODORI_PRELOAD=true
IRODORI_DEFAULT_RESPONSE_FORMAT=wav
IRODORI_VOICES_DIR=voices
# Optional bearer token (paste the same value into AntigravitySpace Tweaks -> Irodori-TTS API Key):
# IRODORI_API_KEY=change-me
```

Notes:

- `IRODORI_HOST=127.0.0.1` overrides the upstream `0.0.0.0` default so the server stays off your LAN.
- `IRODORI_SDPA_CUDNN=0` avoids cuDNN plan rebuild stalls on variable-length chat sentences.
- `IRODORI_DEFAULT_RESPONSE_FORMAT=wav` serves 48 kHz WAV without requiring `ffmpeg`.
- MeanFlow checkpoints ignore CFG and Sway flags and do not accept a `voice_caption` (reference audio works as expected).

## 3. Add Fujita Kotone reference clips

Follow `docs/voice-references.md` to extract the five curated `.wav` clips from `参考音频.zip` into `Irodori-TTS-Server/voices/` and save `voices/voices.json`. Do not place GPT-SoVITS `.ckpt` or `.pth` files there.

## 4. Start the server

Always pass `--no-sync` after `uv sync --extra cu128` so `uv` keeps the CUDA PyTorch backend.

```powershell
uv run --no-sync python -m irodori_openai_tts --host 127.0.0.1 --port 8088
```

Verify health:

```powershell
Invoke-RestMethod http://127.0.0.1:8088/health
```

## 5. Enable in AntigravitySpace

Open **Tweaks** in the right navigation rail, set **Voice Provider** to `Irodori-TTS (local HTTP)`, confirm endpoint http://127.0.0.1:8088, pick `kotone` (or click **Refresh Voices**), optionally save `IRODORI_API_KEY` (encrypted with Windows DPAPI), and click **Test Voice**.
