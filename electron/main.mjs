import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  Tray,
  ipcMain,
  nativeImage,
  nativeTheme,
  powerSaveBlocker,
  safeStorage,
  screen,
  shell,
} from 'electron';
import { appendFileSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Farm } from '../src/farm.mjs';
import { DEFAULT_LANGUAGE, LANGUAGES, dictionaries, translate } from '../src/i18n.mjs';
import { clearHistory, flushHistory, initHistory, migrateHistory, purgeHistory, writeHistoryExport, writeHistoryJsonExport } from '../src/history.mjs';
import { initStore, loadState } from '../src/store.mjs';
import { searchApps } from '../src/steamstore.mjs';

  const ROOT = join(import.meta.dirname, '..');
  // `--shot=<ruta>` (o CIBERESPAI_SHOT) abre la ventana, espera a que pinte y
  // guarda un PNG. Se acepta también la variante de Chromium (`--shot <ruta>`)
  // por si el lanzador separa el valor del interruptor.
  const SHOT_ARG = process.argv.find((arg) => arg.startsWith('--shot='));
  const SHOT_SWITCH = app.commandLine.getSwitchValue('shot');
  const SHOT_VALUE = SHOT_ARG ? SHOT_ARG.slice(7) : SHOT_SWITCH || process.env.CIBERESPAI_SHOT || '';
  const SHOT = SHOT_VALUE ? SHOT_VALUE : null;
  const SHOT_ABS = SHOT ? resolve(process.cwd(), SHOT) : null;
  const SHOT_LOG = process.env.CIBERESPAI_SHOT_LOG || (SHOT_ABS ? `${SHOT_ABS}.log` : null);
  // Opcionales para orientar la captura: pestaña, modal a abrir y bloque de
  // Steam Guard visible. Son solo para `--shot`, no afectan al uso normal.
  const switchValue = (name) => {
    const arg = process.argv.find((value) => value.startsWith(`--${name}=`));
    return arg ? arg.slice(name.length + 3) : app.commandLine.getSwitchValue(name);
  };
  const SHOT_VIEW = switchValue('shot-view') || process.env.CIBERESPAI_SHOT_VIEW || '';
  const SHOT_MODAL = switchValue('shot-modal') || process.env.CIBERESPAI_SHOT_MODAL || '';
  const SHOT_GUARD = process.argv.includes('--shot-guard') || process.env.CIBERESPAI_SHOT_GUARD === '1';
  const SHOT_LANG = switchValue('shot-lang') || process.env.CIBERESPAI_SHOT_LANG || '';
  const SHOT_PLAN = switchValue('shot-plan') || process.env.CIBERESPAI_SHOT_PLAN || '';
  // Datos de ejemplo para las capturas del README. Solo puede activarse junto a
  // `--shot`, así que nunca escribe en el perfil real.
  const SHOT_DEMO = Boolean(SHOT) && (process.argv.includes('--shot-demo') || process.env.CIBERESPAI_SHOT_DEMO === '1');
  // `--demo` reutiliza el perfil desechable y los datos de ejemplo, pero deja la
  // ventana abierta: sirve para grabar un showcase con la app real sin tocar los
  // datos ni la sesión de Steam del equipo.
  const DEMO = !SHOT && (process.argv.includes('--demo') || process.env.CIBERESPAI_DEMO === '1');
  const SEED_DEMO = SHOT_DEMO || DEMO;
  const TEMP_PROFILE = Boolean(SHOT || DEMO);
  const START_HIDDEN = process.argv.includes('--tray');
  const PORTABLE_DIR = process.env.PORTABLE_EXECUTABLE_DIR || '';

  // En modo captura, todo el perfil (datos, caché de Chromium, ajustes) vive en
  // una carpeta temporal desechable: una captura no puede leer ni escribir las
  // credenciales de Steam ni el estado real guardados en este equipo.
  const TEMP_PROFILE_DIR = TEMP_PROFILE ? mkdtempSync(join(tmpdir(), 'ciberespai-shot-')) : '';
  if (TEMP_PROFILE_DIR) app.setPath('userData', TEMP_PROFILE_DIR);
  const CIPHER = secretCipher();
  const DATA_DIR = initStore(join(app.getPath('userData'), 'data'), CIPHER);
  initHistory(DATA_DIR, CIPHER);

migrateLegacyState();

// safeStorage asíncrono (Electron 45): mismo formato que antes, base64 del
// buffer cifrado tras el prefijo `enc:v1:` que aplica store.mjs.
function secretCipher() {
  return {
    available: async () => {
      try {
        return await safeStorage.isAsyncEncryptionAvailable();
      } catch {
        return false;
      }
    },
    encrypt: async (text) => (await safeStorage.encryptStringAsync(text)).toString('base64'),
    decrypt: async (token) => {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(token, 'base64'));
      return result;
    },
  };
}

let farm = null;
let win = null;
let tray = null;
let trayTooltip = '';
let trayMenuLanguage = '';
let winMaximized = false;
let quitting = false;
let flushStarted = false;
let quitFlushed = false;
let suspendBlocker = null;

// La bandeja, el bloqueo de suspensión y el renderer son accesorios: si algo
// falla ahí, se registra y el farmeo sigue. Nunca debe tumbar el bucle de Farm.
function safe(label, fn) {
  try {
    fn();
  } catch (err) {
    console.error(`${label} failed:`, err);
  }
}

function migrateLegacyState() {
  // El perfil de captura estrena carpeta: no debe heredar el state.json real
  // (con la cuenta y los secretos del equipo que hace las capturas).
  if (TEMP_PROFILE) return;
  try {
    const target = join(DATA_DIR, 'state.json');
    if (existsSync(target)) return;
    const sources = [
      PORTABLE_DIR ? join(PORTABLE_DIR, 'data', 'state.json') : null,
      join(ROOT, 'data', 'state.json'),
      join(process.cwd(), 'data', 'state.json'),
    ].filter(Boolean);
    for (const source of sources) {
      if (existsSync(source)) {
        copyFileSync(source, target);
        return;
      }
    }
  } catch {}
}

function shotLog(message) {
  if (!SHOT_LOG) return;
  try {
    appendFileSync(SHOT_LOG, `${new Date().toISOString()} ${message}\n`);
  } catch {}
}

/* ---------------- datos de ejemplo para capturas ---------------- */

// `--shot-demo` rellena el perfil desechable con una cuenta y una cola de
// ejemplo, para que las capturas de documentación no salgan vacías ni en
// OFFLINE. La sesión se marca como online en memoria: no se conecta a Steam.
const DEMO_STATE = {
  account: {
    accountName: 'demo_player',
    password: '',
    refreshToken: '',
    sharedSecret: '',
    remember: true,
    autoConnect: false,
  },
  settings: { language: 'en' },
  games: [
    { appid: 440, name: 'Team Fortress 2', targetSeconds: 7200, elapsedSeconds: 5412, totalSeconds: 482300 },
    { appid: 1245620, name: 'Elden Ring', targetSeconds: 3600, elapsedSeconds: 1930, totalSeconds: 96000 },
    { appid: 1145350, name: 'Hades II', targetSeconds: 0, elapsedSeconds: 845, totalSeconds: 845 },
  ],
};

const DEMO_LOG = [
  ['log.steam.connected', {}, 'ok', 54],
  ['log.sessionSaved', {}, 'ok', 52],
  ['log.gameAdded', { name: 'Team Fortress 2', minutes: 120 }, 'ok', 48],
  ['log.gameAdded', { name: 'Elden Ring', minutes: 90 }, 'ok', 41],
  ['log.steam.commit', {}, 'info', 32],
  ['log.targetUpdated', { name: 'Elden Ring', minutes: 60 }, 'info', 18],
  ['log.gameAdded', { name: 'Hades II', minutes: 0 }, 'ok', 6],
];

function seedShotDemoState() {
  writeFileSync(join(DATA_DIR, 'state.json'), JSON.stringify(DEMO_STATE, null, 2), 'utf8');
}

function seedShotDemoSession() {
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate(),
  ).padStart(2, '0')}`;
  farm.state.stats = { streakDays: 12, bestStreak: 21, lastActiveDay: day };
  farm.state.accounts = [{ id: 'alt_player', accountName: 'alt_player' }];
  farm.steam.status = 'online';
  farm.steam.persona = 'demo_player';
  for (const game of farm.state.games) game.status = 'active';
  const now = Date.now();
  for (const [key, vars, level, minutesAgo] of DEMO_LOG) {
    farm.logs.push({ t: now - minutesAgo * 60000, key, vars, level });
  }
}

// La carpeta temporal de la captura se borra al terminar, con la imagen ya escrita.
function cleanupShotProfile() {
  if (!TEMP_PROFILE_DIR) return;
  shotLog(`profile cleanup ${TEMP_PROFILE_DIR}`);
  try {
    rmSync(TEMP_PROFILE_DIR, { recursive: true, force: true });
  } catch {}
}

/* ---------------- geometría de la ventana ---------------- */

// La ventana recuerda tamaño y posición entre arranques. Si el monitor guardado
// ya no existe o es más pequeño, se recoloca dentro del escritorio actual.
const WINDOW_STATE_FILE = join(DATA_DIR, 'window.json');
const DEFAULT_WINDOW = { width: 1280, height: 820 };
const MIN_WINDOW = { width: 1000, height: 640 };

// El maximizado se devuelve aunque las medidas no sirvan: si solo se perdió el
// tamaño, la ventana debe abrirse igualmente maximizada.
function readWindowState() {
  try {
    const raw = JSON.parse(readFileSync(WINDOW_STATE_FILE, 'utf8'));
    const maximized = raw?.maximized === true;
    const values = ['x', 'y', 'width', 'height'].map((key) => Number(raw?.bounds?.[key]));
    if (!values.every((value) => Number.isFinite(value))) return { bounds: null, maximized };
    const [x, y, width, height] = values.map(Math.round);
    if (width < MIN_WINDOW.width || height < MIN_WINDOW.height) return { bounds: null, maximized };
    return { bounds: { x, y, width, height }, maximized };
  } catch {
    return { bounds: null, maximized: false };
  }
}

function restoredWindowState() {
  const saved = readWindowState();
  if (!saved.bounds) return { bounds: null, maximized: saved.maximized };
  const area = screen.getDisplayMatching(saved.bounds).workArea;
  const { bounds } = saved;
  // Se exige un trozo visible (120×80) para no abrir la ventana fuera de vista.
  const visible =
    bounds.x < area.x + area.width - 120 &&
    bounds.x + bounds.width > area.x + 120 &&
    bounds.y < area.y + area.height - 80 &&
    bounds.y + bounds.height > area.y + 80;
  if (!visible) return { bounds: null, maximized: saved.maximized };
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width);
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height);
  return { bounds: { x, y, width, height }, maximized: saved.maximized };
}

function persistWindowState() {
  if (TEMP_PROFILE || !win || win.isDestroyed()) return;
  try {
    // getNormalBounds() da el tamaño restaurado incluso minimizada o maximizada.
    // El maximizado sale del estado recordado por eventos: al minimizar, Windows
    // deja de considerar la ventana maximizada y se perdería al salir.
    const bounds = win.getNormalBounds();
    writeFileSync(WINDOW_STATE_FILE, JSON.stringify({ bounds, maximized: winMaximized }, null, 2), 'utf8');
  } catch {}
}

// Enlaces externos permitidos: solo HTTPS y hosts conocidos. Cualquier otra
// URL se descarta en vez de entregarla al navegador del sistema.
const EXTERNAL_HOSTS = new Set([
  'help.steampowered.com',
  'store.steampowered.com',
  'steamcommunity.com',
  'github.com',
  'www.github.com',
]);

function openExternalSafe(raw) {
  try {
    const target = new URL(String(raw));
    if (target.protocol !== 'https:') return false;
    if (!EXTERNAL_HOSTS.has(target.hostname.toLowerCase())) return false;
    shell.openExternal(target.toString()).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

function createWindow() {
  // En modo captura se ignora y no se guarda la geometría: las capturas salen
  // siempre del mismo tamaño y sin tocar los datos del usuario.
  const geometry = TEMP_PROFILE ? { bounds: null, maximized: false } : restoredWindowState();
  const bounds = geometry.bounds;
  win = new BrowserWindow({
    ...(bounds
      ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
      : DEFAULT_WINDOW),
    minWidth: MIN_WINDOW.width,
    minHeight: MIN_WINDOW.height,
    backgroundColor: '#000000',
    show: false,
    title: 'Ciberespai',
    icon: join(ROOT, 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged,
    },
  });

  win.loadFile(join(ROOT, 'renderer', 'index.html'));

  // La app no necesita cámara, micrófono ni portapapeles, pero sí notificaciones
  // del sistema para avisar de objetivos completados y desconexiones de Steam.
  win.webContents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'notifications');
  });
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => permission === 'notifications');
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });

  // La app no navega fuera de su propio documento: cualquier intento se corta
  // y, como mucho, se abre en el navegador si el host está permitido.
  win.webContents.on('will-navigate', (event, url) => {
    if (url === win.webContents.getURL()) return;
    event.preventDefault();
    openExternalSafe(url);
  });

  if (!TEMP_PROFILE) {
    winMaximized = geometry.maximized;
    if (winMaximized) win.maximize();
    let saveTimer = null;
    const saveSoon = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persistWindowState, 400);
      saveTimer.unref?.();
    };
    win.on('resize', saveSoon);
    win.on('move', saveSoon);
    win.on('maximize', () => {
      winMaximized = true;
      saveSoon();
    });
    win.on('unmaximize', () => {
      winMaximized = false;
      saveSoon();
    });
    win.on('closed', () => clearTimeout(saveTimer));
  }

  // Solo se oculta a la bandeja si la bandeja existe de verdad. Sin ella, la
  // ventana se minimiza: el farmeo sigue y siempre se puede recuperar desde la
  // barra de tareas.
  win.on('close', (event) => {
    persistWindowState();
    if (quitting) return;
    event.preventDefault();
    if (hasTray()) win.hide();
    else win.minimize();
  });

  win.on('closed', () => {
    win = null;
  });

  if (SHOT) {
    // Una ventana nunca mostrada no pinta: sin mostrarla, capturePage devuelve
    // una imagen vacía. showInactive pinta sin robar el foco al usuario.
    const capture = async () => {
      try {
        const image = await win.webContents.capturePage();
        const png = image.toPNG();
        writeFileSync(SHOT_ABS, png);
        shotLog(`capture ok bytes=${png.length} path=${SHOT_ABS}`);
        console.log('shot written', SHOT_ABS, png.length);
      } catch (err) {
        shotLog(`capture failed ${err?.stack || err}`);
        console.error('shot failed', err);
      }
      cleanupShotProfile();
      app.exit(0);
    };

    const prepare = async () => {
      const steps = [];
      if (SHOT_VIEW) steps.push(`document.querySelector('.tab[data-tab="${SHOT_VIEW}"]')?.click();`);
      if (SHOT_MODAL) steps.push(`document.getElementById(${JSON.stringify(SHOT_MODAL)})?.click();`);
      if (SHOT_GUARD) steps.push("document.getElementById('guard-block')?.classList.remove('is-hidden');");
      if (SHOT_LANG) {
        // Cambio de idioma por el mismo camino que un clic real en el menú.
        steps.push("document.getElementById('lang-btn')?.click();");
        steps.push(
          `[...document.querySelectorAll('.lang-option')].find((el) => el.querySelector('i')?.textContent.trim().toLowerCase() === '${SHOT_LANG}')?.click();`,
        );
      }
      if (!steps.length) return;
      try {
        await win.webContents.executeJavaScript(steps.join('\n'));
        await new Promise((done) => setTimeout(done, 900));
        shotLog(`prepared view=${SHOT_VIEW} modal=${SHOT_MODAL} guard=${SHOT_GUARD} lang=${SHOT_LANG}`);
      } catch (err) {
        shotLog(`prepare failed ${err?.message || err}`);
      }
    };

    shotLog(`shot requested path=${SHOT_ABS} profile=${TEMP_PROFILE_DIR} argv=${JSON.stringify(process.argv)}`);
    win.once('ready-to-show', () => {
      shotLog('ready-to-show');
      try {
        win.showInactive();
      } catch (err) {
        shotLog(`showInactive failed ${err}`);
      }
      // Con datos de ejemplo se espera algo más: las carátulas llegan del CDN de
      // Steam y conviene que la captura las pille ya pintadas.
      setTimeout(() => {
        prepare().then(capture);
      }, SHOT_DEMO ? 4200 : 2600);
    });
    win.webContents.once('did-finish-load', () => shotLog('did-finish-load'));
    win.webContents.once('did-fail-load', (_e, code, desc) => shotLog(`did-fail-load ${code} ${desc}`));
    setTimeout(() => {
      shotLog('ready-to-show timeout, capturing anyway');
      if (!win.isDestroyed()) capture();
      else {
        cleanupShotProfile();
        app.exit(0);
      }
    }, 15000).unref();
  }
}

function hasTray() {
  try {
    return !!tray && !tray.isDestroyed();
  } catch {
    return false;
  }
}

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function startFarming() {
  safe('startAll', () => farm?.startAll());
}

function stopFarming() {
  safe('stopAll', () => farm?.stopAll());
}

function quitApp() {
  quitting = true;
  app.quit();
}

// Solo en desarrollo: `--no-tray` o CIBERESPAI_NO_TRAY=1 fuerza un fallo de
// bandeja para probar el respaldo (cerrar la ventana la minimiza).
function forceTrayFailure() {
  return !app.isPackaged && (process.argv.includes('--no-tray') || process.env.CIBERESPAI_NO_TRAY === '1');
}

function currentLanguage() {
  return farm?.state?.settings?.language || DEFAULT_LANGUAGE;
}

function t(key, vars) {
  return translate(currentLanguage(), key, vars);
}

// Electron no retraduce un menú ya creado: al cambiar de idioma se reconstruye.
function buildTrayMenu() {
  trayMenuLanguage = currentLanguage();
  return Menu.buildFromTemplate([
    { label: t('tray.show'), click: () => safe('show', showWindow) },
    { type: 'separator' },
    { label: t('tray.start'), click: startFarming },
    { label: t('tray.stop'), click: stopFarming },
    { type: 'separator' },
    { label: t('tray.quit'), click: quitApp },
  ]);
}

function createTray() {
  try {
    if (forceTrayFailure()) throw new Error('fallo de bandeja forzado (desarrollo)');
    const source = nativeImage.createFromPath(join(ROOT, 'renderer', 'icon.png'));
    tray = new Tray(source.isEmpty() ? source : source.resize({ width: 16, height: 16 }));
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', () => safe('show', showWindow));
    tray.on('double-click', () => safe('show', showWindow));
    refreshTray(farm ? farm.snapshot() : null);
  } catch (err) {
    console.error('tray failed:', err);
    tray = null;
  }
}

function refreshTray(snapshot) {
  if (!tray || !snapshot) return;
  if (trayMenuLanguage !== currentLanguage()) tray.setContextMenu(buildTrayMenu());
  const running = snapshot.games.some((g) => g.status === 'active' || g.status === 'waiting');
  const online = snapshot.account.status === 'online';
  const state = running ? t('tray.tipFarming') : online ? t('tray.tipWaiting') : t('tray.tipOffline');
  const tip = `Ciberespai · ${state}`;
  if (tip === trayTooltip) return;
  trayTooltip = tip;
  tray.setToolTip(tip);
}

function stopSuspendBlocker() {
  if (suspendBlocker === null) return;
  try {
    powerSaveBlocker.stop(suspendBlocker);
  } catch {}
  suspendBlocker = null;
}

function updateSuspendBlocker(active) {
  if (active && suspendBlocker === null) {
    suspendBlocker = powerSaveBlocker.start('prevent-app-suspension');
  } else if (!active) {
    stopSuspendBlocker();
  }
}

// Arranca con la sesión de Windows ya en la bandeja. setLoginItemSettings es
// idempotente: reescribe la entrada con la ruta actual de la app.
function enableAutoStart() {
  if (!app.isPackaged || TEMP_PROFILE) return;
  safe('autostart', () =>
    app.setLoginItemSettings({
      openAtLogin: true,
      name: 'Ciberespai',
      path: process.execPath,
      args: ['--tray'],
    }),
  );
}

async function run(action, payload = {}) {
  switch (action) {
    case 'login':
      return farm.login(payload);
    case 'guard':
      return farm.submitGuard(payload.code);
    case 'resendGuard':
      return farm.resendGuard();
    case 'logout':
      return farm.logout();
    case 'switchAccount':
      return farm.switchAccount(payload.id);
    case 'removeAccount':
      return farm.removeAccount(payload.id);
    case 'setLanguage':
      return farm.setLanguage(payload.language);
    case 'addGame':
      return farm.addGame(payload);
    case 'patchGame':
      return farm.patchGame(payload.appid, payload);
    case 'removeGame':
      return farm.removeGame(payload.appid);
    case 'stopAll':
      return farm.stopAll();
    case 'clearDone':
      return farm.clearDone();
    case 'clearHistory':
      return clearHistory();
    case 'purgeHistory':
      return purgeHistory(payload);
    case 'importState':
      return farm.loadState(payload);
    case 'persist':
      await farm.persist();
      return farm.snapshot();
    case 'setUserActive':
      farm.setUserActive(payload?.active);
      return farm.snapshot();
    case 'setFarmSchedule':
      farm.state.settings.farmSchedule = { ...farm.state.settings.farmSchedule, ...(payload || {}) };
      farm.persist();
      return farm.snapshot();
    default:
      throw Object.assign(new Error('Acción desconocida.'), { code: 'unknownAction' });
  }
}

function registerIpc() {
  ipcMain.handle('state:get', () => farm.snapshot());

  ipcMain.handle('i18n:get', () => ({
    languages: LANGUAGES,
    defaultLanguage: DEFAULT_LANGUAGE,
    tables: dictionaries(),
  }));

  ipcMain.handle('history:export', async () => {
    try {
      const options = {
        title: 'Exportar historial',
        defaultPath: join(app.getPath('documents'), 'ciberespai-history.csv'),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      };
      const result =
        win && !win.isDestroyed() ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      await writeHistoryExport(result.filePath);
      farm?.pushLog({ key: 'history.exported', vars: { path: result.filePath } }, 'ok');
      return { ok: true, path: result.filePath };
    } catch (err) {
      farm?.pushLog({ key: 'history.exportFailed' }, 'error');
      return { ok: false, error: err?.message || 'No se pudo exportar el historial.' };
    }
  });

  ipcMain.handle('history:exportJson', async () => {
    try {
      const options = {
        title: 'Exportar historial (JSON)',
        defaultPath: join(app.getPath('documents'), 'ciberespai-history.json'),
        filters: [{ name: 'JSON', extensions: ['json'] }],
      };
      const result =
        win && !win.isDestroyed() ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      await writeHistoryJsonExport(result.filePath);
      farm?.pushLog({ key: 'history.exported', vars: { path: result.filePath } }, 'ok');
      return { ok: true, path: result.filePath };
    } catch (err) {
      farm?.pushLog({ key: 'history.exportFailed' }, 'error');
      return { ok: false, error: err?.message || 'No se pudo exportar el historial.' };
    }
  });

  ipcMain.handle('notify', async (_event, title, body) => {
    try {
      const { Notification } = await import('electron');
      if (Notification.isSupported()) {
        new Notification({ title: String(title || 'Ciberespai'), body: String(body || '') }).show();
        return { ok: true };
      }
      return { ok: false, error: 'Notificaciones no soportadas.' };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al mostrar notificación.' };
    }
  });

  ipcMain.handle('metrics:get', async () => {
    try {
      const mem = process.memoryUsage();
      const cpu = process.cpuUsage();
      return {
        ok: true,
        data: {
          rss: mem.rss,
          heapUsed: mem.heapUsed,
          heapTotal: mem.heapTotal,
          external: mem.external,
          cpuUser: cpu.user,
          cpuSystem: cpu.system,
          uptime: process.uptime(),
          pid: process.pid,
        },
      };
    } catch (err) {
      return { ok: false, error: err?.message };
    }
  });

  ipcMain.handle('window:resize', async (_event, size) => {
    try {
      if (!win || win.isDestroyed()) return { ok: false };
      if (size && size.width && size.height) {
        win.setMinimumSize(280, 300);
        win.setSize(size.width, size.height, true);
      } else {
        win.setMinimumSize(MIN_WINDOW.width, MIN_WINDOW.height);
        win.setSize(DEFAULT_WINDOW.width, DEFAULT_WINDOW.height, true);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message };
    }
  });

  ipcMain.handle('sync:read', async (_event, filePath) => {
    try {
      if (!filePath || !existsSync(filePath)) return { ok: false, error: 'Archivo no encontrado.' };
      const raw = readFileSync(filePath, 'utf8');
      return { ok: true, data: JSON.parse(raw) };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al leer.' };
    }
  });

  ipcMain.handle('sync:write', async (_event, filePath, data) => {
    try {
      if (!filePath) return { ok: false, error: 'Ruta vacía.' };
      writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Error al escribir.' };
    }
  });

  ipcMain.handle('plugins:list', async () => {
    try {
      const pluginsDir = join(DATA_DIR, 'plugins');
      if (!existsSync(pluginsDir)) return { ok: true, files: [] };
      const { readdirSync } = await import('node:fs');
      // Only allow safe filenames: alphanumeric, hyphens, underscores, dots.
      const safeName = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(js|mjs)$/;
      const files = readdirSync(pluginsDir).filter((f) => safeName.test(f));
      return { ok: true, files };
    } catch (err) {
      return { ok: false, error: err?.message, files: [] };
    }
  });

  ipcMain.handle('plugins:read', async (_event, name) => {
    try {
      // Validate filename to prevent path traversal.
      if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.(js|mjs)$/.test(name)) {
        return { ok: false, error: 'Nombre de plugin inválido.' };
      }
      const pluginsDir = join(DATA_DIR, 'plugins');
      const filePath = join(pluginsDir, name);
      // Ensure resolved path stays within pluginsDir.
      if (!filePath.startsWith(pluginsDir + (process.platform === 'win32' ? '\\' : '/'))) {
        return { ok: false, error: 'Ruta inválida.' };
      }
      if (!existsSync(filePath)) return { ok: false, error: 'Plugin no encontrado.' };
      const content = readFileSync(filePath, 'utf8');
      return { ok: true, content };
    } catch (err) {
      return { ok: false, error: err?.message };
    }
  });

  ipcMain.handle('window:alwaysOnTop', async (_event, on) => {
    try {
      if (!win || win.isDestroyed()) return { ok: false };
      win.setAlwaysOnTop(Boolean(on));
      return { ok: true, on: win.isAlwaysOnTop() };
    } catch (err) {
      return { ok: false, error: err?.message };
    }
  });

  ipcMain.handle('search', async (_event, query) => {
    try {
      return { ok: true, items: await searchApps(query) };
    } catch (err) {
      return { ok: false, items: [], error: 'No se pudo buscar en la tienda de Steam.' };
    }
  });

  ipcMain.handle('action', async (_event, action, payload) => {
    try {
      return { ok: true, data: await run(action, payload || {}) };
    } catch (err) {
      // El renderer traduce `code`; `error` queda como respaldo legible.
      return { ok: false, error: err?.message || 'Error inesperado.', code: err?.code, vars: err?.vars };
    }
  });

  farm.on('state', (snapshot) => {
    const snap = snapshot || farm.snapshot();
    safe('renderer', () => {
      if (win && !win.isDestroyed()) win.webContents.send('state', snap);
    });
    safe('tray', () => refreshTray(snap));
    safe('power', () => updateSuspendBlocker(snap.account.status === 'online'));
  });

  farm.on('log', (entry) => {
    safe('renderer', () => {
      if (win && !win.isDestroyed()) win.webContents.send('log', entry);
    });
  });
}

async function boot() {
  nativeTheme.themeSource = 'dark';
  Menu.setApplicationMenu(null);

  if (SEED_DEMO) seedShotDemoState();
  farm = new Farm(await loadState());
  // El historial de versiones anteriores se cifra en segundo plano al arrancar.
  migrateHistory().catch(() => {});
  if (SHOT_PLAN && ['basic', 'pro', 'premium'].includes(SHOT_PLAN)) farm.state.settings.plan = SHOT_PLAN;
  if (SEED_DEMO) seedShotDemoSession();
  registerIpc();

  // Poll system idle time for auto-pause-on-activity.
  let lastActive = null;
  setInterval(() => {
    try {
      const idle = powerMonitor.getSystemIdleTime();
      const active = idle < 120;
      if (active !== lastActive) {
        lastActive = active;
        farm?.setUserActive?.(active);
      }
    } catch {}
  }, 10000);

  // La demo no debe dejar un icono en la bandeja del usuario: solo ventana.
  if (!DEMO) createTray();
  if (!START_HIDDEN || !hasTray()) createWindow();
  if (DEMO && win) win.once('ready-to-show', () => safe('showInactive', () => win.showInactive()));
  enableAutoStart();
  if (TEMP_PROFILE) app.on('quit', cleanupShotProfile);

  app.on('activate', showWindow);

  app.on('window-all-closed', () => {
    safe('persist', () => farm?.persist());
    if (!hasTray()) quitApp();
  });

  // El guardado cifrado es asíncrono: se deja terminar antes de salir, con un
  // tope de tiempo para que la app nunca se quede colgada al cerrar. Los
  // intentos de salir durante el guardado no lo repiten; el primero vuelve a
  // llamar a quit cuando termina (quitFlushed) y ese sí sale.
  app.on('before-quit', (event) => {
    quitting = true;
    stopSuspendBlocker();
    if (quitFlushed) return;
    event.preventDefault();
    if (flushStarted) return;
    flushStarted = true;
    // El motor deja de completar objetivos nuevos mientras se vacía la cola;
    // luego se esperan el estado y el historial cifrado. El último objetivo
    // pudo completarse en el tick inmediatamente anterior al cierre y su
    // append aún estar cifrando.
    safe('dispose', () => farm?.dispose());
    const saving = farm ? farm.persist() : Promise.resolve();
    let deadline = null;
    let timedOut = false;
    const timeout = new Promise((resolve) => {
      deadline = setTimeout(() => {
        timedOut = true;
        resolve();
      }, 3000);
    });
    Promise.race([Promise.all([saving, flushHistory()]), timeout])
      .catch((err) => console.error('flush failed:', err))
      .finally(() => {
        clearTimeout(deadline);
        if (timedOut) console.error('flush timed out; quitting anyway');
        quitFlushed = true;
        app.quit();
      });
  });
}

// En modo captura no se reclama la instancia única: una ventana abierta no
// debe impedir que se escriba el PNG.
if (SHOT || DEMO) {
  app.whenReady()
    .then(boot)
    .catch((err) => {
      shotLog(`boot failed ${err?.stack || err}`);
      console.error('boot failed:', err);
      cleanupShotProfile();
      app.exit(1);
    });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => safe('show', showWindow));
  app.whenReady()
    .then(boot)
    .catch((err) => {
      console.error('boot failed:', err);
      app.quit();
    });
}
