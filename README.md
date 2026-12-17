# AntigravitySpace

AntigravitySpace is a standalone Windows desktop companion and daily planner built with Electron 35, React, TypeScript, and the Antigravity CLI (`agy acp`). It combines a full-screen stage centered on Fujita Kotone with hidden pop-up Daily Space tools and two strictly separated chat channels.

## Features

- **Muse Space stage mode.** Fujita Kotone stands over adaptive day and night dorm room backgrounds. Goals, Schedule, Calendar, Weather, News, Character, Loops, Plugins, Usage, and Tweaks remain collapsed as edge launcher icons until clicked, and close with their corner `X` button, `Escape`, or backdrop click.
- **Interactive 3D Gakumas avatar.** Renders all 16 Gakuen Idolmaster idols and 617 exported outfits from the vendored `Gakumas-Player` slice inside a transparent same-origin iframe (`web/public/gakumas-stage/host.html`). Supports cursor look-at, Web Worker spring-bone physics, bone-projected head-pat and body-poke reactions, 28 semantic `[cue:...]` motions, day and night lighting presets, and `AnalyserNode` lip-sync. Falls back to the transparent 2D portrait if WebGL2 is unavailable.
- **Strictly isolated dual channels.**
  - **Companion bar (Kotone).** Typed input only (no microphone, `SpeechRecognition`, or `getUserMedia`). Runs in a separate lazy `agy acp` process with zero MCP tools and auto-denied permissions. Spoken TTS output stays strictly in Japanese, and Kotone always addresses you as `プロデューサー`. Includes a character card editor, persona, keyword lorebook, JSONL turn history, and proactive session rotation.
  - **Gemini Assistant drawer (`SILENT`).** Connects to `agy acp` with full tool access (including Google Workspace and `/mcp/space`). Never triggers TTS audio, companion bubble updates, or avatar motion cues.
- **Local TTS support.** Connects to a loopback Irodori-TTS v5 server (`127.0.0.1`, `localhost`, or `[::1]` only) with DPAPI-encrypted optional API keys, plus a built-in `bibibobo` fallback and an `Off` mode. See [docs/irodori-tts-setup.md](docs/irodori-tts-setup.md) and [docs/voice-references.md](docs/voice-references.md).
- **Persistent SHA-256 3D asset cache.** Large `.glb`, `.vmd`, and texture files stay out of Git and out of the `.exe`. On first 3D launch, Kotone's assets download from the pinned manifest origin, verify exact byte length and SHA-256 digest, and save into `%APPDATA%\antigravity-space\antigravity-space\gakumas-cache\`. The app also reads optional read-only caches from `<portable-exe-folder>\gakumas-cache` and the `GAKUMAS_LOCAL_LIBRARY` environment variable.

## Prerequisites

- Windows 10 or 11 (x64).
- Antigravity CLI (`agy`) installed and signed in for live Gemini and Kotone replies.
- Optional local [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) server for neural Japanese voice synthesis.

## Run from source

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run start:electron
```

## Build the portable `.exe`

```powershell
npm.cmd run scan:secrets
npm.cmd run package:exe
```

`electron-builder` writes a single clickable executable to `release\AntigravitySpace-2.0.0-portable.exe`. Copy it anywhere on disk and double-click to launch.

## Data storage and migration

See [docs/migration.md](docs/migration.md) for the exact local data layout and instructions for importing existing Daily Space plans.

## Privacy and licensing

This repository is intended to stay **private** for personal use.

- Root application code is licensed under `MIT` (see [LICENSE](LICENSE)).
- `server/src/companion/` adapts selected helpers from [Tavern-In-AGY](https://github.com/FACK-ANTHROPEEC/Tavern-In-AGY) under `Apache-2.0`.
- `third_party/gakumas-stage/` vendors a trimmed slice of [Gakumas-Player](https://github.com/a1415102876-alt/Gakumas-Player) under `GPL-3.0-only` (see `third_party/gakumas-stage/LICENSE`), plus Three.js r152 under `MIT`.
- Full attribution and exclusion details live in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Do not commit or redistribute copyrighted game models, textures, motions, or voice samples.
