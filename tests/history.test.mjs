import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Farm } from '../src/farm.mjs';
import {
  appendHistory,
  clearHistory,
  flushHistory,
  historyToCsv,
  initHistory,
  migrateHistory,
  purgeHistory,
  readHistory,
  writeHistoryExport,
} from '../src/history.mjs';
import { createEmptyState, initStore } from '../src/store.mjs';

const dirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ciberespai-history-'));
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

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('history', () => {
  test('appends encrypted entries and reads them back', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher());
    await appendHistory({
      appid: 440,
      name: 'Team Fortress 2',
      action: 'done',
      targetSeconds: 600,
      elapsedSeconds: 600,
    });
    await appendHistory({
      appid: 1245620,
      name: 'Elden Ring',
      action: 'done',
      targetSeconds: 1200,
      elapsedSeconds: 1200,
    });

    const text = readFileSync(join(dir, 'history.jsonl'), 'utf8');
    expect(text).not.toContain('Team Fortress 2');
    expect(text).not.toContain('Elden Ring');
    expect(text).toContain('enc:v1:');

    const entries = await readHistory();
    expect(entries).toHaveLength(2);
    expect(entries.unreadable).toBe(0);
    expect(entries[0].appid).toBe(440);
    expect(typeof entries[0].t).toBe('number');
    expect(entries[1].name).toBe('Elden Ring');
  });

  test('exports CSV with headers, quoting and minutes from encrypted entries', async () => {
    initHistory(tempDir(), fakeCipher());
    await appendHistory({
      appid: 1,
      name: 'A "quoted", game',
      action: 'done',
      targetSeconds: 1800,
      elapsedSeconds: 1800,
    });

    const csv = await historyToCsv();
    const [header, row] = csv.trim().split('\n');
    expect(header).toBe('timestamp,appid,game,action,target_minutes,elapsed_minutes');
    expect(row).toContain('"A ""quoted"", game"');
    expect(row.endsWith(',30,30')).toBe(true);
  });

  test('writes the export to the requested path', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher());
    await appendHistory({ appid: 440, name: 'TF2', action: 'done', targetSeconds: 600, elapsedSeconds: 600 });
    const target = join(dir, 'export.csv');

    expect(await writeHistoryExport(target)).toBe(target);
    const text = readFileSync(target, 'utf8');
    expect(text).toContain('timestamp,appid,game,action,target_minutes,elapsed_minutes');
    expect(text).toContain('TF2');
  });

  test('cannot read encrypted history without the key', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher());
    await appendHistory({ appid: 440, name: 'Secret Game', action: 'done', targetSeconds: 60, elapsedSeconds: 60 });

    initHistory(dir, null);
    const unreadable = await readHistory();
    expect(unreadable).toHaveLength(0);
    expect(unreadable.unreadable).toBe(1);
  });

  test('does not write plaintext when encryption is unavailable', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher({ available: async () => false }));

    expect(await appendHistory({ appid: 440, name: 'TF2', action: 'done' })).toBe(false);
    expect(existsSync(join(dir, 'history.jsonl'))).toBe(false);
  });

  test('does not write plaintext when encryption throws', async () => {
    const dir = tempDir();
    initHistory(
      dir,
      fakeCipher({
        encrypt: async () => {
          throw new Error('boom');
        },
      }),
    );

    expect(await appendHistory({ appid: 440, name: 'TF2', action: 'done' })).toBe(false);
    expect(existsSync(join(dir, 'history.jsonl'))).toBe(false);
  });

  test('migrates legacy plaintext history, including the rotated file', async () => {
    const dir = tempDir();
    const legacy = (name, t) =>
      `${JSON.stringify({ t, appid: 440, name, action: 'done', targetSeconds: 600, elapsedSeconds: 600 })}\n`;
    const now = Date.now();
    writeFileSync(join(dir, 'history.jsonl'), legacy('Old Game', now), 'utf8');
    writeFileSync(join(dir, 'history.1.jsonl'), legacy('Older Game', now - 1000), 'utf8');

    initHistory(dir, fakeCipher());
    await migrateHistory();

    for (const name of ['history.jsonl', 'history.1.jsonl']) {
      const text = readFileSync(join(dir, name), 'utf8');
      expect(text).not.toContain('Old');
      expect(text).toContain('enc:v1:');
    }

    const entries = await readHistory();
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('Old Game');
  });

  test('ignores corrupt lines instead of throwing', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher());
    writeFileSync(join(dir, 'history.jsonl'), 'not json\n', 'utf8');
    const corrupt = await readHistory();
    expect(corrupt).toHaveLength(0);
    expect(corrupt.unreadable).toBe(0);
  });

  test('reads appends that are still in the queue', async () => {
    initHistory(tempDir(), fakeCipher());
    const pending = appendHistory({
      appid: 440,
      name: 'Queued Game',
      action: 'done',
      targetSeconds: 60,
      elapsedSeconds: 60,
    });

    expect(await pending).toBe(true);
    const queued = await readHistory();
    expect(queued).toHaveLength(1);
    expect(queued.unreadable).toBe(0);
  });

  test('flushHistory waits for appends queued before and during the flush', async () => {
    const dir = tempDir();
    let release = () => {};
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    initHistory(
      dir,
      fakeCipher({
        encrypt: async (text) => {
          await gate;
          return Buffer.from(text, 'utf8').toString('base64');
        },
      }),
    );

    const first = appendHistory({ appid: 440, name: 'First', action: 'done' });
    const flushing = flushHistory();
    // Llega mientras flushHistory ya está esperando a la primera escritura.
    const second = appendHistory({ appid: 730, name: 'Second', action: 'done' });
    release();

    expect(await flushing).toBe(true);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    const flushed = await readHistory();
    expect(flushed.map((entry) => entry.appid)).toEqual([440, 730]);
    expect(flushed.unreadable).toBe(0);
  });

  test('flushes the last completed objective before quitting', async () => {
    const dir = tempDir();
    let release = () => {};
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    initStore(dir, fakeCipher());
    initHistory(
      dir,
      fakeCipher({
        encrypt: async (text) => {
          await gate;
          return Buffer.from(text, 'utf8').toString('base64');
        },
      }),
    );
    const state = createEmptyState();
    state.games = [
      {
        appid: 440,
        name: 'Team Fortress 2',
        targetSeconds: 1,
        elapsedSeconds: 0,
        totalSeconds: 0,
        status: 'active',
      },
    ];
    const farm = new Farm(state);
    // El constructor deja los juegos en espera hasta que Steam conecta; para el
    // test se marca activo a mano antes de simular el último tick.
    farm.state.games[0].status = 'active';

    try {
      // Mismo orden que en el cierre real: primero se para el tick y después
      // se vacían el estado y el historial.
      farm.dispose();
      farm.tick();
      const flushing = flushHistory();
      expect(existsSync(join(dir, 'history.jsonl'))).toBe(false);

      release();
      expect(await flushing).toBe(true);
      await farm.saving;

      const text = readFileSync(join(dir, 'history.jsonl'), 'utf8');
      expect(text).not.toContain('Team Fortress 2');
      const entries = await readHistory();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        appid: 440,
        name: 'Team Fortress 2',
        action: 'done',
        targetSeconds: 1,
        elapsedSeconds: 1,
      });
    } finally {
      farm.dispose();
    }
  });

  test('purgeHistory removes entries older than the cutoff', async () => {
    const dir = tempDir();
    const cipher = fakeCipher();
    initHistory(dir, cipher);
    const oldEntry = { t: Date.now() - 100 * 24 * 60 * 60 * 1000, appid: 730, name: 'Ancient', action: 'done', targetSeconds: 60, elapsedSeconds: 60 };
    const sealedOld = `enc:v1:${await cipher.encrypt(JSON.stringify(oldEntry))}`;
    writeFileSync(join(dir, 'history.jsonl'), `${JSON.stringify({ enc: sealedOld })}\n`, 'utf8');
    await appendHistory({ appid: 999, name: 'New', action: 'done', targetSeconds: 60, elapsedSeconds: 60 });

    const removed = await purgeHistory({ olderThan: Date.now() - 30 * 24 * 60 * 60 * 1000 });
    expect(removed).toBe(1);
    const entries = await readHistory();
    expect(entries.map((e) => e.appid)).toEqual([999]);
  });

  test('clearHistory empties the file', async () => {
    const dir = tempDir();
    initHistory(dir, fakeCipher());
    await appendHistory({ appid: 440, name: 'TF2', action: 'done', targetSeconds: 60, elapsedSeconds: 60 });
    expect(await clearHistory()).toBe(true);
    const entries = await readHistory();
    expect(entries).toHaveLength(0);
    expect(entries.unreadable).toBe(0);
  });
});
