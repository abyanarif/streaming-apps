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

const avatarUtils = require('../lib/avatar-utils.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const TEST_TOKEN = 'a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718a1b2c3d4e5f60718';

// Minimal valid raster fixtures (magic bytes verified by lib/avatar-utils.js)
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
  '0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const VALID_GIF = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;', 'binary');
const VALID_WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WEBP'),
  Buffer.from('VP8 '),
  Buffer.alloc(16),
]);
VALID_WEBP.writeUInt32LE(VALID_WEBP.length - 8, 4);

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

function rawReq(host, port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: urlPath, headers, timeout: 8000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buf,
          text: buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8')),
        });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Request timeout')));
    if (body !== null) req.write(body);
    req.end();
  });
}

function httpJson(host, port, method, urlPath, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  let payload = null;
  if (body !== undefined && body !== null) {
    payload = Buffer.from(JSON.stringify(body));
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(payload.length);
  }
  return rawReq(host, port, method, urlPath, { headers, body: payload });
}

function buildMultipartFile(fieldName, filename, contentType, dataBuf) {
  const boundary = '----KSKAvatarTestBoundary999';
  const head = Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([head, dataBuf, tail]);
  return {
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': String(body.length),
    },
    body,
  };
}

function waitForServer(port, proc, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (proc.exitCode !== null) {
        return reject(new Error(`Server exited early with code ${proc.exitCode}`));
      }
      const req = http.get({ host: '127.0.0.1', port, path: '/api/stats', timeout: 500 }, (res) => {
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

async function startIsolatedServer({ lanEnabled = false, token = TEST_TOKEN } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-avatar-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  if (lanEnabled) {
    fs.writeFileSync(path.join(userDataDir, 'lan_access.json'), JSON.stringify({ enabled: true, token }));
  }
  const port = await getFreePort();
  let stdoutBuf = '';
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      ELECTRON: '1',
      PORT: String(port),
      USER_DATA_DIR: userDataDir,
      ASSETS_DIR_OVERRIDE: assetsDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (c) => { stdoutBuf += c.toString('utf8'); });
  await waitForServer(port, proc);

  let marks = null;
  const match = stdoutBuf.match(/\[startup\]\s+(\{.*\})/);
  if (match) {
    try { marks = JSON.parse(match[1]); } catch {}
  }

  return {
    port,
    userDataDir,
    assetsDir,
    marks,
    stop: async () => {
      if (proc.exitCode === null) {
        proc.kill();
        await new Promise((r) => proc.once('exit', r));
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}

function extractBlock(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.ok(s >= 0, `Start marker not found: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  assert.ok(e > s, `End marker not found: ${endMarker}`);
  return src.slice(s, e);
}

describe('Reactive Avatar Studio (PNGTuber / SVG Avatar)', () => {
  let offCtx;
  let lanCtx;

  before(async () => {
    offCtx = await startIsolatedServer({ lanEnabled: false });
    if (lanIP) {
      lanCtx = await startIsolatedServer({ lanEnabled: true, token: TEST_TOKEN });
    }
  });

  after(async () => {
    if (offCtx) await offCtx.stop();
    if (lanCtx) await lanCtx.stop();
  });

  it('1) defaults perf.avatar to false, reports avatarMs === 0, blocks actions with 503, and allows draft settings', async () => {
    assert.ok(offCtx.marks, 'Expected [startup] JSON log');
    assert.equal(offCtx.marks.avatarMs, 0);
    assert.ok(offCtx.marks.lazyModules.includes('avatar'));

    const perfRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/perf-settings');
    assert.equal(perfRes.status, 200);
    assert.equal(perfRes.json().avatar, false);

    const stateRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state');
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json().enabled, false);

    const mp = buildMultipartFile('file', 'idle.png', 'image/png', VALID_PNG);
    const blockedCalls = [
      await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/expr', { exprId: 'happy' }),
      await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/reset', {}),
      await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/test-reaction', { source: 'saweria', amount: 50000 }),
      await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/custom', { label: 'Demo' }),
      await rawReq('127.0.0.1', offCtx.port, 'POST', '/api/avatar/custom/custom-demo/asset/idle', mp),
    ];
    for (const r of blockedCalls) {
      assert.equal(r.status, 503, `Expected 503, got ${r.status} body=${r.text}`);
      assert.equal(r.json().code, 'AVATAR_DISABLED');
    }

    // Draft save succeeds with 200 while keeping runtime disabled
    const draftRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/settings', {
      templateId: 'cowo',
      talkThresholdDb: -40,
      shoutThresholdDb: -16,
    });
    assert.equal(draftRes.status, 200);
    assert.equal(draftRes.json().draft, true);
    assert.equal(draftRes.json().perfEnabled, false);
    assert.equal(draftRes.json().settings.templateId, 'cowo');

    const stillOff = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state');
    assert.equal(stillOff.status, 200);
    assert.equal(stillOff.json().enabled, false);
  });

  it('2) validates voice state machine, nested OBS meter extraction, hysteresis, throttle, and OBS subscription bitmask', async () => {
    // linearToDb bounds
    assert.equal(avatarUtils.linearToDb(0), -60);
    assert.equal(avatarUtils.linearToDb(NaN), -60);
    assert.equal(avatarUtils.linearToDb(1), 0);
    assert.ok(avatarUtils.linearToDb(0.1) > -20.1 && avatarUtils.linearToDb(0.1) < -19.9);

    // OBS WS v5 nested [[mag, peak, inputPeak], ...] and flat arrays
    assert.equal(avatarUtils.extractObsMeterPeak([[0.05, 0.4, 0.3], [0.02, 0.85, 0.5]]), 0.85);
    assert.equal(avatarUtils.extractObsMeterPeak([0.1, 0.6, 0.7]), 0.7);
    assert.equal(avatarUtils.extractObsMeterPeak([[NaN, -1, 'bad']]), 0);
    assert.equal(avatarUtils.extractObsMeterPeak([]), 0);

    // Hysteresis + holdMs
    const cfg = { talkThresholdDb: -42, shoutThresholdDb: -18, hysteresisDb: 3, holdMs: 180 };
    let st = avatarUtils.createVoiceStateMachine();
    st = avatarUtils.stepVoiceState(st, -38, 1000, cfg);
    assert.equal(st.state, 'talk');
    // Inside hysteresis band (-44 >= -45) stays talk
    st = avatarUtils.stepVoiceState(st, -44, 1050, cfg);
    assert.equal(st.state, 'talk');
    // Below hysteresis band but within holdMs stays talk
    st = avatarUtils.stepVoiceState(st, -55, 1100, cfg);
    assert.equal(st.state, 'talk');
    // After holdMs expires drops to idle
    st = avatarUtils.stepVoiceState(st, -55, 1300, cfg);
    assert.equal(st.state, 'idle');
    // Shout & shout hysteresis
    st = avatarUtils.stepVoiceState(st, -15, 2000, cfg);
    assert.equal(st.state, 'shout');
    st = avatarUtils.stepVoiceState(st, -20, 2050, cfg);
    assert.equal(st.state, 'shout');

    // Throttle (40 ms = ~25 fps) & delta >= 0.03
    const prev = { state: 'talk', level: 0.40, ts: 1000 };
    assert.equal(avatarUtils.shouldEmitVoiceFrame(prev, { state: 'talk', level: 0.50 }, 1020, 40, 0.03), false);
    assert.equal(avatarUtils.shouldEmitVoiceFrame(prev, { state: 'talk', level: 0.42 }, 1050, 40, 0.03), false);
    assert.equal(avatarUtils.shouldEmitVoiceFrame(prev, { state: 'talk', level: 0.44 }, 1050, 40, 0.03), true);
    assert.equal(avatarUtils.shouldEmitVoiceFrame(prev, { state: 'idle', level: 0.0 }, 1005, 40, 0.03), true);

    // VM-verify getDesiredObsEventSubscriptions & syncObsVoiceSubscription
    const serverSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const subBlock = extractBlock(serverSrc, 'function getDesiredObsEventSubscriptions()', 'function loadAvatarSettings()');
    const calls = [];
    const ctx = vm.createContext({
      perfAvatar: false,
      voiceSrc: 'obs-ws',
      loadPerfSettings: () => ({ avatar: ctx.perfAvatar }),
      readAvatarVoiceSourceRaw: () => ctx.voiceSrc,
      obsClient: { reidentify: async (arg) => { calls.push(arg); } },
      console,
    });
    vm.runInContext(`${subBlock}\nglobalThis.__getSub = getDesiredObsEventSubscriptions;\nglobalThis.__syncSub = syncObsVoiceSubscription;`, ctx);

    assert.equal(ctx.__getSub(), 2047);
    ctx.perfAvatar = true;
    ctx.voiceSrc = 'obs-ws';
    assert.equal(ctx.__getSub(), 67583);
    await ctx.__syncSub();
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), { eventSubscriptions: 67583 });

    ctx.voiceSrc = 'local-mic';
    assert.equal(ctx.__getSub(), 2047);
    await ctx.__syncSub();
    assert.deepEqual(JSON.parse(JSON.stringify(calls[1])), { eventSubscriptions: 2047 });

    // Safe no-op when mock obsClient lacks reidentify()
    ctx.obsClient = {};
    await ctx.__syncSub();

    // Ensure LAN socket avatar-voice-input rejection guard exists
    const voiceSockBlock = extractBlock(serverSrc, "s.on('avatar-voice-input'", '});');
    assert.ok(voiceSockBlock.includes('if (!isSockLoopback) return;'));
    assert.ok(voiceSockBlock.includes("readAvatarVoiceSourceRaw() !== 'local-mic'"));
  });

  it('3) validates magic-byte uploads, rejects SVG/HTML/oversize/traversal, cleans orphans, and protects /assets', async () => {
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { avatar: true })).status, 200);

    const createRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/custom', {
      label: 'Mode Sultan',
      icon: 'coins',
      color: 'warning',
      mode: 'timed',
      durationMs: 2000,
    });
    assert.equal(createRes.status, 200);
    const exprId = createRes.json().expression.id;
    assert.match(exprId, /^custom-/);

    // Valid PNG, GIF, WebP uploads
    const upPng = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/idle`, buildMultipartFile('file', 'a.png', 'image/png', VALID_PNG));
    assert.equal(upPng.status, 200);
    const oldIdleFile = upPng.json().filename;

    const upGif = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/talk`, buildMultipartFile('file', 'b.gif', 'image/gif', VALID_GIF));
    assert.equal(upGif.status, 200);
    const talkFile = upGif.json().filename;

    const upWebp = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/blink`, buildMultipartFile('file', 'c.webp', 'image/webp', VALID_WEBP));
    assert.equal(upWebp.status, 200);
    const blinkFile = upWebp.json().filename;

    const servePng = await rawReq('127.0.0.1', offCtx.port, 'GET', `/avatar-assets/${encodeURIComponent(oldIdleFile)}`);
    assert.equal(servePng.status, 200);
    assert.equal(servePng.headers['x-content-type-options'], 'nosniff');

    // Reject SVG, HTML, spoofed magic bytes, and oversize > 2 MB
    const rejSvg = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/shout`, buildMultipartFile('file', 'x.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')));
    assert.equal(rejSvg.status, 400);

    const rejHtml = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/shout`, buildMultipartFile('file', 'x.png', 'image/png', Buffer.from('<html><script>alert(1)</script></html>')));
    assert.equal(rejHtml.status, 400);

    const rejFake = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/shout`, buildMultipartFile('file', 'fake.png', 'image/png', Buffer.from('NOT_A_REAL_PNG_FILE_CONTENT')));
    assert.equal(rejFake.status, 400);

    const tooBig = Buffer.concat([VALID_PNG, Buffer.alloc(2 * 1024 * 1024 + 16)]);
    const rejBig = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/shout`, buildMultipartFile('file', 'big.png', 'image/png', tooBig));
    assert.equal(rejBig.status, 413);

    // Path traversal blocked
    const trav1 = await rawReq('127.0.0.1', offCtx.port, 'GET', '/avatar-assets/..%2Fmeta.json');
    assert.ok(trav1.status === 400 || trav1.status === 403);
    const trav2 = await rawReq('127.0.0.1', offCtx.port, 'GET', '/assets/avatars/templates/..%2F..%2Fserver.js');
    assert.ok(trav2.status === 400 || trav2.status === 403);

    // Replace idle slot -> old file deleted (orphan cleanup)
    const upPng2 = await rawReq('127.0.0.1', offCtx.port, 'POST', `/api/avatar/custom/${exprId}/asset/idle`, buildMultipartFile('file', 'a2.png', 'image/png', VALID_PNG));
    assert.equal(upPng2.status, 200);
    const newIdleFile = upPng2.json().filename;
    const assetsDir = path.join(offCtx.userDataDir, 'avatar_assets');
    assert.equal(fs.existsSync(path.join(assetsDir, oldIdleFile)), false);
    assert.equal(fs.existsSync(path.join(assetsDir, newIdleFile)), true);

    // Delete custom expression -> all associated files removed
    const delRes = await httpJson('127.0.0.1', offCtx.port, 'DELETE', `/api/avatar/custom/${exprId}`);
    assert.equal(delRes.status, 200);
    assert.equal(fs.existsSync(path.join(assetsDir, newIdleFile)), false);
    assert.equal(fs.existsSync(path.join(assetsDir, talkFile)), false);
    assert.equal(fs.existsSync(path.join(assetsDir, blinkFile)), false);

    // Template route returns 200 + nosniff, missing returns 404, /assets/*.svg remains 403
    const tplOk = await rawReq('127.0.0.1', offCtx.port, 'GET', '/assets/avatars/templates/gamer-hoodie-cozy.svg');
    assert.equal(tplOk.status, 200);
    assert.equal(tplOk.headers['x-content-type-options'], 'nosniff');
    const tplMiss = await rawReq('127.0.0.1', offCtx.port, 'GET', '/assets/avatars/templates/nonexistent.svg');
    assert.equal(tplMiss.status, 404);
    const badMediaSvg = await rawReq('127.0.0.1', offCtx.port, 'GET', '/assets/bad.svg');
    assert.equal(badMediaSvg.status, 403);
  });

  it('4) enforces LAN allowlist with ksk_lan cookie and keeps admin endpoints loopback-only', async () => {
    const serverSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const allowBlock = extractBlock(serverSrc, 'function isLanAllowedPath(', '// Bikin folder kalau belum ada');
    const ctx = vm.createContext({});
    vm.runInContext(`${allowBlock}\nglobalThis.__allow = isLanAllowedPath;`, ctx);
    const isLanAllowedPath = ctx.__allow;

    // Allowed LAN routes
    assert.equal(isLanAllowedPath('GET', '/obs-avatar.html'), true);
    assert.equal(isLanAllowedPath('GET', '/obs-avatar'), true);
    assert.equal(isLanAllowedPath('GET', '/assets/avatars/templates/manifest.json'), true);
    assert.equal(isLanAllowedPath('GET', '/assets/avatars/templates/gamer-hoodie-cozy.svg'), true);
    assert.equal(isLanAllowedPath('GET', '/avatar-assets/custom-demo-idle-12345678.png'), true);
    assert.equal(isLanAllowedPath('GET', '/api/avatar/state'), true);
    assert.equal(isLanAllowedPath('GET', '/api/avatar/expressions'), true);
    assert.equal(isLanAllowedPath('POST', '/api/avatar/expr'), true);
    assert.equal(isLanAllowedPath('POST', '/api/avatar/reset'), true);

    // Denied admin routes
    assert.equal(isLanAllowedPath('GET', '/avatar'), false);
    assert.equal(isLanAllowedPath('GET', '/avatar.html'), false);
    assert.equal(isLanAllowedPath('GET', '/api/avatar/settings'), false);
    assert.equal(isLanAllowedPath('POST', '/api/avatar/settings'), false);
    assert.equal(isLanAllowedPath('POST', '/api/avatar/custom'), false);
    assert.equal(isLanAllowedPath('POST', '/api/avatar/test-reaction'), false);

    if (!lanCtx) return;
    const cookie = { Cookie: `ksk_lan=${TEST_TOKEN}` };

    // Without cookie -> 403
    for (const [m, p] of [
      ['GET', '/obs-avatar.html'],
      ['GET', '/api/avatar/state'],
      ['GET', '/api/avatar/expressions'],
      ['POST', '/api/avatar/expr'],
      ['POST', '/api/avatar/reset'],
    ]) {
      const r = await httpJson(lanIP, lanCtx.port, m, p, m === 'POST' ? { exprId: 'happy' } : undefined);
      assert.equal(r.status, 403, `Expected 403 without cookie for ${m} ${p}`);
    }

    // With valid cookie while disabled
    assert.equal((await rawReq(lanIP, lanCtx.port, 'GET', '/obs-avatar.html', { headers: cookie })).status, 200);
    assert.equal((await rawReq(lanIP, lanCtx.port, 'GET', '/assets/avatars/templates/gamer-hoodie-cozy.svg', { headers: cookie })).status, 200);
    const stOff = await httpJson(lanIP, lanCtx.port, 'GET', '/api/avatar/state', null, cookie);
    assert.equal(stOff.status, 200);
    assert.equal(stOff.json().localMicDeviceId, undefined);
    assert.equal(stOff.json().reactionRules, undefined);
    assert.equal((await httpJson(lanIP, lanCtx.port, 'POST', '/api/avatar/expr', { exprId: 'happy' }, cookie)).status, 503);

    // Enable via loopback, upload custom asset, verify LAN access
    assert.equal((await httpJson('127.0.0.1', lanCtx.port, 'POST', '/api/perf-settings', { avatar: true })).status, 200);
    const cRes = await httpJson('127.0.0.1', lanCtx.port, 'POST', '/api/avatar/custom', { label: 'LanTest' });
    const cId = cRes.json().expression.id;
    const uRes = await rawReq('127.0.0.1', lanCtx.port, 'POST', `/api/avatar/custom/${cId}/asset/idle`, buildMultipartFile('file', 't.png', 'image/png', VALID_PNG));
    const fname = uRes.json().filename;

    assert.equal((await rawReq(lanIP, lanCtx.port, 'GET', `/avatar-assets/${encodeURIComponent(fname)}`)).status, 403);
    const assetOk = await rawReq(lanIP, lanCtx.port, 'GET', `/avatar-assets/${encodeURIComponent(fname)}`, { headers: cookie });
    assert.equal(assetOk.status, 200);
    assert.equal(assetOk.headers['x-content-type-options'], 'nosniff');

    assert.equal((await httpJson(lanIP, lanCtx.port, 'GET', '/api/avatar/expressions', null, cookie)).status, 200);
    assert.equal((await httpJson(lanIP, lanCtx.port, 'POST', '/api/avatar/expr', { exprId: 'happy' }, cookie)).status, 200);
    assert.equal((await httpJson(lanIP, lanCtx.port, 'POST', '/api/avatar/reset', {}, cookie)).status, 200);

    // Admin endpoints remain 403 from LAN even WITH valid cookie
    for (const [m, p, b] of [
      ['GET', '/avatar', null],
      ['GET', '/api/avatar/settings', null],
      ['POST', '/api/avatar/settings', { templateId: 'kucing' }],
      ['POST', '/api/avatar/custom', { label: 'Nope' }],
      ['POST', '/api/avatar/test-reaction', { source: 'saweria', amount: 50000 }],
      ['GET', '/api/audio-settings', null],
      ['POST', '/api/audio-settings', { inputDeviceId: 'mic-1', outputDeviceId: 'spk-1' }],
    ]) {
      const r = await httpJson(lanIP, lanCtx.port, m, p, b, cookie);
      assert.equal(r.status, 403, `Expected 403 from LAN for ${m} ${p}`);
    }

    // Loopback /api/audio-settings persistence & control-char normalization
    const audPost = await httpJson('127.0.0.1', lanCtx.port, 'POST', '/api/audio-settings', {
      inputDeviceId: '  mic-abc\x00\n  ',
      outputDeviceId: 'spk-xyz',
    });
    assert.equal(audPost.status, 200);
    assert.equal(audPost.json().settings.inputDeviceId, 'mic-abc');
    assert.equal(audPost.json().settings.outputDeviceId, 'spk-xyz');
    const audGet = await httpJson('127.0.0.1', lanCtx.port, 'GET', '/api/audio-settings');
    assert.equal(audGet.status, 200);
    assert.equal(audGet.json().inputDeviceId, 'mic-abc');
    assert.equal(audGet.json().outputDeviceId, 'spk-xyz');
  });

  it('5) matches highest-tier reactions, respects cooldown & queue cap, sanitizes avatarCards, and tears down cleanly', async () => {
    // Unit-check cooldown fallback between tiers
    const rules = [
      { id: 'low', enabled: true, source: 'saweria', minAmount: 10000, exprId: 'happy', durationMs: 500, cooldownMs: 1000, priority: 1 },
      { id: 'high', enabled: true, source: 'saweria', minAmount: 50000, exprId: 'rich', durationMs: 500, cooldownMs: 3000, priority: 3 },
    ];
    const cd = new Map([['high', 1000]]);
    assert.equal(avatarUtils.matchHighestTierReaction(rules, 'saweria', 50000, cd, 2000).id, 'low');
    assert.equal(avatarUtils.matchHighestTierReaction(rules, 'saweria', 50000, cd, 5000).id, 'high');

    // Enable & configure rules on isolated server
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { avatar: true })).status, 200);
    const saveRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/settings', {
      baseExpr: 'neutral',
      reactionsEnabled: true,
      reactionRules: rules,
    });
    assert.equal(saveRes.status, 200);

    // Highest-tier match via test-reaction
    const tr1 = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/test-reaction', { source: 'saweria', amount: 50000 });
    assert.equal(tr1.status, 200);
    assert.equal(tr1.json().matched.exprId, 'rich');
    assert.equal(tr1.json().state.activeExpr, 'rich');

    // Queue cap <= AVATAR_MAX_QUEUE (5)
    for (let i = 0; i < 8; i++) {
      await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/test-reaction', { source: 'saweria', amount: 50000 });
    }
    const qState = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state');
    assert.ok(qState.json().activeQueueSize <= avatarUtils.AVATAR_MAX_QUEUE);

    // Reset then run a single 500ms timed reaction and verify auto-return to baseExpr
    await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/reset', {});
    await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/test-reaction', { source: 'saweria', amount: 10000 });
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state')).json().activeExpr, 'happy');
    await new Promise((r) => setTimeout(r, 750));
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state')).json().activeExpr, 'neutral');

    // deck-settings avatarCards validation & preservation
    const dkPost1 = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/deck-settings', {
      cols: 4,
      rows: 4,
      tabs: [],
      avatarCards: {
        'av:expr_rich': { id: 'av:expr_rich', kind: 'avatar-expr', label: 'Sultan', exprId: 'rich', mode: 'timed', durationMs: 5000, icon: 'coins', color: 'warning' },
        'bad:key': { id: 'bad:key', kind: 'avatar-expr', label: 'Bad', exprId: 'rich' },
      },
    });
    assert.equal(dkPost1.status, 200);
    const dkGet1 = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/deck-settings');
    assert.deepEqual(Object.keys(dkGet1.json().avatarCards), ['av:expr_rich']);

    // Saving deck without avatarCards preserves existing
    await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/deck-settings', { cols: 5, rows: 4, tabs: [] });
    const dkGet2 = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/deck-settings');
    assert.deepEqual(Object.keys(dkGet2.json().avatarCards), ['av:expr_rich']);

    // Teardown on perf.avatar = false
    await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/expr', { exprId: 'hype', mode: 'toggle' });
    await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { avatar: false });
    const afterOff = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/state');
    assert.equal(afterOff.json().enabled, false);
    assert.equal(afterOff.json().activeExpr, 'neutral');
    assert.equal(afterOff.json().activeQueueSize, 0);
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/expr', { exprId: 'happy' })).status, 503);
  });

  it('6) passes static guardrails for CSP, CSS tokens, SVG templates, Electron permissions, and i18n parity', () => {
    const avHtml = fs.readFileSync(path.join(ROOT, 'public', 'avatar.html'), 'utf8');
    const avCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'avatar.css'), 'utf8');
    const obsAvHtml = fs.readFileSync(path.join(ROOT, 'public', 'obs-avatar.html'), 'utf8');
    const idxHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const dkHtml = fs.readFileSync(path.join(ROOT, 'public', 'deck.html'), 'utf8');
    const dkCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'deck.css'), 'utf8');
    const mainJs = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));

    // CSP & zero inline handlers
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(avHtml), false);
    assert.equal(/\son(click|change|input|keydown|submit|error)\s*=/i.test(avHtml), false);
    assert.match(idxHtml, /id="perf-avatar"(?![^>]*on(?:change|click|input)=)/i);
    assert.match(idxHtml, /id="dash-avatar-card"(?![^>]*on(?:change|click|input)=)/i);
    assert.match(dkHtml, /id="add-av-card-btn"(?![^>]*on(?:change|click|input)=)/i);
    const dkAvModal = dkHtml.slice(dkHtml.indexOf('id="av-card-modal"'), dkHtml.indexOf('<!-- EDITOR MODE BAR -->'));
    assert.equal(/\son(click|change|input|keydown|submit|error)\s*=/i.test(dkAvModal), false);

    // Zero raw hex in avatar.css and new deck.css avatar block; zero backdrop-filter in avatar.css
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(avCss), false);
    assert.equal(/backdrop-filter/i.test(avCss), false);
    const dkAvCss = dkCss.slice(dkCss.indexOf('AVATAR DECK CARDS & VIRTUAL TAB'), dkCss.indexOf('/* ── MOBILE'));
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(dkAvCss), false);

    // obs-avatar.html guardrails
    assert.equal((obsAvHtml.match(/<script(?![^>]*\bsrc=)/gi) || []).length, 1);
    assert.equal(/innerHTML/i.test(obsAvHtml), false);
    assert.equal(/\sonerror\s*=/i.test(obsAvHtml), false);
    assert.equal(/backdrop-filter/i.test(obsAvHtml), false);

    // Starter SVG templates contract
    const tplDir = path.join(ROOT, 'public', 'assets', 'avatars', 'templates');
    const manifest = JSON.parse(fs.readFileSync(path.join(tplDir, 'manifest.json'), 'utf8'));
    assert.ok(manifest.templates.length >= 4);
    const requiredLayers = ['layer-bg-fx', 'layer-body', 'layer-head', 'layer-eyes', 'layer-mouth', 'layer-accessory', 'layer-fg-fx'];
    for (const tpl of manifest.templates) {
      const svg = fs.readFileSync(path.join(tplDir, tpl.file), 'utf8');
      for (const id of requiredLayers) assert.ok(svg.includes(`id="${id}"`), `${tpl.file} missing #${id}`);
      assert.ok(svg.includes('<style>'), `${tpl.file} missing embedded <style>`);
      assert.equal(/<script\b/i.test(svg), false);
      assert.equal(/\son[a-z]+\s*=/i.test(svg), false);
      assert.equal(/c2pa:manifest|xmlns:c2pa/i.test(svg), false);
    }

    // Electron static audit
    assert.ok(mainJs.includes('function readAvatarVoiceSource()'));
    assert.ok(mainJs.includes("perf.avatar === true && readAvatarVoiceSource() === 'local-mic'"));
    assert.equal(mainJs.includes("perf.avatar === true && readAvatarVoiceSource() === 'local-mic' &&\n          (curPath === '/avatar' || curPath === '/avatar.html')"), false);
    assert.ok(mainJs.includes("mainWindow && !mainWindow.isDestroyed() && wc === mainWindow.webContents"));
    assert.ok(mainJs.includes("permission === 'clipboard-sanitized-write'"));
    assert.ok(mainJs.includes("permission === 'clipboard-write'"));
    assert.ok(mainJs.includes("permission === 'speaker-selection'"));
    assert.ok(mainJs.includes("permission === 'media' && isLoopbackOrigin && (loadPerfSettings().avatar === true || isAudioSettingsPath)"));
    const kskUiSrc = fs.readFileSync(path.join(ROOT, 'ksk-ui.js'), 'utf8');
    assert.ok(kskUiSrc.includes('async function copyText('));
    assert.ok(kskUiSrc.includes("document.execCommand('copy')"));
    assert.ok(kskUiSrc.includes('AV_MIC_ACTIVE_KEY'));
    assert.ok(kskUiSrc.includes('setInterval('));
    assert.equal(kskUiSrc.includes('requestAnimationFrame('), false);
    assert.ok(kskUiSrc.includes('track.stop()'));
    assert.ok(kskUiSrc.includes('_avMicCtx.close()'));
    assert.ok(kskUiSrc.includes('if (!isLoopbackHost()) return { ok: false'));
    assert.ok(mainJs.includes("app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')"));
    assert.ok(mainJs.includes('backgroundThrottling: false'));
    assert.ok(kskUiSrc.includes('avatarMic:'));
    assert.ok(kskUiSrc.includes('_avMicSeq'));
    assert.ok(kskUiSrc.includes("_avMicCtx.state === 'suspended'"));
    const avJsCheck = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'avatar.js'), 'utf8');
    assert.ok(avJsCheck.includes("getElementById('av-mic-device')?.addEventListener('change'"));
    assert.ok(avJsCheck.includes('persistVoiceSelection({ voiceSource: \'local-mic\', localMicDeviceId: devId })'));
    assert.ok(avJsCheck.includes('const prevSelected = sel.value'));

    // Global Audio Device Settings static guardrails
    const audioSec = idxHtml.slice(idxHtml.indexOf('id="audio-device-settings-section"'), idxHtml.indexOf('<!-- OBS WebSocket (v5) -->'));
    assert.equal(/\son(click|change|input|keydown|submit|error)\s*=/i.test(audioSec), false);
    const dashCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'dashboard.css'), 'utf8');
    const audioCss = dashCss.slice(dashCss.indexOf('AUDIO DEVICES SETTINGS'));
    assert.ok(audioCss.length > 0);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(audioCss), false);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', 'js', 'audio-devices.js')));
    const dashJsAudit = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'dashboard.js'), 'utf8');
    assert.ok(dashJsAudit.includes('stopSettingsMicTest'));
    assert.ok(dashJsAudit.includes('t.stop()'));
    assert.ok(dashJsAudit.includes('_setMicCtx.close()'));

    // i18n parity & informal "kamu"
    const idKeys = Object.keys(idLang).sort();
    const enKeys = Object.keys(enLang).sort();
    assert.deepEqual(idKeys, enKeys);
    const avPrefixes = ['nav_avatar_', 'shell_obs_avatar', 'av_', 'perf_avatar_', 'deck_focus_avatar', 'deck_avatar_'];
    for (const k of idKeys) {
      if (avPrefixes.some((p) => k.startsWith(p))) {
        assert.ok(idLang[k].trim().length > 0 && enLang[k].trim().length > 0);
        assert.equal(/\banda\b/i.test(idLang[k]), false, `Use "kamu" instead of "Anda" in ${k}`);
      }
    }
    const avJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'avatar.js'), 'utf8');
    const dashJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'dashboard.js'), 'utf8');
    const dkJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'deck.js'), 'utf8');
    const usedKeys = new Set([
      ...[...avHtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]),
      ...[...avHtml.matchAll(/data-i18n-ph="([^"]+)"/g)].map((m) => m[1]),
      ...[...idxHtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]),
      ...[...dkHtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]),
      ...[...avJs.matchAll(/\btAv\(\s*'([^']+)'/g)].map((m) => m[1]),
      ...[...dashJs.matchAll(/\btDash\(\s*'([^']+)'/g)].map((m) => m[1]),
      ...[...dkJs.matchAll(/\btDeck\(\s*'([^']+)'/g)].map((m) => m[1]),
    ]);
    for (const k of usedKeys) {
      assert.ok(k in idLang, `Missing key in lang/id.json: ${k}`);
      assert.ok(k in enLang, `Missing key in lang/en.json: ${k}`);
    }

    // AI Character Prompt Generator modal markup exists with zero inline handlers
    assert.match(avHtml, /id="av-prompt-modal"/);
    assert.match(avHtml, /id="av-open-prompt-btn"/);
    assert.match(avHtml, /id="av-import-svg-btn"/);
    const promptModalBlock = avHtml.slice(avHtml.indexOf('id="av-prompt-modal"'), avHtml.indexOf('<script src="/socket.io/socket.io.js">'));
    assert.equal(/\son(click|change|input|keydown|submit|error)\s*=/i.test(promptModalBlock), false);
    assert.equal(/<script\b/i.test(promptModalBlock), false);
  });

  it('7) sanitizes user-imported SVG templates, enforces LAN/disabled gates, and resets active template on delete', async () => {
    const starterDir = path.join(ROOT, 'public', 'assets', 'avatars', 'templates');
    const starterManifest = JSON.parse(fs.readFileSync(path.join(starterDir, 'manifest.json'), 'utf8'));
    for (const tpl of starterManifest.templates) {
      const raw = fs.readFileSync(path.join(starterDir, tpl.file), 'utf8');
      const res = avatarUtils.sanitizeUserSvgTemplate(raw);
      assert.equal(res.ok, true, `Starter template failed sanitizer: ${tpl.file} -> ${res.error}`);
      assert.match(res.svg, /^<svg\b[^>]*class="[^"]*\bav\b[^"]*"/i);
    }

    // Dirty SVG with dangerous tags, handlers, external href, @import, url(), backdrop-filter, c2pa
    const dirtySvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:c2pa="http://c2pa.org/manifest" viewBox="0 0 512 512" onload="alert(1)">
  <metadata><c2pa:manifest>secret</c2pa:manifest></metadata>
  <style>
    @import url("https://evil.example/a.css");
    svg.av { --av-skin: #ffe0cc; --av-hair: #112233; --av-outfit: #224466; --av-accent: #ffaa00; --av-eye: #00aaee; --av-outline: #121212; }
    .x { background: url(https://evil.example/x.png); backdrop-filter: blur(4px); }
  </style>
  <script>alert('xss')</script>
  <foreignObject width="10" height="10"><div>bad</div></foreignObject>
  <image href="https://evil.example/img.png" />
  <g id="layer-bg-fx"><a href="javascript:alert(1)"><circle cx="10" cy="10" r="5" onclick="evil()"/></a></g>
  <g id="layer-body"></g>
  <g id="layer-head"><use href="#layer-body"/><use href="https://evil.example/u.svg#x"/></g>
  <g id="layer-eyes"></g>
  <g id="layer-mouth"></g>
  <g id="layer-accessory"></g>
  <g id="layer-fg-fx"></g>
</svg>`;
    const cleanRes = avatarUtils.sanitizeUserSvgTemplate(dirtySvg);
    assert.equal(cleanRes.ok, true);
    assert.match(cleanRes.svg, /^<svg\b[^>]*class="av"/i);
    assert.equal(/<script|<foreignObject|<image|<metadata|c2pa|@import|backdrop-filter|\son[a-z]+\s*=|javascript:|https:\/\/evil\.example/i.test(cleanRes.svg), false);
    assert.ok(cleanRes.svg.includes('href="#layer-body"'));
    assert.equal(cleanRes.defaultColors.hair, '#112233');
    assert.equal(cleanRes.defaultColors.accent, '#ffaa00');

    // Reject missing required layers, non-SVG, and oversize > 512 KB
    const missRes = avatarUtils.sanitizeUserSvgTemplate('<svg viewBox="0 0 10 10"><g id="layer-head"></g></svg>');
    assert.equal(missRes.ok, false);
    assert.equal(missRes.status, 400);
    assert.ok(Array.isArray(missRes.missingLayers) && missRes.missingLayers.length === 6);

    const nonSvg = avatarUtils.sanitizeUserSvgTemplate('<html><body>nope</body></html>');
    assert.equal(nonSvg.ok, false);
    assert.equal(nonSvg.status, 400);

    const bigSvg = '<svg viewBox="0 0 512 512">' + ' '.repeat(513 * 1024) + '</svg>';
    const bigRes = avatarUtils.sanitizeUserSvgTemplate(bigSvg);
    assert.equal(bigRes.ok, false);
    assert.equal(bigRes.status, 413);

    // Server flow: 503 when OFF
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { avatar: false })).status, 200);
    const impOff = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/templates/import', { name: 'OffTest', svg: dirtySvg });
    assert.equal(impOff.status, 503);
    assert.equal(impOff.json().code, 'AVATAR_DISABLED');

    // Turn ON and import via JSON + multipart
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { avatar: true })).status, 200);
    const impJson = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/templates/import', { name: 'Oyen AI', svg: dirtySvg });
    assert.equal(impJson.status, 200);
    const tpl1 = impJson.json().template;
    assert.match(tpl1.id, /^user-oyen-ai-/);
    assert.equal(tpl1.isCustomTemplate, true);
    assert.equal(tpl1.url, `/avatar-templates/${tpl1.file}`);

    const mpSvg = buildMultipartFile('file', 'kucing-custom.svg', 'image/svg+xml', Buffer.from(dirtySvg, 'utf8'));
    const impMp = await rawReq('127.0.0.1', offCtx.port, 'POST', '/api/avatar/templates/import', mpSvg);
    assert.equal(impMp.status, 200);
    const tpl2 = impMp.json().template;

    // Merged template list + served read-only SVG with nosniff + traversal guard
    const listRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/avatar/templates');
    assert.equal(listRes.status, 200);
    const ids = listRes.json().templates.map((t) => t.id);
    assert.ok(ids.includes('gamer-hoodie-cozy'));
    assert.ok(ids.includes(tpl1.id));
    assert.ok(ids.includes(tpl2.id));

    const svgServed = await rawReq('127.0.0.1', offCtx.port, 'GET', tpl1.url);
    assert.equal(svgServed.status, 200);
    assert.equal(svgServed.headers['x-content-type-options'], 'nosniff');
    assert.match(String(svgServed.headers['content-type'] || ''), /image\/svg\+xml/i);
    assert.equal(/<script/i.test(svgServed.text), false);

    const svgTrav = await rawReq('127.0.0.1', offCtx.port, 'GET', '/avatar-templates/..%2Favatar_settings.json');
    assert.ok(svgTrav.status === 400 || svgTrav.status === 403);

    // Set tpl1 as active, then delete it -> templateId resets to gamer-hoodie-cozy and file removed
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/avatar/settings', { templateId: tpl1.id })).status, 200);
    const del1 = await httpJson('127.0.0.1', offCtx.port, 'DELETE', `/api/avatar/templates/${tpl1.id}`);
    assert.equal(del1.status, 200);
    assert.equal(del1.json().settings.templateId, 'gamer-hoodie-cozy');
    assert.equal(fs.existsSync(path.join(offCtx.userDataDir, 'avatar_templates', tpl1.file)), false);
    assert.equal((await httpJson('127.0.0.1', offCtx.port, 'DELETE', `/api/avatar/templates/${tpl2.id}`)).status, 200);

    // LAN security checks
    if (lanCtx) {
      const cookie = { Cookie: `ksk_lan=${TEST_TOKEN}` };
      const lanImp = await httpJson('127.0.0.1', lanCtx.port, 'POST', '/api/avatar/templates/import', { name: 'LanSvg', svg: dirtySvg });
      assert.equal(lanImp.status, 200);
      const lt = lanImp.json().template;

      // Without cookie -> 403
      assert.equal((await httpJson(lanIP, lanCtx.port, 'GET', '/api/avatar/templates')).status, 403);
      assert.equal((await rawReq(lanIP, lanCtx.port, 'GET', lt.url)).status, 403);

      // With valid ksk_lan cookie -> read allowed, import/delete denied
      assert.equal((await httpJson(lanIP, lanCtx.port, 'GET', '/api/avatar/templates', null, cookie)).status, 200);
      const lanSvg = await rawReq(lanIP, lanCtx.port, 'GET', lt.url, { headers: cookie });
      assert.equal(lanSvg.status, 200);
      assert.equal(lanSvg.headers['x-content-type-options'], 'nosniff');
      assert.equal((await httpJson(lanIP, lanCtx.port, 'POST', '/api/avatar/templates/import', { name: 'Hack', svg: dirtySvg }, cookie)).status, 403);
      assert.equal((await httpJson(lanIP, lanCtx.port, 'DELETE', `/api/avatar/templates/${lt.id}`, null, cookie)).status, 403);

      // Cleanup
      await httpJson('127.0.0.1', lanCtx.port, 'DELETE', `/api/avatar/templates/${lt.id}`);
    }
  });
});
