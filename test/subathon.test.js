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
  SUBATHON_THEMES,
  DEFAULT_SUBATHON_SETTINGS,
  formatDurationHMS,
  normalizeSubathonSettings,
  calculateSubathonAddition,
  createSubathonEngine
} = require('../lib/subathon-utils');

const {
  createSubathonOverlayController
} = require('../public/js/pages/obs-subathon.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const OBS_SUB_HTML = path.join(ROOT, 'public', 'obs-subathon.html');
const OBS_SUB_CSS = path.join(ROOT, 'public', 'css', 'pages', 'obs-subathon.css');
const OBS_SUB_JS = path.join(ROOT, 'public', 'js', 'pages', 'obs-subathon.js');
const KSK_UI_PATH = path.join(ROOT, 'ksk-ui.js');
const SPRITE_PATH = path.join(ROOT, 'public', 'icons', 'sprite.svg');
const TEST_TOKEN = 'ddeeff00112233445566778899aabbccddeeff00112233445566778899aabbcc';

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

describe('Subathon: calculation modes & multiplier math', () => {
  it('computes floor, carryover, and exact modes accurately with multipliers', () => {
    const floorCfg = normalizeSubathonSettings({
      roundingMode: 'floor',
      multiplier: 1,
      donationRule: { unitAmountIdr: 10000, secondsPerUnit: 60 },
      giftRule: { unitCoins: 100, secondsPerUnit: 60 }
    });
    const fRes = calculateSubathonAddition({ source: 'saweria', amount: 25000, settings: floorCfg });
    assert.equal(fRes.addedSeconds, 120);
    assert.equal(fRes.units, 2);

    const carryCfg = { ...floorCfg, roundingMode: 'carryover' };
    const c1 = calculateSubathonAddition({ source: 'sociabuzz', amount: 6000, settings: carryCfg, carryover: 0 });
    assert.equal(c1.addedSeconds, 0);
    assert.equal(c1.nextCarryover, 6000);
    const c2 = calculateSubathonAddition({ source: 'sociabuzz', amount: 5000, settings: carryCfg, carryover: c1.nextCarryover });
    assert.equal(c2.addedSeconds, 60);
    assert.equal(c2.nextCarryover, 1000);

    const exactCfg = { ...floorCfg, roundingMode: 'exact', multiplier: 1.5 };
    const eRes = calculateSubathonAddition({ source: 'tiktok-gift', amount: 250, settings: exactCfg });
    assert.equal(eRes.addedSeconds, 225); // 2.5 * 60 * 1.5 = 225
  });

  it('formats durations including >99 hours cleanly', () => {
    assert.equal(formatDurationHMS(0), '00:00:00');
    assert.equal(formatDurationHMS(3661000), '01:01:01');
    assert.equal(formatDurationHMS(100 * 3600 * 1000), '100:00:00');
  });

  it('allows fine-grained initialSeconds down to 10 seconds', () => {
    assert.equal(normalizeSubathonSettings({ initialSeconds: 30 }).initialSeconds, 30);
    assert.equal(normalizeSubathonSettings({ initialSeconds: 3 }).initialSeconds, 10);
  });
});

describe('Subathon: state machine, caps, restart protection & tests', () => {
  it('handles start/pause/resume/reset, drift-free remaining, caps, carryover, and restart auto-pause', () => {
    let now = 1000000;
    const eng = createSubathonEngine({
      nowFn: () => now,
      settings: {
        enabled: true,
        initialSeconds: 600,
        maxCapSeconds: 180,
        roundingMode: 'carryover',
        donationRule: { unitAmountIdr: 10000, secondsPerUnit: 60 },
        giftRule: { unitCoins: 100, secondsPerUnit: 60 },
        addWhilePaused: false,
        allowReviveAfterEnd: false
      }
    });

    assert.equal(eng.getState().status, 'idle');
    assert.equal(eng.getState().remainingMs, 600000);

    // Start & advance 10s
    eng.control('start');
    now += 10000;
    assert.equal(eng.getState().remainingMs, 590000);

    // Dry-run test leaves live remaining unchanged
    const dry = eng.simulateTest({ source: 'saweria', amount: 25000, applyToTimer: false });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.addedSeconds, 120);
    assert.equal(eng.getState().remainingMs, 590000);

    // Live contribution with carryover (6000 saved, no time added yet)
    const d1 = eng.applyContribution({ source: 'saweria', user: 'A', amount: 6000 });
    assert.equal(d1.applied, false);
    assert.equal(d1.carryoverChanged, true);
    assert.equal(eng.getState().carryoverIdr, 6000);

    // Next donation 20000 + 6000 = 26000 => +120s, carryover 6000
    const d2 = eng.applyContribution({ source: 'saweria', user: 'A', amount: 20000 });
    assert.equal(d2.applied, true);
    assert.equal(d2.addedSeconds, 120);
    assert.equal(eng.getState().carryoverIdr, 6000);
    assert.equal(eng.getState().remainingMs, 710000);

    // TikTok gift 200 coins (+120s) should be capped to remaining cap (180 - 120 = 60s)
    const g1 = eng.applyContribution({ source: 'tiktok-gift', user: 'G', amount: 200, giftName: 'Heart' });
    assert.equal(g1.applied, true);
    assert.equal(g1.capped, true);
    assert.equal(g1.addedSeconds, 60);
    assert.equal(eng.getState().remainingMs, 770000);

    // Pause blocks contributions when addWhilePaused is false
    eng.control('pause');
    assert.equal(eng.getState().status, 'paused');
    const blocked = eng.applyContribution({ source: 'sociabuzz', user: 'B', amount: 50000 });
    assert.equal(blocked.applied, false);
    assert.equal(blocked.reason, 'status_paused');

    // Auto-pause on restart protects running timer
    const persisted = eng.getRawStateForPersist();
    const restarted = createSubathonEngine({
      nowFn: () => now + 500000,
      isStartup: true,
      settings: { enabled: true, autoPauseOnRestart: true },
      state: { ...persisted, status: 'running', endAtMs: now + 600000, updatedAtMs: now }
    });
    assert.equal(restarted.getState().status, 'paused');
    assert.equal(restarted.getState().remainingMs, 600000);

    // Reset clears everything cleanly
    eng.control('reset');
    assert.equal(eng.getState().status, 'idle');
    assert.equal(eng.getState().totalAddedSeconds, 0);
    assert.equal(eng.getState().carryoverIdr, 0);
  });
});

describe('Subathon: overlay controller sync & animation state', () => {
  it('computes clock offset, low-time warning, disabled visibility, and roll animation', () => {
    let localNow = 1000;
    const ctrl = createSubathonOverlayController({ nowFn: () => localNow });

    // Disabled by default => hidden
    assert.equal(ctrl.getSnapshot().hidden, true);

    ctrl.syncState({
      status: 'running',
      serverNowMs: 6000, // +5000ms ahead of local clock
      endAtMs: 6000 + 200000, // 200s remaining (< 300s warn)
      settings: { enabled: true, overlay: { theme: 'neon', lowTimeWarnSec: 300 } }
    });
    const snap = ctrl.getSnapshot();
    assert.equal(snap.hidden, false);
    assert.equal(snap.clockOffsetMs, 5000);
    assert.equal(snap.lowTimeWarn, true);
    assert.equal(snap.formatted, '00:03:20');

    // Dry-run test roll starts from current and rolls up over 550ms
    ctrl.triggerTestRoll(60);
    localNow += 275;
    const mid = ctrl.getSnapshot();
    assert.ok(mid.remainingMs > 200000 && mid.remainingMs < 260000);
  });
});

describe('Subathon: server routes, LAN gate & test isolation', () => {
  let ctx;

  before(async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-sub-test-'));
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

  it('serves /obs-subathon & read APIs with LAN gate while locking all POST routes to loopback', async () => {
    for (const p of ['/obs-subathon', '/obs-subathon.html']) {
      const r = await rawReq('127.0.0.1', ctx.port, 'GET', p);
      assert.equal(r.status, 200);
      assert.match(r.text, /id="sub-root"/);
    }

    if (lanIP) {
      const noCookie = await rawReq(lanIP, ctx.port, 'GET', '/obs-subathon', { headers: { Host: `${lanIP}:${ctx.port}` } });
      assert.equal(noCookie.status, 403);

      const authRes = await rawReq(lanIP, ctx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}&redirect=/obs-subathon`, {
        headers: { Host: `${lanIP}:${ctx.port}` }
      });
      assert.equal(authRes.status, 200);
      assert.match(authRes.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/obs-subathon">/i);

      const withCookie = await rawReq(lanIP, ctx.port, 'GET', '/obs-subathon', {
        headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
      });
      assert.equal(withCookie.status, 200);

      for (const p of ['/api/subathon/state', '/api/subathon/settings']) {
        const apiOk = await rawReq(lanIP, ctx.port, 'GET', p, {
          headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` }
        });
        assert.equal(apiOk.status, 200);
      }

      for (const p of ['/api/subathon/settings', '/api/subathon/control', '/api/subathon/adjust', '/api/subathon/test']) {
        const lanPost = await rawReq(lanIP, ctx.port, 'POST', p, {
          headers: { Host: `${lanIP}:${ctx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}`, 'Content-Type': 'application/json' },
          body: '{}'
        });
        assert.equal(lanPost.status, 403, `Expected 403 for LAN POST ${p}`);
      }
    }
  });

  it('persists settings, runs control/adjust, and isolates dry-run vs real test additions', async () => {
    const save = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/subathon/settings', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        initialSeconds: 600,
        roundingMode: 'floor',
        donationRule: { unitAmountIdr: 10000, secondsPerUnit: 60 },
        giftRule: { unitCoins: 50, secondsPerUnit: 30 },
        overlay: { theme: 'neon', title: 'SUBATHON TES', fontSize: 52, opacity: 0.85 }
      })
    });
    assert.equal(save.status, 200);
    assert.equal(save.json().settings.enabled, true);
    assert.equal(save.json().settings.overlay.theme, 'neon');

    // Dry-run test leaves timer untouched (600s)
    const dry = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/subathon/test', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'saweria', amount: 25000, applyToTimer: false })
    });
    assert.equal(dry.status, 200);
    assert.equal(dry.json().dryRun, true);
    assert.equal(dry.json().addedSeconds, 120);
    assert.equal(dry.json().state.remainingMs, 600000);

    // Real test for TikTok Gift (150 coins / 50 * 30s = +90s)
    const apply = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/subathon/test', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'tiktok-gift', amount: 150, applyToTimer: true })
    });
    assert.equal(apply.status, 200);
    assert.equal(apply.json().dryRun, false);
    assert.equal(apply.json().addedSeconds, 90);
    assert.equal(apply.json().state.remainingMs, 690000);

    // Manual adjust +60s
    const adj = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/subathon/adjust', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deltaSeconds: 60 })
    });
    assert.equal(adj.status, 200);
    assert.equal(adj.json().state.remainingMs, 750000);

    // Reset back to 600s
    const rst = await rawReq('127.0.0.1', ctx.port, 'POST', '/api/subathon/control', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset' })
    });
    assert.equal(rst.status, 200);
    assert.equal(rst.json().state.status, 'idle');
    assert.equal(rst.json().state.remainingMs, 600000);
  });
});

describe('Subathon: static CSP, themes, icons & i18n guardrails', () => {
  it('enforces zero inline scripts/styles/innerHTML/backdrop-filter, all 8 themes, and i18n parity', () => {
    const html = fs.readFileSync(OBS_SUB_HTML, 'utf8');
    const css = fs.readFileSync(OBS_SUB_CSS, 'utf8');
    const js = fs.readFileSync(OBS_SUB_JS, 'utf8');
    const kskUi = fs.readFileSync(KSK_UI_PATH, 'utf8');
    const sprite = fs.readFileSync(SPRITE_PATH, 'utf8');

    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(html, /<style\b/i);
    assert.equal(html.includes('onclick='), false);
    assert.equal(js.includes('innerHTML'), false);
    assert.equal(js.includes('onclick='), false);
    assert.equal(/backdrop-filter/i.test(css), false);

    for (const theme of SUBATHON_THEMES) {
      assert.ok(css.includes(`[data-theme="${theme}"]`), `Missing subathon theme: ${theme}`);
    }

    assert.match(kskUi, /path:\s*'obs-subathon'/);
    assert.ok(sprite.includes('<symbol id="timer"'));

    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
    assert.deepEqual(Object.keys(idLang).sort(), Object.keys(enLang).sort());
    assert.equal(idLang.sub_theme_label, 'Tema Subaton');
    const tiktokHtml = fs.readFileSync(path.join(ROOT, 'public', 'tiktok.html'), 'utf8');
    assert.ok(tiktokHtml.includes('data-i18n="sub_theme_label"'));
    assert.ok(tiktokHtml.includes('id="sub-init-s"'));
    assert.ok(tiktokHtml.includes('id="btn-sub-apply-init"'));
    assert.ok(tiktokHtml.includes('id="sub-reset-modal"'));
    assert.ok(tiktokHtml.includes('sub-hold-btn'));
    assert.equal(tiktokHtml.includes('onclick='), false);
    for (const k of Object.keys(idLang)) {
      if (k.startsWith('sub_') || k.startsWith('shell_obs_subathon')) {
        assert.equal(/\banda\b/i.test(idLang[k]), false, `Use informal "kamu" in ${k}`);
      }
    }
  });
});
