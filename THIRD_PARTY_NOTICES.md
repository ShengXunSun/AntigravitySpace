# Third-party notices

## Tavern-In-AGY

- Repository: https://github.com/FACK-ANTHROPEEC/Tavern-In-AGY
- Inspected commit: `6def2f03ab9eebe60380398cbb86e1806ad3fd52` (`v0.10.0`)
- License: Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0.txt)

Selected pure-TypeScript algorithms and helpers in `server/src/companion/` were adapted from `Tavern-In-AGY` (`atomicFs.ts` from `storage.ts` `renameWithRetry`, `textRanges.ts` from `text-ranges.ts`, `memoryEngine.ts` from `memory-engine.ts`, `storyLog.ts` from `story-log.ts`, `lorebook.ts` from `lorebook-engine.ts`, `cardImporter.ts` from `card-parser.ts`, and `promptAssembler.ts` from `docs/DESIGN.md` and `prompt-assembler.ts`).

Modifications made for AntigravitySpace:

- Removed all runtime npm dependencies, Antigravity lifecycle hooks, MCP server, UI, IM bridges, external API proxy, EJS/QuickJS template engine, MVU stat tree, preset parser, regex scripts, helper scripts, TableDB, background analyzer, `bopomofo-filter`, `prompt-padding`, and `*-enhanced.md` agent manifests.
- Replaced unbounded `RegExp` keyword matching in lorebook scanning with plain case-insensitive substring matching by default.
- Extended the CJK token estimator in `storyLog.ts` to include Hiragana (`0x3040` to `0x309f`) and Katakana (`0x30a0` to `0x30ff`).
- Stripped `tavern_helper`, `regex_scripts`, `customExtensions`, and `resourceOrigins` during SillyTavern V2/V3 card import, and added size limits.
- Replaced host hook and director-subagent dispatch with direct `AcpClient` proactive session rotation.

## Gakumas-Player

- Repository: https://github.com/a1415102876-alt/Gakumas-Player
- Inspected commit: `431d05b7ac88ebbbeffa1c8ad6483e13b6e89aaf` (pushed 2026-12-16)
- License for original code: GNU General Public License v3.0 only (`GPL-3.0-only`, copied to `third_party/gakumas-stage/LICENSE`, https://spdx.org/licenses/GPL-3.0-only.html)
- Bundled third-party library: Three.js r152 (`third_party/gakumas-stage/vendor/three/`), MIT License (`third_party/gakumas-stage/vendor/three/LICENSE`)

Only the transitive ES-module closure of `live-portrait.js` (50 modules), `vendor/three/` (r152), core manifests (`library.json`, `gakumas-motion-map.json`, `resource-manifest.json`, `outfit-manifest.json`, `gakumas-secondary-motion.json`, `secondary-motion-manifest.json`), `secondary-motion-profiles/`, and `assets/props/` are vendored under `third_party/gakumas-stage/`. Chat, sandbox, jailbreak toggle (`meowssiah` / `gpGeminiJailbreak`), external TTS proxies, editors, live-concert engine, minigames, and `live-export-server.mjs` are excluded.

Game-related character models, textures, motions, and audio remain the property of their respective rights holders and are not licensed under `GPL-3.0-only`. AntigravitySpace keeps this integration in a private repository for personal use and does not redistribute downloaded game assets. If you ever distribute a compiled build publicly, the combined source code is subject to `GPL-3.0-only` and must exclude third-party copyrighted game assets.
