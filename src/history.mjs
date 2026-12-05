import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Historial local de objetivos completados. Se guarda como JSONL para poder
// añadir una línea por evento sin reescribir el archivo entero; nunca sale del
// equipo y no contiene credenciales.
const MAX_BYTES = 2 * 1024 * 1024;

let file = '';
let baseDir = '';

export function initHistory(dataDir) {
  baseDir = dataDir;
  file = join(dataDir, 'history.jsonl');
  mkdirSync(dataDir, { recursive: true });
}

function rotateIfNeeded() {
  try {
    if (statSync(file).size >= MAX_BYTES) renameSync(file, join(baseDir, 'history.1.jsonl'));
  } catch {
    // Sin archivo todavía o sin permisos: el append decidirá.
  }
}

export function appendHistory(entry) {
  if (!file) return false;
  try {
    rotateIfNeeded();
    appendFileSync(file, `${JSON.stringify({ t: Date.now(), ...entry })}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function readHistory() {
  if (!file || !existsSync(file)) return [];
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function historyToCsv(entries = readHistory()) {
  const header = ['timestamp', 'appid', 'game', 'action', 'target_minutes', 'elapsed_minutes'];
  const rows = entries.map((entry) => [
    entry.t ? new Date(entry.t).toISOString() : '',
    entry.appid,
    entry.name,
    entry.action,
    Math.round(Number(entry.targetSeconds || 0) / 60),
    Math.round(Number(entry.elapsedSeconds || 0) / 60),
  ]);
  return `${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

export function writeHistoryExport(path) {
  writeFileSync(path, historyToCsv(), 'utf8');
  return path;
}
