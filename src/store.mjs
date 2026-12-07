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
  dailySeconds: {},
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

function hasPlaintextSecrets(raw) {
  if (!raw || typeof raw !== 'object') return false;
  const values = [
    raw.account?.password,
    raw.account?.refreshToken,
    raw.account?.sharedSecret,
    ...(Array.isArray(raw.accounts)
      ? raw.accounts.flatMap((account) => [account?.password, account?.refreshToken, account?.sharedSecret])
      : []),
    ...(Array.isArray(raw.games) ? raw.games.map((game) => game?.name) : []),
  ];
  return values.some((value) => typeof value === 'string' && value && !isEncrypted(value));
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

// El respaldo se copia del state anterior antes de sustituirlo. Si ese state
// era de una versión sin cifrar, el respaldo quedaría legible: se elimina en
// cuanto el principal ya está cifrado. Un respaldo ilegible tampoco sirve para
// recuperar y podría contener fragmentos, así que también se descarta.
function scrubPlaintextBackup() {
  const backup = `${stateFile}.bak`;
  try {
    if (hasPlaintextSecrets(JSON.parse(readFileSync(backup, 'utf8')))) {
      rmSync(backup, { force: true });
    }
  } catch {
    try {
      rmSync(backup, { force: true });
    } catch {}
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
    games: Array.isArray(raw?.games) ? raw.games : [],
  };
}

async function sealSecret(text) {
  try {
    return SECRET_PREFIX + (await cipher.encrypt(text));
  } catch {
    throw Object.assign(
      new Error('No se pudieron cifrar los datos sensibles; no se ha guardado nada.'),
      { code: 'secretEncryptionFailed' },
    );
  }
}

// Si no hay un valor nuevo, se conserva el que ya estaba guardado: nunca se
// borra un secreto por el hecho de no haber podido descifrarlo en esta sesión.
// Un valor anterior en claro nunca se copia tal cual: se cifra o se descarta.
// Si hay un secreto nuevo y el cifrado no está disponible (o falla), se aborta
// el guardado: fail-closed, nunca se escribe una contraseña o un token en claro.
async function encodeSecret(value, previous, available) {
  const text = typeof value === 'string' ? value : '';
  const prior = typeof previous === 'string' ? previous : '';
  if (!text) {
    if (!prior) return '';
    if (isEncrypted(prior)) return prior;
    if (!available) return '';
    return sealSecret(prior);
  }
  if (!available) {
    throw Object.assign(
      new Error('El cifrado del sistema no está disponible; no se guardarán datos sensibles en texto plano.'),
      { code: 'secretStorageUnavailable' },
    );
  }
  return sealSecret(text);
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
    // Los nombres de juego también se cifran: sin la clave solo queda el AppID.
    const savedGames = Array.isArray(raw.games) ? raw.games : [];
    const games = await Promise.all(
      savedGames.map(async (game) => ({
        ...game,
        name: await decodeSecret(game.name),
      })),
    );
    const state = {
      account: { ...EMPTY.account, ...stored, password, refreshToken, sharedSecret },
      settings: { ...EMPTY.settings, ...(raw.settings || {}) },
      stats: { ...EMPTY.stats, ...(raw.stats || {}) },
      accounts,
      games,
      dailySeconds:
        raw.dailySeconds && typeof raw.dailySeconds === 'object' && !Array.isArray(raw.dailySeconds)
          ? raw.dailySeconds
          : {},
    };
    const hasPlaintext = hasPlaintextSecrets(raw);
    const available = await encryptionAvailable();
    if (hasPlaintext && available) {
      try {
        await saveState(state);
        // La copia de seguridad se hizo antes de cifrar y conservaría el texto
        // plano anterior: se descarta; el siguiente guardado crea una cifrada.
        rmSync(`${stateFile}.bak`, { force: true });
      } catch {}
    }
    // También puede quedar un respaldo en claro de una versión anterior aunque
    // el principal ya esté cifrado: se limpia al cargar, sin esperar a guardar.
    if (available) scrubPlaintextBackup();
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
  const stored = storedSecrets();
  // Los nombres de juego se conservan aunque el cifrador no esté disponible en
  // esta sesión: perder el sobre cifrado no debe convertir el nombre en ''.
  const previous = keepSecrets ? stored : { active: {}, accounts: [], games: stored.games };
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
    dailySeconds:
      state.dailySeconds && typeof state.dailySeconds === 'object' && !Array.isArray(state.dailySeconds)
        ? state.dailySeconds
        : {},
    games: await Promise.all(
      state.games.map(async (g) => ({
        appid: g.appid,
        name: await encodeSecret(g.name, previous.games.find((item) => item.appid === g.appid)?.name, available),
        targetSeconds: g.targetSeconds,
        elapsedSeconds: g.elapsedSeconds || 0,
        totalSeconds: g.totalSeconds || 0,
      })),
    ),
  };
  writeStateFile(JSON.stringify(payload, null, 2));
  scrubPlaintextBackup();
}
