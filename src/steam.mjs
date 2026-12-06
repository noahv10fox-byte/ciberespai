import { EventEmitter } from 'node:events';
import SteamUser from 'steam-user';

// Claves de i18n: el renderer las traduce al idioma activo. El mensaje crudo
// que devuelve Steam se usa solo cuando no hay clave.
const ERESULT_KEYS = {
  3: 'steam.err3',
  5: 'steam.err5',
  63: 'steam.err63',
  65: 'steam.err65',
  84: 'steam.err84',
  85: 'steam.err85',
  88: 'steam.err88',
};

// Steam tarda en generar y enviar el correo: pedir otro antes solo gasta
// intentos y puede acabar en un bloqueo temporal de la IP.
export const GUARD_RESEND_COOLDOWN_MS = 30 * 1000;

export class SteamSession extends EventEmitter {
  constructor({ createClient } = {}) {
    super();
    this.client = null;
    // Inyectable para pruebas: en producción crea el cliente real de steam-user.
    this.createClient = createClient || ((options) => new SteamUser(options));
    this.status = 'off'; // off | connecting | guard | online | reconnecting | error
    this.persona = '';
    this.guardDomain = '';
    this.guardWrong = false;
    this.guardCooldownUntil = 0;
    this.emailCodeRequested = false;
    this.error = '';
    this.errorKey = '';
    this.pendingGuard = null;
    this.lastGames = '';
    this.opts = null;
    this.loginArgs = null;
    this.usedRefreshToken = false;
    this.lastRefreshToken = '';
  }

  get isOnline() {
    return this.status === 'online';
  }

  get resendWaitSeconds() {
    return Math.max(0, Math.ceil((this.guardCooldownUntil - Date.now()) / 1000));
  }

  logEvent(event, level = 'info') {
    this.emit('log', typeof event === 'string' ? { key: event } : event, level);
  }

  // El código que Steam manda al correo llega solo después de enviar usuario y
  // contraseña: es el Steam Guard por email, no un acceso sin contraseña.
  logOn({ accountName, password, refreshToken, sharedSecret, remember = true }) {
    this.logOut(true);

    const name = String(accountName || '').trim();
    const pass = String(password || '');
    const token = String(refreshToken || '').trim();
    this.loginArgs = {
      accountName: name,
      password: pass,
      sharedSecret: String(sharedSecret || ''),
      remember: remember !== false,
    };

    if (!token && (!name || !pass)) {
      this.status = 'error';
      this.error = '';
      this.errorKey = 'log.steam.credsMissing';
      this.logEvent('log.steam.credsMissing', 'error');
      this.emit('change');
      return;
    }

    this.status = 'connecting';
    this.error = '';
    this.guardWrong = false;
    this.emailCodeRequested = false;
    this.emit('change');

    const client = this.createClient({
      autoRelogin: true,
      renewRefreshTokens: true,
      enablePicsCache: false,
      changelistUpdateInterval: 0,
    });
    this.client = client;
    this.usedRefreshToken = Boolean(token);
    this.lastRefreshToken = token;

    client.on('loggedOn', () => {
      this.status = 'online';
      this.error = '';
      this.errorKey = '';
      this.guardWrong = false;
      this.guardDomain = '';
      this.emailCodeRequested = false;
      this.persona = client.steamID ? client.steamID.getSteamID64() : '';
      try {
        client.setPersona(SteamUser.EPersonaState.Online);
      } catch {}
      this.logEvent('log.steam.connected', 'ok');
      this.emit('change');
    });

    // Steam usa este evento tanto para el código del correo (domain) como para
    // el de la app móvil (domain vacío). lastCodeWrong avisa de que el anterior
    // no valía y de que ya ha salido otro correo.
    client.on('steamGuard', (domain, callback, lastCodeWrong) => {
      this.status = 'guard';
      this.guardDomain = domain || '';
      this.guardWrong = Boolean(lastCodeWrong);
      this.emailCodeRequested = Boolean(domain);
      this.guardCooldownUntil = Date.now() + GUARD_RESEND_COOLDOWN_MS;
      this.pendingGuard = callback;
      if (lastCodeWrong) {
        this.logEvent('log.steam.guardWrong', 'warn');
      } else if (domain) {
        this.logEvent({ key: 'log.steam.guardSent', vars: { d: domain } }, 'info');
      } else {
        this.logEvent('log.steam.guardApp', 'info');
      }
      this.emit('change');
    });

    // Con rememberPassword Steam entrega un token de sesión de ~200 días: en
    // los siguientes arranques no hace falta ni contraseña ni código.
    client.on('refreshToken', (value) => {
      if (!value || value === this.lastRefreshToken) return;
      this.lastRefreshToken = value;
      this.emit('refreshToken', value);
    });

    client.on('error', (err) => {
      // Un token caducado no debe dejar la cuenta muerta: si hay contraseña
      // guardada se reintenta una vez con ella (y Steam pedirá el código).
      if (this.usedRefreshToken && this.loginArgs?.password) {
        this.usedRefreshToken = false;
        this.logEvent('log.steam.tokenExpired', 'warn');
        const args = this.loginArgs;
        this.logOn({ ...args, refreshToken: '' });
        return;
      }
      this.status = 'error';
      this.pendingGuard = null;
      this.guardWrong = false;
      this.guardDomain = '';
      this.lastGames = '';
      this.errorKey = ERESULT_KEYS[err?.eresult] || (err?.message ? '' : 'steam.errUnknown');
      this.error = err?.message || '';
      this.logEvent(this.errorKey ? { key: this.errorKey } : { msg: this.error }, 'error');
      this.emit('change');
    });

    client.on('disconnected', (eresult, msg) => {
      this.lastGames = '';
      if (this.status === 'online') {
        this.status = 'reconnecting';
        this.error = msg || 'Conexión perdida con Steam.';
        this.logEvent(
          { key: 'log.steam.disconnected', vars: { msg: msg || String(eresult) } },
          'warn',
        );
        this.emit('change');
      }
    });

    try {
      const opts = { rememberPassword: remember !== false };
      if (token) {
        opts.refreshToken = token;
      } else {
        opts.accountName = name;
        opts.password = pass;
      }
      if (this.loginArgs.sharedSecret) opts.sharedSecret = this.loginArgs.sharedSecret;
      this.opts = opts;
      client.logOn(opts);
    } catch (err) {
      this.status = 'error';
      this.errorKey = '';
      this.error = err.message;
      this.logEvent({ msg: err.message }, 'error');
      this.emit('change');
    }
  }

  submitGuard(code) {
    if (!this.pendingGuard) return false;
    const cb = this.pendingGuard;
    this.pendingGuard = null;
    this.guardWrong = false;
    this.status = 'connecting';
    this.guardDomain = '';
    this.emit('change');
    cb(String(code || '').trim());
    return true;
  }

  // Volver a pedir el código es relanzar el logon: Steam manda un correo nuevo.
  resendGuard() {
    if (this.status !== 'guard') return { ok: false, reason: 'not-waiting', wait: 0 };
    const wait = this.resendWaitSeconds;
    if (wait > 0) return { ok: false, reason: 'cooldown', wait };
    if (!this.client || !this.opts) return { ok: false, reason: 'not-waiting', wait: 0 };

    this.pendingGuard = null;
    this.guardWrong = false;
    this.guardCooldownUntil = Date.now() + GUARD_RESEND_COOLDOWN_MS;
    this.logEvent('log.steam.resend', 'info');
    try {
      this.client.logOn(this.opts);
    } catch (err) {
      return { ok: false, reason: 'failed', wait: 0, error: err.message };
    }
    this.emit('change');
    return { ok: true, wait: this.resendWaitSeconds };
  }

  // Steam apunta las horas por lotes: reconectar de vez en cuando fuerza a que
  // las escriba, así un apagón no se lleva lo farmeado desde la última vez.
  commit() {
    if (!this.client || this.status !== 'online' || !this.opts) return false;
    this.logEvent('log.steam.commit', 'info');
    this.logOn(this.opts);
    return true;
  }

  setGames(appids) {
    const key = appids.join(',');
    if (key === this.lastGames) return;
    this.lastGames = key;
    if (!this.client || this.status !== 'online') return;
    try {
      this.client.gamesPlayed(appids);
    } catch {}
  }

  logOut(silent = false) {
    this.pendingGuard = null;
    this.lastGames = '';
    this.opts = null;
    this.loginArgs = null;
    this.usedRefreshToken = false;
    if (this.client) {
      const client = this.client;
      this.client = null;
      try {
        client.removeAllListeners();
        client.logOff();
      } catch {}
    }
    this.status = 'off';
    this.guardDomain = '';
    this.guardWrong = false;
    this.emailCodeRequested = false;
    this.error = '';
    this.errorKey = '';
    if (!silent) {
      this.logEvent('log.steam.closed', 'info');
      this.emit('change');
    }
  }
}
