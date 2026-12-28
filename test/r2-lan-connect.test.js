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

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const MAIN_JS_PATH = path.join(ROOT, 'electron', 'main.js');
const LAN_CSS_PATH = path.join(ROOT, 'public', 'css', 'pages', 'lan.css');
const SHELL_CSS_PATH = path.join(ROOT, 'public', 'css', 'shell.css');
const PAIR_JS_PATH = path.join(ROOT, 'public', 'js', 'pages', 'pair.js');
const KSK_UI_PATH = path.join(ROOT, 'ksk-ui.js');
const ID_LANG = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
const EN_LANG = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));

const TEST_TOKEN = 'f0e1d2c3b4a5968778695a4b3c2d1e0ff0e1d2c3b4a5968778695a4b3c2d1e0f';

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

async function startServer({ lanEnabled = false, lanToken = TEST_TOKEN, makeLanFileDir = false, extraEnv = {} } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r2-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const lanFile = path.join(userDataDir, 'lan_access.json');
  if (makeLanFileDir) {
    fs.mkdirSync(lanFile, { recursive: true });
  } else if (lanEnabled) {
    fs.writeFileSync(lanFile, JSON.stringify({ enabled: true, token: lanToken }, null, 2));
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
      ...extraEnv
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  proc.stdout.on('data', d => { stdout += d.toString(); });
  proc.stderr.on('data', d => { stderr += d.toString(); });

  const listenHost = lanEnabled && !makeLanFileDir ? (lanIP || '127.0.0.1') : '127.0.0.1';
  await waitForServer(listenHost, port, proc);

  return {
    port,
    rootDir,
    userDataDir,
    lanFile,
    getLogs: () => ({ stdout, stderr }),
    stop: async () => {
      if (proc.exitCode === null) {
        proc.kill();
        await new Promise(r => proc.once('exit', r));
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  };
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

function loopReq(port, method, urlPath, opts) {
  return rawReq('127.0.0.1', port, method, urlPath, opts);
}

function lanReq(port, method, urlPath, opts = {}) {
  return rawReq(lanIP, port, method, urlPath, {
    ...opts,
    headers: { Host: `${lanIP}:${port}`, ...opts.headers }
  });
}

describe('R2: Koneksi HP, pairing 6 digit, diagnostics & error pages', () => {
  let offCtx;
  let onCtx;

  before(async () => {
    offCtx = await startServer({ lanEnabled: false });
    if (lanIP) onCtx = await startServer({ lanEnabled: true, lanToken: TEST_TOKEN });
  });

  after(async () => {
    if (offCtx) await offCtx.stop();
    if (onCtx) await onCtx.stop();
  });

  it('1) diagnostics & test endpoints are loopback-only, free of secrets/paths, and guidance never recommends opening Public inbound', async () => {
    const diagRes = await loopReq(offCtx.port, 'GET', '/api/lan-diagnostics');
    assert.equal(diagRes.status, 200);
    const diag = diagRes.json();
    assert.equal(diag.ok, true);
    assert.equal(diag.enabled, false);
    assert.equal(typeof diag.networkProfile, 'string');
    assert.equal(diag.token, undefined);
    assert.equal(JSON.stringify(diag).includes(offCtx.userDataDir), false);

    if (onCtx) {
      const testRes = await loopReq(onCtx.port, 'POST', '/api/lan-test');
      assert.equal(testRes.status, 200);
      const td = testRes.json();
      assert.equal(td.listeningAll, true);
      assert.equal(td.tcpReachable, true);
      assert.equal(JSON.stringify(td).includes(TEST_TOKEN), false);
      assert.equal(JSON.stringify(td).includes(onCtx.userDataDir), false);

      const lanDiag = await lanReq(onCtx.port, 'GET', '/api/lan-diagnostics', {
        headers: { Cookie: `ksk_lan=${TEST_TOKEN}` }
      });
      assert.equal(lanDiag.status, 403);

      const lanTest = await lanReq(onCtx.port, 'POST', '/api/lan-test', {
        headers: { Cookie: `ksk_lan=${TEST_TOKEN}` }
      });
      assert.equal(lanTest.status, 403);
    }

    assert.match(ID_LANG.connect_lan_public_desc, /jangan membuka inbound/i);
    assert.match(ID_LANG.connect_lan_firewall_tip, /\.exe/i);
    assert.match(ID_LANG.connect_lan_firewall_tip, /Private/i);
    assert.match(EN_LANG.connect_lan_public_desc, /do not open inbound/i);
    assert.match(EN_LANG.connect_lan_firewall_tip, /\.exe/i);
    assert.match(EN_LANG.connect_lan_firewall_tip, /Private/i);
  });

  it('2) /api/lan-auth & /pair allow cross-site ONLY for document navigation GET/HEAD and keep CSRF intact everywhere else', {
    skip: !lanIP ? 'No LAN IP available' : undefined
  }, async () => {
    const docNavHeaders = {
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Dest': 'document',
      Accept: 'text/html'
    };

    const rAuthDoc = await lanReq(onCtx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}&redirect=/soundboard.html`, { headers: docNavHeaders });
    assert.equal(rAuthDoc.status, 200);
    assert.match(rAuthDoc.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/soundboard\.html">/i);
    assert.ok(String(rAuthDoc.headers['set-cookie'] || '').includes('SameSite=Strict'));

    const rPairDoc = await lanReq(onCtx.port, 'GET', '/pair', { headers: docNavHeaders });
    assert.equal(rPairDoc.status, 200);
    assert.match(rPairDoc.text, /id="pair-form"/);

    // Non-document cross-site fetch to /api/lan-auth and /pair must stay blocked
    const rAuthCors = await lanReq(onCtx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}`, {
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' }
    });
    assert.equal(rAuthCors.status, 403);

    const rPairImg = await lanReq(onCtx.port, 'GET', '/pair', {
      headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image' }
    });
    assert.equal(rPairImg.status, 403);

    // Cross-site document navigation to other routes must stay blocked
    const rDeckDoc = await lanReq(onCtx.port, 'GET', '/deck.html', {
      headers: { ...docNavHeaders, Cookie: `ksk_lan=${TEST_TOKEN}` }
    });
    assert.equal(rDeckDoc.status, 403);

    const rTriggerDoc = await lanReq(onCtx.port, 'GET', '/trigger/anything.png', {
      headers: { ...docNavHeaders, Cookie: `ksk_lan=${TEST_TOKEN}` }
    });
    assert.equal(rTriggerDoc.status, 403);

    // Cross-site POST /pair must stay blocked
    const rPostCross = await lanReq(onCtx.port, 'POST', '/pair', {
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document'
      },
      body: JSON.stringify({ code: '123456' })
    });
    assert.equal(rPostCross.status, 403);
  });

  it('3) pairing code is loopback-only, 6-digit, single-use, expires in TTL, and burns after 5 failed attempts globally', {
    skip: !lanIP ? 'No LAN IP available' : undefined
  }, async () => {
    // Cannot generate pairing code from LAN
    const fromLan = await lanReq(onCtx.port, 'POST', '/api/lan-pair-code', {
      headers: { Cookie: `ksk_lan=${TEST_TOKEN}` }
    });
    assert.equal(fromLan.status, 403);

    // Generate & use valid code once
    const gen1 = (await loopReq(onCtx.port, 'POST', '/api/lan-pair-code')).json();
    assert.equal(gen1.ok, true);
    assert.match(gen1.code, /^\d{6}$/);
    assert.equal(gen1.maxAttempts, 5);

    const use1 = await lanReq(onCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: gen1.code, redirect: '/soundboard.html' })
    });
    assert.equal(use1.status, 200);
    assert.equal(use1.json().redirect, '/soundboard.html');
    const cookie = String(use1.headers['set-cookie'] || '');
    assert.ok(cookie.includes('ksk_lan=') && cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict'));

    // Reusing the same code must fail (single-use)
    const reuse = await lanReq(onCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: gen1.code })
    });
    assert.equal(reuse.status, 403);

    // 5 failed attempts globally burn the active code even if 6th attempt uses the real code
    const gen2 = (await loopReq(onCtx.port, 'POST', '/api/lan-pair-code')).json();
    const wrongCode = gen2.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const bad = await lanReq(onCtx.port, 'POST', '/pair', {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ code: wrongCode })
      });
      assert.equal(bad.status, 403);
      if (i === 4) assert.equal(bad.json().stage, 'pair-locked');
    }
    const afterBurn = await lanReq(onCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: gen2.code })
    });
    assert.equal(afterBurn.status, 403);

    // Expiration test with short TTL server
    const ttlCtx = await startServer({ lanEnabled: true, lanToken: TEST_TOKEN, extraEnv: { PAIR_CODE_TTL_MS: '150' } });
    try {
      const genExp = (await loopReq(ttlCtx.port, 'POST', '/api/lan-pair-code')).json();
      await new Promise(r => setTimeout(r, 220));
      const expRes = await lanReq(ttlCtx.port, 'POST', '/pair', {
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ code: genExp.code })
      });
      assert.equal(expRes.status, 403);
      assert.equal(expRes.json().stage, 'pair-expired');
    } finally {
      await ttlCtx.stop();
    }
  });

  it('4) /pair requires no cookie when LAN is on, enforces Host/Origin, and is disabled when LAN is off', {
    skip: !lanIP ? 'No LAN IP available' : undefined
  }, async () => {
    const offGet = await loopReq(offCtx.port, 'GET', '/pair', { headers: { Accept: 'text/html' } });
    assert.equal(offGet.status, 403);
    const offPost = await loopReq(offCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: '123456' })
    });
    assert.equal(offPost.status, 403);

    const onGet = await lanReq(onCtx.port, 'GET', '/pair', { headers: { Accept: 'text/html' } });
    assert.equal(onGet.status, 200);
    assert.doesNotMatch(onGet.text, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.equal(onGet.text.includes('onclick='), false);

    const badHost = await rawReq(lanIP, onCtx.port, 'GET', '/pair', {
      headers: { Host: 'evil.com', Accept: 'text/html' }
    });
    assert.equal(badHost.status, 403);

    const badOrigin = await lanReq(onCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.com' },
      body: JSON.stringify({ code: '123456' })
    });
    assert.equal(badOrigin.status, 403);
  });

  it('5) error pages and logs never leak token, pairing code, or internal paths', {
    skip: !lanIP ? 'No LAN IP available' : undefined
  }, async () => {
    const gen = (await loopReq(onCtx.port, 'POST', '/api/lan-pair-code')).json();
    const secretCode = gen.code;

    // Trigger missing-cookie HTML error page
    const errPage = await lanReq(onCtx.port, 'GET', '/deck.html', { headers: { Accept: 'text/html' } });
    assert.equal(errPage.status, 403);
    assert.match(String(errPage.headers['content-type'] || ''), /text\/html/i);
    assert.match(errPage.text, /href="\/pair"/);
    assert.equal(errPage.text.includes(TEST_TOKEN), false);
    assert.equal(errPage.text.includes(secretCode), false);
    assert.equal(errPage.text.includes(onCtx.userDataDir), false);
    assert.doesNotMatch(errPage.text, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.equal(errPage.text.includes('onclick='), false);

    // Submit wrong code to log a pairing failure
    await lanReq(onCtx.port, 'POST', '/pair', {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: secretCode === '999999' ? '888888' : '999999' })
    });

    const logsRes = await loopReq(onCtx.port, 'GET', '/api/lan-logs');
    assert.equal(logsRes.status, 200);
    const logsText = JSON.stringify(logsRes.json().logs);
    assert.match(logsText, /missing-cookie/);
    assert.match(logsText, /pair-invalid/);
    assert.equal(logsText.includes(TEST_TOKEN), false);
    assert.equal(logsText.includes(secretCode), false);
    assert.equal(logsText.includes(onCtx.userDataDir), false);

    const serverStdout = onCtx.getLogs().stdout;
    assert.equal(serverStdout.includes(TEST_TOKEN), false);
    assert.equal(serverStdout.includes(secretCode), false);
  });

  it('6) adapter selection persists in lan_access.json, feeds /api/local-ip, and Electron getLocalIP() matches selectedIp and ranks physical over virtual', async () => {
    const ipRes = await loopReq(offCtx.port, 'GET', '/api/local-ip');
    assert.equal(ipRes.status, 200);
    const ipData = ipRes.json();
    assert.ok(Array.isArray(ipData.adapters));

    const badPick = await loopReq(offCtx.port, 'POST', '/api/lan-adapter', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: '203.0.113.99' })
    });
    assert.equal(badPick.status, 400);

    if (ipData.adapters.length > 0) {
      const chosen = ipData.adapters[0].address;
      const saveRes = await loopReq(offCtx.port, 'POST', '/api/lan-adapter', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip: chosen })
      });
      assert.equal(saveRes.status, 200);
      assert.equal(saveRes.json().selectedIp, chosen);

      const saved = JSON.parse(fs.readFileSync(offCtx.lanFile, 'utf8'));
      assert.equal(saved.selectedIp, chosen);

      const afterRes = (await loopReq(offCtx.port, 'GET', '/api/local-ip')).json();
      assert.equal(afterRes.ip, chosen);
      assert.equal(afterRes.selectedIp, chosen);
    }

    // Verify Electron getLocalIP() ranks physical above virtual and honors selectedIp from lan_access.json
    const mainSrc = fs.readFileSync(MAIN_JS_PATH, 'utf8');
    const startIdx = mainSrc.indexOf('const VIRTUAL_ADAPTER_RE =');
    const endIdx = mainSrc.indexOf('function killServerProcess()');
    assert.ok(startIdx >= 0 && endIdx > startIdx);

    const mockNets = {
      'vEthernet (WSL)': [{ family: 'IPv4', internal: false, address: '172.25.0.1' }],
      'VirtualBox Host-Only Network': [{ family: 'IPv4', internal: false, address: '192.168.56.1' }],
      'Ethernet': [{ family: 'IPv4', internal: false, address: '192.168.1.50' }],
      'Wi-Fi': [{ family: 'IPv4', internal: false, address: '192.168.1.20' }]
    };
    let storedJson = '{}';
    const ctx = vm.createContext({
      os: { networkInterfaces: () => mockNets },
      fs: { readFileSync: () => storedJson },
      path,
      USER_DATA: 'C:\\fake-user-data'
    });
    const getLocalIP = vm.runInContext(mainSrc.slice(startIdx, endIdx) + '\ngetLocalIP;', ctx);
    assert.equal(getLocalIP(), '192.168.1.20');

    storedJson = JSON.stringify({ selectedIp: '192.168.1.50' });
    assert.equal(getLocalIP(), '192.168.1.50');
  });

  it('7) saveLanConfig writes disk before updating cache and returns 500 error without leaking paths on write failure', async () => {
    const failCtx = await startServer({ makeLanFileDir: true });
    try {
      const res = await loopReq(failCtx.port, 'POST', '/api/lan-access', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true })
      });
      assert.equal(res.status, 500);
      const data = res.json();
      assert.equal(data.ok, false);
      assert.equal(String(data.error).includes(failCtx.userDataDir), false);

      // Cache must remain unpoisoned (still disabled)
      const tokRes = (await loopReq(failCtx.port, 'GET', '/api/lan-token')).json();
      assert.equal(tokRes.enabled, false);
      assert.equal(tokRes.token, null);
    } finally {
      await failCtx.stop();
    }
  });

  it('8) new assets obey CSP and design token rules (zero raw hex, zero inline scripts, zero onclick)', () => {
    const lanCss = fs.readFileSync(LAN_CSS_PATH, 'utf8');
    const shellCss = fs.readFileSync(SHELL_CSS_PATH, 'utf8');
    const pairJs = fs.readFileSync(PAIR_JS_PATH, 'utf8');
    const kskUi = fs.readFileSync(KSK_UI_PATH, 'utf8');

    assert.doesNotMatch(lanCss, /#[0-9a-fA-F]{3,8}\b/, 'lan.css must not use raw hex colors');
    assert.doesNotMatch(shellCss, /#[0-9a-fA-F]{3,8}\b/, 'shell.css must not use raw hex colors');
    assert.equal(pairJs.includes('onclick='), false);
    assert.equal(kskUi.includes('onclick='), false);
    const kskCodeNoComments = kskUi.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(kskCodeNoComments, /<script\b/i, 'ksk-ui.js must not inject <script> tags in HTML strings');
  });
});
