// Browser-verification library: static server for the web export, synthetic
// Supabase Auth, routing of API calls to the synthetic harness backend, and
// page helpers. Every non-loopback, non-synthetic host is blocked and recorded.
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

export const API = 'https://api.hf1.synthetic';
export const AUTH = 'https://synthetic-project.hf1.synthetic';
export const PASSWORD = 'synthetic-password';

export function loadTools(config) {
  const require = createRequire(path.join(config.tools, 'package.json'));
  return { chromium: require('playwright-core').chromium };
}

// ---------------------------------------------------------------- static server for the web export
function resolveFile(root, urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]).replace(/\/+$/, '') || '/';
  const tries = clean === '/' ? ['index.html'] : [clean.slice(1), clean.slice(1) + '.html', clean.slice(1) + '/index.html'];
  for (const t of tries) {
    const f = path.join(root, t);
    if (f.startsWith(root) && fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  // Dynamic segments: walk the tree, accepting [param] directories and files.
  const segs = clean.slice(1).split('/');
  let dir = root;
  for (let i = 0; i < segs.length; i++) {
    const last = i === segs.length - 1;
    const entries = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    if (last) {
      const exact = entries.find((e) => e === segs[i] + '.html') ?? entries.find((e) => /^\[.+\]\.html$/.test(e));
      if (exact) return path.join(dir, exact);
      if (entries.includes(segs[i]) && fs.existsSync(path.join(dir, segs[i], 'index.html'))) return path.join(dir, segs[i], 'index.html');
      return null;
    }
    const next = entries.includes(segs[i]) ? segs[i] : entries.find((e) => /^\[.+\]$/.test(e));
    if (!next) return null;
    dir = path.join(dir, next);
  }
  return null;
}
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

export function startServer(exportDir, world) {
  const root = path.resolve(exportDir);
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error(`No web export at ${root} (index.html missing).`);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url.split('?')[0] === STREAM_PATH) return serveInboxStream(req, res, world);
      const f = resolveFile(root, req.url) ?? path.join(root, '+not-found.html');
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

const STREAM_PATH = '/api/v1/hospitals/communication/notifications/realtime';

function serveInboxStream(req, res, world) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const actor = world.tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
  const hospital = req.headers['x-hospital-id'];
  if (!actor || url.search || req.method !== 'GET' || req.headers.accept !== 'text/event-stream') {
    res.writeHead(actor ? 400 : 401).end();
    return;
  }
  let cursor = req.headers['last-event-id'];
  const fresh = () => world.harness.handle(actor, 'GET', STREAM_PATH, url.searchParams, {
    Authorization: req.headers.authorization,
    'X-Hospital-Id': hospital,
    'X-Request-Id': req.headers['x-request-id'],
    ...(cursor ? { 'last-event-id': cursor } : {}),
  }, undefined);
  const initial = fresh();
  if (!initial.stream) {
    res.writeHead(initial.status, { 'content-type': 'application/json' }).end(JSON.stringify(initial.body));
    return;
  }
  const entry = {
    actor: actor.name, hospital, cursor, authenticated: true, accept: req.headers.accept,
    query: url.search, requestId: req.headers['x-request-id'], closed: false, lastEventId: undefined,
    end: () => res.end(),
    publish: () => write(fresh().stream),
  };
  world.httpStreams.push(entry);
  res.once('close', () => { entry.closed = true; });
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform' });
  res.flushHeaders();

  function write(frame) {
    if (!frame || res.destroyed || res.writableEnded) return;
    const id = /^id: (.+)$/m.exec(frame)?.[1];
    if (id) {
      cursor = id;
      entry.lastEventId = id;
    }
    const bytes = Buffer.from(frame.replace(': heartbeat', ': p\u00ebrsh\u00ebndetje'));
    const firstMultibyte = bytes.findIndex((byte) => byte > 127);
    const split = firstMultibyte + 1;
    res.write(bytes.subarray(0, split));
    setTimeout(() => {
      if (!res.destroyed && !res.writableEnded) res.write(bytes.subarray(split));
    }, 20);
  }
  write(initial.stream);
}

// ---------------------------------------------------------------- synthetic world
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** One shared synthetic world: harness backend, issued tokens, request log, host violations. */
export function createWorld(harnessModule, slotStarts) {
  const harness = harnessModule.createHarness(slotStarts);
  const actors = harnessModule.ACTORS;
  const tokens = new Map();
  const log = [];
  const violations = [];
  function tokenFor(actor) {
    const now = Math.floor(Date.now() / 1000);
    const tok = `${b64u({ alg: 'none', typ: 'JWT' })}.${b64u({ sub: actor.userId, aud: 'authenticated', role: 'authenticated', exp: now + 3600, iat: now, email: actor.email, session_id: actor.userId })}.synthetic`;
    tokens.set(tok, actor);
    return tok;
  }
  return { harness, actors, tokens, log, violations, tokenFor, httpStreams: [] };
}

function cors(req) {
  const h = req.headers();
  return {
    'access-control-allow-origin': h.origin ?? '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': h['access-control-request-headers'] ?? '*',
    'access-control-expose-headers': 'X-Request-Id, Retry-After',
    vary: 'Origin',
  };
}
const CANON = { 'x-hospital-id': 'X-Hospital-Id', 'idempotency-key': 'Idempotency-Key', 'x-request-id': 'X-Request-Id', authorization: 'Authorization' };
const json = (req, status, body) => ({ status, headers: { ...cors(req), 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function handleAuth(route, req, url, world, label) {
  const body = req.postData() ? JSON.parse(req.postData()) : {};
  world.log.push({ label, host: 'auth', method: req.method(), path: url.pathname + url.search });
  if (url.pathname === '/auth/v1/token') {
    const actor = Object.values(world.actors).find((a) => a.email === body.email);
    if (!actor || body.password !== PASSWORD) return route.fulfill(json(req, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }));
    const access = world.tokenFor(actor);
    const now = Math.floor(Date.now() / 1000);
    const user = { id: actor.userId, aud: 'authenticated', role: 'authenticated', email: actor.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' };
    return route.fulfill(json(req, 200, { access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'synthetic-refresh-' + actor.name, user }));
  }
  if (url.pathname === '/auth/v1/user') {
    const actor = world.tokens.get((req.headers().authorization ?? '').replace(/^Bearer /, ''));
    if (!actor) return route.fulfill({ status: 401, headers: cors(req), body: '{}' });
    return route.fulfill(json(req, 200, { id: actor.userId, aud: 'authenticated', role: 'authenticated', email: actor.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }));
  }
  if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors(req) });
  return route.fulfill({ status: 404, headers: cors(req), body: '{}' });
}

async function handleApi(route, req, url, world, label) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers())) headers[CANON[k] ?? k] = v;
  const actor = world.tokens.get((headers.Authorization ?? '').replace(/^Bearer /, ''));
  const entry = { label, host: 'api', method: req.method(), path: url.pathname, query: url.search, auth: /^Bearer .+/.test(headers.Authorization ?? ''), hospital: headers['X-Hospital-Id'] ?? null, requestId: headers['X-Request-Id'] ?? null, idem: headers['Idempotency-Key'] ?? null, actor: actor?.name ?? null, body: req.postData() ? JSON.parse(req.postData()) : undefined };
  if (url.pathname.startsWith('/api/v1/hospitals/communication/')) entry.resumePresent = Boolean(headers['last-event-id']);
  world.log.push(entry);
  if (!actor) {
    entry.status = 401;
    return route.fulfill(json(req, 401, { error: { code: 'AUTHENTICATION_REQUIRED', message: 'x' } }));
  }
  const pause = world.harness.pausedSvcRead(actor, req.method(), url.pathname);
  if (pause) await pause;
  const r = world.harness.handle(actor, req.method(), url.pathname, url.searchParams, headers, entry.body);
  entry.status = r.status;
  entry.op = r.op;
  const rid = headers['X-Request-Id'] ?? '5e000000-0000-4000-8000-00000000beef';
  return route.fulfill({
    status: r.status,
    headers: { ...cors(req), 'content-type': r.stream === undefined ? 'application/json' : 'text/event-stream; charset=utf-8',
      'X-Request-Id': rid, ...(r.retryAfter ? { 'Retry-After': r.retryAfter } : {}) },
    body: r.stream ?? (r.body === undefined ? '' : JSON.stringify(r.body)),
  });
}

export async function attach(context, world, label) {
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === '127.0.0.1' || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(req) });
    if (url.origin === AUTH) return handleAuth(route, req, url, world, label);
    if (url.origin === API) return handleApi(route, req, url, world, label);
    world.violations.push({ label, url: req.url() });
    return route.abort('blockedbyclient');
  });
}

export async function newContext(browser, world, { width = 390, locale = 'sq', scheme = 'light', timezoneId = 'Europe/Tirane', label, streamOverHttp = false }) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, timezoneId, colorScheme: scheme, locale: locale === 'sq' ? 'sq-AL' : 'en-US' });
  await context.addInitScript((l) => {
    try {
      if (!window.localStorage.getItem('hf1.pref.locale')) window.localStorage.setItem('hf1.pref.locale', l);
    } catch {
      /* storage unavailable: the app falls back to its default locale */
    }
  }, locale);
  if (streamOverHttp) {
    await context.addInitScript(({ path, api }) => {
      const fetchOriginal = globalThis.fetch.bind(globalThis);
      globalThis.fetch = (input, init) => {
        if (typeof input === 'string' && new URL(input, location.href).origin === api &&
            new URL(input).pathname === path) {
          return fetchOriginal(location.origin + path + new URL(input).search, init);
        }
        return fetchOriginal(input, init);
      };
    }, { path: STREAM_PATH, api: API });
  }
  await attach(context, world, label);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { context, page, errors };
}

export const tid = (page, id) => page.locator(`[data-testid="${id}"]`).first();

export async function testIds(page) {
  return page.$$eval('[data-testid]', (els) => els.filter((e) => e.offsetParent !== null || e.getClientRects().length).map((e) => e.getAttribute('data-testid')));
}

export async function signIn(page, origin, actor) {
  await page.goto(origin + '/');
  await tid(page, 'sign-in-email').waitFor({ timeout: 30000 });
  await page.locator('[data-testid="sign-in-email"]').fill(actor.email);
  await page.locator('[data-testid="sign-in-password"]').fill(PASSWORD);
  await tid(page, 'sign-in-submit').click();
}

/** In-app navigation without a reload (expo-router on web follows history + popstate). */
export async function navigateInApp(page, url) {
  await page.evaluate((u) => {
    window.history.pushState({}, '', u);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, url);
}

/** Horizontal overflow, touch targets under 44×44 px, document language and background colour. */
export async function layoutChecks(page) {
  return page.evaluate(() => {
    const se = document.scrollingElement;
    const overflow = Math.max(se.scrollWidth - se.clientWidth, document.body.scrollWidth - document.body.clientWidth);
    const small = [];
    for (const el of document.querySelectorAll('[role="button"],button')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const st = getComputedStyle(el);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      if (r.width < 44 || r.height < 44) small.push({ id: el.getAttribute('data-testid'), label: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) });
    }
    const vw = window.innerWidth;
    let offscreen = 0;
    for (const el of document.querySelectorAll('[data-testid]')) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1) offscreen++;
    }
    let el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 20);
    let bg = 'rgba(0, 0, 0, 0)';
    while (el) {
      const c = getComputedStyle(el).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') {
        bg = c;
        break;
      }
      el = el.parentElement;
    }
    return { overflow, small, offscreen, lang: document.documentElement.lang, bg };
  });
}
