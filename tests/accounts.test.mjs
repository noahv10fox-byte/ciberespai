import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Farm } from '../src/farm.mjs';
import { createEmptyState, initStore, loadState } from '../src/store.mjs';

const dirs = [];
let farm = null;

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ciberespai-accounts-'));
  dirs.push(dir);
  return dir;
}

function fakeCipher() {
  return {
    available: async () => true,
    encrypt: async (text) => Buffer.from(text, 'utf8').toString('base64'),
    decrypt: async (token) => Buffer.from(token, 'base64').toString('utf8'),
  };
}

function stateWithAccounts() {
  const state = createEmptyState();
  state.account = {
    accountName: 'main',
    password: 'main-pass',
    refreshToken: 'main-token',
    sharedSecret: '',
    remember: true,
    autoConnect: false,
  };
  state.accounts = [
    {
      id: 'alt',
      accountName: 'Alt',
      password: 'alt-pass',
      refreshToken: 'alt-token',
      sharedSecret: '',
      remember: true,
      autoConnect: false,
    },
    {
      id: 'second',
      accountName: 'Second',
      password: 'second-pass',
      refreshToken: '',
      sharedSecret: '',
      remember: true,
      autoConnect: false,
    },
  ];
  return state;
}

function boot() {
  const dir = tempDir();
  initStore(dir, fakeCipher());
  farm = new Farm(stateWithAccounts());
  // El cambio de cuenta intenta reconectar; en el test solo se comprueba el estado.
  farm.connect = () => farm.snapshot();
  return { dir, instance: farm };
}

afterEach(() => {
  farm?.dispose();
  farm = null;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('saved accounts', () => {
  test('switches account, saves the previous one and keeps secrets encrypted', async () => {
    const { dir, instance } = boot();

    const snapshot = instance.switchAccount('alt');
    expect(snapshot.account.accountName).toBe('Alt');
    expect(instance.state.account.password).toBe('alt-pass');
    expect(instance.state.account.refreshToken).toBe('alt-token');
    expect(instance.state.accounts.map((account) => account.id).sort()).toEqual(['main', 'second']);

    await instance.saving;

    const text = readFileSync(join(dir, 'state.json'), 'utf8');
    expect(text).not.toContain('main-pass');
    expect(text).not.toContain('alt-pass');
    const raw = JSON.parse(text);
    expect(raw.account.accountName).toBe('Alt');
    expect(raw.account.password.startsWith('enc:v1:')).toBe(true);
    expect(raw.accounts.map((account) => account.id).sort()).toEqual(['main', 'second']);
    for (const account of raw.accounts) {
      expect(account.password.startsWith('enc:v1:')).toBe(true);
    }

    const loaded = await loadState();
    expect(loaded.account.accountName).toBe('Alt');
    expect(loaded.account.password).toBe('alt-pass');
    expect(loaded.accounts.find((account) => account.id === 'main').password).toBe('main-pass');
  });

  test('removes one saved account without touching the active account or the rest', async () => {
    const { dir, instance } = boot();

    const snapshot = instance.removeAccount('second');
    expect(snapshot.accounts.map((account) => account.id)).toEqual(['alt']);
    expect(instance.state.account.accountName).toBe('main');
    expect(instance.state.account.password).toBe('main-pass');

    await instance.saving;

    const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
    expect(raw.accounts.map((account) => account.id)).toEqual(['alt']);
    expect(raw.account.accountName).toBe('main');

    const loaded = await loadState();
    expect(loaded.account.accountName).toBe('main');
    expect(loaded.account.password).toBe('main-pass');
    expect(loaded.accounts.map((account) => account.id)).toEqual(['alt']);
    expect(loaded.accounts[0].password).toBe('alt-pass');
  });

  test('rejects switching to an account that is not saved', () => {
    boot();
    let error = null;
    try {
      farm.switchAccount('missing');
    } catch (err) {
      error = err;
    }
    expect(error?.code).toBe('accountMissing');
    expect(farm.state.account.accountName).toBe('main');
  });

  test('rejects removing an account that is not saved', () => {
    boot();
    let error = null;
    try {
      farm.removeAccount('missing');
    } catch (err) {
      error = err;
    }
    expect(error?.code).toBe('accountMissing');
    expect(farm.state.accounts).toHaveLength(2);
  });
});
