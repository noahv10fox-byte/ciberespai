import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

// Historial local de objetivos completados. Cada línea es un sobre cifrado con
// el mismo esquema que los secretos (`enc:v1:`): sin la clave del equipo no se
// puede leer ni el nombre del juego. El CSV se genera en memoria al exportar,
// así que el archivo que queda en disco nunca está en claro.
const MAX_BYTES = 2 * 1024 * 1024;
const SECRET_PREFIX = 'enc:v1:';
const MAX_FLUSH_ROUNDS = 8;

// El contexto se captura al encolar cada tarea: si se reinicializa el historial
// mientras una escritura anterior sigue viva, esa escritura termina en su
// carpeta y no en la nueva.
let context = { file: '', baseDir: '', cipher: null };
let queue = Promise.resolve();

export function initHistory(dataDir, secretCipher = null) {
  context = {
    file: join(dataDir, 'history.jsonl'),
    baseDir: dataDir,
    cipher: secretCipher,
  };
  mkdirSync(dataDir, { recursive: true });
}

async function encryptionAvailable(cipher) {
  try {
    return Boolean(cipher && (await cipher.available()));
  } catch {
    return false;
  }
}

function isSealed(value) {
  return typeof value === 'string' && value.startsWith(SECRET_PREFIX);
}

async function seal(entry, cipher) {
  if (!(await encryptionAvailable(cipher))) return null;
  try {
    return SECRET_PREFIX + (await cipher.encrypt(JSON.stringify(entry)));
  } catch {
    return null;
  }
}

async function open(value, cipher) {
  if (!isSealed(value) || !cipher) return null;
  try {
    return JSON.parse(await cipher.decrypt(value.slice(SECRET_PREFIX.length)));
  } catch {
    return null;
  }
}

function rotateIfNeeded(ctx) {
  try {
    if (statSync(ctx.file).size >= MAX_BYTES) {
      renameSync(ctx.file, join(ctx.baseDir, 'history.1.jsonl'));
    }
  } catch {
    // Sin archivo todavía o sin permisos: el append decidirá.
  }
}

function writeLines(path, lines) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, lines.length ? `${lines.join('\n')}\n` : '', 'utf8');
  renameSync(tmp, path);
}

async function appendSealed(entry, ctx) {
  const sealed = await seal(entry, ctx.cipher);
  if (!sealed) return false;
  try {
    rotateIfNeeded(ctx);
    appendFileSync(ctx.file, `${JSON.stringify({ enc: sealed })}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

// Todo pasa por la misma cola: así una lectura no ve media línea, una migración
// no pisa un objetivo recién appended y dos cierres no escriben a la vez. La cola
// absorbe los fallos para que una tarea rota no bloquee las siguientes.
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// Las escrituras se encadenan para que dos objetivos completados a la vez no
// intercalen líneas; si el cifrado no está disponible no se escribe nada.
export function appendHistory(entry) {
  if (!context.file) return Promise.resolve(false);
  const ctx = context;
  const record = { t: Date.now(), ...entry };
  return enqueue(() => appendSealed(record, ctx)).catch(() => false);
}

async function readFileEntries(path, cipher) {
  if (!path || !existsSync(path)) return { entries: [], legacy: false };
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return { entries: [], legacy: false };
  }
  const entries = [];
  let legacy = false;
  for (const line of text.split('\n')) {
    if (!line) continue;
    let parsed = null;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (parsed && typeof parsed.enc === 'string') {
      const record = await open(parsed.enc, cipher);
      if (record && typeof record === 'object') entries.push(record);
    } else if (parsed && typeof parsed === 'object') {
      // Formato anterior (texto plano): se devuelve y se reescribe cifrado.
      legacy = true;
      entries.push(parsed);
    }
  }
  return { entries, legacy };
}

async function encryptLegacy(entries, path, cipher) {
  if (!(await encryptionAvailable(cipher))) return false;
  const lines = [];
  for (const entry of entries) {
    const sealed = await seal(entry, cipher);
    if (!sealed) return false;
    lines.push(JSON.stringify({ enc: sealed }));
  }
  try {
    writeLines(path, lines);
    return true;
  } catch {
    return false;
  }
}

async function readEntries(ctx) {
  const { entries, legacy } = await readFileEntries(ctx.file, ctx.cipher);
  if (legacy) await encryptLegacy(entries, ctx.file, ctx.cipher);
  return entries;
}

// La lectura entra en la cola para no cruzarse con un append o con la
// migración de una línea antigua en texto plano.
export function readHistory() {
  if (!context.file) return Promise.resolve([]);
  const ctx = context;
  return enqueue(() => readEntries(ctx)).catch(() => []);
}

async function migrateFile(ctx, path) {
  const { entries, legacy } = await readFileEntries(path, ctx.cipher);
  if (legacy) await encryptLegacy(entries, path, ctx.cipher);
}

// Migra el historial anterior y también la copia rotada, sin bloquear el motor.
export function migrateHistory() {
  if (!context.file) return Promise.resolve(false);
  const ctx = context;
  return enqueue(async () => {
    await migrateFile(ctx, ctx.file);
    await migrateFile(ctx, join(ctx.baseDir, 'history.1.jsonl'));
    return true;
  }).catch(() => false);
}

// Vacía la cola antes de salir: espera los appends pendientes y también los que
// se encolen mientras se está vaciando (el último tick puede completar un
// objetivo justo antes del cierre). No lanza: el cierre siempre debe terminar.
export async function flushHistory() {
  if (!context.file) return false;
  for (let round = 0; round < MAX_FLUSH_ROUNDS; round += 1) {
    const pending = queue;
    await pending.catch(() => {});
    if (pending === queue) return true;
  }
  return false;
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function historyToCsv(entries) {
  const source = entries ?? (await readHistory());
  const header = ['timestamp', 'appid', 'game', 'action', 'target_minutes', 'elapsed_minutes'];
  const rows = source.map((entry) => [
    entry.t ? new Date(entry.t).toISOString() : '',
    entry.appid,
    entry.name,
    entry.action,
    Math.round(Number(entry.targetSeconds || 0) / 60),
    Math.round(Number(entry.elapsedSeconds || 0) / 60),
  ]);
  return `${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

export async function writeHistoryExport(path) {
  writeFileSync(path, await historyToCsv(), 'utf8');
  return path;
}
