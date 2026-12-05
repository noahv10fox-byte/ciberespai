# Changelog

All notable changes to Ciberespai are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- English and Spanish documentation, MIT licence, contribution and security guides, issue templates and CI checks.
- `--shot-demo` and refreshed screenshots (panel, farm, history) captured in English from a throwaway demo profile.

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
