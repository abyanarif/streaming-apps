'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const TEST_TOKEN = 'c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4';
const SECRET_PW = 'super-secret-obs-pw-99';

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

function waitForServer(host, port, proc, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (proc.exitCode !== null) {
        return reject(new Error(`Server exited early with code ${proc.exitCode}`));
      }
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

async function startServer({ lanEnabled = false, seedFiles = {} } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-obs-ws-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  if (lanEnabled) {
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: TEST_TOKEN }, null, 2)
    );
  }
  for (const [rel, content] of Object.entries(seedFiles)) {
    const full = path.join(userDataDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }

  const port = await getFreePort();
  let stdout = '';
  let stderr = '';
  const proc = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      ELECTRON: '1',
      PORT: String(port),
      USER_DATA_DIR: userDataDir,
      ASSETS_DIR_OVERRIDE: assetsDir,
      KSK_SKIP_WIN_DIAG: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', d => { stdout += d.toString(); });
  proc.stderr.on('data', d => { stderr += d.toString(); });

  const listenHost = lanEnabled ? (lanIP || '127.0.0.1') : '127.0.0.1';
  await waitForServer(listenHost, port, proc);

  return {
    port,
    userDataDir,
    getLogs: () => ({ stdout, stderr }),
    stop: async () => {
      if (proc.exitCode === null) {
        proc.kill();
        await new Promise(resolve => proc.once('exit', resolve));
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    },
  };
}

function rawReq(host, port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buf,
          text,
          json: () => JSON.parse(text),
        });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function loopJson(port, method, urlPath, payload) {
  const body = payload !== undefined ? Buffer.from(JSON.stringify(payload)) : null;
  const headers = body ? { 'Content-Type': 'application/json', 'Content-Length': String(body.length) } : {};
  return rawReq('127.0.0.1', port, method, urlPath, { headers, body });
}

function lanJson(port, method, urlPath, { cookie = null, payload } = {}) {
  const body = payload !== undefined ? Buffer.from(JSON.stringify(payload)) : null;
  const headers = { Host: `${lanIP}:${port}` };
  if (cookie) headers.Cookie = cookie;
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(body.length);
  }
  return rawReq(lanIP, port, method, urlPath, { headers, body });
}

function buildRawZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
    const crc = zlib.crc32(dataBuf) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildMultipartZip(zipBuf) {
  const boundary = '----KSKObsTestBoundary' + Date.now();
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

function extractBlock(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  const e = src.indexOf(endMarker, s + startMarker.length);
  assert.ok(s >= 0 && e > s, `Could not extract block "${startMarker}" -> "${endMarker}"`);
  return src.slice(s, e);
}

describe('OBS WebSocket (v5) & Focus Stream Deck Mode', () => {
  let offCtx;
  let lanCtx;

  before(async () => {
    offCtx = await startServer({
      lanEnabled: false,
      seedFiles: {
        'perf_settings.json': { tiktok: true, overlay: true, shortcuts: true, thumbs: true },
      },
    });
    if (lanIP) {
      lanCtx = await startServer({ lanEnabled: true });
    }
  });

  after(async () => {
    if (offCtx) await offCtx.stop();
    if (lanCtx) await lanCtx.stop();
  });

  it('1) defaults obsWebsocket to false, emits zero eager startup cost, and blocks control endpoints with 503', async () => {
    const perfRes = await loopJson(offCtx.port, 'GET', '/api/perf-settings');
    assert.equal(perfRes.status, 200);
    assert.equal(perfRes.json().obsWebsocket, false);
    assert.equal(perfRes.json().tiktok, true);

    const startupLine = offCtx.getLogs().stdout.split(/\r?\n/).find(l => l.startsWith('[startup] {'));
    assert.ok(startupLine, 'Missing [startup] JSON log');
    const marks = JSON.parse(startupLine.slice('[startup] '.length));
    assert.equal(marks.obsWebsocketMs, 0);
    assert.ok(marks.lazyModules.includes('obs-websocket-js'));

    const stateRes = await loopJson(offCtx.port, 'GET', '/api/obs-ws/state');
    assert.equal(stateRes.status, 200);
    const st = stateRes.json();
    assert.equal(st.enabled, false);
    assert.equal(st.connected, false);
    assert.deepEqual(st.scenes, []);
    assert.deepEqual(st.inputs, []);
    assert.equal(st.host, undefined);
    assert.equal(st.port, undefined);
    assert.equal(st.password, undefined);

    for (const [m, p, payload] of [
      ['POST', '/api/obs-ws/connect', {}],
      ['POST', '/api/obs-ws/disconnect', {}],
      ['POST', '/api/obs-ws/action', { type: 'save-replay' }],
      ['GET', '/api/obs-ws/scene-items?sceneName=Main', undefined],
    ]) {
      const r = await loopJson(offCtx.port, m, p, payload);
      assert.equal(r.status, 503, `${m} ${p} should return 503 when disabled`);
      assert.equal(r.json().code, 'OBS_WS_DISABLED');
    }
  });

  it('2) masks password, validates host/port & obsCards, and excludes obs_ws_settings.json from backup/restore', async () => {
    assert.equal((await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', { host: 'ws://127.0.0.1' })).status, 400);
    assert.equal((await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', { host: '127.0.0.1/bad' })).status, 400);
    assert.equal((await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', { port: 0 })).status, 400);
    assert.equal((await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', { port: 65536 })).status, 400);

    const saveRes = await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', {
      enabled: true,
      host: '127.0.0.1',
      port: 4455,
      password: SECRET_PW,
      autoConnect: true,
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.json().password, '********');
    assert.equal(saveRes.json().hasPassword, true);

    const getRes = await loopJson(offCtx.port, 'GET', '/api/obs-ws/settings');
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json().password, '********');
    assert.equal(getRes.json().hasPassword, true);

    const keepRes = await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', {
      host: 'localhost',
      port: 4456,
      password: '********',
    });
    assert.equal(keepRes.status, 200);
    const settingsFile = path.join(offCtx.userDataDir, 'obs_ws_settings.json');
    assert.equal(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).password, SECRET_PW);

    // Backup must exclude obs_ws_settings.json and raw password bytes
    const backupRes = await rawReq('127.0.0.1', offCtx.port, 'GET', '/api/backup');
    assert.equal(backupRes.status, 200);
    assert.equal(backupRes.buf.includes(Buffer.from('obs_ws_settings.json')), false);
    assert.equal(backupRes.buf.includes(Buffer.from(SECRET_PW)), false);

    // Restore must reject config/obs_ws_settings.json
    const badZip = buildRawZip([
      { name: 'config/obs_ws_settings.json', content: JSON.stringify({ password: 'hacked' }) },
    ]);
    const mp = buildMultipartZip(badZip);
    const restoreRes = await rawReq('127.0.0.1', offCtx.port, 'POST', '/api/restore', mp);
    assert.equal(restoreRes.status, 400);
    assert.equal(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).password, SECRET_PW);

    // Empty password clears password on disk
    const clearRes = await loopJson(offCtx.port, 'POST', '/api/obs-ws/settings', { password: '' });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.json().password, '');
    assert.equal(clearRes.json().hasPassword, false);
    assert.equal(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).password, '');

    // deck-settings obsCards validation and preservation
    const deckPost1 = await loopJson(offCtx.port, 'POST', '/api/deck-settings', {
      cols: 4,
      rows: 4,
      tabs: [],
      obsCards: {
        'obs:scene_main': { id: 'obs:scene_main', kind: 'obs-scene', label: 'Gameplay', sceneName: 'Main Gameplay' },
        'obs:act_mic': { id: 'obs:act_mic', kind: 'obs-action', label: 'Mic', actionType: 'toggle-mute', inputName: 'Mic/Aux' },
        'not_obs': { id: 'not_obs', kind: 'obs-scene', label: 'Invalid', sceneName: 'X' },
        'obs:bad_item': { id: 'obs:bad_item', kind: 'obs-action', label: 'Bad', actionType: 'toggle-source', sceneName: 'Main', sceneItemId: -5 },
      },
    });
    assert.equal(deckPost1.status, 200);
    const deckGet1 = await loopJson(offCtx.port, 'GET', '/api/deck-settings');
    assert.deepEqual(Object.keys(deckGet1.json().obsCards).sort(), ['obs:act_mic', 'obs:scene_main']);

    // Saving without obsCards preserves existing obsCards
    const deckPost2 = await loopJson(offCtx.port, 'POST', '/api/deck-settings', { cols: 5, rows: 4, tabs: [] });
    assert.equal(deckPost2.status, 200);
    const deckGet2 = await loopJson(offCtx.port, 'GET', '/api/deck-settings');
    assert.deepEqual(Object.keys(deckGet2.json().obsCards).sort(), ['obs:act_mic', 'obs:scene_main']);
  });

  it('3) enforces LAN allowlist and keeps OBS credentials/admin endpoints loopback-only', async () => {
    const serverSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const allowBlock = extractBlock(serverSrc, 'function isLanAllowedPath(', '// Bikin folder kalau belum ada');
    const ctx = vm.createContext({});
    vm.runInContext(`${allowBlock}\nglobalThis.__allow = isLanAllowedPath;`, ctx);
    const isLanAllowedPath = ctx.__allow;

    assert.equal(isLanAllowedPath('GET', '/api/obs-ws/state'), true);
    assert.equal(isLanAllowedPath('POST', '/api/obs-ws/action'), true);
    assert.equal(isLanAllowedPath('GET', '/api/obs-ws/settings'), false);
    assert.equal(isLanAllowedPath('POST', '/api/obs-ws/settings'), false);
    assert.equal(isLanAllowedPath('POST', '/api/obs-ws/connect'), false);
    assert.equal(isLanAllowedPath('POST', '/api/obs-ws/disconnect'), false);
    assert.equal(isLanAllowedPath('GET', '/api/obs-ws/scene-items'), false);

    if (!lanCtx) return;
    const cookie = `ksk_lan=${TEST_TOKEN}`;

    // Without cookie -> 403
    assert.equal((await lanJson(lanCtx.port, 'GET', '/api/obs-ws/state')).status, 403);
    assert.equal((await lanJson(lanCtx.port, 'POST', '/api/obs-ws/action', { payload: { type: 'save-replay' } })).status, 403);

    // With valid cookie -> state 200 (no credentials), action passes allowlist (503 when disabled)
    const stRes = await lanJson(lanCtx.port, 'GET', '/api/obs-ws/state', { cookie });
    assert.equal(stRes.status, 200);
    assert.equal(stRes.json().host, undefined);
    assert.equal(stRes.json().port, undefined);
    assert.equal(stRes.json().password, undefined);

    const actOff = await lanJson(lanCtx.port, 'POST', '/api/obs-ws/action', { cookie, payload: { type: 'save-replay' } });
    assert.equal(actOff.status, 503);

    // Enable OBS WebSocket via loopback -> LAN action now reaches handler (409 not connected)
    assert.equal((await loopJson(lanCtx.port, 'POST', '/api/perf-settings', { obsWebsocket: true })).status, 200);
    const actOn = await lanJson(lanCtx.port, 'POST', '/api/obs-ws/action', { cookie, payload: { type: 'save-replay' } });
    assert.equal(actOn.status, 409);
    assert.equal(actOn.json().code, 'OBS_NOT_CONNECTED');

    // Admin endpoints remain 403 even with valid LAN cookie
    assert.equal((await lanJson(lanCtx.port, 'GET', '/api/obs-ws/settings', { cookie })).status, 403);
    assert.equal((await lanJson(lanCtx.port, 'POST', '/api/obs-ws/settings', { cookie, payload: { host: '127.0.0.1' } })).status, 403);
    assert.equal((await lanJson(lanCtx.port, 'POST', '/api/obs-ws/connect', { cookie, payload: {} })).status, 403);
    assert.equal((await lanJson(lanCtx.port, 'POST', '/api/obs-ws/disconnect', { cookie, payload: {} })).status, 403);
    assert.equal((await lanJson(lanCtx.port, 'GET', '/api/obs-ws/scene-items?sceneName=Main', { cookie })).status, 403);
  });

  it('4) syncs OBS scene/mute state, uses haltOnFailure:false, caches lazy loader, and tears down cleanly', async () => {
    const serverSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const obsBlock = extractBlock(
      serverSrc,
      '// ── OBS WEBSOCKET (v5) INTEGRATION ──────────────────────',
      'function requireObsWsEnabled('
    );

    const emitted = [];
    const batchOpts = [];
    let lastClient = null;
    let disconnectCount = 0;
    let removeAllCount = 0;

    class FakeObsClient extends EventEmitter {
      constructor() {
        super();
        lastClient = this;
      }
      async connect() {}
      async disconnect() { disconnectCount++; }
      removeAllListeners() {
        removeAllCount++;
        return super.removeAllListeners();
      }
      async call(method) {
        if (method === 'GetSceneList') {
          return {
            currentProgramSceneName: 'Starting',
            scenes: [
              { sceneName: 'Ending', sceneIndex: 0 },
              { sceneName: 'Starting', sceneIndex: 1 },
            ],
          };
        }
        if (method === 'GetSceneTransitionList') {
          return { transitions: [{ transitionName: 'Cut' }, { transitionName: 'Fade' }] };
        }
        if (method === 'GetInputList') {
          return {
            inputs: [
              { inputName: 'Mic/Aux', inputKind: 'wasapi_input_capture' },
              { inputName: 'Camera', inputKind: 'dshow_input' },
            ],
          };
        }
        return {};
      }
      async callBatch(reqs, opts) {
        batchOpts.push(opts);
        return reqs.map(r => {
          if (r.requestData.inputName === 'Mic/Aux') {
            return { requestStatus: { result: true }, responseData: { inputMuted: false } };
          }
          return { requestStatus: { result: false, code: 604 } };
        });
      }
    }

    const perfState = { obsWebsocket: true };
    const obsSettings = { enabled: true, host: '127.0.0.1', port: 4455, password: '', autoConnect: true };
    let clearedTimers = 0;
    const realClearTimeout = clearTimeout;

    const ctx = vm.createContext({
      Promise, Error, Date, Number, String, Boolean, Object, Array, Math,
      setTimeout,
      clearTimeout: (t) => { clearedTimers++; return realClearTimeout(t); },
      net,
      fs: {
        readFileSync: () => JSON.stringify(obsSettings),
        writeFileSync: () => {},
      },
      console: { log: () => {}, error: () => {} },
      __startupMarks: {},
      OBS_WS_SETTINGS_FILE: 'mock_obs_ws.json',
      io: { emit: (ev, data) => emitted.push({ ev, data }) },
      loadPerfSettings: () => perfState,
    });

    vm.runInContext(
      `${obsBlock}
globalThis.__obs = {
  loadObsWsClass,
  connectObsWs,
  teardownObsWs,
  getObsWsPublicState,
  getObsClient: () => obsClient,
  setReconnectTimer: (t) => { obsReconnectTimer = t; },
  resetLoader: () => { ObsWebSocketCtor = null; _obsWsLoaderPromise = null; },
};`,
      ctx
    );

    const obs = ctx.__obs;

    // Lazy loader: fail resets promise, concurrent retry invokes loader once
    await assert.rejects(() => obs.loadObsWsClass(async () => { throw new Error('boom'); }), /boom/);
    let loaderCalls = 0;
    const loader = () => {
      loaderCalls++;
      return new Promise(r => setTimeout(() => r({ default: FakeObsClient }), 10));
    };
    const [c1, c2] = await Promise.all([obs.loadObsWsClass(loader), obs.loadObsWsClass(loader)]);
    assert.equal(loaderCalls, 1);
    assert.equal(c1, FakeObsClient);
    assert.equal(c2, FakeObsClient);

    // Connect -> scenes reversed & callBatch uses haltOnFailure:false skipping non-audio Camera
    await obs.connectObsWs();
    assert.deepEqual(JSON.parse(JSON.stringify(batchOpts)), [{ haltOnFailure: false }]);
    let pub = obs.getObsWsPublicState();
    assert.equal(pub.connected, true);
    assert.equal(pub.currentScene, 'Starting');
    assert.deepEqual(Array.from(pub.scenes.map(s => s.name)), ['Starting', 'Ending']);
    assert.deepEqual(JSON.parse(JSON.stringify(pub.inputs.map(i => ({ name: i.name, muted: i.muted })))), [{ name: 'Mic/Aux', muted: false }]);

    // Two-way OBS events update state and emit obs-ws-state
    emitted.length = 0;
    lastClient.emit('CurrentProgramSceneChanged', { sceneName: 'Ending' });
    lastClient.emit('SceneListChanged', { scenes: [{ sceneName: 'BRB', sceneIndex: 0 }, { sceneName: 'Gameplay', sceneIndex: 1 }] });
    lastClient.emit('InputMuteStateChanged', { inputName: 'Mic/Aux', inputMuted: true });

    pub = obs.getObsWsPublicState();
    assert.equal(pub.currentScene, 'Gameplay');
    assert.deepEqual(Array.from(pub.scenes.map(s => s.name)), ['Gameplay', 'BRB']);
    assert.equal(pub.inputs[0].muted, true);
    assert.equal(emitted.filter(e => e.ev === 'obs-ws-state').length, 3);

    // Teardown clears reconnect timer, removes listeners, disconnects, and nulls client
    const dummyTimer = setTimeout(() => {}, 60000);
    obs.setReconnectTimer(dummyTimer);
    emitted.length = 0;
    await obs.teardownObsWs('perf_disabled');
    assert.equal(obs.getObsClient(), null);
    assert.ok(clearedTimers >= 1);
    assert.ok(removeAllCount >= 1);
    assert.ok(disconnectCount >= 1);
    assert.equal(obs.getObsWsPublicState().connected, false);
    assert.deepEqual(Array.from(obs.getObsWsPublicState().scenes), []);
    assert.deepEqual(Array.from(obs.getObsWsPublicState().inputs), []);
    assert.ok(emitted.some(e => e.ev === 'obs-ws-status' && e.data.reason === 'perf_disabled'));
    assert.ok(emitted.some(e => e.ev === 'obs-ws-state' && e.data.connected === false));
  });

  it('5) passes static guardrails for i18n parity, CSP, CSS tokens, and sprite icons', () => {
    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
    const idKeys = Object.keys(idLang).sort();
    const enKeys = Object.keys(enLang).sort();
    assert.deepEqual(idKeys, enKeys, 'lang/id.json and lang/en.json key parity mismatch');

    const prefixes = ['perf_obs_ws_', 'obs_ws_', 'obs_card_', 'deck_focus_'];
    for (const key of idKeys) {
      if (prefixes.some(p => key.startsWith(p))) {
        assert.ok(typeof idLang[key] === 'string' && idLang[key].trim().length > 0, `Empty id key: ${key}`);
        assert.ok(typeof enLang[key] === 'string' && enLang[key].trim().length > 0, `Empty en key: ${key}`);
        assert.equal(/\banda\b/i.test(idLang[key]), false, `Use informal "kamu" instead of "Anda" in ${key}`);
      }
    }

    // All data-i18n and tDash/tDeck keys exist in both dictionaries
    const idxHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const dkHtml = fs.readFileSync(path.join(ROOT, 'public', 'deck.html'), 'utf8');
    const dashJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'dashboard.js'), 'utf8');
    const dkJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'deck.js'), 'utf8');

    const usedKeys = new Set([
      ...[...idxHtml.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]),
      ...[...dkHtml.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]),
      ...[...dashJs.matchAll(/\btDash\(\s*'([^']+)'/g)].map(m => m[1]),
      ...[...dkJs.matchAll(/\btDeck\(\s*'([^']+)'/g)].map(m => m[1]),
    ]);
    for (const key of usedKeys) {
      assert.ok(key in idLang, `Missing key in lang/id.json: ${key}`);
      assert.ok(key in enLang, `Missing key in lang/en.json: ${key}`);
    }

    // Zero inline handlers on new OBS / Focus Mode markup
    const obsSec = idxHtml.slice(idxHtml.indexOf('id="obs-ws-settings-section"'), idxHtml.indexOf('<!-- LAN Access -->'));
    assert.equal(/\son(click|change|input|keydown|submit)\s*=/i.test(obsSec), false);
    const dkFocusHdr = dkHtml.slice(dkHtml.indexOf('id="dk-focus-header"'), dkHtml.indexOf('<div class="dk-bar">'));
    const dkObsModal = dkHtml.slice(dkHtml.indexOf('id="obs-card-modal"'), dkHtml.indexOf('<!-- EDITOR MODE BAR -->'));
    assert.equal(/\son(click|change|input|keydown|submit)\s*=/i.test(dkFocusHdr + dkObsModal), false);

    // Zero raw hex in new CSS blocks and shell.css
    const shellCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'shell.css'), 'utf8');
    const dashCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'dashboard.css'), 'utf8');
    const dkCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'deck.css'), 'utf8');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(shellCss), false);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(dashCss.slice(dashCss.indexOf('OBS WEBSOCKET (v5) SETTINGS'))), false);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(dkCss.slice(dkCss.indexOf('OBS STATUS PILL (TOOLBAR)'), dkCss.indexOf('/* ── MOBILE'))), false);

    // Sprite symbols
    const sprite = fs.readFileSync(path.join(ROOT, 'public', 'icons', 'sprite.svg'), 'utf8');
    for (const sym of ['eye-off', 'layers', 'maximize', 'mic-off', 'minimize', 'rotate-ccw']) {
      assert.ok(sprite.includes(`id="${sym}"`), `Missing sprite symbol: ${sym}`);
    }

    // Regression guard: never write masked "********" back into #obs-ws-password input value
    assert.equal(dashJs.includes('pwEl.value = d.password'), false, 'dashboard.js must not write masked d.password into input.value');
    assert.match(idxHtml, /id="obs-ws-pw-clear-btn"(?![^>]*on(?:click|change|input)=)/i);
    assert.match(idxHtml, /id="obs-ws-pw-saved"/i);
  });
});
