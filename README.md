<div align="center">

<img src="renderer/icon.png" width="76" alt="Ciberespai" />

# Ciberespai

**A local Steam hours engine for Windows.**  
Add games, choose a target, and let the engine report them as running — no servers, no cloud, no telemetry.

[Español](README.es.md) · [Screenshots](#screenshots) · [Install](#install) · [Development](#development) · [Architecture](docs/ARCHITECTURE.md)

![License](https://img.shields.io/badge/license-MIT-5fe3ff)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-3b82f6)
![Electron](https://img.shields.io/badge/electron-45-a78bfa)
![Languages](https://img.shields.io/badge/languages-5-34d399)

</div>

> [!WARNING]
> Automating playtime goes against the [Steam Subscriber Agreement](https://store.steampowered.com/subscriber_agreement/) and can get an account limited. Use it on your own accounts and at your own risk. Ciberespai is not affiliated with, endorsed by, or supported by Valve.

## Demo

[![Ciberespai demo: panel, farm and the add-game flow](docs/screenshots/showcase-demo.gif)](https://github.com/noahv10fox-byte/ciberespai/raw/main/docs/showcase.mp4)

<sub>12-second loop of the real app. Full **[31-second tour at 1080p / 60 fps](docs/showcase.mp4)** (3.1 MB): panel with the daily streak, farm, history, saved accounts, the Basic plan and the Premium plan — recorded with a throwaway demo profile.</sub>

## Why

Steam counts playtime in batches while a session reports games as running. Ciberespai keeps that session on **your** machine, with a small dashboard around it:

- **Local only.** No intermediate servers, no open ports, no analytics.
- **Yours.** Credentials are stored encrypted with Windows DPAPI and never leave the computer.
- **Quiet.** Lives in the tray, can start with Windows, and has a windowless mode for a server.
- **Honest.** Every limit is visible in the UI: 30 games per session, per-game targets, cooldowns.

## Features

- **Game queue** — search the Steam store or paste an AppID; up to 30 games reported at once.
- **Per-game targets** — 30 min to 24 h, or unlimited. The engine stops a game by itself when it reaches the goal.
- **Pause, resume, restart** — from the card, or pause everything with one button.
- **Steam sign-in** — email Steam Guard code, mobile authenticator code, or an optional shared secret for automatic 2FA.
- **Remembered session** — Steam's refresh token avoids asking for the code again for months.
- **Auto-reconnect** — if Steam drops the session, the engine links again and keeps the queue.
- **Two ways to run** — desktop app with tray and autostart, or headless for a server.
- **5 languages** — Español, English, Português, Français, Deutsch. The interface, history log and tray follow the chosen language.
- **Window memory** — size, position and maximized state are restored, clamped to the current display.
- **No framework** — plain HTML, CSS and JavaScript in the renderer.
- **Exportable history** — completed targets are saved locally and can be exported to CSV.
- **Daily streak** — every day you farm counts; the panel shows the current run and the best run.
- **Saved accounts** — keep several Steam accounts encrypted on this computer and switch with one click.
- **Plans** — Basic is free forever; Pro and Premium are the paid support editions, with their limits and prices visible in the app.

## Plans

The **Plans** tab shows the three support editions and their launch prices:

| Plan | Price | Includes |
| --- | --- | --- |
| Basic | Free, forever | 1 account, up to 5 games, exportable history, 100% local |
| Pro | 4,99 € one-time | 3 accounts, up to 15 games, exportable history, 100% local |
| Premium | 9,99 € one-time | 10 accounts, up to 30 games, remote panel (soon), early builds |

Basic stays free and fully functional. Pro and Premium are support editions; their purchase and activation will arrive with the store, so the cards are informational for now.

## Screenshots

| Panel | Farm | History |
| --- | --- | --- |
| ![Panel](docs/screenshots/panel.png) | ![Farm](docs/screenshots/farm.png) | ![History](docs/screenshots/history.png) |

| Account | Basic plan | Premium plan |
| --- | --- | --- |
| ![Account](docs/screenshots/account.png) | ![Basic](docs/screenshots/plans-basic.png) | ![Premium](docs/screenshots/plans-premium.png) |

<sub>Captured in English with a throwaway demo profile (`--shot-demo`); no real account is involved.</sub>

## Install

**Windows 10/11 (x64).** Download `Ciberespai-win64.zip` from the [Releases](../../releases) page, extract it anywhere and run `Ciberespai.exe`.

1. Open **Cuenta** and sign in with your Steam username and password.
2. Steam emails a verification code; type it in the guard block that appears.
3. Go to **Farm**, add a game, pick a duration, done.

The build is unsigned. Windows SmartScreen, or Smart App Control on recent installs, may warn or block it: use *More info → Run anyway*, or allow the file in Windows Security. If Smart App Control is enforcing and refuses to run it, the app cannot start until the policy allows it.

Everything is stored in `%APPDATA%\Ciberespai`. Deleting that folder resets the app (including the saved account).

## Development

Requirements: **Windows** and **Bun** ≥ 1.1. Node.js is not needed; Electron is a dev dependency.

```bash
bun install
bun run start        # launch the app from source
bun run check        # static checks: syntax + translation tables
bun run test         # unit tests: secret storage and language tables
```

| Command | What it does |
| --- | --- |
| `bun run start` | Runs Electron against `electron/main.mjs`. |
| `bun run headless` | Runs the engine without a window (`src/headless.mjs`). |
| `bun run check` | Verifies syntax of every module and all 5 language tables. |
| `bun run test` | Runs the unit tests with Bun's test runner. |
| `bun run dist` | Builds `release/win-unpacked` and finalizes the executable. |
| `bun run dist:nsis` | Builds the NSIS installer. |
| `bun run icons` | Regenerates the icon set from the emblem script. |

To produce the portable zip after `bun run dist`:

```bash
cd release/win-unpacked
tar -a -c -f ../../Ciberespai-win64.zip *
```

## Headless mode

For an always-on machine, Ciberespai can farm without a window, tray or desktop session:

```bat
scripts\start-headless.cmd    :: starts the engine
scripts\status-headless.cmd   :: prints the PID and the last log lines
scripts\stop-headless.cmd     :: stops it using headless.lock
```

The first headless start needs an account. Either open the app once on that Windows user, or pass credentials through the environment:

| Variable | Purpose |
| --- | --- |
| `CIBERESPAI_ACCOUNT` | Steam username for the first login. |
| `CIBERESPAI_PASSWORD` | Password for the first login (encrypted afterwards). |
| `CIBERESPAI_SHARED_SECRET` | Optional Steam Guard shared secret for automatic 2FA. |
| `CIBERESPAI_USER_DATA` | Profile folder (default `%APPDATA%\Ciberespai`). |
| `CIBERESPAI_DATA_DIR` | Data folder (default `<profile>\data`). |
| `CIBERESPAI_LOG` | Log file read by `status-headless.cmd`. |

## Configuration and flags

| Variable / flag | Effect |
| --- | --- |
| `CIBERESPAI_COMMIT_MS` | Reconnect/commit interval in ms (minimum 10000, default 4 h). |
| `--tray` | Starts hidden in the tray. |
| `--no-tray` / `CIBERESPAI_NO_TRAY=1` | Development only: forces a tray failure to test the minimize fallback. |
| `--shot=<file.png>` | Captures the window to a PNG and exits. Uses a throwaway profile. |
| `--shot-view=<tab>` | Opens a tab (`panel`, `farm`, `historial`, `cuenta`, `planes`, `acerca`). |
| `--shot-plan=<plan>` | Marks a plan as current in captures (`basic`, `pro`, `premium`). |
| `--shot-modal=<id>` | Clicks an element before capturing (for example `add-game`). |
| `--shot-guard` | Shows the Steam Guard block. |
| `--shot-lang=<code>` | Switches the language before capturing. |
| `--shot-demo` | Seeds the throwaway profile with a demo account and queue, for documentation screenshots. |

`--shot` never reads or writes your real data: it runs on a temporary profile under `%TEMP%` and deletes it on exit.

## Data and privacy

| Path | Contents |
| --- | --- |
| `%APPDATA%\Ciberespai\data\state.json` | Active account, saved accounts, settings and game names; every secret and game name encrypted with DPAPI (`enc:v1:`). |
| `%APPDATA%\Ciberespai\data\window.json` | Window size, position and maximized state. |
| `%APPDATA%\Ciberespai\data\history.jsonl` | Completed targets, encrypted at rest and exported to CSV on demand. |
| `%APPDATA%\Ciberespai\headless.lock` | PID of the headless instance. |

- Passwords, refresh tokens and shared secrets are encrypted with AES-256-GCM using the key that Electron keeps in `Local State`, wrapped by Windows DPAPI for the current user.
- Game names in `state.json` and every history entry use the same envelope. Without the key the history file cannot be read; CSV is built in memory only when you export, and nothing sensitive is written in plaintext.
- There is no telemetry, no crash reporting and no update check.
- Outbound traffic is limited to Steam (game session) and `store.steampowered.com` (game search and names).
- The renderer has no Node access: `contextIsolation` is on, `nodeIntegration` is off, the sandbox is enabled, and everything goes through a small preload bridge. External links are limited to HTTPS on known hosts.
- The renderer denies every browser permission (camera, microphone, notifications, clipboard), blocks webviews, and DevTools are disabled in packaged builds.
- Saved accounts use the same AES-256-GCM envelope as the active account; a single saved account can be removed without touching the others.
- Dependency overrides pin the Steam stack to patched `adm-zip`, `protobufjs` and `tar` releases. `bun audit` still reports advisories in the Electron Builder toolchain, which only runs while packaging — not in the shipped app.

## Languages

The UI ships with `es`, `en`, `pt`, `fr` and `de`. Every string lives in `src/i18n.mjs`; the renderer receives the tables over IPC. To add a language, copy a table, translate the values, add it to `LANGUAGES` and `DICTIONARIES`, and run `bun run check` — it fails if a key is missing or unused.

## Project structure

```
electron/        main process (window, tray, IPC, autostart, captures)
  main.mjs
  preload.cjs
renderer/        plain HTML + CSS + JS interface
src/             engine
  farm.mjs       queue, timers, snapshots, history
  steam.mjs      Steam session, Guard flow, reconnect, commits
  store.mjs      state.json persistence and secret handling
  oscrypt.mjs    DPAPI cipher for headless mode
  i18n.mjs       five translation tables and formatters
  steamstore.mjs Steam store search and AppID names
  headless.mjs   windowless entry point
scripts/         release finalization, icons, checks, .cmd helpers
docs/            architecture notes and screenshots
```

## Contributing

Issues and pull requests are welcome — read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Security reports go through [SECURITY.md](SECURITY.md); please never paste credentials or session tokens in an issue.

## License

[MIT](LICENSE) © 2026 Ciberespai Team. Steam and Steam Guard are trademarks of Valve Corporation.
