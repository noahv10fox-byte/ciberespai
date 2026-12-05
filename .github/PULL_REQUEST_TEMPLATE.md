## What changed

<!-- One or two sentences. Link the issue it closes, if any. -->

## Why

<!-- The problem behind the change. -->

## How it was tested

- [ ] `bun run check` passes
- [ ] `bun run start` opens the app and the affected screen works
- [ ] Screenshot attached for UI changes (`--shot` uses a throwaway profile)

## Checklist

- [ ] No credentials, tokens or `state.json` contents in the diff, logs or screenshots
- [ ] New or changed strings exist in all five language tables (`src/i18n.mjs`)
- [ ] No new runtime dependencies, and the renderer still has no Node access
- [ ] History entries use `{ key, vars }` instead of hard-coded sentences
