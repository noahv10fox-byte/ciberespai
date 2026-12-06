import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';

const SECRET_PREFIX = 'enc:v1:';

let dataDir = join(process.cwd(), 'data');
let stateFile = join(dataDir, 'state.json');
let cipher = null;

const EMPTY = {
  account: {
    accountName: '',
    password: '',
    refreshToken: '',
    sharedSecret: '',
    remember: true,
    autoConnect: true,
  },
  settings: {
    language: 'es',
    plan: 'basic',
  },
  stats: {
    streakDays: 0,
    bestStreak: 0,
    lastActiveDay: '',
  },
  accounts: [],
  games: [],
};

export function initStore(dir, secretCipher = null) {
  dataDir = dir;
  stateFile = join(dir, 'state.json');
  cipher = secretCipher;
  mkdirSync(dataDir, { recursive: true });
  return dataDir;
}

// El cifrador puede ser síncrono (DPAPI en el modo sin ventana) o asíncrono
// (safeStorage asíncrono de Electron 45); aquí siempre se le espera.
async function encryptionAvailable() {
  try {
    return Boolean(cipher && (await cipher.available()));
  } catch {
    return false;
  }
}

export function createEmptyState() {
  return structuredClone(EMPTY);
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(SECRET_PREFIX);
}

// El estado se escribe primero en un temporal y se sustituye con rename: una
// interrupción a mitad de escritura no puede dejar state.json truncado. Antes
// de sustituir se conserva la versión anterior como state.json.bak.
function writeStateFile(text) {
  const tmp = `${stateFile}.tmp`;
  const bak = `${stateFile}.bak`;
  const fd = openSync(tmp, 'w');
  try {
    writeSync(fd, text, 0, 'utf8');
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (existsSync(stateFile)) {
    try {
      // Solo se respalda un estado que parsea: copiar uno corrupto encima de
      // una copia buena destruiría la recuperación.
      JSON.parse(readFileSync(stateFile, 'utf8'));
      copyFileSync(stateFile, bak);
    } catch {
      // La copia es una red de seguridad: si falla, el guardado principal sigue.
    }
  }
  try {
    renameSync(tmp, stateFile);
  } catch (err) {
    // Windows puede bloquear el destino un instante (antivirus, indexador).
    try {
      renameSync(tmp, stateFile);
    } catch {
      try {
        rmSync(tmp, { force: true });
      } catch {}
      throw err;
    }
  }
}

// Si el archivo principal no parsea, se intenta la copia de respaldo.
function readStateObject() {
  for (const path of [stateFile, `${stateFile}.bak`]) {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {}
  }
  return null;
}

function storedSecrets() {
  const raw = readStateObject();
  return {
    active: {
      password: raw?.account?.password,
      refreshToken: raw?.account?.refreshToken,
      sharedSecret: raw?.account?.sharedSecret,
    },
    accounts: Array.isArray(raw?.accounts) ? raw.accounts : [],
  };
}

// Si no hay un valor nuevo, se conserva el que ya estaba guardado: nunca se
// borra un secreto por el hecho de no haber podido descifrarlo en esta sesión.
// Si hay un secreto nuevo y el cifrado no está disponible (o falla), se aborta
// el guardado: fail-closed, nunca se escribe una contraseña o un token en claro.
async function encodeSecret(value, previous, available) {
  const text = typeof value === 'string' ? value : '';
  if (!text) return typeof previous === 'string' ? previous : '';
  if (!available) {
    throw Object.assign(
      new Error('El cifrado del sistema no está disponible; no se guardarán secretos en texto plano.'),
      { code: 'secretStorageUnavailable' },
    );
  }
  try {
    return SECRET_PREFIX + (await cipher.encrypt(text));
  } catch {
    throw Object.assign(
      new Error('No se pudieron cifrar los secretos; no se ha guardado nada.'),
      { code: 'secretEncryptionFailed' },
    );
  }
}

async function decodeSecret(value) {
  const text = typeof value === 'string' ? value : '';
  if (!isEncrypted(text)) return text;
  if (!cipher) return '';
  try {
    return await cipher.decrypt(text.slice(SECRET_PREFIX.length));
  } catch {
    return '';
  }
}

export function getDataDir() {
  return dataDir;
}

export async function loadState() {
  try {
    const raw = readStateObject();
    if (!raw) return createEmptyState();
    const stored = raw.account || {};
    const [password, refreshToken, sharedSecret] = await Promise.all([
      decodeSecret(stored.password),
      decodeSecret(stored.refreshToken),
      decodeSecret(stored.sharedSecret),
    ]);
    const savedAccounts = Array.isArray(raw.accounts) ? raw.accounts : [];
    const accounts = await Promise.all(
      savedAccounts.map(async (account) => ({
        ...account,
        password: await decodeSecret(account.password),
        refreshToken: await decodeSecret(account.refreshToken),
        sharedSecret: await decodeSecret(account.sharedSecret),
      })),
    );
    const state = {
      account: { ...EMPTY.account, ...stored, password, refreshToken, sharedSecret },
      settings: { ...EMPTY.settings, ...(raw.settings || {}) },
      stats: { ...EMPTY.stats, ...(raw.stats || {}) },
      accounts,
      games: Array.isArray(raw.games) ? raw.games : [],
    };
    const plaintextValues = [
      stored.password,
      stored.refreshToken,
      stored.sharedSecret,
      ...savedAccounts.flatMap((account) => [account.password, account.refreshToken, account.sharedSecret]),
    ];
    const hasPlaintext = plaintextValues.some(
      (value) => typeof value === 'string' && value && !isEncrypted(value),
    );
    if (hasPlaintext && (await encryptionAvailable())) {
      try {
        await saveState(state);
      } catch {}
    }
    return state;
  } catch {
    return createEmptyState();
  }
}

export async function saveState(state) {
  mkdirSync(dataDir, { recursive: true });
  // Sin «recordar» los secretos viven solo en memoria: se escriben vacíos para
  // que un cierre o un guardado periódico no los deje en disco.
  const keepSecrets = state.account.remember !== false;
  const previous = keepSecrets ? storedSecrets() : { active: {}, accounts: [] };
  // Una sola consulta de disponibilidad por guardado: encodeSecret se llama
  // una vez por secreto y no hace falta preguntar tres veces.
  const available = await encryptionAvailable();
  const [password, refreshToken, sharedSecret] = await Promise.all([
    encodeSecret(keepSecrets ? state.account.password : '', previous.active?.password, available),
    encodeSecret(keepSecrets ? state.account.refreshToken : '', previous.active?.refreshToken, available),
    encodeSecret(keepSecrets ? state.account.sharedSecret : '', previous.active?.sharedSecret, available),
  ]);
  const savedAccounts = Array.isArray(state.accounts) ? state.accounts : [];
  const accounts = await Promise.all(
    savedAccounts.map(async (account) => {
      const prev = previous.accounts.find((item) => item.id === account.id) || {};
      const remember = account.remember !== false;
      const [savedPassword, savedToken, savedSecret] = await Promise.all([
        encodeSecret(remember ? account.password : '', prev.password, available),
        encodeSecret(remember ? account.refreshToken : '', prev.refreshToken, available),
        encodeSecret(remember ? account.sharedSecret : '', prev.sharedSecret, available),
      ]);
      return {
        id: account.id,
        accountName: account.accountName,
        password: savedPassword,
        refreshToken: savedToken,
        sharedSecret: savedSecret,
        remember,
        autoConnect: account.autoConnect !== false,
      };
    }),
  );
  const payload = {
    account: { ...state.account, password, refreshToken, sharedSecret },
    settings: {
      language: state.settings?.language || 'es',
      plan: state.settings?.plan || 'basic',
    },
    stats: {
      streakDays: Number(state.stats?.streakDays) || 0,
      bestStreak: Number(state.stats?.bestStreak) || 0,
      lastActiveDay: typeof state.stats?.lastActiveDay === 'string' ? state.stats.lastActiveDay : '',
    },
    accounts,
    games: state.games.map((g) => ({
      appid: g.appid,
      name: g.name,
      targetSeconds: g.targetSeconds,
      elapsedSeconds: g.elapsedSeconds || 0,
      totalSeconds: g.totalSeconds || 0,
    })),
  };
  writeStateFile(JSON.stringify(payload, null, 2));
}
