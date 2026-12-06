import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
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

// Cerrojo entre procesos: la cola en memoria solo serializa dentro de un
// proceso. Dos procesos (Electron + headless, o dos instancias) escribiendo
// el mismo history.jsonl a la vez podían intercalar líneas. El cerrojo se
// adquiere con creación atómica (O_EXCL) y se libera al terminar la sección.
const LOCK_STALE_MS = 5 * 60 * 1000;
// Retención: el historial no crece indefinidamente ni guarda entradas eternas.
const MAX_HISTORY_AGE_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_HISTORY_ENTRIES = 5000;
const LOCK_RETRY_MS = 25;
const LOCK_TIMEOUT_MS = 10_000;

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

function ownerAlive(pid) {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function acquireFileLock(ctx) {
  const lockPath = join(ctx.baseDir, 'history.lock');
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (true) {
    try {
      writeFileSync(lockPath, String(process.pid), { flag: 'wx' });
      return lockPath;
    } catch (err) {
      if (err.code !== 'EEXIST') return null;
    }
    let pid = 0;
    let age = Infinity;
    try {
      pid = Number(readFileSync(lockPath, 'utf8').trim());
    } catch {}
    try {
      age = Date.now() - statSync(lockPath).mtimeMs;
    } catch {}
    const stale = pid === process.pid || !ownerAlive(pid) || age > LOCK_STALE_MS;
    if (stale) {
      try {
        unlinkSync(lockPath);
      } catch {}
      continue;
    }
    if (Date.now() > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
  }
}

function releaseFileLock(lockPath) {
  if (!lockPath) return;
  try {
    unlinkSync(lockPath);
  } catch {}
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
  const lockPath = await acquireFileLock(ctx);
  try {
    rotateIfNeeded(ctx);
    appendFileSync(ctx.file, `${JSON.stringify({ enc: sealed })}\n`, 'utf8');
    return true;
  } catch {
    return false;
  } finally {
    releaseFileLock(lockPath);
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
  if (!path || !existsSync(path)) return { entries: [], legacy: false, unreadable: 0 };
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return { entries: [], legacy: false, unreadable: 0 };
  }
  const entries = [];
  let legacy = false;
  let unreadable = 0;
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
      else unreadable += 1;
    } else if (parsed && typeof parsed === 'object') {
      // Formato anterior (texto plano): se devuelve y se reescribe cifrado.
      legacy = true;
      entries.push(parsed);
    }
  }
  return { entries, legacy, unreadable };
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
  const lockPath = await acquireFileLock(ctx);
  try {
    const { entries, legacy, unreadable } = await readFileEntries(ctx.file, ctx.cipher);
    if (legacy) await encryptLegacy(entries, ctx.file, ctx.cipher);
    // Retención: descarta entradas demasiado antiguas o que excedan el tope,
    // reescribiendo el archivo si algo cambió (bajo cerrojo).
    const cutoff = Date.now() - MAX_HISTORY_AGE_MS;
    let kept = entries.filter((e) => typeof e?.t !== 'number' || e.t >= cutoff);
    if (kept.length > MAX_HISTORY_ENTRIES) kept = kept.slice(kept.length - MAX_HISTORY_ENTRIES);
    if (kept.length !== entries.length && (await encryptionAvailable(ctx.cipher))) {
      const lines = [];
      let ok = true;
      for (const e of kept) {
        const s = await seal(e, ctx.cipher);
        if (!s) { ok = false; break; }
        lines.push(JSON.stringify({ enc: s }));
      }
      if (ok) writeLines(ctx.file, lines);
    }
    // Se adjunta el contador al propio array para no romper a los llamadores
    // que esperan un array, pero exponiendo las entradas ilegibles.
    const result = kept;
    result.unreadable = unreadable;
    return result;
  } finally {
    releaseFileLock(lockPath);
  }
}

// La lectura entra en la cola para no cruzarse con un append o con la
// migración de una línea antigua en texto plano.
export function readHistory() {
  if (!context.file) {
    const empty = [];
    empty.unreadable = 0;
    return Promise.resolve(empty);
  }
  const ctx = context;
  return enqueue(() => readEntries(ctx)).catch(() => {
    const empty = [];
    empty.unreadable = 0;
    return empty;
  });
}

async function migrateFile(ctx, path) {
  const lockPath = await acquireFileLock(ctx);
  try {
    const { entries, legacy } = await readFileEntries(path, ctx.cipher);
    if (legacy) await encryptLegacy(entries, path, ctx.cipher);
  } finally {
    releaseFileLock(lockPath);
  }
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
  let source;
  if (Array.isArray(entries)) source = entries;
  else if (entries && Array.isArray(entries.entries)) source = entries.entries;
  else source = await readHistory();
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

// Vacía por completo el historial (archivo actual y rotado), bajo cerrojo.
export async function clearHistory() {
  if (!context.file) return false;
  const ctx = context;
  return enqueue(async () => {
    const lockPath = await acquireFileLock(ctx);
    try {
      const files = [ctx.file, join(ctx.baseDir, 'history.1.jsonl')];
      for (const path of files) {
        if (existsSync(path)) {
          // Borrado seguro: sobrescribe el contenido antes de truncar.
          try {
            const size = statSync(path).size;
            if (size > 0) writeFileSync(path, Buffer.alloc(size, 0));
          } catch {}
          writeLines(path, []);
        }
      }
      return true;
    } finally {
      releaseFileLock(lockPath);
    }
  }).catch(() => false);
}

// Purga entradas por antigüedad o tope. Opciones: { olderThan, maxEntries, all }.
// Sin opciones aplica la retención por defecto. Devuelve el número eliminado.
export async function purgeHistory(options = {}) {
  if (!context.file) return 0;
  const ctx = context;
  return enqueue(async () => {
    const lockPath = await acquireFileLock(ctx);
    try {
      const { olderThan, maxEntries, all } = options || {};
      const files = [ctx.file, join(ctx.baseDir, 'history.1.jsonl')];
      let totalRemoved = 0;
      if (!(await encryptionAvailable(ctx.cipher))) return 0;
      for (const path of files) {
        if (!existsSync(path)) continue;
        const { entries } = await readFileEntries(path, ctx.cipher);
        const before = entries.length;
        let kept = entries;
        if (all) {
          kept = [];
        } else {
          const cutoff = typeof olderThan === 'number' ? olderThan : Date.now() - MAX_HISTORY_AGE_MS;
          kept = entries.filter((e) => typeof e?.t !== 'number' || e.t >= cutoff);
          const cap = typeof maxEntries === 'number' ? maxEntries : MAX_HISTORY_ENTRIES;
          if (kept.length > cap) kept = kept.slice(kept.length - cap);
        }
        const removed = before - kept.length;
        // Re-sella las entradas conservadas; si alguna falla, no se toca el archivo.
        const lines = [];
        let ok = true;
        for (const e of kept) {
          const s = await seal(e, ctx.cipher);
          if (!s) { ok = false; break; }
          lines.push(JSON.stringify({ enc: s }));
        }
        if (!ok) continue;
        writeLines(path, lines);
        totalRemoved += removed;
      }
      return totalRemoved;
    } finally {
      releaseFileLock(lockPath);
    }
  }).catch(() => 0);
}

export async function writeHistoryExport(path) {
  writeFileSync(path, await historyToCsv(), 'utf8');
  return path;
}

export async function writeHistoryJsonExport(path) {
  const entries = await readHistory();
  writeFileSync(path, JSON.stringify(entries, null, 2), 'utf8');
  return path;
}
