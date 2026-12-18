# AntigravitySpace

AntigravitySpace is a standalone Windows desktop companion and daily planner built with Electron 35, React, TypeScript, and the Antigravity CLI (`agy acp`). It combines a full-screen stage centered on an interactive 3D Gakuen Idolmaster character with hidden pop-up Daily Space tools and two strictly separated chat channels.

## Features

- **Muse Space stage mode.** The active character stands over adaptive day and night dorm room backgrounds (defaulting to Fujita Kotone). Goals, Schedule, Calendar, Weather, News, Character, Automations, Plugins, Usage, and Tweaks remain collapsed as edge launcher icons until clicked, and close with their corner `X` button, `Escape`, or backdrop click.
- **Interactive 3D Gakumas avatars with linked profiles.** Renders all 16 Gakuen Idolmaster characters and 617 exported outfits from the vendored `Gakumas-Player` slice inside a transparent same-origin iframe (`web/public/gakumas-stage/host.html`). Switching the avatar in **Tweaks** (`Avatar` tab) or switching the active card in **Character and Memory** updates the 3D model, character card, separate chat history, per-character click reactions, and TTS voice together, and persists across restarts. Supports cursor look-at, Web Worker spring-bone physics, bone-projected head-pat and body-poke reactions, 35 semantic `[cue:...]` motions (filtered per character with 7 dedicated signature cues), day and night lighting presets, and `AnalyserNode` lip-sync. Falls back to the transparent 2D portrait if WebGL2 is unavailable.
- **Strictly isolated dual channels.**
  - **Companion bar.** Typed input only (no microphone, `SpeechRecognition`, or `getUserMedia`). Runs in a separate lazy `agy acp` process with the same Daily Space, Automations, and Google Workspace MCP tools as Gemini so the active character can set up goals, schedules, automations, and calendar events directly when asked. Ships with 16 built-in character cards (preserving any user edits on upgrade), keeps spoken TTS output strictly in Japanese, and addresses you with each character's Japanese Producer form (Kotone strictly uses `プロデューサー`). Includes a character card editor, persona, keyword lorebook, per-character JSONL turn history, and proactive session rotation.
  - **Gemini Assistant drawer (`SILENT`).** Connects to `agy acp` with full tool access (including Google Workspace, Automations, and `/mcp/space`). Never triggers TTS audio, companion bubble updates, or avatar motion cues.
  - **Per-channel local permissions.** Open **Tweaks** then **Agent** for separate **Gemini turbo local permissions** and **Character chat turbo local permissions** toggles (both default to off, stored in `data\antigravity-space\agent-permissions.json`). When off, Daily Space, Automations, and read-only Workspace lookups are approved automatically and all other actions prompt for approval with the requesting channel's name.
- **Local Automations dashboard.** Wide adaptive light and dark master-detail modal with starter templates, a visual cadence builder (`Hourly`, `Daily`, `Weekdays`, `Weekly`, `Custom`), IANA timezone picker, live next-three-run preview, conversation reuse option, model selector, optional Japanese TTS completion notice, append-only JSONL run history (`data\antigravity-space\automation-runs\`), and `Copy sidecar.json` export. New automations start paused and execute locally via `croner` while AntigravitySpace is open.
- **Bundled local TTS engine.** Auto-starts the native [speech.cpp](https://github.com/nyosegawa/speech.cpp) (`v0.19.0` Vulkan) server on loopback (`127.0.0.1`, `localhost`, or `[::1]` only) with zero Python runtime required, plus an optional external Python server backend and an `Off` mode. Default packaged setup uses `Irodori-TTS-1.3B-v5-F16.gguf` (`40` sampling steps, `Auto` GPU) and 63 pre-encoded `.voice.gguf` presets (`7.11 MiB`) covering 13 voiced idols with automatic emotion-suffix routing (`happy`, `excited`, `gentle`, `soft`) and nearest-preset fallback from each reply's mood, cue, and `[style:...]` caption. The 3 characters without local source audio (`nasr`, `krnh`, `hkne`) stay silent by default until you add a `.voice.gguf` file or choose a manual override in **Tweaks** (`Voice` tab). See [docs/irodori-tts-setup.md](docs/irodori-tts-setup.md) and [docs/voice-references.md](docs/voice-references.md).
- **Self-contained storage and 3D asset cache.** All persistent files, Chromium data, logs, and temporary files live inside `data\` beside `AntigravitySpace.exe` (keeping `C:\` untouched). Large `.glb`, `.vmd`, and `.gguf` files stay out of Git. On first 3D launch, Kotone's assets download from the pinned manifest origin, verify exact byte length and SHA-256 digest, and save into `data\antigravity-space\gakumas-cache\`. The app also reads optional read-only caches from `<portable-folder>\gakumas-cache` and the `GAKUMAS_LOCAL_LIBRARY` environment variable.

## Prerequisites

- Windows 10 or 11 (x64).
- Antigravity CLI (`agy`) installed and signed in for live Gemini and companion replies.
- Bundled `speech.cpp` runtime and `Irodori-TTS` v5 GGUF weights under `resources\speech-cpp\` (or `D:\AI Projects\speech-cpp\` when running from source) for neural Japanese voice synthesis.

## Run from source

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run start:electron
```

## Build the self-contained portable folder

```powershell
$env:TMP = 'D:\AI Projects\.cache\tmp'
$env:TEMP = 'D:\AI Projects\.cache\tmp'
$env:NPM_CONFIG_CACHE = 'D:\AI Projects\.cache\npm'
$env:ELECTRON_CACHE = 'D:\AI Projects\.cache\electron'
$env:ELECTRON_BUILDER_CACHE = 'D:\AI Projects\.cache\electron-builder'
npm.cmd run scan:secrets
npm.cmd run package:exe
```

`electron-builder` writes an unpacked x64 app folder to `release\win-unpacked\`. Copy it to `D:\AI Projects\AntigravitySpace-Portable\` and place `speech.exe`, its `.dll` files, `models\Irodori-TTS-1.3B-v5-F16.gguf`, and `voices\*.voice.gguf` inside `D:\AI Projects\AntigravitySpace-Portable\resources\speech-cpp\`. Double-click `AntigravitySpace.exe` to launch.

## Data storage and migration

See [docs/migration.md](docs/migration.md) for the exact local data layout and instructions for importing existing Daily Space plans.

## Privacy and licensing

This repository is intended to stay **private** for personal use.

- Root application code is licensed under `MIT` (see [LICENSE](LICENSE)).
- `server/src/companion/` adapts selected helpers from [Tavern-In-AGY](https://github.com/FACK-ANTHROPEEC/Tavern-In-AGY) under `Apache-2.0`.
- `third_party/gakumas-stage/` vendors a trimmed slice of [Gakumas-Player](https://github.com/a1415102876-alt/Gakumas-Player) under `GPL-3.0-only` (see `third_party/gakumas-stage/LICENSE`), plus Three.js r152 under `MIT`.
- The optional bundled [speech.cpp](https://github.com/nyosegawa/speech.cpp) runtime and [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) v5 weights are licensed under `MIT` (kept outside Git).
- Full attribution and exclusion details live in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Do not commit or redistribute copyrighted game models, textures, motions, or voice samples.
