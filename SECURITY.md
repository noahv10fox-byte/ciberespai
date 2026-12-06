# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 2.0.x | Yes |
| 1.0.x | No |

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Use GitHub's private reporting: open the repository's **Security** tab and choose **Report a vulnerability**, or contact the maintainer through their GitHub profile.

Include the version, how the app was installed, what an attacker could do, and the smallest reproduction you have. You should get an answer within a few days. Please give a reasonable window to ship a fix before publishing details.

## What is in scope

- Leaks of stored secrets (Steam password, refresh token, shared secret), game names or history outside `%APPDATA%\Ciberespai`.
- Reading `history.jsonl`, its rotated copy or stored game names without the decryption key.
- Escaping the renderer sandbox (`contextIsolation`, no `nodeIntegration`, preload bridge).
- Ways for a malicious page or file to make the engine report games or read data.
- Privilege escalation, command injection through the environment variables or `.cmd` scripts.
- Data loss caused by the persistence layer (encrypted state, window geometry, headless lock).

## What is out of scope

- Automated playtime breaking Steam's Subscriber Agreement, or accounts limited because of it.
- Windows SmartScreen or Smart App Control refusing to run the unsigned binary.
- Anyone with access to your Windows user profile (DPAPI decrypts for that user by design).
- Issues in Steam or in the `steam-user` dependency itself; report those upstream.

## How secrets are stored

Passwords, refresh tokens and shared secrets are encrypted with AES-256-GCM. The key lives in Electron's `Local State` file, wrapped with Windows DPAPI for the current user, so another Windows account cannot read it. The headless mode uses the same format (`src/oscrypt.mjs`), which is why both modes can read the same `state.json`.

Saved accounts use the same envelope, one encrypted record per account. Game names in `state.json` and every completed-target entry in `history.jsonl` (including the rotated file) are encrypted too: the history file cannot be read without the key, and the CSV is generated in memory only when you ask for an export. Account names, targets and window geometry remain plaintext metadata. Secrets and game names never fall back to plaintext: if encryption is unavailable, the store fails closed, and history appends are skipped instead of being written in the clear.

There is no cloud component: the only outbound traffic is the Steam session and the Steam store search.

## Limits of this model

No local application can be called unbreakable. Someone who controls the Windows session, an administrator, malware already running as that user, or a flaw in Electron, Windows DPAPI or the Steam libraries can still reach the data or the session. Ciberespai reduces the attack surface (sandbox, context isolation, denied permissions, no remote content, allow-listed links, encrypted secrets, pinned patched dependencies) and keeps the remaining risk visible instead of promising zero vulnerabilities.
