'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const {
  createMemberJoinThrottler,
  getTestMemberToastKey,
  createMemberBarController,
  mountOverlay,
  attachOverlayResizeHandle
} = require('../public/js/chat-member.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const ELECTRON_MAIN = path.join(ROOT, 'electron', 'main.js');
const TIKTOK_HTML = path.join(ROOT, 'public', 'tiktok.html');
const TIKTOK_CSS = path.join(ROOT, 'public', 'css', 'pages', 'tiktok.css');
const TIKTOK_JS = path.join(ROOT, 'public', 'js', 'pages', 'tiktok.js');
const OBS_CHAT_HTML = path.join(ROOT, 'public', 'obs-chat.html');
const OVERLAY_CHAT_HTML = path.join(ROOT, 'public', 'overlay-chat.html');
const SPRITE_SVG = path.join(ROOT, 'public', 'icons', 'sprite.svg');
const BASE_CSS = path.join(ROOT, 'public', 'css', 'base.css');
const ID_LANG = path.join(ROOT, 'lang', 'id.json');
const EN_LANG = path.join(ROOT, 'lang', 'en.json');
const TEST_TOKEN = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';

function getLocalLanIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const iface of nets[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        return iface.address;
      }
    }
  }
  return null;
}

const lanIP = getLocalLanIP();

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function waitForServer(host, port, proc, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (proc.exitCode !== null) return reject(new Error(`Server exited early with code ${proc.exitCode}`));
      const req = http.get({ host, port, path: '/api/stats', timeout: 500 }, res => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start in time'));
        setTimeout(check, 150);
      });
      req.on('timeout', () => req.destroy());
    };
    check();
  });
}

function rawReq(host, port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          text: buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8'))
        });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function createFakeClock() {
  let now = 1000;
  let nextId = 1;
  const timers = new Map();

  return {
    now: () => now,
    setTimer(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: now + Math.max(0, ms), fn });
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    pendingCount: () => timers.size,
    advance(ms) {
      const target = now + ms;
      while (true) {
        let earliestId = null;
        let earliest = null;
        for (const [id, entry] of timers.entries()) {
          if (entry.at <= target && (!earliest || entry.at < earliest.at || (entry.at === earliest.at && id < earliestId))) {
            earliestId = id;
            earliest = entry;
          }
        }
        if (earliestId === null) break;
        timers.delete(earliestId);
        now = earliest.at;
        earliest.fn();
      }
      now = target;
    }
  };
}

function loadServerMemberHelpers() {
  const src = fs.readFileSync(SERVER_PATH, 'utf8');
  const startIdx = src.indexOf('const MEMBER_ACTION_JOINED = 1;');
  const endIdx = src.indexOf('function ttGiftName(d)');
  assert.ok(startIdx >= 0 && endIdx > startIdx, 'Could not locate member helpers in server.js');

  const logs = [];
  const emitted = [];
  const clock = createFakeClock();
  const ctx = vm.createContext({
    Math, Number, String, Date, Object, Array,
    console: { log: (...args) => logs.push(args), error: () => {} },
    io: { emit: (ev, payload) => emitted.push({ ev, payload }) },
    setTimeout: clock.setTimer,
    clearTimeout: clock.clearTimer
  });

  const block = src.slice(startIdx, endIdx).replace(/Date\.now\(\)/g, 'clockNow()');
  ctx.clockNow = clock.now;
  vm.runInContext(
    `${block}
globalThis.__m = {
  MEMBER_ACTION_JOINED,
  MEMBER_SAMPLE_LOG_LIMIT,
  logMemberSample,
  buildTikTokMemberEvent,
  createMemberJoinThrottler,
  ttMemberThrottler,
  resetSampleCount() { ttMemberSampleCount = 0; }
};`,
    ctx
  );
  return { api: ctx.__m, logs, emitted, clock };
}

function createFakeEl() {
  const classes = new Set(['is-idle']);
  return {
    hidden: false,
    _text: '',
    _innerHTMLWrites: 0,
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return ''; },
    set innerHTML(_v) { this._innerHTMLWrites++; throw new Error('innerHTML must not be used'); },
    classList: {
      add: (...cs) => cs.forEach(c => classes.add(c)),
      remove: (...cs) => cs.forEach(c => classes.delete(c)),
      contains: c => classes.has(c)
    }
  };
}

describe('R4: server member parser, strict JOINED filter & non-PII logger', () => {
  it('accepts only action JOINED (1) with non-empty user and rejects non-join actions/admin', () => {
    const { api } = loadServerMemberHelpers();

    const okNick = api.buildTikTokMemberEvent({
      action: 1,
      isSetToAdmin: false,
      userId: '999',
      user: { id: '123', nickname: 'Budi Gaming', displayId: 'budigaming' }
    });
    assert.deepEqual(JSON.parse(JSON.stringify(okNick)), {
      userId: '123',
      uniqueId: 'budigaming',
      user: 'Budi Gaming',
      test: false
    });

    const okDisplayFallback = api.buildTikTokMemberEvent({
      action: 1,
      userId: '555',
      user: { nickname: '  ', displayId: 'sari_live' }
    });
    assert.deepEqual(JSON.parse(JSON.stringify(okDisplayFallback)), {
      userId: '555',
      uniqueId: 'sari_live',
      user: 'sari_live',
      test: false
    });

    assert.equal(api.buildTikTokMemberEvent({ action: 0, user: { nickname: 'ZeroAction' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ action: 3, user: { nickname: 'Subscribed' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ action: -1, user: { nickname: 'Unrecognized' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ user: { nickname: 'MissingAction' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ action: 1, isSetToAdmin: true, user: { nickname: 'NewAdmin' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ action: 1, user: { nickname: '  ', displayId: '' } }), null);
    assert.equal(api.buildTikTokMemberEvent({ action: 1 }), null);
    assert.equal(api.buildTikTokMemberEvent(null), null);
  });

  it('logs at most 5 member sample summaries without viewer PII', () => {
    const { api, logs } = loadServerMemberHelpers();
    api.resetSampleCount();

    for (let i = 1; i <= 8; i++) {
      api.logMemberSample({
        action: i === 2 ? 3 : 1,
        actionDescription: 'joined',
        enterType: 0,
        isSetToAdmin: false,
        displayStyle: 0,
        userId: `secret-id-${i}`,
        user: { id: `u-${i}`, nickname: `SecretViewer${i}`, displayId: `secret_handle_${i}` }
      });
    }

    assert.equal(logs.length, 5);
    const dumped = JSON.stringify(logs);
    assert.equal(dumped.includes('SecretViewer'), false);
    assert.equal(dumped.includes('secret_handle_'), false);
    assert.equal(dumped.includes('secret-id-'), false);
    assert.equal(logs[0][1].action, 1);
    assert.equal(logs[0][1].hasNickname, true);
    assert.equal(logs[1][1].action, 3);
  });

  it('throttles server member emits to max 1/s with latest replacing older and cancels cleanly', () => {
    const { api, clock } = loadServerMemberHelpers();
    const out = [];
    const th = api.createMemberJoinThrottler(ev => out.push(ev), 1000, clock.now, clock.setTimer, clock.clearTimer);

    th.push({ user: 'Satu' });
    clock.advance(100);
    th.push({ user: 'Dua' });
    clock.advance(150);
    th.push({ user: 'Tiga' });
    clock.advance(150);
    th.push({ user: 'Empat' });
    clock.advance(100);
    th.push({ user: 'Lima' });

    assert.deepEqual(out.map(x => x.user), ['Satu']);
    clock.advance(500);
    assert.deepEqual(out.map(x => x.user), ['Satu', 'Lima']);

    clock.advance(1000);
    th.push({ user: 'Enam' });
    clock.advance(200);
    th.push({ user: 'Tujuh' });
    th.cancel();
    clock.advance(5000);
    assert.deepEqual(out.map(x => x.user), ['Satu', 'Lima', 'Enam']);
  });
});

describe('R4: server endpoint, settings persistence & LAN access', () => {
  let ctx;

  before(async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r4-test-'));
    const userDataDir = path.join(rootDir, 'user-data');
    const assetsDir = path.join(userDataDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    // Simulate legacy tiktok_settings.json without chatOverlay.showMemberJoin
    fs.writeFileSync(
      path.join(userDataDir, 'tiktok_settings.json'),
      JSON.stringify({
        username: 'tester',
        chatOverlay: { enabled: true, maxMessages: 12, fontSize: 15, opacity: 0.8, theme: 'cozy' }
      })
    );
    fs.writeFileSync(
      path.join(userDataDir, 'stats.json'),
      JSON.stringify({ totalTriggers: 7 })
    );
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: TEST_TOKEN })
    );

    const port = await getFreePort();
    const proc = spawn(process.execPath, [SERVER_PATH], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        ELECTRON: '1',
        USER_DATA_DIR: userDataDir,
        ASSETS_DIR_OVERRIDE: assetsDir
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    await waitForServer('127.0.0.1', port, proc);
    ctx = { rootDir, userDataDir, port, proc };
  });

  after(async () => {
    if (ctx && ctx.proc && ctx.proc.exitCode === null) {
      await new Promise(resolve => {
        ctx.proc.once('exit', resolve);
        ctx.proc.kill('SIGTERM');
        setTimeout(resolve, 2000);
      });
    }
    if (ctx && ctx.rootDir) {
      fs.rmSync(ctx.rootDir, { recursive: true, force: true });
    }
  });

  it('defaults chatOverlay.showMemberJoin to false for legacy settings and persists updates', async () => {
    const initial = await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings');
    assert.equal(initial.status, 200);
    const cfg0 = initial.json();
    assert.equal(cfg0.chatOverlay.showMemberJoin, false);
    assert.equal(cfg0.chatOverlay.theme, 'cozy');
    assert.equal(cfg0.chatOverlay.maxMessages, 12);

    const save = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/settings', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatOverlay: { showMemberJoin: true } })
    });
    assert.equal(save.status, 200);
    assert.equal(save.json().ok, true);

    const afterSave = await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings');
    assert.equal(afterSave.json().chatOverlay.showMemberJoin, true);
    assert.equal(afterSave.json().chatOverlay.theme, 'cozy');
    assert.equal(afterSave.json().inGameOverlay.showMemberJoin, false);
  });

  it('migrates legacy chatOverlay.showMemberJoin as initial default for both and protects inGameOverlay bounds', async () => {
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r4-mig-'));
    const migAssets = path.join(migDir, 'assets');
    fs.mkdirSync(migAssets, { recursive: true });
    fs.writeFileSync(
      path.join(migDir, 'tiktok_settings.json'),
      JSON.stringify({
        username: 'legacy',
        chatOverlay: { enabled: true, showMemberJoin: true, theme: 'bersih' },
        inGameOverlay: { enabled: true, x: 0, y: 0, width: 320, height: 240, opacity: 0.7, fontSize: 14 }
      })
    );
    const migPort = await getFreePort();
    const migProc = spawn(process.execPath, [SERVER_PATH], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(migPort), ELECTRON: '1', USER_DATA_DIR: migDir, ASSETS_DIR_OVERRIDE: migAssets },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    try {
      await waitForServer('127.0.0.1', migPort, migProc);
      const initial = (await rawReq('127.0.0.1', migPort, 'GET', '/api/tiktok/settings')).json();
      assert.equal(initial.chatOverlay.showMemberJoin, true);
      assert.equal(initial.inGameOverlay.showMemberJoin, true);
      assert.equal(initial.inGameOverlay.x, 0);
      assert.equal(initial.inGameOverlay.y, 0);

      // Update OBS toggle off and in-game opacity without sending x/y/width/height
      const save = await rawReq('127.0.0.1', migPort, 'POST', '/api/tiktok/settings', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatOverlay: { showMemberJoin: false },
          inGameOverlay: { showMemberJoin: true, opacity: 0.55, fontSize: 15 }
        })
      });
      assert.equal(save.status, 200);
      const after = (await rawReq('127.0.0.1', migPort, 'GET', '/api/tiktok/settings')).json();
      assert.equal(after.chatOverlay.showMemberJoin, false);
      assert.equal(after.inGameOverlay.showMemberJoin, true);
      assert.equal(after.inGameOverlay.x, 0);
      assert.equal(after.inGameOverlay.y, 0);
      assert.equal(after.inGameOverlay.width, 320);
      assert.equal(after.inGameOverlay.height, 240);
      assert.equal(after.inGameOverlay.opacity, 0.55);
    } finally {
      if (migProc.exitCode === null) {
        await new Promise(resolve => {
          migProc.once('exit', resolve);
          migProc.kill('SIGTERM');
          setTimeout(resolve, 2000);
        });
      }
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });

  it('keeps POST /api/tiktok/test-member loopback-only, sets test:true, and leaves live stats untouched', async () => {
    const beforeStatus = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/status')).json();
    const beforeStats = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/stats')).json();

    const ok = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/test-member', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: 'ViewerUji' })
    });
    assert.equal(ok.status, 200);
    const body = ok.json();
    assert.equal(body.ok, true);
    assert.equal(body.payload.user, 'ViewerUji');
    assert.equal(body.payload.test, true);

    const afterStatus = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/status')).json();
    const afterStats = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/stats')).json();
    assert.equal(afterStatus.viewers, beforeStatus.viewers);
    assert.deepEqual(afterStatus.likes, beforeStatus.likes);
    assert.deepEqual(afterStats, beforeStats);

    if (lanIP) {
      const denied = await rawReq(lanIP, ctx.port, 'POST', '/api/tiktok/test-member', {
        headers: {
          Host: `${lanIP}:${ctx.port}`,
          Cookie: `ksk_lan=${TEST_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ user: 'Attacker' })
      });
      assert.equal(denied.status, 403);
    }
  });

  it('serves /js/chat-member.js on LAN only with valid cookie', async () => {
    if (!lanIP) return;
    const noCookie = await rawReq(lanIP, ctx.port, 'GET', '/js/chat-member.js', {
      headers: { Host: `${lanIP}:${ctx.port}` }
    });
    assert.equal(noCookie.status, 403);

    const withCookie = await rawReq(lanIP, ctx.port, 'GET', '/js/chat-member.js', {
      headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
    });
    assert.equal(withCookie.status, 200);
    assert.match(withCookie.text, /KSKChatMember/);
  });
});

describe('R4: client member bar controller, overlay gating & toast helper', () => {
  it('throttles updates to 1/s, cancels pending joins on disconnect/streamEnd/account change, and renders via textContent', () => {
    const clock = createFakeClock();
    const barEl = createFakeEl();
    const textEl = createFakeEl();

    const ctrl = createMemberBarController({
      barEl,
      textEl,
      formatJoined: user => `${user} bergabung`,
      formatIdle: () => 'Menunggu penonton bergabung',
      autoHideMs: 0,
      intervalMs: 1000,
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });

    ctrl.reset();
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');
    assert.equal(barEl.classList.contains('is-idle'), true);

    ctrl.handleStatus({ connected: true, username: 'akunA', roomId: '1' });
    ctrl.handleMember({ user: '<img src=x onerror=alert(1)>' });
    assert.equal(textEl.textContent, '<img src=x onerror=alert(1)> bergabung');
    assert.equal(textEl._innerHTMLWrites, 0);
    assert.equal(barEl.classList.contains('is-idle'), false);

    clock.advance(200);
    ctrl.handleMember({ user: 'Lama' });
    clock.advance(200);
    ctrl.handleMember({ user: 'Terbaru' });
    assert.equal(textEl.textContent, '<img src=x onerror=alert(1)> bergabung');
    clock.advance(600);
    assert.equal(textEl.textContent, 'Terbaru bergabung');

    // Pending join must never appear after disconnect
    clock.advance(100);
    ctrl.handleMember({ user: 'HarusDibatalkan' });
    ctrl.handleStatus({ connected: false, reason: 'disconnected' });
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');
    assert.equal(barEl.classList.contains('is-idle'), true);
    clock.advance(5000);
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');

    // Pending join must never appear after stream ended or switching account
    ctrl.handleStatus({ connected: true, username: 'akunA', roomId: '1' });
    ctrl.handleMember({ user: 'AkanPindah' });
    clock.advance(100);
    ctrl.handleMember({ user: 'Tertunda' });
    ctrl.handleStatus({ connected: false, reason: 'stream_ended' });
    clock.advance(3000);
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');

    ctrl.handleStatus({ connected: true, username: 'akunA', roomId: '1' });
    ctrl.handleMember({ user: 'ViewerA' });
    clock.advance(100);
    ctrl.handleMember({ user: 'TertundaA' });
    ctrl.handleStatus({ connected: true, username: 'akunB', roomId: '2' });
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');
    clock.advance(3000);
    assert.equal(textEl.textContent, 'Menunggu penonton bergabung');
  });

  it('keeps overlay #member-bar hidden when showMemberJoin is false, shows & auto-hides when true', () => {
    const clock = createFakeClock();
    const handlers = {};
    const fakeSocket = { on: (ev, fn) => { handlers[ev] = fn; } };
    const barEl = createFakeEl();
    const textEl = createFakeEl();
    let cfg = { chatOverlay: { enabled: true, showMemberJoin: false } };

    const ctrl = mountOverlay({
      socket: fakeSocket,
      barEl,
      textEl,
      getConfig: () => cfg,
      requireChatEnabled: true,
      autoHideMs: 6000,
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });

    assert.equal(barEl.hidden, true);
    handlers['tiktok-member']({ user: 'SeharusnyaTersebunyi', test: true });
    assert.equal(barEl.hidden, true);
    assert.equal(textEl.textContent, '');

    cfg = { chatOverlay: { enabled: true, showMemberJoin: true } };
    ctrl.syncEnabled();
    handlers['tiktok-member']({ user: 'Budi', test: true });
    assert.equal(barEl.hidden, false);
    assert.equal(textEl.textContent, 'Budi bergabung');

    clock.advance(6000);
    assert.equal(barEl.hidden, true);
    assert.equal(textEl.textContent, '');

    // Disabling chatOverlay hides bar immediately and cancels pending timers
    handlers['tiktok-member']({ user: 'Raka', test: false });
    assert.equal(barEl.hidden, false);
    cfg = { chatOverlay: { enabled: false, showMemberJoin: true } };
    ctrl.syncEnabled();
    assert.equal(barEl.hidden, true);
    assert.equal(clock.pendingCount(), 0);
  });

  it('returns the right toast key for test-member depending on toggle and save state', () => {
    assert.equal(
      getTestMemberToastKey({ chatOverlay: { enabled: true, showMemberJoin: false } }, { chatEnabled: true, showMemberJoin: false }),
      'tt_test_member_panel_only'
    );
    assert.equal(
      getTestMemberToastKey({ chatOverlay: { enabled: true, showMemberJoin: false } }, { chatEnabled: true, showMemberJoin: true }),
      'tt_test_member_panel_unsaved'
    );
    assert.equal(
      getTestMemberToastKey({ chatOverlay: { enabled: false, showMemberJoin: true } }, { chatEnabled: true, showMemberJoin: true }),
      'tt_test_member_panel_unsaved'
    );
    assert.equal(
      getTestMemberToastKey({ chatOverlay: { enabled: false, showMemberJoin: true } }, { chatEnabled: false, showMemberJoin: true }),
      'tt_test_member_panel_only'
    );
    assert.equal(
      getTestMemberToastKey({ chatOverlay: { enabled: true, showMemberJoin: true } }, { chatEnabled: true, showMemberJoin: true }),
      'tt_test_member_sent'
    );
    assert.equal(
      getTestMemberToastKey(
        { chatOverlay: { enabled: true, showMemberJoin: false }, inGameOverlay: { showMemberJoin: true } },
        { chatEnabled: true, showMemberJoin: true, inGameShowMemberJoin: true }
      ),
      'tt_test_member_partial_unsaved'
    );
    assert.equal(
      getTestMemberToastKey(
        { chatOverlay: { enabled: true, showMemberJoin: false }, inGameOverlay: { showMemberJoin: false } },
        { chatEnabled: true, showMemberJoin: false, inGameShowMemberJoin: true }
      ),
      'tt_test_member_panel_unsaved'
    );
    assert.equal(
      getTestMemberToastKey(
        { chatOverlay: { enabled: true, showMemberJoin: false }, inGameOverlay: { showMemberJoin: true } },
        { chatEnabled: true, showMemberJoin: false, inGameShowMemberJoin: true }
      ),
      'tt_test_member_sent'
    );
  });

  it('supports independent inGameOverlay configSection with legacy fallback and resize handle clamping', () => {
    const clock = createFakeClock();
    const handlers = {};
    const fakeSocket = { on: (ev, fn) => { handlers[ev] = fn; } };
    const barEl = createFakeEl();
    const textEl = createFakeEl();
    let cfg = { chatOverlay: { enabled: true, showMemberJoin: true }, inGameOverlay: { showMemberJoin: false } };

    const ctrl = mountOverlay({
      socket: fakeSocket,
      barEl,
      textEl,
      getConfig: () => cfg,
      configSection: 'inGameOverlay',
      requireChatEnabled: false,
      autoHideMs: 6000,
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });

    handlers['tiktok-member']({ user: 'ObsOnly' });
    assert.equal(barEl.hidden, true);

    // Fallback when inGameOverlay.showMemberJoin is undefined
    cfg = { chatOverlay: { enabled: false, showMemberJoin: true }, inGameOverlay: {} };
    ctrl.syncEnabled();
    handlers['tiktok-member']({ user: 'FallbackUser' });
    assert.equal(barEl.hidden, false);
    assert.equal(textEl.textContent, 'FallbackUser bergabung');
    clock.advance(6000);
    assert.equal(barEl.hidden, true);

    // Explicit inGameOverlay.showMemberJoin = true works even when OBS chat is off
    cfg = { chatOverlay: { enabled: false, showMemberJoin: false }, inGameOverlay: { showMemberJoin: true } };
    ctrl.syncEnabled();
    handlers['tiktok-member']({ user: 'InGameUser' });
    assert.equal(barEl.hidden, false);
    assert.equal(textEl.textContent, 'InGameUser bergabung');

    // attachOverlayResizeHandle clamps min size and emits final:true on pointerup
    const hListeners = {};
    const handleEl = {
      addEventListener: (ev, fn) => { hListeners[ev] = fn; },
      removeEventListener: () => {},
      setPointerCapture: () => {},
      releasePointerCapture: () => {}
    };
    const calls = [];
    attachOverlayResizeHandle({
      handleEl,
      getSize: () => ({ width: 300, height: 260 }),
      minWidth: 200,
      minHeight: 140,
      onResize: b => calls.push(b)
    });
    hListeners.pointerdown({ button: 0, pointerId: 1, screenX: 100, screenY: 100, preventDefault() {}, stopPropagation() {} });
    hListeners.pointermove({ pointerId: 1, screenX: -100, screenY: -200 });
    hListeners.pointermove({ pointerId: 1, screenX: 180, screenY: 150 });
    hListeners.pointerup({ pointerId: 1 });
    assert.deepEqual(calls, [
      { width: 200, height: 140, final: false },
      { width: 380, height: 310, final: false },
      { width: 380, height: 310, final: true }
    ]);
  });

  it('normalizes overlay bounds preserving 0/negative coordinates and enforcing minimum size in electron/main.js', () => {
    const mainSrc = fs.readFileSync(ELECTRON_MAIN, 'utf8');
    const match = mainSrc.match(/function normalizeOverlayBounds\([\s\S]*?\n\}/);
    assert.ok(match, 'Missing normalizeOverlayBounds in electron/main.js');
    const fn = vm.runInNewContext(`(${match[0]})`);
    assert.deepEqual(
      JSON.parse(JSON.stringify(fn({ x: 0, y: 0, width: 320, height: 240 }))),
      { x: 0, y: 0, width: 320, height: 240 }
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(fn({ x: -120, y: 50, width: 80, height: 60 }))),
      { x: -120, y: 50, width: 380, height: 450 }
    );
    assert.deepEqual(
      JSON.parse(JSON.stringify(fn(null))),
      { x: 30, y: 30, width: 380, height: 450 }
    );
    assert.ok(mainSrc.includes("overlayWin.on('close', () => saveOverlayBounds())"));
    assert.ok(mainSrc.includes("app.on('before-quit', () => { saveOverlayBounds();"));
    assert.ok(mainSrc.includes('overlayWin.setSize(width, height);'));
  });

  it('does not push tiktok-member into #log-list in tiktok.js', () => {
    const js = fs.readFileSync(TIKTOK_JS, 'utf8');
    const match = js.match(/socket\.on\('tiktok-member',[^\n]+/);
    assert.ok(match, 'Missing tiktok-member socket handler in tiktok.js');
    assert.equal(match[0].includes('addLog'), false);
    assert.ok(match[0].includes('memberBarCtrl.handleMember'));
  });
});

describe('R4: icon, layout, CSP, i18n & CSS hygiene', () => {
  it('ensures users sprite icon exists and uses currentColor stroke for dark/light themes', () => {
    const sprite = fs.readFileSync(SPRITE_SVG, 'utf8');
    const baseCss = fs.readFileSync(BASE_CSS, 'utf8');
    assert.ok(sprite.includes('<symbol id="users"'), 'sprite.svg must define #users symbol');
    assert.match(baseCss, /\.icon\s*\{[^}]*stroke:\s*currentColor/s);
  });

  it('places #member-join-bar inside #rp-activity outside #log-list without inline scripts or onclick', () => {
    const html = fs.readFileSync(TIKTOK_HTML, 'utf8');
    const rpStart = html.indexOf('id="rp-activity"');
    const rpEnd = html.indexOf('id="rp-likes"');
    const logListIdx = html.indexOf('id="log-list"');
    const memberIdx = html.indexOf('id="member-join-bar"');
    assert.ok(rpStart > 0 && rpEnd > rpStart);
    assert.ok(memberIdx > logListIdx && memberIdx < rpEnd, '#member-join-bar must be inside #rp-activity below #log-list');
    assert.match(html, /id="tgl-chat-member"(?![^>]*checked)/, '#tgl-chat-member must default to unchecked');
    assert.equal(/\sonclick\s*=/i.test(html), false);
    assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false);
    assert.ok(html.includes('src="/js/chat-member.js"'));
  });

  it('uses zero raw hex in new tiktok.css R4 rules and safe flex layout in chat overlays', () => {
    const css = fs.readFileSync(TIKTOK_CSS, 'utf8');
    const memberBlockMatch = css.match(/\.member-join-bar\s*\{[\s\S]*$/);
    assert.ok(memberBlockMatch, 'Missing .member-join-bar styles');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(memberBlockMatch[0]), false, 'Raw hex forbidden in tiktok.css');

    const optBlockMatch = css.match(/\.tt-overlay-member-opt\s*\{[^}]+\}/);
    assert.ok(optBlockMatch, 'Missing .tt-overlay-member-opt styles');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(optBlockMatch[0]), false, 'Raw hex forbidden in tiktok.css');

    for (const file of [OBS_CHAT_HTML, OVERLAY_CHAT_HTML]) {
      const h = fs.readFileSync(file, 'utf8');
      assert.ok(h.includes('src="/js/chat-member.js"'));
      assert.match(h, /#chat\{[^}]*flex:1 1 0;min-height:0/);
      assert.match(h, /\.member-bar\{[^}]*flex:0 0 auto;[^}]*overflow:hidden/);
      assert.match(h, /\.member-bar-text\{[^}]*text-overflow:ellipsis;white-space:nowrap/);
      assert.equal(/backdrop-filter/i.test(h), false);
      assert.equal((h.match(/<script(?![^>]*\bsrc=)/gi) || []).length, 1, 'Must not add a new inline <script> block');
    }
    const overlayHtml = fs.readFileSync(OVERLAY_CHAT_HTML, 'utf8');
    assert.match(overlayHtml, /#header\{[^}]*flex:0 0 auto/);
    assert.equal(/#header\{[^}]*position:fixed/.test(overlayHtml), false);
    const hIdx = overlayHtml.indexOf('id="header"');
    const mIdx = overlayHtml.indexOf('id="member-bar"');
    const cIdx = overlayHtml.indexOf('id="chat"');
    assert.ok(hIdx > 0 && mIdx > hIdx && cIdx > mIdx, '#member-bar must be below #header and above #chat in overlay-chat.html');
    assert.match(overlayHtml, /user-select:none/);
    assert.match(overlayHtml, /body\.edit-mode,[\s\S]*?-webkit-app-region:drag/);
    assert.equal(/html,body\{[^}]*-webkit-app-region:drag/.test(overlayHtml), false, 'Drag region must only be active in edit mode');
    assert.match(overlayHtml, /#resize-handle\{[^}]*width:28px;height:28px;[^}]*-webkit-app-region:no-drag/);
    assert.ok(overlayHtml.includes('attachOverlayResizeHandle'));
    assert.ok(overlayHtml.includes("configSection:'inGameOverlay'"));
    assert.equal(overlayHtml.includes('window.kskElectron.setOverlayBounds({x:'), false, 'tiktok-settings-updated must not reset overlay bounds');

    // Verify tiktok.html percentage labels, likes hint, and separate in-game toggle
    const tiktokHtml = fs.readFileSync(TIKTOK_HTML, 'utf8');
    assert.ok(tiktokHtml.includes('id="ch-op-val">85%</span>'));
    assert.ok(tiktokHtml.includes('id="ig-op-val">70%</span>'));
    assert.ok(tiktokHtml.includes('id="likes-ov-min-hint"'));
    assert.ok(tiktokHtml.includes('id="tgl-ig-member"'));
    const tiktokJs = fs.readFileSync(TIKTOK_JS, 'utf8');
    assert.ok(tiktokJs.includes('function formatOpacityPct('));
    assert.equal(tiktokJs.includes('...S.inGameOverlay'), false, 'collectAll must not overwrite saved overlay bounds');

    // Ensure i18n keys exist in both id and en
    const idDict = JSON.parse(fs.readFileSync(ID_LANG, 'utf8'));
    const enDict = JSON.parse(fs.readFileSync(EN_LANG, 'utf8'));
    for (const k of [
      'tt_member_waiting',
      'tt_member_joined',
      'tt_overlay_show_member',
      'tt_overlay_member_hint',
      'tt_overlay_test_member',
      'tt_test_member_sent',
      'tt_test_member_panel_only',
      'tt_test_member_panel_unsaved',
      'tt_test_member_partial_unsaved',
      'tt_ingame_show_member',
      'tt_ingame_member_hint',
      'tt_likes_ov_min_hint'
    ]) {
      assert.ok(idDict[k], `Missing id.json key: ${k}`);
      assert.ok(enDict[k], `Missing en.json key: ${k}`);
    }
  });
});
