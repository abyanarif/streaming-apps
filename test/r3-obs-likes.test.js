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

const { createLikesOverlayController } = require('../public/js/pages/obs-likes.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const OBS_LIKES_HTML = path.join(ROOT, 'public', 'obs-likes.html');
const OBS_LIKES_CSS = path.join(ROOT, 'public', 'css', 'pages', 'obs-likes.css');
const OBS_LIKES_JS = path.join(ROOT, 'public', 'js', 'pages', 'obs-likes.js');
const KSK_UI_PATH = path.join(ROOT, 'ksk-ui.js');
const TEST_TOKEN = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';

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
  let now = 0;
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

describe('R3: OBS Likes Overlay — server routes, payload & test isolation', () => {
  let ctx;

  before(async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r3-test-'));
    const userDataDir = path.join(rootDir, 'user-data');
    const assetsDir = path.join(userDataDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: TEST_TOKEN }, null, 2)
    );
    const port = await getFreePort();
    const proc = spawn(process.execPath, [SERVER_PATH], {
      env: {
        ...process.env,
        ELECTRON: '1',
        PORT: String(port),
        USER_DATA_DIR: userDataDir,
        ASSETS_DIR_OVERRIDE: assetsDir,
        KSK_SKIP_WIN_DIAG: '1'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await waitForServer(lanIP || '127.0.0.1', port, proc);
    ctx = {
      port,
      stop: async () => {
        if (proc.exitCode === null) {
          proc.kill();
          await new Promise(r => proc.once('exit', r));
        }
        fs.rmSync(rootDir, { recursive: true, force: true });
      }
    };
  });

  after(async () => {
    if (ctx) await ctx.stop();
  });

  it('serves /obs-likes & /obs-likes.html on loopback and follows R2 token gate on LAN', async () => {
    for (const p of ['/obs-likes', '/obs-likes.html']) {
      const r = await rawReq('127.0.0.1', ctx.port, 'GET', p);
      assert.equal(r.status, 200, `Expected 200 for loopback ${p}`);
      assert.match(r.text, /id="likes-stage"/);
    }

    if (lanIP) {
      const noCookie = await rawReq(lanIP, ctx.port, 'GET', '/obs-likes', { headers: { Host: `${lanIP}:${ctx.port}` } });
      assert.equal(noCookie.status, 403);

      const authRes = await rawReq(lanIP, ctx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}&redirect=/obs-likes`, {
        headers: { Host: `${lanIP}:${ctx.port}` }
      });
      assert.equal(authRes.status, 200);
      assert.match(authRes.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/obs-likes">/i);
      assert.ok(String(authRes.headers['set-cookie'] || '').includes('SameSite=Strict'));

      const withCookie = await rawReq(lanIP, ctx.port, 'GET', '/obs-likes', {
        headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
      });
      assert.equal(withCookie.status, 200);
    }
  });

  it('keeps POST /api/tiktok/test-like loopback-only, sets test:true, and does not affect live stats/Top 10', async () => {
    if (lanIP) {
      const lanAttempt = await rawReq(lanIP, ctx.port, 'POST', '/api/tiktok/test-like', {
        headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: 'Intruder', likeCount: 99 })
      });
      assert.equal(lanAttempt.status, 403);
    }

    const r = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/test-like', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: 'TesterSatu', likeCount: 12 })
    });
    assert.equal(r.status, 200);
    const body = r.json();
    assert.equal(body.ok, true);
    assert.equal(body.payload.test, true);
    assert.equal(body.payload.user, 'TesterSatu');
    assert.equal(body.payload.likeCount, 12);
    assert.equal(body.payload.totalLikes, 0);
    assert.ok(body.payload.userId);

    const likes = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/likes')).json();
    assert.equal(likes.totalLikes, 0);
    assert.deepEqual(likes.topLikers, []);

    const stats = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/stats')).json();
    assert.equal(stats.totalTriggers || 0, 0);
  });

  it('persists likesOverlay settings via /api/tiktok/settings', async () => {
    const def = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings')).json();
    assert.equal(def.likesOverlay.enabled, true);
    assert.equal(def.likesOverlay.minLikes, 1);

    const save = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/settings', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ likesOverlay: { enabled: false, minLikes: 7 } })
    });
    assert.equal(save.status, 200);
    assert.equal(save.json().ok, true);

    const after = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings')).json();
    assert.equal(after.likesOverlay.enabled, false);
    assert.equal(after.likesOverlay.minLikes, 7);
  });

  it('builds real tiktok-like payload with unique user.id and per-event count (not room total)', () => {
    const src = fs.readFileSync(SERVER_PATH, 'utf8');
    const startRec = src.indexOf('let ttConnection = null;');
    const endRec = src.indexOf('function loadTTSettings()');
    const startBuild = src.indexOf('function buildTikTokLikeEvent(');
    const endBuild = src.indexOf('function loadTTSettings()');
    const startUser = src.indexOf('function ttUser(d)');
    const endUser = src.indexOf('function ttGiftName(d)');
    assert.ok(startRec >= 0 && endRec > startRec && startBuild >= 0 && startUser >= 0);

    const ctxVm = vm.createContext({
      Map, Array, Number, String, Math, Date,
      chatAvatar: require('../public/js/chat-avatar.js'),
      console: { log: () => {}, error: () => {} },
      io: { emit: () => {} },
      setTimeout: () => 1,
      clearTimeout: () => {}
    });
    vm.runInContext(
      `${src.slice(startRec, endRec)}\n${src.slice(startBuild, endBuild)}\n${src.slice(startUser, endUser)}\nglobalThis.__api = { recordTikTokLike, buildTikTokLikeEvent };`,
      ctxVm
    );

    const rawProtoLike = {
      count: 15,
      total: '99999',
      user: { id: '741234567890', displayId: 'budi_live', nickname: 'Budi' }
    };
    const { user, delta, roomTotal } = ctxVm.__api.recordTikTokLike(rawProtoLike);
    const evt = ctxVm.__api.buildTikTokLikeEvent(user, delta, roomTotal, false);
    assert.equal(evt.userId, '741234567890');
    assert.equal(evt.uniqueId, 'budi_live');
    assert.equal(evt.user, 'Budi');
    assert.equal(evt.likeCount, 15);
    assert.equal(evt.totalLikes, 99999);
    assert.equal(evt.test, false);
  });
});

describe('R3: createLikesOverlayController state machine', () => {
  it('accumulates likes on visible row, resets 4s TTL, and restarts from 0 after disappearing', () => {
    const clock = createFakeClock();
    const ctrl = createLikesOverlayController({
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });

    ctrl.handleLike({ userId: 'u1', user: 'Andi', likeCount: 3 });
    assert.equal(ctrl.getState().visible.length, 1);
    assert.equal(ctrl.getState().visible[0].count, 3);

    clock.advance(3500);
    ctrl.handleLike({ userId: 'u1', user: 'Andi', likeCount: 4 });
    assert.equal(ctrl.getState().visible.length, 1);
    assert.equal(ctrl.getState().visible[0].count, 7);

    // 3.5s after second like -> total 7s since first like, still visible because TTL reset
    clock.advance(3500);
    assert.equal(ctrl.getState().visible.length, 1);
    assert.equal(ctrl.getState().visible[0].count, 7);

    // 500ms more (4s after second like) -> disappears
    clock.advance(500);
    assert.equal(ctrl.getState().visible.length, 0);

    // Next like starts fresh from 0
    ctrl.handleLike({ userId: 'u1', user: 'Andi', likeCount: 2 });
    assert.equal(ctrl.getState().visible.length, 1);
    assert.equal(ctrl.getState().visible[0].count, 2);
  });

  it('enforces minLikes for new users and still accumulates smaller follow-ups while visible', () => {
    const clock = createFakeClock();
    const ctrl = createLikesOverlayController({
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });
    ctrl.setSettings({ enabled: true, minLikes: 5 });

    ctrl.handleLike({ userId: 'u1', user: 'Budi', likeCount: 3 });
    assert.equal(ctrl.getState().visible.length, 0);

    ctrl.handleLike({ userId: 'u1', user: 'Budi', likeCount: 5 });
    assert.equal(ctrl.getState().visible.length, 1);
    assert.equal(ctrl.getState().visible[0].count, 5);

    ctrl.handleLike({ userId: 'u1', user: 'Budi', likeCount: 2 });
    assert.equal(ctrl.getState().visible[0].count, 7);
  });

  it('holds 5 visible rows for at least 1.5s before promoting queued users and caps queue at 10 (dropping oldest)', () => {
    const clock = createFakeClock();
    const ctrl = createLikesOverlayController({
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });

    for (let i = 1; i <= 5; i++) {
      ctrl.handleLike({ userId: `u${i}`, user: `User${i}`, likeCount: 1 });
    }
    assert.equal(ctrl.getState().visible.length, 5);

    // Enqueue 12 more users (u6..u17); oldest 2 (u6, u7) must be dropped so queue holds u8..u17 (10 items)
    for (let i = 6; i <= 17; i++) {
      ctrl.handleLike({ userId: `u${i}`, user: `User${i}`, likeCount: 1 });
    }
    assert.equal(ctrl.getState().visible.length, 5);
    assert.equal(ctrl.getState().queue.length, 10);
    assert.deepEqual(ctrl.getState().queue.map(q => q.key), ['u8', 'u9', 'u10', 'u11', 'u12', 'u13', 'u14', 'u15', 'u16', 'u17']);

    // Accumulate on already-queued user without duplicating entry
    ctrl.handleLike({ userId: 'u8', user: 'User8', likeCount: 4 });
    assert.equal(ctrl.getState().queue.length, 10);
    assert.equal(ctrl.getState().queue[0].count, 5);

    // At 1.4s -> u1 must still remain visible (minimum 1.5s)
    clock.advance(1400);
    assert.equal(ctrl.getState().visible[0].key, 'u1');

    // At 1.5s -> oldest visible (u1) rotates out and u8 enters with accumulated count 5
    clock.advance(100);
    assert.equal(ctrl.getState().visible.length, 5);
    assert.equal(ctrl.getState().visible.some(r => r.key === 'u1'), false);
    const u8Row = ctrl.getState().visible.find(r => r.key === 'u8');
    assert.ok(u8Row);
    assert.equal(u8Row.count, 5);
  });

  it('ignores events when disabled', () => {
    const clock = createFakeClock();
    const ctrl = createLikesOverlayController({
      nowFn: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer
    });
    ctrl.handleLike({ userId: 'u1', user: 'A', likeCount: 1 });
    assert.equal(ctrl.getState().visible.length, 1);
    ctrl.setSettings({ enabled: false });
    assert.equal(ctrl.getState().visible.length, 0);
    ctrl.handleLike({ userId: 'u2', user: 'B', likeCount: 10 });
    assert.equal(ctrl.getState().visible.length, 0);
  });
});

describe('R3: CSP, ellipsis, transparency & OBS dropdown hygiene', () => {
  it('enforces no inline script, no onclick, no innerHTML, no backdrop-filter, and ellipsis truncation', () => {
    const html = fs.readFileSync(OBS_LIKES_HTML, 'utf8');
    const css = fs.readFileSync(OBS_LIKES_CSS, 'utf8');
    const js = fs.readFileSync(OBS_LIKES_JS, 'utf8');
    const kskUi = fs.readFileSync(KSK_UI_PATH, 'utf8');

    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(html, /<style\b/i);
    assert.equal(html.includes('onclick='), false);
    assert.equal(js.includes('innerHTML'), false);
    assert.equal(js.includes('onclick='), false);
    assert.equal(/backdrop-filter/i.test(css), false);
    assert.match(css, /\.like-user\s*\{[^}]*overflow\s*:\s*hidden;[^}]*text-overflow\s*:\s*ellipsis;[^}]*white-space\s*:\s*nowrap;/s);
    assert.match(kskUi, /path:\s*'obs-likes'/);
  });
});
