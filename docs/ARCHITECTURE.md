# Architecture

Ciberespai is an Electron app with a deliberately small surface: one main process, one engine, one plain renderer. There is no server, no database and no build step for the UI.

## Process split

```
┌───────────────────────────── Electron main ─────────────────────────────┐
│  electron/main.mjs                                                      │
│    window · tray · autostart · IPC · screenshots · window geometry      │
│                                                                         │
│  src/farm.mjs ── EventEmitter ── ipcMain ('state', 'log')               │
│    ├── src/steam.mjs      (steam-user session)                          │
│    ├── src/store.mjs      (state.json + secrets)                        │
│    └── src/steamstore.mjs (store search, AppID names)                   │
└───────────────▲──────────────────────────────────────────┬─────────────┘
                │ contextBridge (preload.cjs)              │ webContents.send
┌───────────────┴──────────────────────────────────────────▼─────────────┐
│  renderer/ (index.html, styles.css, app.js)                            │
│    tabs · queue · history · accounts · plans · Steam Guard · language   │
└────────────────────────────────────────────────────────────────────────┘
```

The renderer never imports Node modules. `preload.cjs` exposes exactly six things on `window.ciberespai`: `snapshot`, `i18n`, `search`, `action`, `onState`, `onLog`.

## IPC

| Channel | Direction | Notes |
| --- | --- | --- |
| `state:get` | invoke | Full snapshot (account, games, totals, logs, language). |
| `i18n:get` | invoke | Language list, default language and all five tables. |
| `search` | invoke | Steam store search; returns `{ ok, items }`. |
| `action` | invoke | Whitelisted actions: `login`, `guard`, `resendGuard`, `logout`, `switchAccount`, `removeAccount`, `setLanguage`, `addGame`, `patchGame`, `removeGame`, `stopAll`, `clearDone`. Errors carry a `code` and optional `vars` that the renderer translates. |
| `state` | main → renderer | Broadcast after every change and every engine tick. |
| `log` | main → renderer | One history entry `{ t, key, vars, level }` (or `{ msg }` for raw Steam text). |

## Engine

`Farm` owns the state, the 1-second tick and the history ring buffer (last 200 entries, last 80 sent in the snapshot).

- A game increments `elapsedSeconds` and `totalSeconds` while its status is `active`.
- When `elapsedSeconds >= targetSeconds` (and the target is not `0`, the "unlimited" value) the game becomes `done` and a history entry is written.
- Every 15 seconds the state is persisted; every `CIBERESPAI_COMMIT_MS` (default 4 hours, minimum 10 seconds) the Steam session is re-established so Steam writes the accumulated hours.
- `syncGames()` sends the list of active AppIDs to `steam-user`; the same list is restored after a reconnect.

`SteamSession` wraps `steam-user`: `loggedOn`, `steamGuard`, `refreshToken`, `error` and `disconnected` become both a status change and a history entry. `ERESULT` codes map to translation keys (`steam.err5`, …) and the raw Steam message is kept as a fallback.

## Persistence

`state.json` (in `%APPDATA%\Ciberespai\data`) holds:

```json
{
  "account": { "accountName": "…", "password": "enc:v1:…", "refreshToken": "enc:v1:…",
               "sharedSecret": "enc:v1:…", "remember": true, "autoConnect": true },
  "settings": { "language": "en", "plan": "basic" },
  "stats": { "streakDays": 12, "bestStreak": 21, "lastActiveDay": "2026-12-06" },
  "accounts": [{ "id": "alt", "accountName": "Alt", "password": "enc:v1:…",
                 "refreshToken": "enc:v1:…", "sharedSecret": "enc:v1:…",
                 "remember": true, "autoConnect": true }],
  "games": [{ "appid": 440, "name": "enc:v1:…", "targetSeconds": 3600,
              "elapsedSeconds": 120, "totalSeconds": 8000 }]
}
```

Secrets and game names are encrypted with AES-256-GCM. Electron uses `safeStorage`, which keeps its key in `Local State` wrapped by Windows DPAPI; headless mode (`src/oscrypt.mjs`) reproduces the same `v10` format with DPAPI directly, so both can read the same file. Writes are chained (`this.saving`) so two saves never interleave, and a failed save becomes a history entry instead of crashing the engine. `history.jsonl` stores one encrypted envelope per line (`{ "enc": "enc:v1:…" }`); it is decrypted only in memory, and the CSV export is generated from those decrypted entries. Legacy plaintext names and history lines are re-encrypted on load.

`window.json` stores `{ bounds, maximized }`. On launch the bounds are matched against the display with the largest intersection, clamped to its work area, and rejected if fewer than 120×80 px would be visible. The maximized flag is tracked from window events because Windows stops reporting a minimized window as maximized.

## Interface

No framework: `renderer/app.js` renders from the snapshot and re-renders on every `state` event. It keeps a small DOM diff for the queue (cards are rebuilt only when the game list or language changes) and formats durations, percentages and dates locally. Language tables arrive once over IPC; `tr(key, vars)` resolves from the current language with Spanish as fallback.

History entries store keys rather than sentences, so switching language repaints the whole log; the tray menu is rebuilt for the same reason.

## Screenshot mode

`--shot=<file>` is a development aid used for the README. It is detected before the store is initialised:

1. A temporary profile is created under `%TEMP%` and `app.setPath('userData', …)` points there, so the capture cannot read or write real credentials (the legacy `state.json` migration is skipped as well).
2. The window is shown without stealing focus (`showInactive`), optional steps run (`--shot-view`, `--shot-modal`, `--shot-guard`, `--shot-lang`, `--shot-plan`), and the page is captured after a short settle delay. With `--shot-demo` the throwaway profile is seeded first with a demo account, three games and a few history entries, and the session is marked online in memory only — nothing connects to Steam.
3. The PNG is written, the temporary profile is deleted and the process exits.

## Release pipeline

1. `electron-builder --win dir` produces `release-tmp/win-unpacked` (asar enabled, `signAndEditExecutable: false`).
2. `scripts/finalize-release.mjs` copies the pristine `electron.exe` over `Ciberespai.exe`, verifies a single SHA-256, and ships the headless `.cmd` helpers.
3. `release/win-unpacked` is promoted and packaged into `Ciberespai-win64.zip` (Windows `bsdtar`).

`bun run check` (used by CI) validates syntax with `bun build --no-bundle` and checks translation-table parity and referenced keys, without installing Electron.

## Limits and deliberate choices

- One Steam session at a time; 30 games is the engine's ceiling.
- Only Windows: DPAPI, `tasklist`/`taskkill` helpers and the tray behaviour are Windows-specific.
- No auto-update: distributing a new zip is the update mechanism.
- `bun test` covers secret storage, game-name and history encryption, switching/removing saved accounts, Steam session wiring, history and translation tables; the live Steam flow still depends on credentials and is verified by hand.
