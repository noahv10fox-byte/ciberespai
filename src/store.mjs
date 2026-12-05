import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
  },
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

function storedSecrets() {
  try {
    const raw = JSON.parse(readFileSync(stateFile, 'utf8'));
    return {
      password: raw?.account?.password,
      refreshToken: raw?.account?.refreshToken,
      sharedSecret: raw?.account?.sharedSecret,
    };
  } catch {
    return {};
  }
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
    if (!existsSync(stateFile)) return createEmptyState();
    const raw = JSON.parse(readFileSync(stateFile, 'utf8'));
    const stored = raw.account || {};
    const [password, refreshToken, sharedSecret] = await Promise.all([
      decodeSecret(stored.password),
      decodeSecret(stored.refreshToken),
      decodeSecret(stored.sharedSecret),
    ]);
    const state = {
      account: { ...EMPTY.account, ...stored, password, refreshToken, sharedSecret },
      settings: { ...EMPTY.settings, ...(raw.settings || {}) },
      games: Array.isArray(raw.games) ? raw.games : [],
    };
    const hasPlaintext = [stored.password, stored.refreshToken, stored.sharedSecret].some(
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
  const previous = storedSecrets();
  // Una sola consulta de disponibilidad por guardado: encodeSecret se llama
  // una vez por secreto y no hace falta preguntar tres veces.
  const available = await encryptionAvailable();
  const [password, refreshToken, sharedSecret] = await Promise.all([
    encodeSecret(state.account.password, previous.password, available),
    encodeSecret(state.account.refreshToken, previous.refreshToken, available),
    encodeSecret(state.account.sharedSecret, previous.sharedSecret, available),
  ]);
  const payload = {
    account: { ...state.account, password, refreshToken, sharedSecret },
    settings: { language: state.settings?.language || 'es' },
    games: state.games.map((g) => ({
      appid: g.appid,
      name: g.name,
      targetSeconds: g.targetSeconds,
      elapsedSeconds: g.elapsedSeconds || 0,
      totalSeconds: g.totalSeconds || 0,
    })),
  };
  writeFileSync(stateFile, JSON.stringify(payload, null, 2), 'utf8');
}
