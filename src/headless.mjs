import { readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Farm } from './farm.mjs';
import { formatLogEntry } from './i18n.mjs';
import { flushHistory, initHistory, migrateHistory } from './history.mjs';
import { createWindowsCipher } from './oscrypt.mjs';
import { getDataDir, initStore, loadState } from './store.mjs';

// Modo sin ventana ni escritorio: para un servidor siempre encendido o una tarea
// al arrancar Windows. Steam cuenta las horas mientras esta sesión reporte los
// juegos, sin ventana, bandeja ni RDP.
const roaming = process.env.APPDATA || join(process.env.USERPROFILE || '.', 'AppData', 'Roaming');
const userData = process.env.CIBERESPAI_USER_DATA || join(roaming, 'Ciberespai');

const dataDir = process.env.CIBERESPAI_DATA_DIR || join(userData, 'data');
const cipher = createWindowsCipher(userData);
initStore(dataDir, cipher);
initHistory(dataDir, cipher);

// Una sola instancia: una segunda sesión expulsaría a la que está farmeando.
// El cerrojo es un archivo con el PID que se refresca cada minuto. No bloquea el
// siguiente arranque si el dueño ya no vive (cierre brusco) ni si el cerrojo
// lleva demasiado sin refrescarse (un PID reutilizado por otro proceso).
const lockFile = join(userData, 'headless.lock');
const LOCK_STALE_MS = 5 * 60 * 1000;

function writeLock() {
  try {
    writeFileSync(lockFile, String(process.pid));
    return true;
  } catch {
    return false;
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

function acquireLock() {
  try {
    writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') return true;
  }

  let pid = 0;
  let age = Infinity;
  try {
    pid = Number(readFileSync(lockFile, 'utf8').trim());
  } catch {}
  try {
    age = Date.now() - statSync(lockFile).mtimeMs;
  } catch {}

  if (ownerAlive(pid) && age < LOCK_STALE_MS) return false;

  // Cerrojo huérfano: se borra y se reintenta en exclusiva.
  try {
    unlinkSync(lockFile);
  } catch {}
  try {
    writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

if (!acquireLock()) {
  console.log('[headless] Ya hay otra instancia farmeando con estos datos; esta se cierra.');
  process.exit(0);
}

const heartbeat = setInterval(writeLock, 60000);

process.on('exit', () => {
  clearInterval(heartbeat);
  try {
    unlinkSync(lockFile);
  } catch {}
});

const farm = new Farm(await loadState());
migrateHistory().catch(() => {});

// Las entradas llegan como clave traducible: se pintan en el idioma guardado
// para que la consola siga mostrando texto legible y no `[object Object]`.
farm.on('log', (entry) => {
  console.log(`[${new Date(entry.t).toLocaleTimeString('es-ES')}] ${formatLogEntry(farm.language, entry)}`);
});

let lastReportAt = 0;
farm.on('state', (snapshot) => {
  if (Date.now() - lastReportAt < 60000) return;
  lastReportAt = Date.now();
  const snap = snapshot || farm.snapshot();
  const minutes = Math.round(snap.totals.sessionSeconds / 60);
  console.log(
    `[headless] ${snap.account.status} · activos ${snap.totals.active}/${snap.totals.games} · ` +
      `esta sesión ${minutes} min · acumulado ${Math.round(snap.totals.allTimeSeconds / 60)} min`,
  );
});

console.log(`[headless] Datos: ${getDataDir()}`);
console.log(`[headless] Cuenta: ${farm.state.account.accountName || process.env.CIBERESPAI_ACCOUNT || ''}`);

// Primera puesta en marcha en el servidor: se entra con el token de sesión si
// ya existe (no pide código) o con CIBERESPAI_ACCOUNT/PASSWORD del entorno, que
// quedan guardados cifrados con DPAPI.
if (!farm.state.account.password && !farm.state.account.refreshToken) {
  const accountName = process.env.CIBERESPAI_ACCOUNT;
  const password = process.env.CIBERESPAI_PASSWORD;
  if (!accountName || !password) {
    console.error(
      '[headless] Sin cuenta utilizable: abre Ciberespai una vez en este Windows para guardarla, ' +
        'o arranca con CIBERESPAI_ACCOUNT y CIBERESPAI_PASSWORD.',
    );
    process.exit(1);
  }
  try {
    farm.login({
      accountName,
      password,
      sharedSecret: process.env.CIBERESPAI_SHARED_SECRET || '',
    });
  } catch (err) {
    console.error(`[headless] Login falló: ${err.message}`);
    process.exit(1);
  }
}

// Un solo cierre, aunque lleguen SIGINT y SIGTERM a la vez.
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  console.log('[headless] Parando y guardando el estado…');
  // El tick deja de completar objetivos antes de vaciar la cola: el último
  // objetivo pudo terminar justo antes de la señal y su escritura cifrada aún
  // está pendiente.
  farm.dispose();
  let deadline = null;
  let timedOut = false;
  const timeout = new Promise((resolve) => {
    deadline = setTimeout(() => {
      timedOut = true;
      resolve();
    }, 3000);
  });
  Promise.race([Promise.all([farm.persist(), flushHistory()]), timeout])
    .catch((err) => console.error('[headless] Error al guardar:', err))
    .finally(() => {
      clearTimeout(deadline);
      if (timedOut) console.error('[headless] El guardado tardó demasiado; se cierra igualmente.');
      farm.steam.logOut();
      process.exit(0);
    });
}

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);

process.on('uncaughtException', (err) => console.error('[headless] Error no capturado:', err));
process.on('unhandledRejection', (err) => console.error('[headless] Promesa rechazada:', err));
