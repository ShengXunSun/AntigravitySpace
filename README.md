# AntigravitySpace

AntigravitySpace is a standalone Windows desktop companion and daily planner built with Electron 35, React, TypeScript, and the Antigravity CLI (`agy acp`). It combines a full-screen stage centered on an interactive 3D Gakuen Idolmaster character with hidden pop-up Daily Space tools and two strictly separated chat channels.

## Features

- **Muse Space stage mode.** The active character stands over adaptive day and night dorm room backgrounds (defaulting to Fujita Kotone). Goals, Schedule, Calendar, Weather, News, Character, Automations, Plugins, Usage, and Tweaks remain collapsed as edge launcher icons until clicked, and close with their corner `X` button, `Escape`, or backdrop click.
- **Interactive 3D Gakumas avatars with linked profiles.** Renders all 16 Gakuen Idolmaster characters and 617 exported outfits from the vendored `Gakumas-Player` slice inside a transparent same-origin iframe (`web/public/gakumas-stage/host.html`). Switching the avatar in **Tweaks** (`Avatar` tab) or switching the active card in **Character and Memory** updates the 3D model, character card, separate chat history, per-character click reactions, and TTS voice together, and persists across restarts. Supports cursor look-at, Web Worker spring-bone physics, bone-projected head-pat and body-poke reactions, 35 semantic `[cue:...]` motions (filtered per character with 7 dedicated signature cues), day and night lighting presets, and `AnalyserNode` lip-sync. Falls back to the transparent 2D portrait if WebGL2 is unavailable.
- **Strictly isolated dual channels with multimodal voice and image input.**
  - **Companion bar.** Supports typed input, clipboard image copy-paste (`Ctrl+V`), attach button, and drag-and-drop image understanding (up to 4 images per message, saving compact compressed WebP/JPEG thumbnails in Character Chat History with click-to-zoom lightbox), plus `agy acp` multimodal voice dictation (`Ctrl+M` or mic icon, transcribing and organizing speech into the input box before sending, with zero legacy `SpeechRecognition`). Runs in a separate lazy `agy acp` process with the same Daily Space, Automations, Clock, and Google Workspace MCP tools as Gemini so the active character can set up goals, schedules, timers, automations, and calendar events directly when asked. Ships with 16 built-in character cards (preserving user edits while auto-upgrading newly voiced characters), keeps spoken TTS output strictly in Japanese, and addresses you with each character's Japanese Producer form (Kotone strictly uses `プロデューサー`). Includes a character card editor, persona, keyword lorebook, per-character JSONL turn history, and proactive session rotation.
  - **Gemini Assistant drawer (`SILENT`).** Connects to `agy acp` (512k context budget) with full tool access (including Google Workspace, Automations, Clock, and `/mcp/space`), clipboard/file/drag-and-drop image understanding with transcript thumbnails and lightbox preview, plus its own `agy acp` multimodal voice dictation button (`Ctrl+M`). Never triggers TTS audio, companion bubble updates, or avatar motion cues.
  - **Per-channel local permissions.** Open **Tweaks** then **Agent** for separate **Gemini turbo local permissions** and **Character chat turbo local permissions** toggles (both default to off, stored in `data\antigravity-space\agent-permissions.json`). When off, Daily Space, Automations, and read-only Workspace lookups are approved automatically and all other actions prompt for approval with the requesting channel's name.
- **Local Automations dashboard.** Wide adaptive light and dark master-detail modal with starter templates, a visual cadence builder (`Hourly`, `Daily`, `Weekdays`, `Weekly`, `Custom`), IANA timezone picker, live next-three-run preview, conversation reuse option, model selector, optional Japanese TTS completion notice, append-only JSONL run history (`data\antigravity-space\automation-runs\`), and `Copy sidecar.json` export. New automations start paused and execute locally via `croner` while AntigravitySpace is open.
- **Bundled local TTS engine.** Auto-starts the native [speech.cpp](https://github.com/nyosegawa/speech.cpp) (`v0.19.0` Vulkan) server on loopback (`127.0.0.1`, `localhost`, or `[::1]` only) with zero Python runtime required, plus an optional external Python server backend and an `Off` mode. Default packaged setup uses `Irodori-TTS-1.3B-v5-F16.gguf` (`64` sampling steps with T2 anti-artifact CFG tuning, `Auto` GPU) and 70 pre-encoded `.voice.gguf` presets (`7.65 MiB`) covering 15 voiced characters with automatic emotion-suffix routing (`happy`, `excited`, `gentle`, `soft`) and nearest-preset fallback from each reply's mood, cue, and `[style:...]` caption. The 1 character without local source audio (`hkne`) stays silent by default until you add a `.voice.gguf` file or choose a manual override in **Tweaks** (`Voice` tab). See [docs/irodori-tts-setup.md](docs/irodori-tts-setup.md) and [docs/voice-references.md](docs/voice-references.md).
- **Bilingual English and Simplified Chinese UI.** Switch between `English` and `简体中文` at the top of **Tweaks** (`Stage` tab) to update all interface text, date/time formats, and character subtitles while keeping spoken TTS audio strictly in Japanese.
- **Independent multi-day Schedule and Calendar views, persistent Goals, Clock timers, varied motions, and per-item Notifications.** Browse Schedule and Calendar independently across `Day` (default with one-click `Tomorrow`, previous/next, and date/month/year jump picker), Monday-to-Sunday `Week` agenda, and Monday-to-Sunday `Month` grid views, move blocks across dates, and sync Google Calendar by day, week, or month while keeping Clock and Notifications anchored to Today. Configure independent per-item notification timings (`Now`, `5m`, `10m`, `15m`, `30m`) directly on Schedule blocks, Calendar events, and Automations. Start an ephemeral Countdown Timer or Count-up Stopwatch (with exact `H/M/S` multi-reminders, live stage pills, MCP tools, and in-character start and reminder voice reactions) that stays running across modal closes and resets on app exit. Manage Active, Future, and Done goals with celebrations and varied character motions.
- **Self-contained storage and 100% offline 3D asset pack.** All persistent files, Chromium data, logs, and temporary files live inside `data\` beside `AntigravitySpace.exe` (keeping `C:\` untouched). The GitHub Release ships a read-only `<app-folder>\gakumas-cache\` pack covering all 16 idols' default costumes, facial effects, and all 35-cue motions so every character renders and animates offline with zero external CDN downloads. Selecting any extra costume from the 617-outfit catalog downloads on demand with SHA-256 verification.

## Install from standalone GitHub Release (recommended, zero dependencies)

Every compiled binary, 2D art asset, 3D idol/motion pack, `speech.cpp` runtime, 70 voice presets, and the `Irodori-TTS-1.3B-v5-F16.gguf` model is attached directly to the private GitHub Release (`v2.7.0`). No Node.js, Python, PyTorch, or external asset downloads are required.

1. Open the repository's **Releases** page and download all files from the latest release into one empty folder (`AntigravitySpace-v2.7.0-win-x64-app.zip`, `AntigravitySpace-v2.7.0-tts-engine-and-voices.zip`, `Irodori-TTS-1.3B-v5-F16.gguf.part1`, `Irodori-TTS-1.3B-v5-F16.gguf.part2`, `AntigravitySpace-v2.7.0-gakumas-3d-pack.zip`, `Assemble-AntigravitySpace.cmd`, `Assemble-AntigravitySpace.ps1`, and `SHA256SUMS.txt`).
2. Double-click `Assemble-AntigravitySpace.cmd`. It verifies every SHA-256 checksum, extracts the portable folder, rejoins the split GGUF model, and checks the reassembled file digest.
3. Open the created `AntigravitySpace-Portable\` folder and double-click `AntigravitySpace.exe`.
4. **First-time account sign-in.** No developer credentials or user data are bundled in the release. On first launch, `AuthGate` prompts you to install Antigravity CLI (`agy`) if not yet installed, then sign in with **your own Google account** (connecting to your own Antigravity plan in your OS keyring) or your own Gemini API key. To enable Google Calendar or Workspace tools, import your own Google Cloud Desktop OAuth `client_secret.json` in **Plugins and Workspace**.

## Prerequisites (building from source)

- Windows 10 or 11 (x64) and Node.js 22+.
- Antigravity CLI (`agy`) installed and signed in with your own Google account for live Gemini and companion replies.
- `speech.cpp` runtime, `Irodori-TTS` v5 GGUF model, and `.voice.gguf` presets placed under `resources\speech-cpp\` (or assembled from the GitHub Release).

## Run from source

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd test
npm.cmd run start:electron
```

## Build the standalone portable release

```powershell
npm.cmd run scan:secrets
npm.cmd run package:exe
node scripts/build-standalone-release.mjs --version 2.7.0 --speech-dir "<path-to-speech-cpp>" --gakumas-cache "<path-to-gakumas-cache>" --out "<output-dir>"
```

`electron-builder` writes the unpacked x64 app folder to `release\win-unpacked\`, and `build-standalone-release.mjs` audits it for zero user data, splits the GGUF model below GitHub's 2 GiB release asset limit, packs the offline 3D library, and writes `SHA256SUMS.txt` plus `Assemble-AntigravitySpace.cmd`.

## Data storage and migration

See [docs/migration.md](docs/migration.md) for the exact local data layout and instructions for importing existing Daily Space plans.

## Privacy and licensing

This repository is intended to stay **private** for personal use.

- Root application code is licensed under `MIT + NO CLAUDE License (MITNC-1.0)` (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`, see [LICENSE](LICENSE)).
- `server/src/companion/` adapts selected helpers from [Tavern-In-AGY](https://github.com/FACK-ANTHROPEEC/Tavern-In-AGY) under `Apache-2.0`.
- `third_party/gakumas-stage/` vendors a trimmed slice of [Gakumas-Player](https://github.com/a1415102876-alt/Gakumas-Player) under `GPL-3.0-only` (see `third_party/gakumas-stage/LICENSE`), plus Three.js r152 under `MIT`.
- The optional bundled [speech.cpp](https://github.com/nyosegawa/speech.cpp) runtime and [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) v5 weights are licensed under `MIT` (kept outside Git).
- Full attribution and exclusion details live in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Do not commit or redistribute copyrighted game models, textures, motions, or voice samples.
