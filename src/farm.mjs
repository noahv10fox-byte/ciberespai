import { EventEmitter } from 'node:events';
import { DEFAULT_LANGUAGE, isLanguage, translate } from './i18n.mjs';
import { appendHistory } from './history.mjs';
import { createEmptyState, saveState } from './store.mjs';
import { SteamSession } from './steam.mjs';
import { resolveAppName } from './steamstore.mjs';

export const MAX_SIMULTANEOUS = 30;
const DEFAULT_COMMIT_EVERY_MS = 4 * 60 * 60 * 1000;

export function commitEveryMs(raw = process.env.CIBERESPAI_COMMIT_MS) {
  if (raw === undefined || raw === '') return DEFAULT_COMMIT_EVERY_MS;
  const ms = Number(raw);
  return Number.isFinite(ms) && ms >= 10000 ? ms : DEFAULT_COMMIT_EVERY_MS;
}

const COMMIT_EVERY_MS = commitEveryMs();
export const MIN_TARGET_MINUTES = 30;
export const MAX_TARGET_MINUTES = 24 * 60;

// La interfaz ya limita los objetivos, pero el motor no debe fiarse: cualquier
// valor que llegue por IPC se valida aquí antes de tocar el estado.
export function parseTargetMinutes(value, fallback = 60) {
  const raw = value === undefined || value === null || value === '' ? fallback : Number(value);
  const minutes = Math.round(raw);
  if (
    !Number.isFinite(raw) ||
    (minutes !== 0 && (minutes < MIN_TARGET_MINUTES || minutes > MAX_TARGET_MINUTES))
  ) {
    throw new HttpError(400, 'El objetivo no es válido.', 'badTarget', {
      min: MIN_TARGET_MINUTES,
      max: MAX_TARGET_MINUTES,
    });
  }
  return minutes;
}

function nonNegativeSeconds(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : 0;
}

// Día local en formato YYYY-MM-DD, para la racha.
function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class HttpError extends Error {
  // `code` lo traduce el renderer; `vars` rellena sus huecos ({n}, {msg}…).
  constructor(status, message, code, vars) {
    super(message);
    this.status = status;
    this.code = code;
    this.vars = vars;
  }
}

export class Farm extends EventEmitter {
  constructor(state = createEmptyState()) {
    super();
    this.state = state;
    if (!this.state.settings) this.state.settings = {};
    if (!isLanguage(this.state.settings.language)) this.state.settings.language = DEFAULT_LANGUAGE;
    if (!this.state.settings.farmSchedule) this.state.settings.farmSchedule = { enabled: false, startHour: 22, endHour: 8 };
    // Guardar cifrado es asíncrono con safeStorage: las escrituras se encadenan
    // para que dos guardados seguidos no se pisen ni dejen media cuenta.
    this.saving = Promise.resolve();
    this.steam = new SteamSession();
    this.logs = [];
    this.startedAt = Date.now();
    this.lastPersist = Date.now();
    this.lastCommitAt = Date.now();
    this._userActive = false;

    for (const game of this.state.games) {
      game.status = 'waiting';
      game.appid = Number(game.appid);
      game.elapsedSeconds = nonNegativeSeconds(game.elapsedSeconds);
      game.totalSeconds = nonNegativeSeconds(game.totalSeconds);
      game.targetSeconds = nonNegativeSeconds(game.targetSeconds);
    }

    // La racha solo sigue viva si el último día con actividad fue hoy o ayer.
    const savedStats = this.state.stats || {};
    this.state.stats = {
      streakDays: Math.max(0, Math.round(Number(savedStats.streakDays) || 0)),
      bestStreak: Math.max(0, Math.round(Number(savedStats.bestStreak) || 0)),
      lastActiveDay: typeof savedStats.lastActiveDay === 'string' ? savedStats.lastActiveDay : '',
    };
    const today = dayKey();
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    if (
      this.state.stats.lastActiveDay &&
      this.state.stats.lastActiveDay !== today &&
      this.state.stats.lastActiveDay !== yesterday
    ) {
      this.state.stats.streakDays = 0;
    }

    this.steam.on('change', () => this.onSteamChange());
    this.steam.on('log', (event, level) => this.pushLog(event, level));
    this.steam.on('refreshToken', (token) => this.saveRefreshToken(token));

    if (COMMIT_EVERY_MS !== DEFAULT_COMMIT_EVERY_MS) {
      this.pushLog({ key: 'log.commitEvery', vars: { ms: COMMIT_EVERY_MS } }, 'info');
    }

    this.tickTimer = setInterval(() => this.tick(), 1000);

    const account = this.state.account;
    if (account.autoConnect !== false && account.accountName && (account.password || account.refreshToken)) {
      setTimeout(() => this.connect(), 700);
    }
  }

  // Detiene el temporizador y los listeners (tests y cierres limpios).
  dispose() {
    clearInterval(this.tickTimer);
    this.steam.removeAllListeners();
    this.removeAllListeners();
  }

  get language() {
    return this.state.settings.language || DEFAULT_LANGUAGE;
  }

  // Las entradas llevan una clave traducible (`key` + `vars`) y el renderer
  // las pinta en el idioma activo; `msg` queda para textos externos que Steam
  // devuelve tal cual y no se pueden traducir.
  pushLog(event, level = 'info') {
    const entry = typeof event === 'string' ? { msg: event } : { ...event };
    entry.t = Date.now();
    entry.level = level;
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs.shift();
    this.emit('log', entry);
  }

  onSteamChange() {
    if (this.steam.isOnline) {
      for (const game of this.state.games) {
        if (game.status === 'waiting') game.status = 'active';
      }
      this.syncGames();
      this.lastCommitAt = Date.now();
    } else if (['off', 'error', 'reconnecting'].includes(this.steam.status)) {
      for (const game of this.state.games) {
        if (game.status === 'active') game.status = 'waiting';
      }
    }
    this.emit('state');
  }

  // El token de sesión evita repetir contraseña y código durante ~200 días.
  saveRefreshToken(token) {
    const value = String(token || '').trim();
    if (!value || value === this.state.account.refreshToken) return;
    this.state.account.refreshToken = value;
    // Sin «recordar» el token sirve para esta sesión, pero no se persiste.
    if (this.state.account.remember === false) return;
    this.persist();
    this.pushLog({ key: 'log.sessionSaved' }, 'ok');
  }

  connect() {
    const account = this.state.account;
    const hasToken = Boolean(account.refreshToken);
    if (!hasToken && (!account.accountName || !account.password)) {
      throw new HttpError(400, 'Faltan el usuario o la contraseña de Steam.', 'userRequired');
    }
    const who = account.accountName || translate(this.language, 'log.savedSession');
    this.pushLog({ key: 'log.connecting', vars: { name: who } }, 'info');
    this.steam.logOn({
      accountName: account.accountName,
      password: account.password,
      refreshToken: account.refreshToken,
      sharedSecret: account.sharedSecret,
      remember: account.remember !== false,
    });
    return this.snapshot();
  }

  // Guarda la cuenta activa en la lista de cuentas recordadas (sin duplicar).
  rememberCurrentAccount() {
    const account = this.state.account;
    if (!account?.accountName || account.remember === false) return;
    if (!account.password && !account.refreshToken) return;
    const id = account.accountName.toLowerCase();
    const entry = {
      id,
      accountName: account.accountName,
      password: account.password,
      refreshToken: account.refreshToken,
      sharedSecret: account.sharedSecret,
      remember: true,
      autoConnect: account.autoConnect !== false,
    };
    this.state.accounts = this.state.accounts.filter((item) => item.id !== id);
    this.state.accounts.push(entry);
  }

  switchAccount(id) {
    const target = this.state.accounts.find((item) => item.id === String(id));
    if (!target) throw new HttpError(404, 'Esa cuenta no está guardada.', 'accountMissing');
    if (target.accountName === this.state.account.accountName) return this.snapshot();

    this.rememberCurrentAccount();
    this.state.accounts = this.state.accounts.filter((item) => item.id !== target.id);
    this.state.account = {
      accountName: target.accountName,
      password: target.password || '',
      refreshToken: target.refreshToken || '',
      sharedSecret: target.sharedSecret || '',
      remember: target.remember !== false,
      autoConnect: target.autoConnect !== false,
    };
    this.persist();
    this.steam.logOut();
    this.pushLog({ key: 'log.accountSwitched', vars: { name: target.accountName } }, 'info');
    this.emit('state');
    try {
      this.connect();
    } catch {}
    return this.snapshot();
  }

  removeAccount(id) {
    const before = this.state.accounts.length;
    this.state.accounts = this.state.accounts.filter((item) => item.id !== String(id));
    if (this.state.accounts.length === before) {
      throw new HttpError(404, 'Esa cuenta no está guardada.', 'accountMissing');
    }
    this.persist();
    this.emit('state');
    return this.snapshot();
  }

  login({ accountName, password, sharedSecret, remember, autoConnect }) {
    const name = String(accountName || '').trim();
    const pass = String(password || '');
    const sameAccount = name && name === this.state.account.accountName;
    const savedToken = sameAccount ? this.state.account.refreshToken || '' : '';
    if (!name) throw new HttpError(400, 'Escribe tu usuario de Steam.', 'userRequired');
    if (!pass && !savedToken) {
      throw new HttpError(
        400,
        'Escribe tu contraseña de Steam: el código del correo llega después.',
        'passRequired',
      );
    }

    // Una sola casilla: recordar implica guardar secretos cifrados y reconectar
    // al abrir; si no, la sesión vive solo en memoria.
    const keep = remember !== false;
    if (this.state.account.accountName && this.state.account.accountName.toLowerCase() !== name.toLowerCase()) {
      this.rememberCurrentAccount();
    }
    this.state.accounts = this.state.accounts.filter((item) => item.id !== name.toLowerCase());
    this.state.account = {
      accountName: name,
      password: pass || this.state.account.password,
      refreshToken: keep ? savedToken : '',
      sharedSecret: String(sharedSecret || '').trim(),
      remember: keep,
      autoConnect: keep,
    };
    this.persist();
    this.pushLog({ key: 'log.accountSaved', vars: { name } }, 'info');
    this.connect();
    return this.snapshot();
  }

  submitGuard(code) {
    const clean = String(code || '').trim();
    if (!clean) {
      throw new HttpError(400, 'Escribe el código que Steam ha enviado a tu correo.', 'codeRequired');
    }
    const ok = this.steam.submitGuard(clean);
    if (!ok) throw new HttpError(400, 'Steam no está esperando ningún código ahora mismo.', 'noGuard');
    return this.snapshot();
  }

  resendGuard() {
    const res = this.steam.resendGuard();
    if (!res.ok) {
      if (res.reason === 'cooldown') {
        throw new HttpError(429, `Espera ${res.wait} s antes de pedir otro código.`, 'resendCooldown', {
          n: res.wait,
        });
      }
      if (res.reason === 'failed') throw new HttpError(400, res.error || 'No se pudo pedir otro código.');
      throw new HttpError(400, 'Steam no está esperando ningún código ahora mismo.', 'noGuard');
    }
    return this.snapshot();
  }

  setLanguage(code) {
    if (!isLanguage(code)) throw new HttpError(400, 'Idioma no soportado.', 'languageUnsupported');
    if (this.state.settings.language === code) return this.snapshot();
    this.state.settings.language = code;
    this.persist();
    this.emit('state');
    return this.snapshot();
  }

  logout() {
    this.steam.logOut();
    for (const game of this.state.games) {
      if (game.status === 'active') game.status = 'waiting';
    }
    this.emit('state');
    return this.snapshot();
  }

  async addGame({ appid, name, targetMinutes }) {
    const id = Number(appid);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(400, 'El AppID no es válido.', 'badAppId');
    }
    const minutes = parseTargetMinutes(targetMinutes);

    const existing = this.state.games.find((g) => g.appid === id);
    if (existing) {
      existing.targetSeconds = minutes * 60;
      if (name) existing.name = name;
      if (existing.status === 'done') {
        existing.elapsedSeconds = 0;
        existing.status = this.steam.isOnline ? 'active' : 'waiting';
      }
      this.pushLog({ key: 'log.targetUpdated', vars: { name: existing.name, minutes } }, 'info');
      this.persist();
      this.syncGames();
      this.emit('state');
      return this.snapshot();
    }

    const pending = this.state.games.filter((g) => g.status === 'active' || g.status === 'waiting');
    if (pending.length >= MAX_SIMULTANEOUS) {
      throw new HttpError(
        400,
        `Steam admite como máximo ${MAX_SIMULTANEOUS} juegos a la vez.`,
        'maxGames',
        { n: MAX_SIMULTANEOUS },
      );
    }

    const resolved = name || (await resolveAppName(id).catch(() => `App ${id}`));
    this.state.games.push({
      appid: id,
      name: resolved,
      targetSeconds: minutes * 60,
      elapsedSeconds: 0,
      totalSeconds: 0,
      status: this.steam.isOnline ? 'active' : 'waiting',
    });

    this.pushLog({ key: 'log.gameAdded', vars: { name: resolved, minutes } }, 'ok');
    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  patchGame(appid, { paused, targetMinutes, favorite }) {
    const game = this.state.games.find((g) => g.appid === Number(appid));
    if (!game) throw new HttpError(404, 'Ese juego no está en la lista.', 'gameMissing');

    if (targetMinutes !== undefined) {
      game.targetSeconds = parseTargetMinutes(targetMinutes) * 60;
      if (game.status === 'done' && game.targetSeconds > game.elapsedSeconds) {
        game.status = this.steam.isOnline ? 'active' : 'waiting';
      }
    }

    if (favorite !== undefined) game.favorite = Boolean(favorite);

    if (paused === true && game.status === 'active') {
      game.status = 'paused';
      this.pushLog({ key: 'log.gamePaused', vars: { name: game.name } }, 'info');
    } else if (paused === false) {
      if (game.status === 'done') game.elapsedSeconds = 0;
      game.status = this.steam.isOnline ? 'active' : 'waiting';
      this.pushLog({ key: 'log.gameResumed', vars: { name: game.name } }, 'info');
    }

    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  removeGame(appid) {
    const id = Number(appid);
    const before = this.state.games.length;
    this.state.games = this.state.games.filter((g) => g.appid !== id);
    if (this.state.games.length === before) {
      throw new HttpError(404, 'Ese juego no está en la lista.', 'gameMissing');
    }
    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  stopAll() {
    for (const game of this.state.games) {
      if (game.status === 'active' || game.status === 'waiting') game.status = 'paused';
    }
    this.pushLog({ key: 'log.allPaused' }, 'info');
    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  startAll() {
    let resumed = 0;
    for (const game of this.state.games) {
      if (game.status === 'paused') {
        game.status = this.steam.isOnline ? 'active' : 'waiting';
        resumed += 1;
      }
    }
    if (resumed) this.pushLog({ key: 'log.allResumed' }, 'info');
    if (!this.steam.isOnline && !['connecting', 'guard'].includes(this.steam.status)) {
      try {
        this.connect();
      } catch {}
    }
    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  clearDone() {
    this.state.games = this.state.games.filter((g) => g.status !== 'done');
    this.persist();
    this.syncGames();
    this.emit('state');
    return this.snapshot();
  }

  tick() {
    // Scheduled farming: if enabled, only farm during configured hours.
    const sched = this.state.settings?.farmSchedule;
    if (sched?.enabled) {
      const hour = new Date().getHours();
      const start = sched.startHour ?? 0;
      const end = sched.endHour ?? 24;
      let inRange;
      if (start < end) inRange = hour >= start && hour < end;
      else inRange = hour >= start || hour < end; // overnight wrap
      if (!inRange) {
        this.emit('state');
        return;
      }
    }
    // Auto-pause on activity: if enabled and user is active, skip farming.
    if (this.state.settings?.autoPauseOnActivity && this._userActive) {
      this.emit('state');
      return;
    }
    let farmed = false;
    for (const game of this.state.games) {
      if (game.status !== 'active') continue;
      farmed = true;
      game.elapsedSeconds += 1;
      game.totalSeconds += 1;
      if (!this.state.dailySeconds) this.state.dailySeconds = {};
      const today = new Date().toISOString().slice(0, 10);
      this.state.dailySeconds[today] = (this.state.dailySeconds[today] || 0) + 1;
      if (game.targetSeconds > 0 && game.elapsedSeconds >= game.targetSeconds) {
        game.status = 'done';
        // El historial se cifra antes de tocar el disco; si el cifrador no
        // está disponible, appendHistory no escribe nada (fail-closed).
        void appendHistory({
          appid: game.appid,
          name: game.name,
          action: 'done',
          targetSeconds: game.targetSeconds,
          elapsedSeconds: game.elapsedSeconds,
        });
        this.pushLog(
          { key: 'log.gameDone', vars: { name: game.name, minutes: game.targetSeconds / 60 } },
          'ok',
        );
      }
    }
    if (farmed) this.touchStreak();
    this.syncGames();
    if (this.steam.isOnline && Date.now() - this.lastCommitAt > COMMIT_EVERY_MS) {
      this.lastCommitAt = Date.now();
      this.steam.commit();
    }
    if (Date.now() - this.lastPersist > 15000) this.persist();
    this.emit('state');
  }

  // Un día cuenta para la racha si el motor reportó al menos un juego.
  touchStreak() {
    const stats = this.state.stats;
    const today = dayKey();
    if (stats.lastActiveDay === today) return;
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    stats.streakDays = stats.lastActiveDay === yesterday ? stats.streakDays + 1 : 1;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streakDays);
    stats.lastActiveDay = today;
    this.persist();
    this.emit('state');
  }

  syncGames() {
    const active = this.state.games.filter((g) => g.status === 'active').map((g) => g.appid);
    this.steam.setGames(active);
  }

  setUserActive(active) {
    this._userActive = Boolean(active);
  }

  persist() {
    this.lastPersist = Date.now();
    this.saving = this.saving
      .then(() => saveState(this.state))
      .catch((err) => this.pushLog({ key: 'err.save', vars: { msg: err.message } }, 'error'));
    return this.saving;
  }

  loadState(data) {
    if (!data || typeof data !== 'object') return this.snapshot();
    // Accept either a raw state or a snapshot; prefer raw state fields.
    const incoming = data.state || data;
    this.state = {
      ...createEmptyState(),
      ...incoming,
    };
    if (!this.state.settings) this.state.settings = {};
    if (!isLanguage(this.state.settings.language)) this.state.settings.language = DEFAULT_LANGUAGE;
    if (!this.state.settings.farmSchedule) this.state.settings.farmSchedule = { enabled: false, startHour: 22, endHour: 8 };
    if (!this.state.dailySeconds) this.state.dailySeconds = {};
    if (!this.state.stats) this.state.stats = { streakDays: 0, bestStreak: 0, lastActiveDay: '' };
    if (!Array.isArray(this.state.games)) this.state.games = [];
    if (!Array.isArray(this.state.accounts)) this.state.accounts = [];
    this.persist();
    this.emit('state', this.snapshot());
    return this.snapshot();
  }

  snapshot() {
    const games = this.state.games.map((game) => ({
      appid: game.appid,
      name: game.name,
      status: game.status,
      targetSeconds: game.targetSeconds,
      elapsedSeconds: game.elapsedSeconds,
      totalSeconds: game.totalSeconds,
      remainingSeconds: game.targetSeconds > 0 ? Math.max(0, game.targetSeconds - game.elapsedSeconds) : null,
      progress:
        game.targetSeconds > 0 ? Math.min(1, game.elapsedSeconds / game.targetSeconds) : null,
      favorite: Boolean(game.favorite),
    }));

    return {
      version: '2.0.0',
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      language: this.state.settings.language,
      account: {
        accountName: this.state.account.accountName || '',
        hasSavedPassword: Boolean(this.state.account.password),
        remember: Boolean(this.state.account.remember),
        sharedSecret: Boolean(this.state.account.sharedSecret),
        hasRefreshToken: Boolean(this.state.account.refreshToken),
        status: this.steam.status,
        guardDomain: this.steam.guardDomain,
        guardEmail: this.steam.emailCodeRequested,
        guardWrong: this.steam.guardWrong,
        guardResendIn: this.steam.resendWaitSeconds,
        error: this.steam.error,
        errorKey: this.steam.errorKey,
        persona: this.steam.persona,
      },
      plan: this.state.settings.plan || 'basic',
      accounts: this.state.accounts.map((account) => ({
        id: account.id,
        accountName: account.accountName,
      })),
      stats: {
        streakDays: this.state.stats.streakDays,
        bestStreak: this.state.stats.bestStreak,
        lastActiveDay: this.state.stats.lastActiveDay,
      },
      totals: {
        games: games.length,
        active: games.filter((g) => g.status === 'active').length,
        done: games.filter((g) => g.status === 'done').length,
        sessionSeconds: games.reduce((acc, g) => acc + g.elapsedSeconds, 0),
        allTimeSeconds: games.reduce((acc, g) => acc + (g.totalSeconds || 0), 0),
      },
      games,
      logs: this.logs.slice(-80),
      maxSimultaneous: MAX_SIMULTANEOUS,
      dailySeconds: this.state.dailySeconds || {},
    };
  }
}
