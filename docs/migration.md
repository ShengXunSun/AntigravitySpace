# Migration and local data

AntigravitySpace keeps its own local storage separate from earlier prototypes and the Antigravity `daily-space` plugin. Running or upgrading AntigravitySpace does not modify those existing folders.

## Where AntigravitySpace stores data

All persistent files live beside `AntigravitySpace.exe` inside its self-contained `data\` folder (or `<repo>\data\` in development), keeping `C:\` untouched:

```text
AntigravitySpace-Portable\data\
  antigravity-space\   # app state, memories, automations, 3D cache, TTS config
  chromium\            # browser cache and local storage
  logs\                # runtime logs
  tmp\                 # temporary files
```

| File or folder | Purpose |
| --- | --- |
| `spaces.json` | Daily goals, time blocks, calendar events, weather city, and news links |
| `automations.json` | Local scheduled automations (migrated once from legacy `loops.json` if present) |
| `automation-runs\*.jsonl` | Append-only per-automation execution logs (newest 100 read per automation) |
| `companion\state.json` | Active character card, user persona (defaults to `プロデューサー`), pinned and keyword memories, and rotation settings |
| `companion\stories\*.jsonl` | Append-only companion conversation history and turn summaries |
| `tts-config.json` | Loopback voice engine settings, model selection, device, steps, voice ID, volume, and DPAPI-encrypted optional bearer token |
| `agent-permissions.json` | Separate turbo local permission flags for Gemini and character chat (both default to off) |
| `workspace-auth.json` | Local Google Workspace OAuth client configuration (never committed) |
| `gakumas-cache\` | SHA-256 verified 3D models, textures, and motions downloaded on demand |

To carry an existing 3D cache into a portable folder, copy it into `data\antigravity-space\gakumas-cache\` or place a read-only `gakumas-cache\` folder beside `AntigravitySpace.exe` inside `AntigravitySpace-Portable\` (or set `GAKUMAS_LOCAL_LIBRARY`).

## Importing legacy Daily Space data

If you previously used the Antigravity `daily-space` plugin (`%USERPROFILE%\.gemini\antigravity\daily-space\spaces.json`):

1. Launch AntigravitySpace.
2. Switch to **Grid** mode in the top bar (or open any Daily Space modal).
3. Click **Import legacy Daily Space** when shown.

AntigravitySpace copies your goals, time blocks, news links, and settings into its own `spaces.json` without editing or deleting the plugin's original file.

## Untouched legacy folders

The following directories remain untouched unless you choose to remove them yourself:

- Earlier standalone `daily-space` repository.
- Installed Antigravity plugin folder under `%USERPROFILE%\.gemini\config\plugins\daily-space`.

## Upgrading untouched defaults

If you launched an earlier development build before the Japanese TTS and `プロデューサー` update without editing the default persona or Kotone card, AntigravitySpace upgrades them automatically on next start while leaving any customized cards, personas, or memories unchanged.
