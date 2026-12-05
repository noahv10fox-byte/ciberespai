# Contributing to Ciberespai

Thanks for taking the time to help. This is a small, dependency-light Electron app: plain JavaScript modules in the main process, plain HTML/CSS/JS in the renderer, no framework, no build step for the UI.

## Before you start

- Read [README.md](README.md) for how the app works and how to run it.
- For bugs, open an issue with the template: version, Windows version, steps, and the exact message you saw.
- For security problems, do **not** open a public issue. Follow [SECURITY.md](SECURITY.md).
- Never paste Steam credentials, refresh tokens, shared secrets or the contents of `%APPDATA%\Ciberespai\data\state.json` into an issue or PR.

## Setup

Requirements: Windows 10/11 and Bun ≥ 1.1.

```bash
bun install
bun run start
bun run check
```

`bun run check` must pass before you open a pull request. It verifies that every module parses and that the five language tables have exactly the same keys as the Spanish base table, plus that every `log.*`, `tray.*` and `steam.err*` key used in the code exists.

## Ground rules

- **Keep the visual identity.** Colours, typography and layout are deliberate; changes to the look need a proposal in an issue first.
- **No new runtime dependencies** unless they are clearly necessary. The renderer must stay framework-free.
- **Everything local.** No analytics, no remote logging, no new endpoints beyond Steam.
- **Security stays in the main process.** The renderer talks to the engine only through the preload bridge; never enable `nodeIntegration`.
- **Comments and UI copy are Spanish-first.** The interface ships five languages; comments follow the existing tone.

## Adding or changing a string

1. Add the key to the `es` table in `src/i18n.mjs`.
2. Add the same key to `en`, `pt`, `fr` and `de`.
3. Use it through `t()` in the main process, `tr()` in the renderer, or `translate()` in shared modules.
4. Run `bun run check`.

History entries are stored as `{ key, vars }` so they can be re-rendered in another language; use `pushLog({ key, vars }, level)` instead of a literal message. Messages that come straight from Steam can use `{ msg }`.

## Adding a language

Copy a table, translate the values, add the code to `LANGUAGES` and `DICTIONARIES`, then run `bun run check`.

## Commits and pull requests

- One logical change per PR; keep unrelated formatting out.
- Write commit subjects in the imperative, short and specific (`Fix window geometry when the display is gone`).
- In the PR description: what changed, why, how you tested it, and anything you could not test.
- UI changes: include a screenshot. `--shot` uses a throwaway profile, so it is safe to capture without exposing an account; `--shot-demo` seeds that profile with a demo account and queue for documentation shots.

## Licence

By contributing you agree that your changes are released under the [MIT licence](LICENSE).
