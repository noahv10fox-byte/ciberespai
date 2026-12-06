import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmptyState, initStore, loadState, saveState } from '../src/store.mjs';

const dirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ciberespai-test-'));
  dirs.push(dir);
  return dir;
}

function fakeCipher(overrides = {}) {
  return {
    available: async () => overrides.available ?? true,
    encrypt: async (text) => Buffer.from(text, 'utf8').toString('base64'),
    decrypt: async (token) => Buffer.from(token, 'base64').toString('utf8'),
    ...overrides,
  };
}

function withSecrets(state) {
  state.account.accountName = 'demo';
  state.account.password = 'p@ss';
  state.account.refreshToken = 'refresh-token';
  state.account.sharedSecret = 'shared-secret';
  return state;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('store secrets', () => {
  test('encrypts secrets and decrypts them on load', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher());
    await saveState(withSecrets(createEmptyState()));

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    for (const key of ['password', 'refreshToken', 'sharedSecret']) {
      expect(raw.account[key].startsWith('enc:v1:')).toBe(true);
    }

    const loaded = await loadState();
    expect(loaded.account.password).toBe('p@ss');
    expect(loaded.account.refreshToken).toBe('refresh-token');
    expect(loaded.account.sharedSecret).toBe('shared-secret');
  });

  test('fails closed when encryption is unavailable', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher({ available: async () => false }));
    const state = withSecrets(createEmptyState());

    await expect(saveState(state)).rejects.toThrow(/cifrado/);
    expect(existsSync(join(dir, 'state.json'))).toBe(false);
  });

  test('fails closed when encryption throws', async () => {
    const dir = tempDir();
    initStore(
      dir,
      fakeCipher({
        encrypt: async () => {
          throw new Error('boom');
        },
      }),
    );
    const state = withSecrets(createEmptyState());

    await expect(saveState(state)).rejects.toThrow(/cifrar/);
    expect(existsSync(join(dir, 'state.json'))).toBe(false);
  });

  test('still saves non-secret state without a cipher', async () => {
    const dir = tempDir();
    initStore(dir, null);
    const state = createEmptyState();
    state.games = [{ appid: 440, name: 'Team Fortress 2', targetSeconds: 600, elapsedSeconds: 0, totalSeconds: 0 }];

    await saveState(state);

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    expect(raw.account.password).toBe('');
    expect(raw.games).toHaveLength(1);
  });

  test('writes atomically and keeps a backup to recover from corruption', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher());

    const first = withSecrets(createEmptyState());
    await saveState(first);
    const second = withSecrets(createEmptyState());
    second.account.accountName = 'second';
    await saveState(second);

    expect(existsSync(join(dir, 'state.json.tmp'))).toBe(false);
    expect(existsSync(join(dir, 'state.json.bak'))).toBe(true);

    writeFileSync(join(dir, 'state.json'), '{ truncated', 'utf8');
    const recovered = await loadState();
    expect(recovered.account.accountName).toBe('demo');
    expect(recovered.account.password).toBe('p@ss');
  });

  test('does not persist secrets when remember is off', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher());
    const state = withSecrets(createEmptyState());
    state.account.remember = false;

    await saveState(state);

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    expect(raw.account.password).toBe('');
    expect(raw.account.refreshToken).toBe('');
    expect(raw.account.sharedSecret).toBe('');
    expect(raw.account.remember).toBe(false);
  });

  test('saves and loads additional accounts with encrypted secrets', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher());
    const state = withSecrets(createEmptyState());
    state.account.accountName = 'main';
    state.accounts = [
      {
        id: 'alt',
        accountName: 'Alt',
        password: 'alt-pass',
        refreshToken: 'alt-token',
        sharedSecret: 'alt-secret',
        remember: true,
        autoConnect: true,
      },
    ];

    await saveState(state);

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    expect(raw.accounts[0].password.startsWith('enc:v1:')).toBe(true);
    expect(raw.accounts[0].refreshToken.startsWith('enc:v1:')).toBe(true);

    const loaded = await loadState();
    expect(loaded.accounts[0].accountName).toBe('Alt');
    expect(loaded.accounts[0].password).toBe('alt-pass');
    expect(loaded.accounts[0].refreshToken).toBe('alt-token');
  });

  test('re-encrypts plaintext secrets once encryption is available', async () => {
    const dir = tempDir();
    initStore(dir, fakeCipher());
    writeFileSync(
      join(dir, 'state.json'),
      JSON.stringify({
        account: { accountName: 'demo', password: 'plain', refreshToken: '', sharedSecret: '' },
        settings: { language: 'es' },
        games: [],
      }),
      'utf8',
    );

    const loaded = await loadState();
    expect(loaded.account.password).toBe('plain');

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    expect(raw.account.password.startsWith('enc:v1:')).toBe(true);
  });
});
