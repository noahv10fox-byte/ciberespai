import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendHistory, historyToCsv, initHistory, readHistory, writeHistoryExport } from '../src/history.mjs';

const dirs = [];

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'ciberespai-history-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('history', () => {
  test('appends entries and reads them back', () => {
    initHistory(tempDir());
    appendHistory({ appid: 440, name: 'Team Fortress 2', action: 'done', targetSeconds: 600, elapsedSeconds: 600 });
    appendHistory({ appid: 1245620, name: 'Elden Ring', action: 'done', targetSeconds: 1200, elapsedSeconds: 1200 });

    const entries = readHistory();
    expect(entries).toHaveLength(2);
    expect(entries[0].appid).toBe(440);
    expect(typeof entries[0].t).toBe('number');
    expect(entries[1].name).toBe('Elden Ring');
  });

  test('exports CSV with headers, quoting and minutes', () => {
    initHistory(tempDir());
    appendHistory({
      appid: 1,
      name: 'A "quoted", game',
      action: 'done',
      targetSeconds: 1800,
      elapsedSeconds: 1800,
    });

    const csv = historyToCsv();
    const [header, row] = csv.trim().split('\n');
    expect(header).toBe('timestamp,appid,game,action,target_minutes,elapsed_minutes');
    expect(row).toContain('"A ""quoted"", game"');
    expect(row.endsWith(',30,30')).toBe(true);
  });

  test('writes the export to the requested path', () => {
    const dir = tempDir();
    initHistory(dir);
    appendHistory({ appid: 440, name: 'TF2', action: 'done', targetSeconds: 600, elapsedSeconds: 600 });
    const target = join(dir, 'export.csv');

    expect(writeHistoryExport(target)).toBe(target);
    const text = readFileSync(target, 'utf8');
    expect(text).toContain('timestamp,appid,game,action,target_minutes,elapsed_minutes');
  });

  test('ignores corrupt lines instead of throwing', () => {
    const dir = tempDir();
    initHistory(dir);
    writeFileSync(join(dir, 'history.jsonl'), 'not json\n', 'utf8');
    expect(readHistory()).toEqual([]);
  });
});
