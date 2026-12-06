import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { SteamSession } from '../src/steam.mjs';

class FakeClient extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.loggedOff = false;
  }

  logOn(options) {
    this.lastLogOn = options;
  }

  logOff() {
    this.loggedOff = true;
  }

  setPersona() {}

  gamesPlayed() {}
}

function makeSession() {
  let client = null;
  const session = new SteamSession({
    createClient: (options) => {
      client = new FakeClient(options);
      return client;
    },
  });
  return { session, client: () => client };
}

describe('SteamSession', () => {
  test('passes rememberPassword through to steam-user', () => {
    const { session, client } = makeSession();

    session.logOn({ accountName: 'demo', password: 'secret', remember: false });
    expect(client().lastLogOn.rememberPassword).toBe(false);
    expect(session.loginArgs.remember).toBe(false);

    session.logOn({ accountName: 'demo', password: 'secret' });
    expect(client().lastLogOn.rememberPassword).toBe(true);
    expect(session.loginArgs.remember).toBe(true);
  });

  test('enters the guard state and resolves the submitted code', () => {
    const { session, client } = makeSession();
    session.logOn({ accountName: 'demo', password: 'secret' });

    let submitted = '';
    client().emit('steamGuard', 'mail.example.com', (code) => {
      submitted = code;
    }, false);

    expect(session.status).toBe('guard');
    expect(session.emailCodeRequested).toBe(true);

    expect(session.submitGuard('12345')).toBe(true);
    expect(submitted).toBe('12345');
    expect(session.status).toBe('connecting');
  });

  test('enforces the resend cooldown right after a guard prompt', () => {
    const { session, client } = makeSession();
    session.logOn({ accountName: 'demo', password: 'secret' });
    client().emit('steamGuard', 'mail.example.com', () => {}, false);

    const result = session.resendGuard();
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('cooldown');
    expect(result.wait).toBeGreaterThan(0);
  });

  test('forwards refresh tokens', () => {
    const { session, client } = makeSession();
    const tokens = [];
    session.on('refreshToken', (token) => tokens.push(token));
    session.logOn({ accountName: 'demo', password: 'secret' });

    client().emit('refreshToken', 'token-1');

    expect(tokens).toEqual(['token-1']);
    expect(session.lastRefreshToken).toBe('token-1');
  });
});
