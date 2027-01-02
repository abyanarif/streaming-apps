'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const {
  LEADERBOARD_THEMES,
  DEFAULT_LEADERBOARD_OVERLAY,
  normalizeLeaderboardOverlay,
  createGiftLeaderboardTracker
} = require('../lib/tiktok-leaderboard');

const {
  resolveModeFromPathname,
  createLeaderboardOverlayController
} = require('../public/js/pages/obs-leaderboard.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const OBS_LB_HTML = path.join(ROOT, 'public', 'obs-leaderboard.html');
const OBS_LB_CSS = path.join(ROOT, 'public', 'css', 'pages', 'obs-leaderboard.css');
const OBS_LB_JS = path.join(ROOT, 'public', 'js', 'pages', 'obs-leaderboard.js');
const KSK_UI_PATH = path.join(ROOT, 'ksk-ui.js');
const SPRITE_PATH = path.join(ROOT, 'public', 'icons', 'sprite.svg');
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

describe('OBS Leaderboard: gift streak tracker & settings normalizer', () => {
  it('deduplicates streakable gift combos without double-counting repeatEnd packet', () => {
    let now = 1000;
    const tracker = createGiftLeaderboardTracker({ nowFn: () => now });
    const user = { id: 'u1', nickname: 'Rizky', uniqueId: 'rizky_07', profilePic: '' };

    const r1 = tracker.recordGift(user, { giftId: 5655, giftName: 'Rose', giftType: 1, groupId: 'g1', repeatCount: 1, repeatEnd: false, diamondCount: 10 });
    const r2 = tracker.recordGift(user, { giftId: 5655, giftName: 'Rose', giftType: 1, groupId: 'g1', repeatCount: 2, repeatEnd: false, diamondCount: 10 });
    const r3 = tracker.recordGift(user, { giftId: 5655, giftName: 'Rose', giftType: 1, groupId: 'g1', repeatCount: 3, repeatEnd: false, diamondCount: 10 });
    const rEnd = tracker.recordGift(user, { giftId: 5655, giftName: 'Rose', giftType: 1, groupId: 'g1', repeatCount: 3, repeatEnd: true, diamondCount: 10 });

    assert.deepEqual([r1.deltaCount, r2.deltaCount, r3.deltaCount, rEnd.deltaCount], [1, 1, 1, 0]);
    const snap = tracker.getSnapshot(10);
    assert.equal(snap.totalGifts, 3);
    assert.equal(snap.totalDiamonds, 30);
    assert.equal(snap.topGifters.length, 1);
    assert.equal(snap.topGifters[0].diamonds, 30);
    assert.equal(snap.topGifters[0].giftCount, 3);
  });

  it('handles non-streakable gifts and resets streak when repeatCount drops without groupId', () => {
    let now = 1000;
    const tracker = createGiftLeaderboardTracker({ nowFn: () => now });
    const u1 = { id: 'u1', nickname: 'Sari', uniqueId: 'sari' };

    tracker.recordGift(u1, { giftId: 10, giftName: 'Lion', giftType: 0, repeatCount: 1, extendedGiftInfo: { diamondCount: 500 } });
    tracker.recordGift(u1, { giftId: 5, giftName: 'Heart', giftType: 1, repeatCount: 5, repeatEnd: false, diamondCount: 5 });
    // New combo starts before repeatEnd arrived (repeatCount drops 5 -> 1)
    tracker.recordGift(u1, { giftId: 5, giftName: 'Heart', giftType: 1, repeatCount: 1, repeatEnd: false, diamondCount: 5 });

    const snap = tracker.getSnapshot(10);
    assert.equal(snap.totalGifts, 7);
    assert.equal(snap.totalDiamonds, 500 + 25 + 5);
  });

  it('tracks zero-diamond gifts by giftCount, tie-breaks deterministically, and prunes map cap', () => {
    let now = 100;
    const tracker = createGiftLeaderboardTracker({ maxEntries: 5, nowFn: () => now++ });

    tracker.recordGift({ id: 'a', nickname: 'Alpha' }, { giftId: 1, giftType: 0, repeatCount: 1, diamondCount: 0 });
    tracker.recordGift({ id: 'b', nickname: 'Beta' }, { giftId: 1, giftType: 0, repeatCount: 1, diamondCount: 0 });
    assert.deepEqual(tracker.getSnapshot(5).topGifters.map(g => g.id), ['a', 'b']);

    for (let i = 1; i <= 10; i++) {
      tracker.recordGift({ id: `g${i}`, nickname: `User${i}` }, { giftId: 2, giftType: 0, repeatCount: 1, diamondCount: i * 10 });
    }
    const snap = tracker.getSnapshot(10);
    assert.equal(snap.topGifters.length, 5);
    assert.equal(snap.topGifters[0].id, 'g10');
    assert.equal(snap.topGifters[4].id, 'g6');
  });

  it('normalizes and clamps leaderboardOverlay settings safely', () => {
    const clean = normalizeLeaderboardOverlay({
      enabled: false,
      theme: 'invalid-theme',
      displayMode: 'bogus',
      topCount: 99,
      rotateSeconds: 1,
      opacity: 0.05,
      fontSize: 40,
      titleLikes: '   ',
      titleGifts: 'A'.repeat(60),
      showTotal: false,
      showAvatar: true,
      hideEmpty: true
    });
    assert.equal(clean.enabled, false);
    assert.equal(clean.theme, DEFAULT_LEADERBOARD_OVERLAY.theme);
    assert.equal(clean.displayMode, DEFAULT_LEADERBOARD_OVERLAY.displayMode);
    assert.equal(clean.topCount, 10);
    assert.equal(clean.rotateSeconds, 3);
    assert.equal(clean.opacity, 0.3);
    assert.equal(clean.fontSize, 22);
    assert.equal(clean.titleLikes, DEFAULT_LEADERBOARD_OVERLAY.titleLikes);
    assert.equal(clean.titleGifts.length, 40);
    assert.equal(clean.showTotal, false);
    assert.equal(clean.showAvatar, true);
    assert.equal(clean.hideEmpty, true);
    assert.equal(clean.likes.topCount, 10);
    assert.equal(clean.gifts.topCount, 10);
    assert.equal(clean.likes.title, DEFAULT_LEADERBOARD_OVERLAY.titleLikes);
    assert.equal(clean.gifts.title.length, 40);
  });

  it('supports independent likes/gifts settings while preserving legacy top-level propagation', () => {
    const legacy = normalizeLeaderboardOverlay({ theme: 'neon', topCount: 8, titleLikes: 'Sultan Tap' });
    assert.equal(legacy.likes.theme, 'neon');
    assert.equal(legacy.gifts.theme, 'neon');
    assert.equal(legacy.likes.topCount, 8);
    assert.equal(legacy.gifts.topCount, 8);
    assert.equal(legacy.likes.title, 'Sultan Tap');
    assert.equal(legacy.gifts.title, 'Top Gift');

    const independent = normalizeLeaderboardOverlay({
      likes: { enabled: true, theme: 'cozy', topCount: 3, opacity: 0.7, fontSize: 13, title: 'Raja Tap', showAvatar: true },
      gifts: { enabled: false, theme: 'tegas', topCount: 10, opacity: 0.96, fontSize: 18, title: 'Sultan Koin', hideEmpty: true }
    });
    assert.equal(independent.likes.theme, 'cozy');
    assert.equal(independent.likes.topCount, 3);
    assert.equal(independent.likes.opacity, 0.7);
    assert.equal(independent.likes.fontSize, 13);
    assert.equal(independent.likes.title, 'Raja Tap');
    assert.equal(independent.likes.showAvatar, true);
    assert.equal(independent.gifts.enabled, false);
    assert.equal(independent.gifts.theme, 'tegas');
    assert.equal(independent.gifts.topCount, 10);
    assert.equal(independent.gifts.opacity, 0.96);
    assert.equal(independent.gifts.fontSize, 18);
    assert.equal(independent.gifts.title, 'Sultan Koin');
    assert.equal(independent.gifts.hideEmpty, true);
    assert.equal(independent.titleLikes, 'Raja Tap');
    assert.equal(independent.titleGifts, 'Sultan Koin');
  });
});

describe('OBS Leaderboard: overlay controller state machine', () => {
  it('supports rotate mode timer, URL overrides, hideEmpty, bump detection, and live takeover', () => {
    let intervalFn = null;
    let cleared = 0;
    let lastVm = null;

    const ctrl = createLeaderboardOverlayController({
      initialSettings: { enabled: true, theme: 'bersih', displayMode: 'rotate', topCount: 3, rotateSeconds: 5, hideEmpty: true },
      setTimer: (fn) => { intervalFn = fn; return 42; },
      clearTimer: () => { cleared++; intervalFn = null; },
      onRender: (vm) => { lastVm = vm; }
    });

    // Empty + hideEmpty => hidden and no idle rotation timer running
    assert.equal(lastVm.hidden, true);
    assert.equal(intervalFn, null);

    // Test data overrides hideEmpty and starts rotation timer (2 eligible boards)
    ctrl.setTestData({
      likes: { totalLikes: 100, topLikers: [{ id: 'l1', user: 'A', likes: 100 }] },
      gifts: { totalDiamonds: 50, totalGifts: 2, topGifters: [{ id: 'g1', user: 'B', diamonds: 50, giftCount: 2 }] }
    });
    assert.equal(typeof intervalFn, 'function');
    assert.equal(lastVm.hidden, false);
    assert.equal(lastVm.isTest, true);
    assert.equal(lastVm.panels.length, 1);
    assert.equal(lastVm.panels[0].kind, 'likes');

    // Advance rotation -> switches to gifts
    intervalFn();
    assert.equal(lastVm.activeTab, 'gifts');
    assert.equal(lastVm.panels[0].kind, 'gifts');

    // Real live data clears testData and detects bump
    ctrl.setLiveData({
      likes: { totalLikes: 10, topLikers: [{ id: 'u1', user: 'Real', likes: 10 }] },
      gifts: { totalDiamonds: 20, totalGifts: 1, topGifters: [{ id: 'u2', user: 'RealGift', diamonds: 20, giftCount: 1 }] }
    });
    assert.equal(lastVm.isTest, false);
    assert.equal(lastVm.panels[0].rows[0].bumped, true);

    // Disabling clears rotation timer and hides root
    ctrl.setSettings({ enabled: false });
    assert.equal(lastVm.hidden, true);
    assert.ok(cleared >= 1);

    // URL overrides win over settings and ignore invalid values
    const overridden = createLeaderboardOverlayController({
      initialSettings: { enabled: true, theme: 'bersih', displayMode: 'both' },
      overrides: { mode: 'likes', theme: 'neon' },
      onRender: (vm) => { lastVm = vm; }
    });
    assert.equal(lastVm.displayMode, 'likes');
    assert.equal(lastVm.theme, 'neon');
    assert.equal(lastVm.panels.length, 1);
    overridden.destroy();
    ctrl.destroy();
  });

  it('resolves clean pathnames and isolates independent themes, disabled boards, and scoped tests', () => {
    assert.equal(resolveModeFromPathname('/obs-top-like'), 'likes');
    assert.equal(resolveModeFromPathname('/obs-top-like.html'), 'likes');
    assert.equal(resolveModeFromPathname('/obs-top-gift'), 'gifts');
    assert.equal(resolveModeFromPathname('/obs-top-gift.html'), 'gifts');
    assert.equal(resolveModeFromPathname('/obs-leaderboard'), null);

    let lastVm = null;
    const ctrl = createLeaderboardOverlayController({
      initialSettings: {
        enabled: true,
        displayMode: 'both',
        likes: { enabled: true, theme: 'cozy', topCount: 3, opacity: 0.75, fontSize: 12, title: 'Raja Tap' },
        gifts: { enabled: true, theme: 'neon', topCount: 5, opacity: 0.95, fontSize: 16, title: 'Sultan Koin' }
      },
      onRender: (vm) => { lastVm = vm; }
    });

    assert.equal(lastVm.panels.length, 2);
    assert.equal(lastVm.panels[0].theme, 'cozy');
    assert.equal(lastVm.panels[0].opacity, 0.75);
    assert.equal(lastVm.panels[1].theme, 'neon');
    assert.equal(lastVm.panels[1].opacity, 0.95);

    // Scoped test for likes must NOT mark gifts panel as test
    ctrl.setTestData({
      scope: 'likes',
      likes: { totalLikes: 100, topLikers: [{ id: 'l1', user: 'Tapper', likes: 100 }] },
      gifts: { totalDiamonds: 99, totalGifts: 1, topGifters: [{ id: 'g1', user: 'Fake', diamonds: 99, giftCount: 1 }] }
    });
    assert.equal(lastVm.panels[0].isTest, true);
    assert.equal(lastVm.panels[0].rows.length, 1);
    assert.equal(lastVm.panels[1].isTest, false);
    assert.equal(lastVm.panels[1].rows.length, 0);

    // Rotate skips disabled board without flashing empty panel
    ctrl.setSettings({
      displayMode: 'rotate',
      likes: { enabled: false },
      gifts: { enabled: true }
    });
    assert.equal(lastVm.panels.length, 1);
    assert.equal(lastVm.panels[0].kind, 'gifts');
    assert.equal(lastVm.showDots, false);
    ctrl.destroy();
  });
});

describe('OBS Leaderboard: server routes, LAN gate & test isolation', () => {
  let ctx;

  before(async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-lb-test-'));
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

  it('serves /obs-leaderboard, /obs-leaderboard.html & /api/tiktok/leaderboard with LAN token gate', async () => {
    for (const p of ['/obs-leaderboard', '/obs-leaderboard.html', '/obs-top-like', '/obs-top-like.html', '/obs-top-gift', '/obs-top-gift.html']) {
      const r = await rawReq('127.0.0.1', ctx.port, 'GET', p);
      assert.equal(r.status, 200, `Expected 200 for ${p}`);
      assert.match(r.text, /id="lb-root"/);
    }

    const lbRes = await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/leaderboard');
    assert.equal(lbRes.status, 200);
    assert.deepEqual(lbRes.json().likes, { totalLikes: 0, topLikers: [] });
    assert.deepEqual(lbRes.json().gifts, { totalDiamonds: 0, totalGifts: 0, topGifters: [] });

    if (lanIP) {
      for (const route of ['/obs-leaderboard', '/obs-top-like', '/obs-top-gift']) {
        const noCookie = await rawReq(lanIP, ctx.port, 'GET', route, { headers: { Host: `${lanIP}:${ctx.port}` } });
        assert.equal(noCookie.status, 403);

        const authRes = await rawReq(lanIP, ctx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}&redirect=${route}`, {
          headers: { Host: `${lanIP}:${ctx.port}` }
        });
        assert.equal(authRes.status, 200);
        assert.match(authRes.text, new RegExp(`<meta\\s+http-equiv="refresh"\\s+content="0;url=${route.replace('/', '\\/')}">`, 'i'));

        const withCookie = await rawReq(lanIP, ctx.port, 'GET', route, {
          headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
        });
        assert.equal(withCookie.status, 200);
      }

      const apiCookie = await rawReq(lanIP, ctx.port, 'GET', '/api/tiktok/leaderboard', {
        headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
      });
      assert.equal(apiCookie.status, 200);
    }
  });

  it('keeps test & reset endpoints loopback-only and isolates test payload from live stats', async () => {
    if (lanIP) {
      for (const p of ['/api/tiktok/test-leaderboard', '/api/tiktok/leaderboard/reset']) {
        const lanTry = await rawReq(lanIP, ctx.port, 'POST', p, {
          headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}`, 'Content-Type': 'application/json' },
          body: '{}'
        });
        assert.equal(lanTry.status, 403);
      }
    }

    const testRes = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/test-leaderboard', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'likes' })
    });
    assert.equal(testRes.status, 200);
    const body = testRes.json();
    assert.equal(body.ok, true);
    assert.equal(body.payload.test, true);
    assert.equal(body.payload.scope, 'likes');
    assert.equal(body.payload.likes.topLikers.length, 5);
    assert.equal(body.payload.gifts.topGifters.length, 5);

    const lbAfter = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/leaderboard')).json();
    assert.equal(lbAfter.likes.totalLikes, 0);
    assert.equal(lbAfter.gifts.totalDiamonds, 0);
    assert.deepEqual(lbAfter.likes.topLikers, []);
    assert.deepEqual(lbAfter.gifts.topGifters, []);

    const resetLikes = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/leaderboard/reset', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'likes' })
    });
    assert.equal(resetLikes.status, 200);
    assert.equal(resetLikes.json().scope, 'likes');

    const resetGifts = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/leaderboard/reset', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'gifts' })
    });
    assert.equal(resetGifts.status, 200);
    assert.equal(resetGifts.json().scope, 'gifts');

    const resetRes = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/leaderboard/reset');
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json().ok, true);
    assert.equal(resetRes.json().scope, 'all');
  });

  it('persists and clamps leaderboardOverlay settings via /api/tiktok/settings', async () => {
    const def = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings')).json();
    assert.equal(def.leaderboardOverlay.enabled, true);
    assert.equal(def.leaderboardOverlay.theme, 'bersih');
    assert.equal(def.leaderboardOverlay.displayMode, 'both');

    const save = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/tiktok/settings', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leaderboardOverlay: {
          theme: 'neon',
          displayMode: 'rotate',
          topCount: 10,
          rotateSeconds: 12,
          showAvatar: true,
          opacity: 0.72,
          fontSize: 16,
          titleLikes: 'Sultan Tap',
          titleGifts: 'Sultan Koin'
        }
      })
    });
    assert.equal(save.status, 200);

    const after = (await rawReq('127.0.0.1', ctx.port, 'GET', '/api/tiktok/settings')).json();
    assert.equal(after.leaderboardOverlay.theme, 'neon');
    assert.equal(after.leaderboardOverlay.displayMode, 'rotate');
    assert.equal(after.leaderboardOverlay.topCount, 10);
    assert.equal(after.leaderboardOverlay.rotateSeconds, 12);
    assert.equal(after.leaderboardOverlay.showAvatar, true);
    assert.equal(after.leaderboardOverlay.opacity, 0.72);
    assert.equal(after.leaderboardOverlay.fontSize, 16);
    assert.equal(after.leaderboardOverlay.titleLikes, 'Sultan Tap');
    assert.equal(after.leaderboardOverlay.titleGifts, 'Sultan Koin');
  });
});

describe('OBS Leaderboard: static CSP, themes, icons & i18n guardrails', () => {
  it('enforces zero inline scripts/styles/innerHTML/backdrop-filter, all 8 themes, and ellipsis', () => {
    const html = fs.readFileSync(OBS_LB_HTML, 'utf8');
    const css = fs.readFileSync(OBS_LB_CSS, 'utf8');
    const js = fs.readFileSync(OBS_LB_JS, 'utf8');
    const kskUi = fs.readFileSync(KSK_UI_PATH, 'utf8');
    const sprite = fs.readFileSync(SPRITE_PATH, 'utf8');

    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(html, /<style\b/i);
    assert.equal(html.includes('onclick='), false);
    assert.equal(js.includes('innerHTML'), false);
    assert.equal(js.includes('onclick='), false);
    assert.equal(/backdrop-filter/i.test(css), false);
    assert.match(css, /\.lb-user\s*\{[^}]*overflow\s*:\s*hidden;[^}]*text-overflow\s*:\s*ellipsis;[^}]*white-space\s*:\s*nowrap;/s);

    for (const theme of LEADERBOARD_THEMES) {
      assert.ok(css.includes(`[data-theme="${theme}"]`), `Missing CSS rule for theme: ${theme}`);
    }

    assert.match(kskUi, /path:\s*'obs-leaderboard'/);
    assert.match(kskUi, /path:\s*'obs-top-like'/);
    assert.match(kskUi, /path:\s*'obs-top-gift'/);
    assert.ok(sprite.includes('<symbol id="trophy"'));
    assert.ok(sprite.includes('<symbol id="crown"'));

    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
    assert.deepEqual(Object.keys(idLang).sort(), Object.keys(enLang).sort());
    for (const k of Object.keys(idLang)) {
      if (k.startsWith('tt_lb_') || k.startsWith('shell_obs_leaderboard') || k.startsWith('shell_obs_top_')) {
        assert.equal(/\banda\b/i.test(idLang[k]), false, `Use informal "kamu" in ${k}`);
      }
    }
  });
});
