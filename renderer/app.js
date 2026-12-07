import { widgetKeyAction, grabbableKeyAction, isDirectTarget } from './interactions.mjs';

const $ = (id) => document.getElementById(id);
const bridge = window.ciberespai;

const DURATION_CHIPS = [30, 60, 120, 240, 480, 1440, 0];
const RING_LENGTH = 169.6;
const PULSE_BARS = 22;
const PLANS = [
  { id: 'basic', name: 'BASIC', price: '0 €', period: 'plans.free', accounts: 1, games: 5, remote: false, early: false },
  { id: 'pro', name: 'PRO', price: '4,99 €', period: 'plans.once', accounts: 3, games: 15, remote: false, early: false },
  { id: 'premium', name: 'PREMIUM', price: '9,99 €', period: 'plans.once', accounts: 10, games: 30, remote: true, early: true },
];

let view = null;
let tables = { es: {} };
let languages = [{ code: 'es', label: 'Español' }];
let defaultLanguage = 'es';
let lang = 'es';
let currentIds = '';
let gameFilter = '';
let logFilter = '';
let logLevelFilter = 'all';
let compactMode = false;
let lastLogFilter = '';
let lastLogLevelFilter = 'all';
let logLanguage = '';
let selectedMinutes = 60;
let prevGameStatuses = {};
function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.stop(ctx.currentTime + 0.3);
  } catch {}
}
let prevSteamStatus = '';
let searchToken = 0;
let searchTimer = null;

const pad = (n) => String(n).padStart(2, '0');

/* ---------------- idioma ---------------- */

function tr(key, vars) {
  const table = tables[lang] || tables[defaultLanguage] || {};
  const fallback = tables[defaultLanguage] || {};
  let text = table[key] ?? fallback[key] ?? key;
  if (vars) {
    text = text.replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
    );
  }
  return text;
}

function languageLabel(code) {
  return (languages.find((l) => l.code === code) || languages[0]).label;
}

function translateStatic() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = tr(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.placeholder = tr(el.dataset.i18nPh);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const text = tr(el.dataset.i18nTitle);
    el.title = text;
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', text);
  });
}

function syncLanguageUi() {
  $('lang-code').textContent = lang.toUpperCase();
  const menu = $('lang-menu');
  menu.innerHTML = '';
  for (const language of languages) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = `lang-option${language.code === lang ? ' is-current' : ''}`;
    option.setAttribute('role', 'menuitem');
    option.innerHTML = '<i></i><span></span>';
    option.querySelector('i').textContent = language.code.toUpperCase();
    option.querySelector('span').textContent = language.label;
    option.style.setProperty('--stagger', `${menu.children.length * 30}ms`);
    option.addEventListener('click', () => changeLanguage(language.code));
    menu.appendChild(option);
  }
}

async function changeLanguage(code) {
  closeLanguageMenu();
  if (!tables[code] || code === lang) return;
  lang = code;
  translateStatic();
  syncLanguageUi();
  renderAll();
  toast(tr('toast.langChanged', { name: languageLabel(code) }), 'ok');
  try {
    await bridge.action('setLanguage', { language: code });
  } catch {}
}

function toggleLanguageMenu() {
  const menu = $('lang-menu');
  const open = menu.classList.toggle('is-hidden');
  $('lang-btn').setAttribute('aria-expanded', String(!open));
}

function closeLanguageMenu() {
  $('lang-menu').classList.add('is-hidden');
  $('lang-btn').setAttribute('aria-expanded', 'false');
}

/* ---------------- formatos ---------------- */

function formatHMS(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function formatHuman(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  if (m) return `${m}m`;
  return `${s}s`;
}

function formatShort(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s < 3600) return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}`;
}

function durationLabel(minutes) {
  if (!minutes) return '∞';
  return formatHuman(minutes * 60);
}

// Etiqueta de objetivo para el historial, en el idioma activo.
function targetLabel(minutes) {
  const m = Math.round(Number(minutes) || 0);
  if (!m) return tr('game.noLimit');
  if (m < 60) return `${m} min`;
  return formatHuman(m * 60);
}

function intervalLabel(ms) {
  const value = Number(ms) || 0;
  return value >= 60000 ? targetLabel(value / 60000) : `${Math.round(value / 1000)} s`;
}

function setValue(el, text) {
  if (!el) return;
  const next = String(text);
  if (el.textContent === next) return;
  el.textContent = next;
  if (reducedMotion()) return;
  // Limpiamos un listener pendiente para no acumularlos al re-disparar.
  if (el._bumpCleanup) {
    el.removeEventListener('animationend', el._bumpCleanup);
    el._bumpCleanup = null;
  }
  el.classList.remove('is-bump');
  void el.offsetWidth;
  el.classList.add('is-bump');
  // Retiramos la clase al terminar la animación para que el siguiente cambio
  // pueda re-dispararla sin depender solo del reflow forzado.
  const cleanup = () => {
    el.classList.remove('is-bump');
    el._bumpCleanup = null;
  };
  el._bumpCleanup = cleanup;
  el.addEventListener('animationend', cleanup, { once: true });
}

function toast(message, kind = 'info', timeout = 4200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.kind = kind;
  el.innerHTML = '<span class="toast-dot"></span><span></span>';
  el.lastChild.textContent = message;
  $('toasts').appendChild(el);
  setTimeout(() => {
    el.classList.add('is-out');
    setTimeout(() => el.remove(), 340);
  }, timeout);
}

/* ---------------- bridge ---------------- */

function route(path, method, body) {
  if (path === '/api/login') return { action: 'login', payload: body || {} };
  if (path === '/api/guard') return { action: 'guard', payload: body || {} };
  if (path === '/api/guard/resend') return { action: 'resendGuard', payload: {} };
  if (path === '/api/logout') return { action: 'logout', payload: {} };
  if (path === '/api/games' && method === 'POST') return { action: 'addGame', payload: body || {} };
  if (path === '/api/games/stop-all') return { action: 'stopAll', payload: {} };
  const match = path.match(/^\/api\/games\/(\d+)$/);
  if (match) {
    return {
      action: method === 'DELETE' ? 'removeGame' : 'patchGame',
      payload: { appid: Number(match[1]), ...(body || {}) },
    };
  }
  return { action: 'noop', payload: {} };
}

async function send(path, method = 'POST', body) {
  const { action, payload } = route(path, method, body);
  const result = await bridge.action(action, payload);
  if (!result || !result.ok) {
    const message = result?.code ? tr(`err.${result.code}`, result.vars) : result?.error || tr('err.unexpected');
    throw new Error(message);
  }
  if (result.data && result.data.games && result.data.account) applyState(result.data);
  return result.data;
}

async function guard(promise) {
  try {
    return await promise;
  } catch (err) {
    toast(err.message, 'error');
    return null;
  }
}

/* ---------------- tabs ---------------- */

function showTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.tab === name);
  });
  document.querySelectorAll('.view').forEach((section) => {
    section.classList.toggle('is-active', section.dataset.view === name);
  });
  moveGlider();
}

function moveGlider() {
  const active = document.querySelector('.tab.is-active');
  const glider = $('tab-glider');
  if (!active || !glider) return;
  glider.style.width = `${active.offsetWidth - 18}px`;
  glider.style.transform = `translateX(${active.offsetLeft + 9}px)`;
  glider.classList.add('is-ready');
}

/* ---------------- estado ---------------- */

function statusMeta(status) {
  const key = ['off', 'connecting', 'guard', 'online', 'reconnecting', 'error'].includes(status)
    ? status
    : 'off';
  const chipKey = key === 'reconnecting' ? 'reconnect' : key;
  return {
    chip: tr(`st.${chipKey}.chip`),
    state: key === 'online' ? 'online' : key === 'error' ? 'error' : key === 'off' ? '' : 'busy',
    text: tr(`st.${chipKey}.text`),
    sub: tr(`st.${chipKey}.sub`),
    key,
  };
}

function renderAll() {
  if (!view) return;
  renderRail();
  renderPanel();
  renderGames();
  renderGuard();
  renderLogs();
  renderStats();
  renderPlans();
  renderAccounts();
}

function checkNotifications(next) {
  if (!next) return;
  // Steam disconnection
  const steamStatus = next.account?.status;
  if (prevSteamStatus === 'online' && steamStatus && steamStatus !== 'online') {
    bridge.notify?.('Ciberespai', tr('notify.steamDisconnected'));
  }
  prevSteamStatus = steamStatus || '';

  // Game target reached
  for (const game of (next.games || [])) {
    const prev = prevGameStatuses[game.appid];
    if (prev && prev !== 'done' && game.status === 'done') {
      bridge.notify?.('Ciberespai', tr('notify.targetReached', { name: game.name }));
      playBeep();
    }
    prevGameStatuses[game.appid] = game.status;
  }
}

function applyState(next) {
  view = next;
  checkNotifications(next);
  if (view && next.language && next.language !== lang && tables[next.language]) {
    lang = next.language;
    translateStatic();
    syncLanguageUi();
  }
  renderAll();
}

function renderRail() {
  const account = view.account;
  const meta = statusMeta(account.status);

  const chip = $('conn-chip');
  chip.dataset.state = meta.state;
  $('chip-text').textContent = meta.chip;

  $('rail-steam').textContent =
    account.status === 'online' ? tr('rail.online') : account.status === 'off' ? tr('rail.off') : meta.chip;

  $('rail-session').textContent = formatHMS(view.totals.sessionSeconds);
  $('rail-active').textContent = String(view.totals.active);
  $('rail-uptime').textContent = formatShort(view.uptimeSeconds);
  $('rail-account').textContent = account.accountName || tr('rail.noAccount');
  $('rail-avatar').textContent = (account.accountName || '?').slice(0, 1);
  $('rail-goals').textContent = String(view.totals.games);
  $('rail-done').textContent = String(view.totals.done);
  $('rail-total').textContent = formatHuman(view.totals.allTimeSeconds);

  $('rail-dot').classList.toggle('is-on', account.status === 'online');
  $('rail-state').textContent =
    account.status === 'online'
      ? tr('rail.motorOn')
      : account.status === 'off'
        ? tr('rail.motorIdle')
        : account.status === 'error'
          ? tr('rail.linkFail')
          : tr('rail.linking');
}

function renderPanel() {
  const account = view.account;
  const meta = statusMeta(account.status);

  $('emblem-status').textContent = meta.text;
  // El detalle del motor (Steam lo devuelve en inglés o español) va en el
  // tooltip; el texto visible sigue el idioma elegido.
  $('emblem-sub').title = account.errorKey ? tr(account.errorKey) : account.error || '';
  $('emblem-sub').textContent =
    account.status === 'error'
      ? meta.sub
      : account.status === 'online' && view.totals.active
        ? tr(view.totals.active === 1 ? 'emblem.reportingOne' : 'emblem.reportingMany', {
            n: view.totals.active,
          })
        : meta.sub;

  $('emblem-action').textContent =
    account.status === 'online'
      ? tr('emblem.goFarm')
      : account.status === 'guard'
        ? tr('emblem.enterCode')
        : tr('emblem.connect');

  setValue($('p-status'), meta.chip);
  $('p-status').className = account.status === 'online' ? 'on' : account.status === 'error' ? 'warn' : '';
  setValue($('p-session'), formatHMS(view.totals.sessionSeconds));
  setValue($('p-active'), String(view.totals.active));
  setValue($('p-done'), String(view.totals.done));
  setValue($('p-total'), formatHuman(view.totals.allTimeSeconds));

  const running = view.games.filter((g) => g.status === 'active');
  const pending = running.filter((g) => g.remainingSeconds !== null);
  $('p-target').textContent = pending.length
    ? formatHMS(Math.min(...pending.map((g) => g.remainingSeconds)))
    : running.length
      ? tr('panel.unlimited')
      : tr('panel.none');

  $('p-guard').textContent = account.status === 'guard' ? tr('panel.guardOn') : tr('panel.guardOff');
  $('p-guard').className = account.status === 'guard' ? 'warn' : '';

  setValue($('h-active'), String(view.totals.active));
  setValue($('h-session'), formatShort(view.totals.sessionSeconds));
  setValue($('h-total'), formatHuman(view.totals.allTimeSeconds));

  const streak = view.stats?.streakDays || 0;
  setValue($('h-streak'), String(streak));
  $('streak-stat').classList.toggle('is-hot', streak > 0);
  $('streak-stat').title = tr('hero.streakBest', { n: view.stats?.bestStreak || 0 });

  renderMeter(pending);
  renderPulse(view.totals.active > 0);
}

function renderMeter(pending) {
  const fill = $('meter-fill');
  const label = $('meter-label');
  if (!pending.length) {
    fill.style.width = '0%';
    label.textContent = tr('panel.none');
    return;
  }
  const next = pending.reduce((a, b) => (a.remainingSeconds <= b.remainingSeconds ? a : b));
  const target = next.targetSeconds || 0;
  const ratio = target ? Math.min(1, next.elapsedSeconds / target) : 0;
  fill.style.width = `${(ratio * 100).toFixed(1)}%`;
  label.textContent = `${Math.round(ratio * 100)}% · ${formatHuman(next.remainingSeconds)}`;
}

function planCard(plan) {
  const card = document.createElement('article');
  card.className = `plan-card${plan.id === 'premium' ? ' is-premium' : ''}`;
  card.dataset.plan = plan.id;

  const top = document.createElement('div');
  const badge = document.createElement('span');
  badge.className = 'plan-badge';
  badge.dataset.planBadge = '';
  badge.textContent = tr('plans.current');

  const name = document.createElement('div');
  name.className = 'plan-name';
  name.textContent = plan.name;

  const price = document.createElement('div');
  price.className = 'plan-price';
  price.textContent = plan.price;

  const period = document.createElement('span');
  period.className = 'plan-period';
  period.dataset.planPeriod = '';
  period.textContent = tr(plan.period);
  top.append(badge, name, price, period);

  const features = document.createElement('ul');
  features.className = 'plan-features';
  const rows = [
    [plan.accounts === 1 ? tr('plans.f.accounts1') : tr('plans.f.accountsN', { n: plan.accounts }), true],
    [tr('plans.f.games', { n: plan.games }), true],
    [tr('plans.f.history'), true],
    [tr('plans.f.remote'), plan.remote],
    [tr('plans.f.early'), plan.early],
    [tr('plans.f.local'), true],
  ];
  for (const [text, on] of rows) {
    const item = document.createElement('li');
    item.textContent = text;
    if (!on) item.classList.add('is-off');
    features.append(item);
  }

  const cta = document.createElement('button');
  cta.className = 'ghost-btn plan-cta';
  cta.dataset.planCta = '';
  cta.disabled = true;

  card.append(top, features, cta);
  makeGrabbable3D(card, { maxRotate: 15, grabScale: 1.04, grabZ: 20 });
  return card;
}

async function accountAction(action, id) {
  const result = await bridge.action(action, { id });
  if (result?.ok) {
    if (result.data) applyState(result.data);
  } else {
    toast(result?.code ? tr(`err.${result.code}`) : result?.error || tr('err.unexpected'), 'error');
  }
}

function renderAccounts() {
  const box = $('saved-accounts');
  if (!box) return;
  box.innerHTML = '';

  const title = document.createElement('div');
  title.className = 'saved-title';
  title.textContent = tr('account.savedList');
  box.append(title);

  const active = view.account?.accountName;
  if (active) {
    const row = document.createElement('div');
    row.className = 'saved-row is-active';
    const name = document.createElement('b');
    name.textContent = active;
    const badge = document.createElement('span');
    badge.className = 'saved-badge';
    badge.textContent = tr('account.active');
    row.append(name, badge);
    box.append(row);
  }

  const accounts = view.accounts || [];
  if (!accounts.length) {
    const empty = document.createElement('p');
    empty.className = 'saved-empty';
    empty.textContent = tr('account.emptySaved');
    box.append(empty);
    return;
  }

  for (const account of accounts) {
    const row = document.createElement('div');
    row.className = 'saved-row';
    const name = document.createElement('b');
    name.textContent = account.accountName;
    const actions = document.createElement('div');
    actions.className = 'saved-actions';

    const use = document.createElement('button');
    use.className = 'ghost-btn';
    use.textContent = tr('account.use');
    use.addEventListener('click', () => accountAction('switchAccount', account.id));

    const remove = document.createElement('button');
    remove.className = 'ghost-btn danger';
    remove.textContent = tr('account.remove');
    remove.addEventListener('click', () => accountAction('removeAccount', account.id));

    actions.append(use, remove);
    row.append(name, actions);
    box.append(row);
  }
}

function renderPlans() {
  const grid = $('plan-grid');
  if (!grid) return;
  const current = PLANS.some((plan) => plan.id === view.plan) ? view.plan : 'basic';
  $('plan-current').textContent = current.toUpperCase();
  grid.innerHTML = '';
  for (const plan of PLANS) {
    const card = planCard(plan);
    const isCurrent = plan.id === current;
    card.classList.toggle('is-current', isCurrent);
    card.querySelector('[data-plan-badge]').style.display = isCurrent ? 'inline-flex' : 'none';
    const cta = card.querySelector('[data-plan-cta]');
    cta.textContent = tr(isCurrent ? 'plans.ctaCurrent' : 'plans.ctaSoon');
    grid.append(card);
  }
}

function renderPulse(live) {
  const box = $('pulse-bars');
  if (!box.children.length) {
    for (let i = 0; i < PULSE_BARS; i += 1) {
      const bar = document.createElement('span');
      const base = 6 + ((i % 8) * 2);
      bar.style.animationDelay = `${(i % 6) * 0.14}s`;
      bar.style.animationDuration = `${0.95 + (i % 4) * 0.28}s`;
      bar.style.height = `${base}px`;
      box.appendChild(bar);
    }
  }
  box.classList.toggle('is-live', live);
  if (!live) {
    [...box.children].forEach((bar, i) => {
      bar.style.height = `${6 + ((i % 8) * 2)}px`;
    });
  }
}

function renderGuard() {
  const active = view.account.status === 'guard';
  const block = $('guard-block');
  const wasHidden = block.classList.contains('is-hidden');
  block.classList.toggle('is-hidden', !active);
  if (!active) return;

  const email = view.account.guardEmail;
  const domain = view.account.guardDomain;
  $('guard-title').textContent = email ? tr('guard.title') : tr('guard.titleLocal');
  $('guard-hint').textContent = domain
    ? tr('guard.hintDomain', { d: domain })
    : tr('guard.hintApp');

  const wait = Number(view.account.guardResendIn) || 0;
  const resend = $('guard-resend');
  resend.disabled = wait > 0;
  resend.textContent = wait > 0 ? tr('guard.resendIn', { n: wait }) : tr('guard.resend');

  const status = $('guard-status');
  if (view.account.guardWrong) {
    status.textContent = tr('guard.wrong');
    status.dataset.kind = 'error';
  } else if (wasHidden) {
    status.textContent = email ? tr('guard.waitEmail') : tr('guard.mobile');
    status.dataset.kind = '';
  } else if (!status.dataset.kind) {
    status.textContent = tr('guard.retry', { n: wait });
  }

  if (wasHidden) $('guard-code').focus();
}

/* ---------------- tarjetas ---------------- */

function durationOptions(targetSeconds) {
  const target = Math.round(targetSeconds / 60);
  const options = DURATION_CHIPS.map((min) => ({ min, label: durationLabel(min) }));
  if (target && !options.some((o) => o.min === target)) {
    options.splice(options.length - 1, 0, { min: target, label: formatHuman(target * 60) });
  }
  return options;
}

function statusBadge(status) {
  const key = ['active', 'waiting', 'paused', 'done'].includes(status) ? status : 'waiting';
  return tr(`game.${key}`);
}

function buildCard(game) {
  const el = document.createElement('article');
  el.className = 'card';
  el.dataset.appid = game.appid;
  el.style.animationDelay = `${Math.min(220, Math.random() * 150)}ms`;
  el.innerHTML = `
    <div class="card-art">
      <span class="badge"></span>
    </div>
    <div class="card-main">
      <div class="card-head">
        <h3 class="card-title"></h3>
        <span class="card-id">#${game.appid}</span>
      </div>
      <div class="card-body">
        <div class="ring">
          <svg viewBox="0 0 64 64">
            <circle class="ring-track" cx="32" cy="32" r="27"></circle>
            <circle class="ring-fill" cx="32" cy="32" r="27"></circle>
          </svg>
          <span class="ring-pct">0%</span>
        </div>
        <div class="times">
          <div class="time-big">00:00:00</div>
          <div class="time-sub"></div>
        </div>
      </div>
      <div class="card-actions">
        <button class="mini-btn js-toggle" data-action="toggle"></button>
        <select class="js-duration"></select>
        <button class="mini-btn danger" data-action="remove" title="✕">✕</button>
        <button class="mini-btn js-fav" data-action="fav" title="★">☆</button>
      </div>
    </div>
    <span class="card-glow" aria-hidden="true"></span>`;

  const art = el.querySelector('.card-art');
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  // La carátula entra con un fundido cuando termina de decodificarse.
  img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.appid}/header.jpg`;
  art.insertBefore(img, art.firstChild);

  // Sin carátula (sin red o app sin cabecera) la tarjeta no queda vacía.
  const ghost = document.createElement('span');
  ghost.className = 'card-ghost';
  ghost.textContent = String(game.appid).slice(0, 3);
  art.appendChild(ghost);

  updateCard(el, game);
  makeGrabbable3D(el, { maxRotate: 20, grabScale: 1.05, grabZ: 30 });
  return el;
}

function updateCard(el, game) {
  el.dataset.status = game.status;
  el.querySelector('.card-title').textContent = game.name;
  el.querySelector('.badge').textContent = statusBadge(game.status);

  const ring = el.querySelector('.ring');
  const fill = el.querySelector('.ring-fill');
  const pctEl = el.querySelector('.ring-pct');
  const unlimited = !game.targetSeconds;

  ring.classList.toggle('is-inf', unlimited);
  if (unlimited) {
    pctEl.textContent = '∞';
  } else {
    const progress = Math.min(1, Math.max(0, game.progress ?? 0));
    fill.style.strokeDashoffset = String(RING_LENGTH * (1 - progress));
    pctEl.textContent = `${Math.round(progress * 100)}%`;
  }

  el.querySelector('.time-big').textContent = formatHMS(game.elapsedSeconds);
  const sub = el.querySelector('.time-sub');
  if (unlimited) {
    sub.textContent = `${tr('game.noLimit')} · ${tr('game.total', { v: formatHuman(game.totalSeconds) })}`;
  } else if (game.status === 'active' && game.remainingSeconds !== null) {
    sub.textContent = `${tr('game.of', { v: formatHuman(game.targetSeconds) })} · ${tr('game.left', {
      v: formatHuman(game.remainingSeconds),
    })}`;
  } else {
    sub.textContent = tr('game.of', { v: formatHuman(game.targetSeconds) });
  }

    const toggle = el.querySelector('.js-toggle');
  toggle.textContent = game.status === 'active' ? tr('game.pause') : game.status === 'done' ? tr('game.restart') : tr('game.resume');
  const favBtn = el.querySelector('.js-fav');
  if (favBtn) { favBtn.textContent = game.favorite ? '★' : '☆'; favBtn.classList.toggle('is-fav', !!game.favorite); }

  const select = el.querySelector('.js-duration');
  const options = durationOptions(game.targetSeconds);
  const signature = `${lang}|${options.map((o) => o.min).join(',')}`;
  if (select.dataset.signature !== signature) {
    select.innerHTML = '';
    for (const option of options) {
      const opt = document.createElement('option');
      opt.value = String(option.min);
      opt.textContent = option.label;
      select.appendChild(opt);
    }
    select.dataset.signature = signature;
  }
  if (document.activeElement !== select) {
    select.value = String(game.targetSeconds ? Math.round(game.targetSeconds / 60) : 0);
  }
}

// FLIP: las tarjetas que ya estaban se deslizan a su nueva posición en vez de
// volver a entrar, así añadir un juego no reanima todo el tablero.
function flipCards(grid, prevRects) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const el of grid.querySelectorAll('.card')) {
    const prev = prevRects.get(el.dataset.appid);
    if (!prev) continue;
    el.classList.add('is-flip');
    if (still) continue;
    const next = el.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (!dx && !dy) continue;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
      { duration: 340, easing: 'cubic-bezier(0.22, 0.9, 0.3, 1)' },
    );
  }
}

function applyCompact() {
  const grid = $('grid');
  if (!grid) return;
  grid.classList.toggle('is-compact', compactMode);
  const btn = $('compact-toggle');
  if (btn) btn.classList.toggle('is-active', compactMode);
}

function renderGames() {
  const grid = $('grid');
  const all = view?.games || [];
  const q = gameFilter.trim().toLowerCase();
  const favOnly = $('fav-only')?.checked || false;
  let filtered = favOnly ? all.filter((g) => g.favorite) : all;
  const games = q
    ? filtered.filter((g) => (g.name || '').toLowerCase().includes(q) || String(g.appid).includes(q))
    : filtered;
  const ids = `${lang}|${q}|${favOnly}|${games.map((g) => g.appid).join(',')}`;

  $('empty').classList.toggle('is-hidden', games.length > 0);
  grid.classList.toggle('is-hidden', games.length === 0);

  if (ids !== currentIds) {
    const prevRects = new Map();
    for (const card of grid.querySelectorAll('.card')) {
      prevRects.set(card.dataset.appid, card.getBoundingClientRect());
      // Clean up grabbable listeners to avoid leaks on re-render
      const cleanup = grabbableCleanups.get(card);
      if (cleanup) cleanup();
    }
    currentIds = ids;
    grid.innerHTML = '';
    for (const game of games) grid.appendChild(buildCard(game));
    if (prevRects.size) flipCards(grid, prevRects);
    return;
  }

  for (const game of games) {
    const el = grid.querySelector(`.card[data-appid="${game.appid}"]`);
    if (el) updateCard(el, game);
  }
}

/* ---------------- historial ---------------- */

// Las entradas del motor llegan como clave traducible; las de Steam que no
// podemos traducir llegan como texto plano en `msg`.
function logText(entry) {
  if (!entry.key) return entry.msg || '';
  const vars = { ...(entry.vars || {}) };
  if (vars.ms !== undefined) vars.time = intervalLabel(vars.ms);
  else if (vars.minutes !== undefined) vars.time = targetLabel(vars.minutes);
  return tr(entry.key, vars);
}

function logLine(entry) {
  const el = document.createElement('div');
  el.className = 'log-line';
  el.dataset.level = entry.level || 'info';
  el.innerHTML = '<span class="log-time"></span><span class="log-msg"></span>';
  const date = new Date(entry.t);
  el.querySelector('.log-time').textContent = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds(),
  )}`;
  el.querySelector('.log-msg').textContent = logText(entry);
  return el;
}

function renderLogs() {
  const log = $('log');
  const all = view?.logs || [];
  const entries = all.filter((e) => logMatches(e, logFilter));
  // Al cambiar de idioma o filtro se repinta el historial entero.
  if (logLanguage !== lang || logFilter !== lastLogFilter || logLevelFilter !== lastLogLevelFilter) {
    logLanguage = lang;
    lastLogFilter = logFilter;
    lastLogLevelFilter = logLevelFilter;
    log.innerHTML = '';
    for (const entry of entries.slice(-120)) log.appendChild(logLine(entry));
    log.scrollTop = log.scrollHeight;
  }
  $('log-count').textContent = tr('log.events', { n: entries.length });
  $('log-empty').classList.toggle('is-hidden', entries.length > 0);
}

function renderStats() {
  const canvas = $('stats-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Aggregate hours farmed per day (last 7 days)
  const now = new Date();
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({ date: d, key, label: `${d.getDate()}/${d.getMonth() + 1}`, seconds: 0 });
  }

  const daily = view?.dailySeconds || {};
  for (const day of days) {
    if (daily[day.key]) day.seconds = daily[day.key];
  }

  // Draw bar chart (hours per day)
  const maxSec = Math.max(1, ...days.map((d) => d.seconds));
  const barWidth = (w - 60) / days.length;
  const chartH = h - 40;
  const cyan = getComputedStyle(document.documentElement).getPropertyValue('--cyan').trim() || '#4fd8ff';

  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fillRect(0, 0, w, h);

  days.forEach((day, i) => {
    const x = 30 + i * barWidth;
    const hours = day.seconds / 3600;
    const barH = (day.seconds / maxSec) * (chartH - 20);
    const y = chartH - barH;
    ctx.fillStyle = cyan;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(x + 4, y, barWidth - 8, barH);
    ctx.globalAlpha = 1;

    // Label
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(day.label, x + barWidth / 2, h - 8);
    ctx.fillText(hours.toFixed(1) + 'h', x + barWidth / 2, y - 4);
  });

  // Summary
  const summary = $('stats-summary');
  if (summary) {
    const totalEvents = logs.length;
    const totalGames = (view?.games || []).length;
    const activeGames = (view?.games || []).filter((g) => g.status === 'active').length;
    summary.innerHTML = `
      <div class="stat-row"><span>Eventos totales</span><b>${totalEvents}</b></div>
      <div class="stat-row"><span>Juegos</span><b>${totalGames}</b></div>
      <div class="stat-row"><span>Activos</span><b>${activeGames}</b></div>
      <div class="stat-row"><span>Sesión</span><b>${formatHMS(view?.totals?.sessionSeconds || 0)}</b></div>
    `;
  }
}

/* ---------------- modales ---------------- */

function openModal(id) {
  const modal = $(id);
  modal.classList.remove('is-hidden', 'is-closing');
  const focusable = modal.querySelector('input, button.primary-btn');
  if (focusable) setTimeout(() => focusable.focus(), 180);
}

// Mismo cierre animado para la ✕, Escape y el fondo del modal.
function closeModal(modal) {
  if (!modal || modal.classList.contains('is-hidden') || modal.classList.contains('is-closing')) return;
  modal.classList.add('is-closing');
  setTimeout(() => {
    modal.classList.remove('is-closing');
    modal.classList.add('is-hidden');
  }, 180);
}

/* ---------------- búsqueda ---------------- */

function renderResults(items, error) {
  const box = $('search-results');
  box.innerHTML = '';

  if (error) {
    box.innerHTML = `<div class="results-hint"><span></span></div>`;
    box.querySelector('span').textContent = error;
    return;
  }
  if (!items.length) {
    box.innerHTML = '<div class="results-hint"><span></span></div>';
    box.querySelector('span').textContent = tr('modal.noResults');
    return;
  }

  const added = new Set((view?.games || []).map((g) => g.appid));
  items.forEach((item, index) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'result';
    row.style.animationDelay = `${Math.min(180, index * 22)}ms`;
    row.innerHTML = `
      <img alt="" />
      <div class="result-info">
        <div class="result-name"></div>
        <div class="result-meta"></div>
      </div>
      <span class="result-add"></span>`;
    const img = row.querySelector('img');
    if (item.image) img.src = item.image;
    else img.remove();
    row.querySelector('.result-name').textContent = item.name;
    row.querySelector('.result-meta').textContent = item.price
      ? `APPID ${item.appid} · ${item.price}`
      : `APPID ${item.appid}`;
    row.querySelector('.result-add').textContent = added.has(item.appid) ? tr('modal.added') : tr('modal.add');
    row.addEventListener('click', () => addGame(item.appid, item.name));
    box.appendChild(row);
  });
}

async function runSearch(query) {
  const token = ++searchToken;
  $('search-spinner').classList.remove('is-hidden');
  try {
    const result = await bridge.search(query);
    if (token !== searchToken) return;
    renderResults(result.items || [], result.ok ? '' : tr('modal.searchFail'));
  } catch {
    if (token !== searchToken) return;
    renderResults([], tr('modal.searchFail'));
  } finally {
    if (token === searchToken) $('search-spinner').classList.add('is-hidden');
  }
}

async function addGame(appid, name) {
  const result = await guard(send('/api/games', 'POST', { appid, name, targetMinutes: selectedMinutes }));
  if (!result) return;
  const game = result.games.find((g) => g.appid === Number(appid));
  const time = selectedMinutes ? formatHuman(selectedMinutes * 60) : tr('game.noLimit');
  toast(tr('toast.queued', { name: game ? game.name : `AppID ${appid}`, time }), 'ok');
  const modal = $('modal-add');
  if (!modal.classList.contains('is-hidden')) {
    const query = $('search-input').value.trim();
    if (query.length >= 2) runSearch(query);
  }
}

/* ---------------- fondo: lluvia de luz ---------------- */

function startFx() {
  const canvas = $('fx');
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let width = 0;
  let height = 0;
  let streaks = [];
  let motes = [];

  const COLORS = {
    cyan: '95, 227, 255',
    blue: '58, 132, 255',
    violet: '167, 139, 250',
  };

  function spawnStreak(initial) {
    return {
      x: Math.random() * width,
      y: initial ? Math.random() * height : -Math.random() * height * 0.5 - 40,
      len: (30 + Math.random() * 170) * dpr,
      speed: (0.5 + Math.random() * 2.6) * dpr,
      weight: (0.45 + Math.random() * 1.5) * dpr,
      alpha: 0.05 + Math.random() * 0.3,
      drift: (Math.random() - 0.5) * 0.22 * dpr,
      color: COLORS[Math.random() > 0.88 ? 'violet' : Math.random() > 0.45 ? 'cyan' : 'blue'],
    };
  }

  function spawnMote(initial) {
    return {
      x: Math.random() * width,
      y: initial ? Math.random() * height : -10,
      r: (0.5 + Math.random() * 1.6) * dpr,
      vy: (0.12 + Math.random() * 0.5) * dpr,
      vx: (Math.random() - 0.5) * 0.16 * dpr,
      alpha: 0.08 + Math.random() * 0.3,
      phase: Math.random() * Math.PI * 2,
      color: Math.random() > 0.5 ? COLORS.cyan : COLORS.blue,
    };
  }

  function resize() {
    width = Math.floor(window.innerWidth * dpr);
    height = Math.floor(window.innerHeight * dpr);
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;

    const area = (window.innerWidth * window.innerHeight) / 1000;
    const streakCount = Math.max(52, Math.min(150, Math.round(area / 9)));
    const moteCount = Math.max(30, Math.min(110, Math.round(area / 14)));

    streaks = Array.from({ length: streakCount }, () => spawnStreak(true));
    motes = Array.from({ length: moteCount }, () => spawnMote(true));
  }

  function frame(time) {
    const t = time / 1000;
    ctx.clearRect(0, 0, width, height);

    const halo = ctx.createLinearGradient(0, 0, 0, height * 0.8);
    halo.addColorStop(0, 'rgba(16, 48, 108, 0.2)');
    halo.addColorStop(0.55, 'rgba(8, 22, 50, 0.06)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < 3; i++) {
      const bx = width * (0.18 + i * 0.32) + Math.sin(t * 0.07 + i * 2.1) * width * 0.05;
      const beam = ctx.createLinearGradient(bx, 0, bx + width * 0.08, height);
      beam.addColorStop(0, 'rgba(95, 227, 255, 0.05)');
      beam.addColorStop(1, 'rgba(59, 130, 246, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(bx - 62 * dpr, 0);
      ctx.lineTo(bx + 62 * dpr, 0);
      ctx.lineTo(bx + width * 0.17, height);
      ctx.lineTo(bx - width * 0.05, height);
      ctx.closePath();
      ctx.fill();
    }

    for (const s of streaks) {
      s.y += s.speed;
      s.x += s.drift;

      if (s.y - s.len > height || s.x < -90 || s.x > width + 90) {
        Object.assign(s, spawnStreak(false), { x: Math.random() * width });
      }

      const grad = ctx.createLinearGradient(s.x, s.y, s.x, s.y - s.len);
      grad.addColorStop(0, `rgba(${s.color}, ${s.alpha})`);
      grad.addColorStop(0.7, `rgba(${s.color}, ${s.alpha * 0.22})`);
      grad.addColorStop(1, `rgba(${s.color}, 0)`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = s.weight;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.drift * 5, s.y - s.len);
      ctx.stroke();
    }

    for (const m of motes) {
      m.y += m.vy;
      m.x += m.vx + Math.sin(t * 0.6 + m.phase) * 0.12 * dpr;
      if (m.y > height + 12) Object.assign(m, spawnMote(false));

      const twinkle = 0.62 + 0.38 * Math.sin(t * 1.7 + m.phase);
      ctx.beginPath();
      ctx.fillStyle = `rgba(${m.color}, ${m.alpha * twinkle})`;
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rafId = 0;
  let running = false;

  function loop(time) {
    rafId = 0;
    if (!running) return;
    frame(time);
    rafId = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // Con movimiento reducido o con la ventana oculta no se pinta en bucle: el
  // fondo se congela (o se dibuja una sola vez) en lugar de gastar GPU.
  function sync() {
    if (motion.matches || document.hidden) {
      stop();
      if (motion.matches) frame(0);
      return;
    }
    if (running) return;
    running = true;
    rafId = requestAnimationFrame(loop);
  }

  window.addEventListener('resize', () => {
    resize();
    if (motion.matches) frame(0);
  });
  document.addEventListener('visibilitychange', sync);
  if (motion.addEventListener) motion.addEventListener('change', sync);
  else if (motion.addListener) motion.addListener(sync);

  resize();
  sync();
}

/* ---------------- eventos ---------------- */

/* ---------------- interacción ---------------- */

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ── 3D grabbable: arrastra cualquier elemento para rotarlo en 3D ──
// WeakMap to track cleanup functions (avoids listener leaks on re-render)
const grabbableCleanups = new WeakMap();
// Global flag: true when a drag past threshold occurred
let grabJustDragged = false;

function makeGrabbable3D(element, options = {}) {
  if (reducedMotion() || !element) return () => {};

  // Clean up previous instance if exists
  const prevCleanup = grabbableCleanups.get(element);
  if (prevCleanup) prevCleanup();

  const maxRotate = options.maxRotate ?? 30;
  const springBack = options.springBack ?? true;
  const springDuration = options.springDuration ?? 500;
  const grabScale = options.grabScale ?? 1.06;
  const grabZ = options.grabZ ?? 40;
  const threshold = options.threshold ?? 8;

  let dragging = false;
  let started = false;
  let startX = 0, startY = 0;
  let rx = 0, ry = 0;
  let springTimer = null;

  // Save original inline styles to restore on cleanup (avoid style conflicts)
  const origTransition = element.style.transition;
  const origCursor = element.style.cursor;
  const origTransform = element.style.transform;
  const origWillChange = element.style.willChange;
  const origTransformStyle = element.style.transformStyle;

  element.style.transformStyle = 'preserve-3d';
  element.style.cursor = 'grab';
  element.style.willChange = 'transform';
  element.classList.add('grabbable-3d');
  element.setAttribute('tabindex', '0');
  element.setAttribute('role', 'button');
  // Initialize CSS custom properties for composed transform
  element.style.setProperty('--rx', '0deg');
  element.style.setProperty('--ry', '0deg');
  element.style.setProperty('--gtz', '0px');
  element.style.setProperty('--gs', '1');

  const onDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (springTimer) { clearTimeout(springTimer); springTimer = null; }
    dragging = true;
    started = false;
    startX = e.clientX;
    startY = e.clientY;
    rx = 0; ry = 0;
  };

  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (!started) {
      if (Math.hypot(dx, dy) < threshold) return;
      started = true;
      grabJustDragged = true;
      element.style.cursor = 'grabbing';
      element.style.transition = 'none';
      try { element.setPointerCapture(e.pointerId); } catch {}
      element.classList.add('is-grabbing');
    }

    ry = Math.max(-maxRotate, Math.min(maxRotate, dx * 0.45));
    rx = Math.max(-maxRotate, Math.min(maxRotate, -dy * 0.45));
    element.style.setProperty('--rx', `${rx}deg`);
    element.style.setProperty('--ry', `${ry}deg`);
    element.style.setProperty('--gtz', `${grabZ}px`);
    element.style.setProperty('--gs', String(grabScale));
  };

  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;

    if (started) {
      element.style.cursor = 'grab';
      element.classList.remove('is-grabbing');

      if (springBack) {
        element.style.transition = `transform ${springDuration}ms cubic-bezier(0.22, 0.68, 0.28, 1)`;
        element.style.setProperty('--rx', '0deg');
        element.style.setProperty('--ry', '0deg');
        element.style.setProperty('--gtz', '0px');
        element.style.setProperty('--gs', '1');
        springTimer = setTimeout(() => {
          element.style.transition = origTransition;
          springTimer = null;
          setTimeout(() => { grabJustDragged = false; }, 50);
        }, springDuration);
      } else {
        element.style.setProperty('--rx', `${rx}deg`);
        element.style.setProperty('--ry', `${ry}deg`);
        element.style.setProperty('--gtz', '0px');
        element.style.setProperty('--gs', '1');
        element.style.transition = origTransition;
        setTimeout(() => { grabJustDragged = false; }, 50);
      }
      try { element.releasePointerCapture(e.pointerId); } catch {}
    } else {
      grabJustDragged = false;
    }
    started = false;
  };

  // Keyboard support: arrow keys rotate, Enter/Space resets
  const onKeyDown = (e) => {
    if (!isDirectTarget(e.target, element)) return;
    const result = grabbableKeyAction(e.key, e.shiftKey, rx, ry, maxRotate);
    if (!result.rotated) return;
    e.preventDefault();
    rx = result.newRx;
    ry = result.newRy;
    if (result.reset) {
      if (springTimer) { clearTimeout(springTimer); springTimer = null; }
      element.style.transition = `transform ${springDuration}ms cubic-bezier(0.22, 0.68, 0.28, 1)`;
      element.style.setProperty('--rx', '0deg');
      element.style.setProperty('--ry', '0deg');
      element.style.setProperty('--gtz', '0px');
      element.style.setProperty('--gs', '1');
      springTimer = setTimeout(() => { element.style.transition = origTransition; springTimer = null; }, springDuration);
      return;
    }
    element.style.transition = 'none';
    element.style.setProperty('--rx', `${rx}deg`);
    element.style.setProperty('--ry', `${ry}deg`);
    element.style.setProperty('--gtz', `${grabZ}px`);
    element.style.setProperty('--gs', String(grabScale));
    clearTimeout(springTimer);
    springTimer = setTimeout(() => {
      element.style.transition = origTransition;
      element.style.setProperty('--gtz', '0px');
      element.style.setProperty('--gs', '1');
    }, 300);
  };

  const listeners = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onUp],
    ['keydown', onKeyDown],
  ];

  for (const [event, handler] of listeners) {
    element.addEventListener(event, handler);
  }

  const cleanup = () => {
    for (const [event, handler] of listeners) {
      element.removeEventListener(event, handler);
    }
    if (springTimer) clearTimeout(springTimer);
    element.classList.remove('grabbable-3d', 'is-grabbing');
    element.style.transformStyle = origTransformStyle;
    element.style.cursor = origCursor;
    element.style.transition = origTransition;
    element.style.transform = origTransform;
    element.style.willChange = origWillChange;
    element.style.removeProperty('--rx');
    element.style.removeProperty('--ry');
    element.style.removeProperty('--gtz');
    element.style.removeProperty('--gs');
    element.removeAttribute('tabindex');
    element.removeAttribute('role');
    grabbableCleanups.delete(element);
  };

  grabbableCleanups.set(element, cleanup);
  return cleanup;
}

// ── Widget system: draggable, 3D pop-out, persistent positions ──
const WIDGET_STORAGE_KEY = 'ciberespai.widgetPositions';
let widgetPositions = {};
try { widgetPositions = JSON.parse(localStorage.getItem(WIDGET_STORAGE_KEY) || '{}'); } catch {}

// WeakMap to track cleanup functions (avoids listener leaks on re-render/re-init)
const movableCleanups = new WeakMap();

function saveWidgetPositions() {
  try { localStorage.setItem(WIDGET_STORAGE_KEY, JSON.stringify(widgetPositions)); } catch {}
}

// Make an element a freely-movable widget with 3D pop-out
function makeMovableWidget(element, options = {}) {
  if (reducedMotion() || !element) return () => {};

  // Clean up previous instance if exists
  const prevCleanup = movableCleanups.get(element);
  if (prevCleanup) prevCleanup();

  // Save original inline styles to restore on cleanup
  const origTransition = element.style.transition;
  const origCursor = element.style.cursor;
  const origTransform = element.style.transform;
  const origWillChange = element.style.willChange;
  const origTransformStyle = element.style.transformStyle;
  const origZIndex = element.style.zIndex;

  element.style.transformStyle = 'preserve-3d';
  element.style.cursor = 'grab';
  element.style.willChange = 'transform';

  const id = options.id || element.dataset.widgetId || element.id || Math.random().toString(36).slice(2);
  element.dataset.widgetId = id;
  element.classList.add('widget');
  element.setAttribute('tabindex', '0');
  element.setAttribute('role', 'group');

  let dragging = false;
  let startX = 0, startY = 0;
  let baseX = widgetPositions[id]?.x || 0;
  let baseY = widgetPositions[id]?.y || 0;
  let currentX = baseX, currentY = baseY;
  let threshold = options.threshold ?? 6;
  let started = false;

  // Restore saved position
  element.style.setProperty('--wx', `${baseX}px`);
  element.style.setProperty('--wy', `${baseY}px`);

  const onDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Don't drag if clicking on interactive children (buttons, inputs, etc.)
    if (e.target.closest('button, input, select, a, .collapsible-toggle')) return;
    dragging = true;
    started = false;
    startX = e.clientX;
    startY = e.clientY;
    baseX = currentX;
    baseY = currentY;
    element.style.zIndex = '50';
  };

  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!started) {
      if (Math.hypot(dx, dy) < threshold) return;
      started = true;
      element.style.cursor = 'grabbing';
      element.style.transition = 'none';
      element.classList.add('is-dragging-widget');
      try { element.setPointerCapture(e.pointerId); } catch {}
    }
    currentX = baseX + dx;
    currentY = baseY + dy;
    element.style.setProperty('--wx', `${currentX}px`);
    element.style.setProperty('--wy', `${currentY}px`);
    element.style.setProperty('--gtz', '20px');
    element.style.setProperty('--gs', '1.03');
  };

  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    element.style.zIndex = '';
    if (started) {
      element.style.cursor = '';
      element.classList.remove('is-dragging-widget');
      element.style.transition = 'transform 0.4s cubic-bezier(0.22, 0.68, 0.28, 1)';
      element.style.setProperty('--gtz', '0px');
      element.style.setProperty('--gs', '1');
      widgetPositions[id] = { x: currentX, y: currentY };
      saveWidgetPositions();
      setTimeout(() => { element.style.transition = ''; }, 400);
      try { element.releasePointerCapture(e.pointerId); } catch {}
    }
    started = false;
  };

  // Keyboard support: arrow keys move, Shift for larger steps, Escape resets
  const onKeyDown = (e) => {
    if (!isDirectTarget(e.target, element)) return;
    const result = widgetKeyAction(e.key, e.shiftKey, currentX, currentY);
    if (!result.moved) return;
    e.preventDefault();
    currentX = result.newX;
    currentY = result.newY;
    element.style.transition = 'transform 0.2s var(--ease)';
    element.style.setProperty('--wx', `${currentX}px`);
    element.style.setProperty('--wy', `${currentY}px`);
    element.style.setProperty('--gtz', '10px');
    element.style.setProperty('--gs', '1.01');
    widgetPositions[id] = { x: currentX, y: currentY };
    saveWidgetPositions();
    setTimeout(() => {
      element.style.transition = '';
      element.style.setProperty('--gtz', '0px');
      element.style.setProperty('--gs', '1');
    }, 200);
  };

  const listeners = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onUp],
    ['keydown', onKeyDown],
  ];
  for (const [ev, fn] of listeners) element.addEventListener(ev, fn);

  const cleanup = () => {
    for (const [ev, fn] of listeners) element.removeEventListener(ev, fn);
    element.classList.remove('widget', 'is-dragging-widget');
    element.style.transformStyle = origTransformStyle;
    element.style.cursor = origCursor;
    element.style.transition = origTransition;
    element.style.transform = origTransform;
    element.style.willChange = origWillChange;
    element.style.zIndex = origZIndex;
    element.style.removeProperty('--wx');
    element.style.removeProperty('--wy');
    element.style.removeProperty('--gtz');
    element.style.removeProperty('--gs');
    element.removeAttribute('tabindex');
    element.removeAttribute('role');
    movableCleanups.delete(element);
  };

  movableCleanups.set(element, cleanup);
  return cleanup;
}

// Create a live time widget
function createTimeWidget() {
  const widget = document.createElement('div');
  widget.className = 'time-widget';
  widget.dataset.widgetId = 'time-widget';
  widget.innerHTML = `
    <div class="time-widget-header">
      <span class="time-widget-icon">🕐</span>
      <span class="time-widget-title">RELOJ</span>
      <button class="time-widget-close" aria-label="Cerrar">✕</button>
    </div>
    <div class="time-widget-body">
      <div class="time-widget-clock">00:00:00</div>
      <div class="time-widget-date"></div>
    </div>
  `;

  const closeBtn = widget.querySelector('.time-widget-close');
  closeBtn.addEventListener('click', () => {
    clearInterval(widget._interval);
    widget.remove();
    const idx = timeWidgets.indexOf(widget);
    if (idx > -1) timeWidgets.splice(idx, 1);
  });

  // Live clock update
  const clockEl = widget.querySelector('.time-widget-clock');
  const dateEl = widget.querySelector('.time-widget-date');
  const updateClock = () => {
    const now = new Date();
    clockEl.textContent = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
    const localeMap = { es: 'es-ES', en: 'en-US', pt: 'pt-PT', fr: 'fr-FR', de: 'de-DE' };
    dateEl.textContent = now.toLocaleDateString(localeMap[lang] || 'en-US', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  updateClock();
  const interval = setInterval(updateClock, 1000);
  widget._interval = interval;

  return widget;
}

const timeWidgets = [];

function addTimeWidget() {
  const widget = createTimeWidget();
  const container = document.querySelector('.content') || document.body;
  container.appendChild(widget);
  makeMovableWidget(widget, { id: 'time-widget-' + timeWidgets.length, threshold: 4 });
  // 3D entrance animation
  widget.style.opacity = '0';
  widget.style.setProperty('--wx', '0px');
  widget.style.setProperty('--wy', '0px');
  widget.style.setProperty('--rx', '45deg');
  widget.style.setProperty('--gs', '0.5');
  requestAnimationFrame(() => {
    widget.style.transition = 'all 0.6s cubic-bezier(0.22, 0.68, 0.28, 1)';
    widget.style.opacity = '1';
    widget.style.setProperty('--rx', '0deg');
    widget.style.setProperty('--gs', '1');
    setTimeout(() => { widget.style.transition = ''; }, 600);
  });
  timeWidgets.push(widget);
  return widget;
}

function logMatches(entry, query) {
  if (logLevelFilter !== 'all' && (entry.level || 'info') !== logLevelFilter) return false;
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  return (logText(entry) || '').toLowerCase().includes(q);
}

function spawnRipple(event) {
  if (reducedMotion()) return;
  const target = event.target.closest?.(
    '.tab, .mini-btn, .icon-btn, .result, .lang-option, .chip, .primary-btn, .ghost-btn',
  );
  if (!target || target.disabled) return;
  const rect = target.getBoundingClientRect();
  const ripple = document.createElement('span');
  ripple.className = 'ripple';
  ripple.style.setProperty('--ripple-size', `${Math.max(rect.width, rect.height) * 1.7}px`);
  ripple.style.setProperty('--ripple-x', `${event.clientX - rect.left}px`);
  ripple.style.setProperty('--ripple-y', `${event.clientY - rect.top}px`);
  target.appendChild(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
  setTimeout(() => ripple.remove(), 900);
}

// Inclinación y brillo de las tarjetas siguiendo al puntero.
function wireCardPointer() {
  const grid = $('grid');
  grid.addEventListener('pointermove', (event) => {
    if (reducedMotion()) return;
    const card = event.target.closest?.('.card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / Math.max(1, rect.width);
    const py = (event.clientY - rect.top) / Math.max(1, rect.height);
    card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
  });
}

/* ── Misc: themes, aurora, scanlines, vignette, grid ── */
const MISC_STORAGE_KEY = 'ciberespai.misc';
let miscSettings = {};
try { miscSettings = JSON.parse(localStorage.getItem(MISC_STORAGE_KEY) || '{}'); } catch {}

const THEMES = {
  default: { cyan: '#4fd8ff', purple: '#a78bfa', blue: '#2f7dff', bg1: '#0a0e1a', bg2: '#050811' },
  neon: { cyan: '#00ff88', purple: '#ff00ff', blue: '#00ccff', bg1: '#0a0a0a', bg2: '#000000' },
  crimson: { cyan: '#ff4d6d', purple: '#ff8fab', blue: '#c9184a', bg1: '#1a0a0e', bg2: '#0d0507' },
  emerald: { cyan: '#34d399', purple: '#6ee7b7', blue: '#059669', bg1: '#0a1a12', bg2: '#050d09' },
  gold: { cyan: '#fbbf24', purple: '#f59e0b', blue: '#d97706', bg1: '#1a1408', bg2: '#0d0a04' },
};

function applyTheme(name) {
  const t = THEMES[name] || THEMES.default;
  const root = document.documentElement;
  root.style.setProperty('--cyan', t.cyan);
  root.style.setProperty('--purple', t.purple);
  root.style.setProperty('--blue', t.blue);
  document.body.style.background = `linear-gradient(180deg, ${t.bg1}, ${t.bg2})`;
  miscSettings.theme = name;
  saveMisc();
  document.querySelectorAll('.misc-option').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.theme === name);
  });
}

function saveMisc() {
  try { localStorage.setItem(MISC_STORAGE_KEY, JSON.stringify(miscSettings)); } catch {}
}

function initMisc() {
  // Theme
  const savedTheme = miscSettings.theme || 'default';
  applyTheme(savedTheme);

  // Theme buttons
  document.querySelectorAll('.misc-option').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
    btn.classList.toggle('is-active', btn.dataset.theme === savedTheme);
  });

  // Generic on/off toggles for visual effects
  const effects = [
    { id: 'aurora-toggle', selector: '.aurora', key: 'aurora' },
    { id: 'scanlines-toggle', selector: '.scanlines', key: 'scanlines' },
    { id: 'vignette-toggle', selector: '.vignette', key: 'vignette' },
    { id: 'grid-toggle', selector: '.grid-overlay', key: 'grid' },
  ];
  for (const { id, selector, key } of effects) {
    const toggle = $(id);
    if (!toggle) continue;
    const el = document.querySelector(selector);
    const saved = miscSettings[key] !== false;
    toggle.checked = saved;
    if (!saved && el) el.style.display = 'none';
    toggle.addEventListener('change', () => {
      if (el) el.style.display = toggle.checked ? '' : 'none';
      miscSettings[key] = toggle.checked;
      saveMisc();
    });
  }

}

function wire() {
  $('tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('.tab');
    if (tab) showTab(tab.dataset.tab);
  });

  $('rail-connect').addEventListener('click', () => showTab('cuenta'));
  $('emblem-action').addEventListener('click', () => {
    if (view?.account.status === 'online') showTab('farm');
    else showTab('cuenta');
  });

  $('lang-btn').addEventListener('click', (event) => {
    event.stopPropagation();
    toggleLanguageMenu();
  });

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.lang')) closeLanguageMenu();
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.closest('.modal')));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', () => closeModal(backdrop.closest('.modal')));
  });

  // La onda nace en el punto exacto de la pulsación, en cualquier control.
  document.addEventListener('pointerdown', spawnRipple);
  wireCardPointer();

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeLanguageMenu();
      document.querySelectorAll('.modal:not(.is-hidden)').forEach((m) => closeModal(m));
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openModal('modal-add');
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      $('pause-all')?.click();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      // Start all paused/waiting games
      for (const g of (view?.games || [])) {
        if (g.status === 'paused' || g.status === 'waiting') {
          send(`/api/games/${g.appid}`, 'PATCH', { paused: false }).catch(() => {});
        }
      }
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const order = ['panel', 'farm', 'historial', 'stats', 'cuenta', 'planes', 'acerca', 'misc'];
    const index = Number(event.key) - 1;
    if (index >= 0 && index < order.length) showTab(order[index]);
  });

  window.addEventListener('resize', moveGlider);

  // Paneles desplegables: animación de altura + opacidad vía CSS transition.
  document.querySelectorAll('.collapsible .collapsible-toggle').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      // Ignore click if a drag just occurred (movement threshold exceeded)
      if (grabJustDragged) { grabJustDragged = false; return; }
      const panel = toggle.closest('.collapsible');
      const body = panel?.querySelector('.collapsible-body');
      if (!body) return;
      const opening = !panel.classList.contains('is-open');
      panel.classList.toggle('is-open', opening);
      if (opening) {
        body.style.maxHeight = body.scrollHeight + 'px';
        body.style.opacity = '1';
        setTimeout(() => { body.style.maxHeight = ''; }, 360);
      } else {
        body.style.maxHeight = body.scrollHeight + 'px';
        void body.offsetHeight;
        body.style.maxHeight = '0px';
        body.style.opacity = '0';
      }
    });
  });

  // ── Decision: rail groups, status card, hero stats, emblem = movable widgets only
  // (3D hover pop-out via CSS). Game cards & plan cards = 3D rotatable only.
  // Collapsible panels keep grabbable 3D rotation.
  document.querySelectorAll('.collapsible').forEach((el) => makeGrabbable3D(el, { maxRotate: 12, grabScale: 1.03, grabZ: 15 }));

  // ── Make all major panels movable widgets ──
  document.querySelectorAll('.rail-group').forEach((el, i) => makeMovableWidget(el, { id: 'rail-' + i, threshold: 8 }));
  const movableStatus = document.querySelector('.status-card');
  if (movableStatus) makeMovableWidget(movableStatus, { id: 'status-card', threshold: 8 });
  document.querySelectorAll('.hero-stat').forEach((el, i) => makeMovableWidget(el, { id: 'hero-' + i, threshold: 6 }));
  const emblemWrap = document.querySelector('.emblem-wrap');
  if (emblemWrap) makeMovableWidget(emblemWrap, { id: 'emblem', threshold: 8 });

  // ── Add time widget button ──
  const addWidgetBtn = document.createElement('button');
  addWidgetBtn.className = 'widget-add-btn';
  addWidgetBtn.textContent = '🕐+';
  addWidgetBtn.title = 'Añadir widget de reloj';
  addWidgetBtn.addEventListener('click', () => addTimeWidget());
  document.body.appendChild(addWidgetBtn);

  // ── Reset layout button ──
  const resetBtn = document.createElement('button');
  resetBtn.className = 'widget-add-btn';
  resetBtn.style.bottom = '80px';
  resetBtn.textContent = '↺';
  resetBtn.title = 'Restablecer posiciones';
  resetBtn.addEventListener('click', () => {
    widgetPositions = {};
    saveWidgetPositions();
    document.querySelectorAll('.widget').forEach((el) => {
      el.style.transition = 'transform 0.5s var(--ease)';
      el.style.setProperty('--wx', '0px');
      el.style.setProperty('--wy', '0px');
      widgetPositions[el.dataset.widgetId] = { x: 0, y: 0 };
      setTimeout(() => { el.style.transition = ''; }, 500);
    });
  });
  document.body.appendChild(resetBtn);

  // ── Misc settings ──
  initMisc();

  // Schedule & auto-pause wiring
  const schedToggle = $('schedule-toggle');
  const schedStart = $('schedule-start');
  const schedEnd = $('schedule-end');
  const autopauseToggle = $('autopause-toggle');
  const applySchedule = () => {
    bridge.action('setFarmSchedule', {
      enabled: schedToggle?.checked || false,
      startHour: Number(schedStart?.value) || 0,
      endHour: Number(schedEnd?.value) || 24,
    }).catch(() => {});
  };
  try {
    const s = view?.settings?.farmSchedule;
    if (s && schedToggle) { schedToggle.checked = !!s.enabled; if (schedStart) schedStart.value = s.startHour ?? 22; if (schedEnd) schedEnd.value = s.endHour ?? 8; }
    if (autopauseToggle) autopauseToggle.checked = !!view?.settings?.autoPauseOnActivity;
  } catch {}
  schedToggle?.addEventListener('change', applySchedule);
  schedStart?.addEventListener('change', applySchedule);
  schedEnd?.addEventListener('change', applySchedule);
  autopauseToggle?.addEventListener('change', () => {
    if (view?.settings) view.settings.autoPauseOnActivity = autopauseToggle.checked;
    bridge.action('setFarmSchedule', {}).catch(() => {});
  });

  // Add initial time widget
  addTimeWidget();

  $('add-game').addEventListener('click', () => openModal('modal-add'));
  $('empty-add').addEventListener('click', () => openModal('modal-add'));

  $('logout-btn').addEventListener('click', async () => {
    await guard(send('/api/logout', 'POST'));
    toast(tr('account.loggedOut'), 'info');
  });

  $('export-history').addEventListener('click', async () => {
    const result = await bridge.exportHistory();
    if (result?.ok) toast(tr('history.exported', { path: result.path }), 'ok', 5200);
    else if (!result?.canceled) toast(tr('history.exportFailed'), 'error');
  });
  $('export-history-json')?.addEventListener('click', async () => {
    const result = await bridge.exportHistoryJson();
    if (result?.ok) toast(tr('history.exported', { path: result.path }), 'ok', 5200);
    else if (!result?.canceled) toast(tr('history.exportFailed'), 'error');
  });

  // Sync buttons
  const syncPathInput = $('sync-path');
  try { const saved = localStorage.getItem('ciberespai.syncPath'); if (saved && syncPathInput) syncPathInput.value = saved; } catch {}
  $('sync-export')?.addEventListener('click', async () => {
    const path = syncPathInput?.value?.trim();
    if (!path) { toast('Introduce una ruta de archivo', 'error'); return; }
    try { localStorage.setItem('ciberespai.syncPath', path); } catch {}
    const status = $('sync-status');
    await bridge.action('persist');
    const result = await bridge.syncWrite?.(path, view);
    if (result?.ok) { if (status) status.textContent = 'Exportado correctamente'; toast('Estado exportado', 'ok'); }
    else { if (status) status.textContent = result?.error || 'Error'; toast('Error al exportar', 'error'); }
  });
  $('sync-import')?.addEventListener('click', async () => {
    const path = syncPathInput?.value?.trim();
    if (!path) { toast('Introduce una ruta de archivo', 'error'); return; }
    try { localStorage.setItem('ciberespai.syncPath', path); } catch {}
    const status = $('sync-status');
    const result = await bridge.syncRead?.(path);
    if (result?.ok && result.data) {
      if (status) status.textContent = 'Importado correctamente';
      const r = await bridge.action('importState', result.data);
      if (r?.ok && r.data) applyState(r.data);
      toast('Estado importado', 'ok');
    } else {
      if (status) status.textContent = result?.error || 'Error';
      toast('Error al importar', 'error');
    }
  });

  $('clear-history').addEventListener('click', async () => {
    const btn = $('clear-history');
    if (btn.disabled) return;
    if (!window.confirm(tr('history.clearConfirm'))) return;
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '…';
    try {
      const result = await bridge.action('clearHistory');
      if (result?.ok && result.data) toast(tr('history.cleared'), 'ok');
      else toast(tr('history.clearFailed'), 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });

  $('game-filter')?.addEventListener('input', (event) => {
    gameFilter = event.target.value || '';
    renderGames();
  });
  $('fav-only')?.addEventListener('change', () => renderGames());
  $('game-filter')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.target.value = ''; gameFilter = ''; renderGames(); }
  });
  $('log-filter')?.addEventListener('input', (event) => {
    logFilter = event.target.value || '';
    renderLogs();
  });
  $('log-filter')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.target.value = ''; logFilter = ''; renderLogs(); }
  });

  document.querySelectorAll('.log-level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      logLevelFilter = btn.dataset.level || 'all';
      document.querySelectorAll('.log-level-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderLogs();
    });
  });
  $('compact-toggle')?.addEventListener('click', () => {
    compactMode = !compactMode;
    try { localStorage.setItem('ciberespai.compact', compactMode ? '1' : '0'); } catch {}
    applyCompact();
  });

  $('ontop-toggle')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const isOn = btn.classList.toggle('is-active');
    await bridge.alwaysOnTop?.(isOn);
  });

  // Mini mode toggle
  const miniBtn = document.createElement('button');
  miniBtn.className = 'icon-btn';
  miniBtn.textContent = '⬜';
  miniBtn.title = 'Modo mini';
  miniBtn.addEventListener('click', () => {
    document.body.classList.toggle('is-mini');
    const isMini = document.body.classList.contains('is-mini');
    try { localStorage.setItem('ciberespai.mini', isMini ? '1' : '0'); } catch {}
    // Resize window via bridge if available
    if (bridge.resizeWindow) bridge.resizeWindow(isMini ? { width: 320, height: 400 } : null);
  });
  document.querySelector('.topbar-right')?.appendChild(miniBtn);
  try { if (localStorage.getItem('ciberespai.mini') === '1') document.body.classList.add('is-mini'); } catch {}

  $('pause-all').addEventListener('click', async () => {
    const res = await guard(send('/api/games/stop-all', 'POST'));
    if (res) toast(tr('toast.pausedAll'), 'warn');
  });

  $('grid').addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const card = btn.closest('.card');
    const appid = Number(card.dataset.appid);
    const game = view?.games.find((g) => g.appid === appid);
    if (!game) return;

    if (btn.dataset.action === 'toggle') {
      await guard(send(`/api/games/${appid}`, 'PATCH', { paused: game.status === 'active' }));
    } else if (btn.dataset.action === 'remove') {
      card.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.96)' },
        ],
        { duration: 200, easing: 'ease' },
      );
      await guard(send(`/api/games/${appid}`, 'DELETE'));
    } else if (btn.dataset.action === 'fav') {
      await guard(send(`/api/games/${appid}`, 'PATCH', { favorite: !game.favorite }));
    }
  });

  $('grid').addEventListener('change', async (event) => {
    const select = event.target.closest('.js-duration');
    if (!select) return;
    const appid = Number(select.closest('.card').dataset.appid);
    await guard(send(`/api/games/${appid}`, 'PATCH', { targetMinutes: Number(select.value) }));
  });

  $('search-input').addEventListener('input', (event) => {
    const query = event.target.value.trim();
    clearTimeout(searchTimer);
    if (query.length < 2) {
      renderResults([], tr('modal.hint'));
      return;
    }
    searchTimer = setTimeout(() => runSearch(query), 380);
  });

  $('duration-chips').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip[data-min]');
    if (!chip) return;
    selectedMinutes = Number(chip.dataset.min);
    $('custom-min').value = '';
    document.querySelectorAll('#duration-chips .chip').forEach((c) => c.classList.remove('is-active'));
    chip.classList.add('is-active');
  });

  $('custom-min').addEventListener('input', (event) => {
    const value = Number(event.target.value);
    if (value > 0) {
      selectedMinutes = Math.min(1440, Math.max(30, Math.round(value)));
      document.querySelectorAll('#duration-chips .chip').forEach((c) => c.classList.remove('is-active'));
    }
  });

  $('btn-appid-add').addEventListener('click', async () => {
    const value = Number($('appid-input').value.trim());
    if (!Number.isInteger(value) || value <= 0) {
      toast(tr('toast.appidInvalid'), 'error');
      return;
    }
    $('appid-input').value = '';
    await addGame(value);
  });

  $('appid-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('btn-appid-add').click();
    }
  });

  $('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = $('login-error');
    error.classList.add('is-hidden');
    const submit = $('login-submit');
    submit.disabled = true;
    submit.textContent = tr('account.submitting');
    try {
      await send('/api/login', 'POST', {
        accountName: $('login-user').value.trim(),
        password: $('login-pass').value,
        sharedSecret: $('login-secret').value,
        remember: $('login-remember').checked,
      });
      toast(tr('account.saved'), 'ok');
      $('login-pass').value = '';
    } catch (err) {
      error.textContent = err.message;
      error.classList.remove('is-hidden');
    } finally {
      submit.disabled = false;
      submit.textContent = tr('account.submit');
    }
  });

  $('guard-submit').addEventListener('click', async () => {
    const code = $('guard-code').value.trim();
    if (!code) {
      toast(tr('guard.enter'), 'error');
      return;
    }
    const button = $('guard-submit');
    button.disabled = true;
    button.textContent = tr('guard.verifying');
    const res = await guard(send('/api/guard', 'POST', { code }));
    button.disabled = false;
    button.textContent = tr('guard.verify');
    if (res) {
      $('guard-code').value = '';
      toast(tr('guard.sent'), 'ok');
    }
  });

  $('guard-resend').addEventListener('click', async () => {
    const res = await guard(send('/api/guard/resend', 'POST'));
    if (res) toast(tr('guard.resent'), 'ok');
  });

  $('guard-code').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      $('guard-submit').click();
    }
  });
}

/* ---------------- arranque ---------------- */

async function boot() {
  startFx();
  showTab('panel');

  const log = $('boot-log');
  const fill = $('boot-fill');
  const pct = $('boot-pct');
  const step = $('boot-step');
  let progress = 0;

  const pushLine = (text) => {
    const line = document.createElement('div');
    line.className = 'boot-line';
    line.innerHTML = '<b>[ OK ]</b> ';
    line.append(document.createTextNode(text));
    log.appendChild(line);
    while (log.children.length > 4) log.firstChild.remove();
  };

  const ticker = setInterval(() => {
    const keys = ['boot.1', 'boot.2', 'boot.3', 'boot.4'];
    const key = keys[Math.min(keys.length - 1, Math.floor(progress / 25))];
    pushLine(tr(key));
    step.textContent = tr(key);
    progress = Math.min(96, progress + 14 + Math.random() * 16);
    fill.style.width = `${progress}%`;
    pct.textContent = `${Math.round(progress)}%`;
  }, 240);

  const started = Date.now();
  const [snapshot, i18n] = await Promise.all([
    bridge.snapshot().catch(() => null),
    bridge.i18n().catch(() => null),
  ]);

  if (i18n?.tables) {
    tables = i18n.tables;
    languages = i18n.languages || languages;
    defaultLanguage = i18n.defaultLanguage || defaultLanguage;
  }
  let detected = defaultLanguage;
  if (!snapshot?.language) {
    const nav = (navigator.language || '').toLowerCase().slice(0, 2);
    if (tables[nav]) detected = nav;
  }
  lang = snapshot?.language && tables[snapshot.language] ? snapshot.language : detected;
  translateStatic();
  syncLanguageUi();

  await new Promise((resolve) => setTimeout(resolve, Math.max(0, 1500 - (Date.now() - started))));
  clearInterval(ticker);
  fill.style.width = '100%';
  pct.textContent = '100%';
  step.textContent = tr('boot.ready');
  await new Promise((resolve) => setTimeout(resolve, 340));

  $('splash').classList.add('is-out');
  $('app').classList.remove('is-hidden');
  setTimeout(() => $('splash').remove(), 750);

  try { compactMode = localStorage.getItem('ciberespai.compact') === '1'; } catch {}
  view = snapshot;
  if (view) applyState(view);
  applyCompact();
  moveGlider();
  connectEvents();

  // Load plugins
  try {
    const r = await bridge.pluginsList?.();
    if (r?.ok && r.files?.length) {
      for (const f of r.files) {
        const read = await bridge.pluginsRead?.(f);
        if (read?.ok && read.content) {
          // Load via Blob URL instead of file:// to avoid direct filesystem access.
          const blob = new Blob([read.content], { type: 'text/javascript' });
          const url = URL.createObjectURL(blob);
          const script = document.createElement('script');
          script.type = 'module';
          script.src = url;
          script.onload = () => URL.revokeObjectURL(url);
          document.head.appendChild(script);
        }
      }
    }
  } catch {}

  // Poll performance metrics every 5s
  setInterval(async () => {
    try {
      const r = await bridge.metrics?.();
      if (r?.ok && r.data) {
        const memMB = (r.data.heapUsed / 1024 / 1024).toFixed(0);
        const el = $('rail-mem');
        if (el) el.textContent = `${memMB} MB`;
      }
    } catch {}
  }, 5000);
}

function connectEvents() {
  bridge.onState((snapshot) => applyState(snapshot));
  bridge.onLog((entry) => {
    if (view && view.logs) view.logs.push(entry);
    const matches = logMatches(entry, logFilter);
    const log = $('log');
    if (matches) {
      const line = logLine(entry);
      line.classList.add('is-fresh');
      setTimeout(() => line.classList.remove('is-fresh'), 1900);
      log.appendChild(line);
      while (log.children.length > 200) log.firstChild.remove();
      log.scrollTop = log.scrollHeight;
    }
    const filteredTotal = (view?.logs || []).filter((e) => logMatches(e, logFilter)).length;
    if (view) $('log-count').textContent = tr('log.events', { n: filteredTotal });
    $('log-empty').classList.toggle('is-hidden', log.children.length > 0);
  });
}

wire();
boot();
