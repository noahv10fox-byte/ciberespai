# Changelog

All notable changes to Ciberespai are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Tests for switching and removing saved accounts, including what is written to disk after each operation.

### Security

- Game names in `state.json` and every completed-target entry in `history.jsonl` are now encrypted at rest with the same AES-256-GCM envelope as credentials. History is encrypted when appended and decrypted only in memory to build the CSV export; without the key the file cannot be read.
- Plaintext game names and legacy history lines (current and rotated) are migrated to ciphertext on load. If encryption is unavailable, game names and history fail closed instead of falling back to plaintext.

## [2.0.0] — 2026-12-06

### Added

- Daily streak: the panel shows the current run, the best run and a glow when today already counts.
- Saved accounts: keep several Steam accounts encrypted on the same computer, switch with one click and remove one without touching the rest.
- Plans tab with Basic (free forever), Pro (4,99 €) and Premium (9,99 €), including their limits and a current-plan badge.
- `--shot-plan=basic|pro|premium` to mark a plan in documentation captures.
- Fresh 1080p60 showcase video and GIF, plus new panel, farm, history, account and plans screenshots.
- Dependency overrides for patched `adm-zip`, `protobufjs` and `tar` releases.
- History export: completed targets are appended to `data/history.jsonl` and can be saved as CSV from the History tab.
- Dependabot for Bun dependencies and GitHub Actions, and a Windows packaging job in CI.
- Steam session tests for the Guard flow, resend cooldown, refresh tokens and the remember setting.

### Changed

- Target minutes are validated in the engine (0 or 30–1440) and non-finite stored counters are normalised to 0.
- The “remember” checkbox now controls both encrypted storage of secrets and reconnecting on launch; unchecked sessions stay in memory only.

### Security

- `state.json` is written to a temporary file, flushed, and renamed into place, keeping `state.json.bak` as a recovery copy.
- Saved accounts are encrypted with the same AES-256-GCM envelope as the active account; a remember-off account is never added to the saved list.
- The renderer denies every browser permission, blocks webviews and disables DevTools in packaged builds; the CSP now blocks objects, base URLs and form submissions.
- `bun audit` is clean for the runtime Steam stack; remaining moderate advisories belong to the Electron Builder packaging toolchain.

## [1.0.1] — 2026-12-05

### Added

- Unit tests for secret storage and language tables, run with `bun test` in CI.

### Changed

- `--demo` reuses the throwaway screenshot profile and demo data but keeps the window open, for recording the showcase without touching real Steam state.

### Fixed

- Steam store search thumbnails now load: the CSP allows the `shared.akamai.steamstatic.com` and `shared.fastly.steamstatic.com` hosts returned by the store.

### Security

- Secret storage now fails closed: if DPAPI/safeStorage is unavailable or encryption throws, nothing is written instead of falling back to plaintext.
- Renderer sandbox enabled, external links restricted to HTTPS on known hosts, and navigation outside the app document blocked.

## [1.0.0] — 2026-12-05

### Added

- Local Steam hours engine with a queue of up to 30 games, per-game targets from 30 minutes to 24 hours or unlimited, and automatic stop at the goal.
- Pause, resume, restart and clear-done actions, from each card or in bulk.
- Steam sign-in with Steam Guard by email or mobile app, optional shared secret for automatic 2FA, and a remembered refresh token.
- Automatic reconnection and periodic commits to force hour writes.
- Tray menu, start with Windows, and a fallback to minimizing when no tray is available.
- Windowless mode (`src/headless.mjs`) with a PID lock, plus `start`, `status` and `stop` helper scripts.
- Five languages (es, en, pt, fr, de) covering the interface, the history log and the tray.
- Window size, position and maximized state restored across launches and clamped to the available display.
- AES-256-GCM encryption for stored secrets, using Windows DPAPI for the key.

### Changed

- History entries carry translation keys instead of fixed Spanish sentences, so switching language repaints the whole log.
- The tray menu and tooltip are rebuilt when the language changes.
- `--shot` captures run on a throwaway profile and delete it on exit, so they can never touch real credentials.

### Fixed

- The maximized state was lost when the window was minimized before quitting.
- Language changes did not repaint history lines already on screen.
- Headless mode printed `undefined` for history entries after they became translation keys.

### Security

- Renderer isolation enforced (`contextIsolation` on, `nodeIntegration` off) with a minimal preload bridge.
