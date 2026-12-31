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
const zlib = require('node:zlib');

const donationUtils = require('../lib/donation-utils.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const TEST_TOKEN = 'f1e2d3c4b5a69788f1e2d3c4b5a69788f1e2d3c4b5a69788f1e2d3c4b5a69788';
const SECRET_SAWERIA_URL = 'https://saweria.co/widgets/alert?streamKey=supersecretkey999&mode=dark';
const SECRET_SOCIABUZZ_URL = 'https://sociabuzz.com/tribe/overlay/alert/abcdef1234567890';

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

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildRawZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const dataBuf = Buffer.isBuffer(e.content) ? e.content : Buffer.from(e.content, 'utf8');
    const compBuf = zlib.deflateRawSync(dataBuf);
    const crc = crc32(dataBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(dataBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, compBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(dataBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

function buildMultipartZip(zipBuf) {
  const boundary = '----KSKDonTestBoundary' + Date.now();
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="backup"; filename="backup.zip"\r\nContent-Type: application/zip\r\n\r\n`),
    zipBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    body,
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': String(body.length) },
  };
}

async function startServer({ lanEnabled = false } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-donations-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  if (lanEnabled) {
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: TEST_TOKEN }, null, 2)
    );
  }

  const port = await getFreePort();
  let stdout = '';
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      ELECTRON: '1',
      PORT: String(port),
      USER_DATA_DIR: userDataDir,
      ASSETS_DIR_OVERRIDE: assetsDir,
      KSK_FORK_T0: String(Date.now()),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
  await waitForServer(port, proc);

  return {
    port,
    userDataDir,
    getStdout: () => stdout,
    stop: async () => {
      if (proc.exitCode === null) {
        await new Promise((resolve) => {
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(resolve, 2000);
        });
      }
      await new Promise((r) => setTimeout(r, 150));
      try { fs.rmSync(rootDir, { recursive: true, force: true }); } catch {}
    },
  };
}

describe('Local Donations (Saweria & SociaBuzz)', () => {
  let offCtx;
  let lanCtx;

  before(async () => {
    offCtx = await startServer({ lanEnabled: false });
    if (lanIP) lanCtx = await startServer({ lanEnabled: true });
  });

  after(async () => {
    if (offCtx) await offCtx.stop();
    if (lanCtx) await lanCtx.stop();
  });

  it('1) defaults perf.donations to false, reports donationsMs === 0, and blocks action endpoints with 503', async () => {
    const perfRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/perf-settings');
    assert.equal(perfRes.status, 200);
    assert.equal(perfRes.json().donations, false);

    const startupLine = offCtx.getStdout().split(/\r?\n/).find((l) => l.startsWith('[startup] {'));
    assert.ok(startupLine, 'Missing [startup] line');
    const marks = JSON.parse(startupLine.slice('[startup] '.length));
    assert.equal(marks.donationsMs, 0);
    assert.ok(marks.lazyModules.includes('donations'));

    const statusRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/donations/status');
    assert.equal(statusRes.status, 200);
    const st = statusRes.json();
    assert.equal(st.enabled, false);
    assert.equal(st.estimatedRamMb.display, 0);
    assert.equal('overlayUrl' in st.platforms.saweria, false);

    for (const [m, p, payload] of [
      ['POST', '/api/donations/test', { platform: 'saweria' }],
      ['POST', '/api/donations/reconnect', { platform: 'all' }],
      ['POST', '/api/donations/fallback', { platform: 'saweria' }],
    ]) {
      const r = await httpJson('127.0.0.1', offCtx.port, m, p, payload);
      assert.equal(r.status, 503, `Expected 503 for ${m} ${p}`);
      assert.equal(r.json().code, 'DONATIONS_DISABLED');
    }
  });

  it('2) validates URL allowlist, masks URLs, enforces sentinel rules, and clears with empty string', async () => {
    // Reject masked sentinel when no URL is saved yet
    const maskedEmpty = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      saweria: { overlayUrl: '********' },
    });
    assert.equal(maskedEmpty.status, 400);

    const badUrls = [
      'http://saweria.co/widgets/alert?streamKey=x',
      'file:///C:/Windows/win.ini',
      'javascript:alert(1)',
      'https://127.0.0.1/widgets/alert',
      'https://user:pass@saweria.co/widgets/alert',
      'https://saweria.co:8443/widgets/alert',
      'https://saweria.co.evil.com/widgets/alert',
      'https://evil-sociabuzz.com/alert',
    ];
    for (const bad of badUrls) {
      const r = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
        saweria: { overlayUrl: bad },
      });
      assert.equal(r.status, 400, `Expected 400 for ${bad}`);
    }

    const saveRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      saweria: { mode: 'local_bridge', overlayUrl: SECRET_SAWERIA_URL, autoFallbackToEmbed: true },
      sociabuzz: { mode: 'off', overlayUrl: SECRET_SOCIABUZZ_URL },
      inGameDisplay: 'piggyback_chat',
    });
    assert.equal(saveRes.status, 200);
    const savedMasked = saveRes.json().settings.saweria.overlayUrl;
    assert.ok(savedMasked.includes('********'));
    assert.equal(savedMasked.includes('supersecretkey999'), false);
    assert.equal(saveRes.json().settings.saweria.hasUrl, true);
    assert.ok(saveRes.json().settings.sociabuzz.overlayUrl.includes('********'));
    assert.equal(saveRes.json().settings.sociabuzz.overlayUrl.includes('abcdef1234567890'), false);

    // GET must also mask URLs
    const getRes = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/donations/settings');
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json().saweria.overlayUrl.includes('supersecretkey999'), false);
    assert.equal(getRes.json().sociabuzz.overlayUrl.includes('abcdef1234567890'), false);

    // Sentinel literal & exact masked URL preserve saved URL on disk
    const keep1 = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      saweria: { overlayUrl: '********' },
      sociabuzz: { overlayUrl: getRes.json().sociabuzz.overlayUrl },
    });
    assert.equal(keep1.status, 200);
    const disk = JSON.parse(fs.readFileSync(path.join(offCtx.userDataDir, 'donation_settings.json'), 'utf8'));
    assert.equal(disk.saweria.overlayUrl, SECRET_SAWERIA_URL);
    assert.equal(disk.sociabuzz.overlayUrl, SECRET_SOCIABUZZ_URL);

    // Empty string clears URL
    const clearRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      sociabuzz: { overlayUrl: '' },
    });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.json().settings.sociabuzz.hasUrl, false);
  });

  it('3) locks /api/donations/* from LAN, excludes donation_settings.json from backup/restore, and keeps overlay-config clean', async () => {
    // Backup must not include donation_settings.json or raw key
    const backupRes = await rawReq('127.0.0.1', offCtx.port, 'GET', '/api/backup');
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.buf.includes(Buffer.from('donation_settings.json')), false);
    assert.equal(backupRes.buf.includes(Buffer.from('supersecretkey999')), false);

    // Restore must reject config/donation_settings.json
    const badZip = buildRawZip([
      { name: 'config/donation_settings.json', content: JSON.stringify({ saweria: { overlayUrl: 'https://saweria.co/x' } }) },
    ]);
    const mp = buildMultipartZip(badZip);
    const restoreRes = await rawReq('127.0.0.1', offCtx.port, 'POST', '/api/restore', mp);
    assert.equal(restoreRes.status, 400);

    if (!lanIP || !lanCtx) return;
    const cookieHeaders = { Host: `${lanIP}:${lanCtx.port}`, Cookie: `ksk_lan=${TEST_TOKEN}` };
    const denied = [
      ['GET', '/api/donations/settings'],
      ['POST', '/api/donations/settings'],
      ['GET', '/api/donations/status'],
      ['POST', '/api/donations/test'],
      ['POST', '/api/donations/reconnect'],
      ['POST', '/api/donations/fallback'],
    ];
    for (const [m, p] of denied) {
      const r = await httpJson(lanIP, lanCtx.port, m, p, m === 'POST' ? {} : null, cookieHeaders);
      assert.equal(r.status, 403, `Expected LAN 403 for ${m} ${p}`);
    }

    const noCookie = await rawReq(lanIP, lanCtx.port, 'GET', '/api/live/overlay-config', {
      headers: { Host: `${lanIP}:${lanCtx.port}` },
    });
    assert.equal(noCookie.status, 403);

    const okCfg = await rawReq(lanIP, lanCtx.port, 'GET', '/api/live/overlay-config', { headers: cookieHeaders });
    assert.equal(okCfg.status, 200);
    const cfg = okCfg.json();
    assert.equal(typeof cfg.donationInChatOverlay, 'boolean');
    assert.equal('saweria' in cfg, false);
    assert.equal('sociabuzz' in cfg, false);
    assert.equal('overlayUrl' in cfg, false);
  });

  it('4) runs donation parsing, tiered triggers with cooldown, OBS offline guard, fallback, dedup/rate-limit, and teardown', async () => {
    const parsed = donationUtils.parseDonationText('saweria', 'Raka baru saja mengirim Rp50.000: Semangat!');
    assert.equal(parsed.ok, true);
    assert.equal(parsed.amount, 50000);
    assert.equal(parsed.amountFormatted, 'Rp50.000');
    assert.equal(donationUtils.parseIdrAmount('Rp 100.000,00'), 100000);

    // Saweria default alert formats without explicit "Rp" prefix
    const parsedNoRp = donationUtils.parseDonationText('saweria', 'Someguy baru saja memberikan 10.000 Ini pesan test');
    assert.equal(parsedNoRp.ok, true);
    assert.equal(parsedNoRp.user, 'Someguy');
    assert.equal(parsedNoRp.amount, 10000);
    assert.equal(parsedNoRp.amountFormatted, 'Rp10.000');
    assert.equal(parsedNoRp.message, 'Ini pesan test');

    const parsedEn = donationUtils.parseDonationText('saweria', 'Someguy just gave 25,000 Mantap!');
    assert.equal(parsedEn.ok, true);
    assert.equal(parsedEn.amount, 25000);
    assert.equal(parsedEn.message, 'Mantap!');

    // Enable donations + configure tiered triggers + OBS trigger while OBS is offline
    const onRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { donations: true });
    assert.equal(onRes.status, 200);

    const setRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      saweria: { mode: 'local_bridge', overlayUrl: SECRET_SAWERIA_URL },
      inGameDisplay: 'piggyback_chat',
      triggers: [
        { id: 'low', enabled: true, platform: 'any', minAmount: 10000, actionType: 'media', target: 'low.mp3', cooldownMs: 5000 },
        { id: 'high', enabled: true, platform: 'saweria', minAmount: 50000, actionType: 'media', target: 'high.mp3', cooldownMs: 5000 },
        { id: 'obs', enabled: true, platform: 'any', minAmount: 25000, actionType: 'obs-scene', obsPayload: { type: 'switch-scene', sceneName: 'BRB' }, cooldownMs: 5000 },
      ],
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json().settings.donationInChatOverlay, true);

    const ovCfg = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/live/overlay-config');
    assert.equal(ovCfg.json().donationInChatOverlay, true);

    // First 50k test: highest media rule ('high') wins, 'obs' is safely skipped (disabled/offline)
    const t1 = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/test', {
      platform: 'saweria',
      user: 'Sultan',
      amount: 50000,
      message: 'Gas!',
    });
    assert.equal(t1.status, 200);
    assert.equal(t1.json().alert.amountFormatted, 'Rp50.000');
    assert.equal(t1.json().alert.inChatOverlay, true);
    assert.deepEqual(t1.json().triggers.executed.map((x) => x.id), ['high']);
    assert.equal(t1.json().triggers.skipped.some((x) => x.id === 'obs' && (x.reason === 'obs_disabled' || x.reason === 'obs_offline')), true);

    // Second 50k test while 'high' is on cooldown: falls back to 'low'
    const t2 = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/test', {
      platform: 'saweria',
      user: 'Sultan2',
      amount: 50000,
      message: 'Gas lagi!',
    });
    assert.equal(t2.status, 200);
    assert.deepEqual(t2.json().triggers.executed.map((x) => x.id), ['low']);

    // Fallback switches local_bridge -> official_embed
    const fbRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/fallback', { platform: 'saweria' });
    assert.equal(fbRes.status, 200);
    assert.equal(fbRes.json().settings.saweria.mode, 'official_embed');
    assert.equal(fbRes.json().settings.donationInChatOverlay, false);

    // In official_embed mode, local triggers must NOT run automatically (anti-double-audio)
    const tEmbed = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/test', {
      platform: 'saweria',
      user: 'EmbedUser',
      amount: 50000,
      message: 'Tes embed',
    });
    assert.equal(tEmbed.status, 200);
    assert.equal(tEmbed.json().alert.inChatOverlay, false);
    assert.equal(tEmbed.json().triggers.executed.length, 0);

    // Unit-check checkDonationRateAndDedup extracted from server.js
    const srvSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const rdStart = srvSrc.indexOf('function checkDonationRateAndDedup(');
    const rdEnd = srvSrc.indexOf('async function executeObsActionForTrigger(');
    const ctx = vm.createContext({
      Map, Set, Date, String, Number, Array,
      _donationRateWindows: new Map(),
      _donationDedupKeys: new Map(),
      DONATION_RATE_WINDOW_MS: 5000,
      DONATION_RATE_MAX: 3,
      DONATION_DEDUP_MAX: 10,
    });
    vm.runInContext(`${srvSrc.slice(rdStart, rdEnd)}\nglobalThis.__check = checkDonationRateAndDedup;`, ctx);
    assert.equal(ctx.__check('saweria', 'fp1', 1000).allowed, true);
    assert.equal(ctx.__check('saweria', 'fp1', 1001).reason, 'duplicate');
    assert.equal(ctx.__check('saweria', 'fp2', 1002).allowed, true);
    assert.equal(ctx.__check('saweria', 'fp3', 1003).allowed, true);
    assert.equal(ctx.__check('saweria', 'fp4', 1004).reason, 'rate_limit');
    // After 4s TTL + 5s rate window, identical test alert is allowed again
    assert.equal(ctx.__check('saweria', 'fp1', 6500).allowed, true);

    // Disabling perf.donations tears down and restores 503 gate
    const offRes = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', { donations: false });
    assert.equal(offRes.status, 200);
    const stOff = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/donations/status');
    assert.equal(stOff.json().enabled, false);
    const testOff = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/test', { platform: 'saweria' });
    assert.equal(testOff.status, 503);
    assert.equal(testOff.json().code, 'DONATIONS_DISABLED');

    // Alert audio master volume, mute, monitor, and per-alert volume clamping
    const ttAud = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/tiktok/settings', {
      alertAudio: { masterVolume: 140, muted: true, localMonitor: true },
      followAlert: { enabled: true, sound: '', volume: -15, animation: 'pop', message: 'Hi {user}' },
    });
    assert.equal(ttAud.status, 200);
    const ttGet = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/tiktok/settings');
    assert.deepEqual(ttGet.json().alertAudio, { masterVolume: 100, muted: true, localMonitor: true });
    assert.equal(ttGet.json().followAlert.volume, 0);

    const ytAud = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/youtube/settings', {
      superChatAlert: { enabled: true, sound: '', volume: 65, animation: 'pop', message: 'SC' },
      membershipAlert: { enabled: true, sound: '', volume: 180, animation: 'pop', message: 'Mem' },
    });
    assert.equal(ytAud.status, 200);
    assert.equal(ytAud.json().settings.superChatAlert.volume, 65);
    assert.equal(ytAud.json().settings.membershipAlert.volume, 100);

    const donAud = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/donations/settings', {
      alertStyle: { volume: 55, durationMs: 5500, animation: 'pop', sound: '' },
    });
    assert.equal(donAud.status, 200);
    assert.equal(donAud.json().settings.alertStyle.volume, 55);

    // Safe RAM saver perf settings defaults & persistence
    const pDef = await httpJson('127.0.0.1', offCtx.port, 'GET', '/api/perf-settings');
    assert.equal(pDef.json().disableGpu, false);
    assert.equal(pDef.json().unloadWindowOnTray, true);
    const pSet = await httpJson('127.0.0.1', offCtx.port, 'POST', '/api/perf-settings', {
      disableGpu: true,
      unloadWindowOnTray: false,
    });
    assert.equal(pSet.status, 200);
    assert.equal(pSet.json().settings.disableGpu, true);
    assert.equal(pSet.json().settings.unloadWindowOnTray, false);
  });

  it('5) passes static Electron sandbox, mute-before-loadURL, and preload isolation audit', () => {
    const mainSrc = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
    const bridgeCode = fs.readFileSync(path.join(ROOT, 'electron', 'preload-donation-bridge.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const preloadSrc = fs.readFileSync(path.join(ROOT, 'electron', 'preload.js'), 'utf8');

    assert.equal(/contextBridge|require\(['"](?:fs|path|child_process|shell|http|https)['"]\)/.test(bridgeCode), false);
    assert.ok(bridgeCode.includes("ipcRenderer.send('donation-bridge-event'"));
    assert.ok(bridgeCode.includes('createTreeWalker'));
    assert.ok(bridgeCode.includes("'SCRIPT'"));
    assert.ok(mainSrc.includes("DONATION_EMBED_PARTITION = 'ksk-donations-embed'"));
    assert.ok(mainSrc.includes("DONATION_BRIDGE_PARTITION = 'ksk-donations-bridge'"));
    assert.equal(/persist:ksk-donations/.test(mainSrc), false);
    assert.ok(mainSrc.includes('backgroundThrottling: false'));
    assert.ok(mainSrc.includes('preload: undefined'));
    assert.ok(mainSrc.includes("preload: path.join(__dirname, 'preload-donation-bridge.js')"));
    assert.ok(mainSrc.includes('allowRunningInsecureContent: false'));
    assert.ok(mainSrc.includes('webviewTag: false'));
    assert.ok(mainSrc.includes('setPermissionRequestHandler'));
    assert.ok(mainSrc.includes("setWindowOpenHandler(() => ({ action: 'deny' }))"));
    assert.ok(mainSrc.includes("win.webContents.on('will-navigate'"));
    assert.ok(mainSrc.includes("win.webContents.on('will-redirect'"));
    assert.ok(mainSrc.includes('event.sender !== entry.win.webContents'));
    assert.ok(mainSrc.includes("type: 'donation-event'"));
    assert.ok(mainSrc.includes("type: 'donation-bounds-update'"));
    assert.ok(mainSrc.includes("typeof data.schemaVersion !== 'number'"));
    assert.ok(mainSrc.includes("'get-overlay-states'"));
    assert.ok(mainSrc.includes("'overlay-state-changed'"));
    assert.ok(mainSrc.includes('forceReload'));
    assert.ok(mainSrc.includes('app.disableHardwareAcceleration()'));
    assert.ok(mainSrc.includes('shouldKeepMainWindowAliveOnTray'));
    assert.ok(mainSrc.includes('unloadWindowOnTray'));
    assert.ok(mainSrc.includes('Buka UI di Browser'));

    const muteIdx = mainSrc.indexOf('win.webContents.setAudioMuted(true);');
    const loadIdx = mainSrc.indexOf('win.loadURL(cfg.overlayUrl)', muteIdx);
    assert.ok(muteIdx > 0 && loadIdx > muteIdx);

    for (const m of [
      'chooseFolder', 'getConfig', 'saveConfig', 'openTextFolder', 'getLocalIP',
      'registerShortcuts', 'onShortcutTriggered', 'setShortcutEnabled', 'onShortcutStateChanged',
      'toggleOverlay', 'toggleOverlayEdit', 'setOverlayBounds', 'onOverlayEditMode',
      'toggleDonationOverlay', 'toggleDonationOverlayEdit', 'setDonationOverlayBounds', 'onDonationOverlayEditMode',
      'getOverlayStates', 'onOverlayStateChanged',
    ]) {
      assert.ok(preloadSrc.includes(`${m}:`), `Missing preload method ${m}`);
    }
  });

  it('6) passes static guardrails for CSP, CSS tokens, overlays, sprite icon, and i18n parity', () => {
    const idxHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const ttHtml = fs.readFileSync(path.join(ROOT, 'public', 'tiktok.html'), 'utf8');
    const ttCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'tiktok.css'), 'utf8');
    const sprite = fs.readFileSync(path.join(ROOT, 'public', 'icons', 'sprite.svg'), 'utf8');

    assert.match(idxHtml, /id="perf-donations"(?![^>]*on(?:change|click|input)=)/i);
    assert.match(idxHtml, /id="perf-unload-tray"(?![^>]*on(?:change|click|input)=)/i);
    assert.match(idxHtml, /id="perf-disable-gpu"(?![^>]*on(?:change|click|input)=)/i);
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(ttHtml), false);
    assert.equal(/\son(click|change|input|keydown|submit)\s*=/i.test(ttHtml), false);
    assert.ok(ttHtml.includes('id="tgl-ig-overlay"'));
    assert.ok(ttHtml.includes('id="tgl-don-overlay"'));
    for (const id of ['alert-master-vol', 'tgl-alert-mute', 'tgl-alert-monitor', 'follow-vol', 'yt-sc-vol', 'yt-mem-vol', 'don-alert-vol']) {
      assert.ok(ttHtml.includes(`id="${id}"`), `Missing alert audio control #${id}`);
    }

    const donCssIdx = ttCss.indexOf('LOCAL DONATIONS (PHASE 3');
    assert.ok(donCssIdx > 0);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(ttCss.slice(donCssIdx)), false);
    assert.ok(sprite.includes('<symbol id="coins"'));

    for (const rel of ['public/overlay-donation.html', 'public/obs-alerts.html', 'public/overlay-chat.html', 'public/obs-chat.html']) {
      const h = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.equal((h.match(/<script(?![^>]*\bsrc=)/gi) || []).length, 1, `${rel} must keep exact 1 inline script`);
      assert.equal(/innerHTML/i.test(h), false, `${rel} must not use innerHTML`);
      assert.equal(/\sonerror\s*=/i.test(h), false, `${rel} must not use inline onerror`);
      assert.equal(/backdrop-filter/i.test(h), false, `${rel} must not use backdrop-filter`);
    }
    const obsChatHtml = fs.readFileSync(path.join(ROOT, 'public', 'obs-chat.html'), 'utf8');
    const ovChatHtml = fs.readFileSync(path.join(ROOT, 'public', 'overlay-chat.html'), 'utf8');
    const themesCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'chat-themes.css'), 'utf8');
    assert.ok(obsChatHtml.includes("socket.on('live-alert'"));
    assert.ok(obsChatHtml.includes('donationInChatOverlay'));
    assert.equal(/backdrop-filter/i.test(themesCss.replace(/\/\*[\s\S]*?\*\//g, '')), false);
    assert.ok(obsChatHtml.includes('/css/chat-themes.css'));
    assert.ok(ovChatHtml.includes('/css/chat-themes.css'));
    assert.ok(ttHtml.includes('/css/chat-themes.css'));
    assert.ok(themesCss.includes('--gb-bg:'), 'gift-banner must use --gb-* CSS custom properties');
    for (const t of ['gelembung', 'bubble', 'anime', 'pixel', 'cozy', 'awan', 'jelly', 'kucing', 'kapur', 'tempel', 'renda', 'rebel', 'obrolan', 'retro', 'novel', 'neon', 'tegas', 'memo', 'papan', 'oyen', 'struk', 'karcis', 'radio', 'jemuran', 'paket', 'paketdata']) {
      assert.ok(themesCss.includes(`[data-theme="${t}"] .gift-banner`), `Missing theme-matched gift-banner for ${t}`);
    }
    for (const t of ['awan', 'jelly', 'kucing', 'kapur', 'tempel', 'renda', 'rebel', 'obrolan', 'retro', 'novel', 'neon', 'tegas', 'memo', 'papan', 'oyen', 'struk', 'karcis', 'radio', 'jemuran', 'paket', 'paketdata']) {
      assert.ok(themesCss.includes(`[data-theme="${t}"]`), `Missing theme ${t} in chat-themes.css`);
      assert.ok(ttHtml.includes(`data-theme="${t}"`), `Missing theme button ${t} in tiktok.html`);
    }
    assert.ok(obsChatHtml.includes('id="gift-tray"') && obsChatHtml.includes('showPinnedGift'));
    assert.equal(obsChatHtml.includes("addMsg('gift'"), false);
    assert.ok(ovChatHtml.includes('id="gift-tray"') && ovChatHtml.includes('showPinnedGift'));
    assert.equal(ovChatHtml.includes("addMsg('gift'"), false);
    assert.equal(ovChatHtml.includes("setAttribute('data-theme'"), false);
    assert.ok(ttHtml.includes('id="btn-copy-obs-chat"') && ttHtml.includes('data-w="400"'));

    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
    assert.deepEqual(Object.keys(idLang).sort(), Object.keys(enLang).sort());
    for (const k of Object.keys(idLang)) {
      if (k.startsWith('don_') || k.startsWith('perf_donations_')) {
        assert.ok(typeof idLang[k] === 'string' && idLang[k].trim().length > 0, `Empty id key: ${k}`);
        assert.ok(typeof enLang[k] === 'string' && enLang[k].trim().length > 0, `Empty en key: ${k}`);
        assert.equal(/\banda\b/i.test(idLang[k]), false, `Use "kamu" instead of "Anda" in ${k}`);
      }
    }

    const usedKeys = new Set([
      ...[...ttHtml.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g)].map((m) => m[1]),
      ...[...idxHtml.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]),
    ]);
    for (const key of usedKeys) {
      assert.ok(key in idLang, `Missing key in id.json: ${key}`);
      assert.ok(key in enLang, `Missing key in en.json: ${key}`);
    }
  });
});
