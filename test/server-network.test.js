'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const SERVER_PATH = path.resolve(__dirname, '..', 'server.js');
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const TEST_TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

function getLocalLanIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const iface of nets[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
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
        if (Date.now() - start > timeoutMs) {
          return reject(new Error('Server did not start in time'));
        }
        setTimeout(check, 200);
      });
      req.on('timeout', () => req.destroy());
    };
    check();
  });
}

async function startTestServer({ lanEnabled = false, lanToken = null, extraEnv = {} } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-net-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  const textDir = path.join(assetsDir, 'text');
  fs.mkdirSync(textDir, { recursive: true });

  if (lanEnabled) {
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: lanToken || TEST_TOKEN }, null, 2)
    );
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
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', d => { stdout += d.toString(); });
  proc.stderr.on('data', d => { stderr += d.toString(); });

  const listenHost = lanEnabled ? (lanIP || '127.0.0.1') : '127.0.0.1';
  await waitForServer(listenHost, port, proc);

  const stop = async () => {
    if (proc.exitCode === null) {
      proc.kill();
      await new Promise(resolve => proc.once('exit', resolve));
    }
    fs.rmSync(rootDir, { recursive: true, force: true });
  };

  return {
    port,
    rootDir,
    userDataDir,
    assetsDir,
    textDir,
    thumbsDir: path.join(userDataDir, 'thumbs'),
    getLogs: () => ({ stdout, stderr }),
    stop,
  };
}

function rawRequest(host, port, method, rawPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: rawPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: buffer,
          text: buffer.toString('utf8'),
          json: () => JSON.parse(buffer.toString('utf8')),
        });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function loopbackReq(port, method, rawPath, opts) {
  return rawRequest('127.0.0.1', port, method, rawPath, opts);
}

function lanReq(port, method, rawPath, opts = {}) {
  const headers = { ...opts.headers, Host: `${lanIP}:${port}` };
  return rawRequest(lanIP, port, method, rawPath, { ...opts, headers });
}

function lanReqWithToken(port, method, rawPath, token, opts = {}) {
  const headers = {
    ...opts.headers,
    Host: `${lanIP}:${port}`,
    Cookie: `ksk_lan=${token}`,
  };
  return rawRequest(lanIP, port, method, rawPath, { ...opts, headers });
}

function buildMultipart(parts) {
  const boundary = '----KSKTestBoundary' + Math.random().toString(16).slice(2);
  const chunks = [];
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`));
    chunks.push(Buffer.from(
      `Content-Disposition: form-data; name="${part.field}"; filename="${part.filename}"\r\n` +
      `Content-Type: ${part.contentType || 'application/octet-stream'}\r\n\r\n`
    ));
    chunks.push(Buffer.isBuffer(part.content) ? part.content : Buffer.from(part.content));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
  };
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

// ─── Tests ──────────────────────────────────────────────

describe('server.js network access control', () => {
  let ctx;        // default server (loopback-only, no LAN)
  let lanCtx;     // LAN-enabled server (0.0.0.0, with token)

  before(async () => {
    ctx = await startTestServer();
    if (lanIP) {
      lanCtx = await startTestServer({ lanEnabled: true, lanToken: TEST_TOKEN });
    }
  });

  after(async () => {
    if (ctx) await ctx.stop();
    if (lanCtx) await lanCtx.stop();
  });

  // ── 1. Host validation ────────────────────────────────
  describe('1. Host validation', () => {
    it('rejects requests with Host: evil.com from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { Host: 'evil.com' },
      });
      assert.equal(res.status, 403);
    });

    it('accepts requests with valid Host from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { Host: `127.0.0.1:${ctx.port}` },
      });
      assert.equal(res.status, 200);
    });

    it('accepts requests with Host: localhost from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { Host: `localhost:${ctx.port}` },
      });
      assert.equal(res.status, 200);
    });
  });

  // ── 2. Origin validation ──────────────────────────────
  describe('2. Origin validation', () => {
    it('rejects request with Origin: http://evil.com from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { Origin: 'http://evil.com' },
      });
      assert.equal(res.status, 403);
    });

    it('accepts request without Origin from loopback (OBS / Stream Deck)', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media');
      assert.equal(res.status, 200);
    });

    it('accepts request with Origin: http://127.0.0.1 from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { Origin: `http://127.0.0.1:${ctx.port}` },
      });
      assert.equal(res.status, 200);
    });
  });

  // ── 3. Sec-Fetch-Site validation ──────────────────────
  describe('3. Sec-Fetch-Site validation', () => {
    it('rejects GET /trigger/x with Sec-Fetch-Site: cross-site, no Origin, from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/trigger/anything.png', {
        headers: { 'Sec-Fetch-Site': 'cross-site' },
      });
      assert.equal(res.status, 403);
    });

    it('accepts GET /api/media with Sec-Fetch-Site: same-origin', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { 'Sec-Fetch-Site': 'same-origin' },
      });
      assert.equal(res.status, 200);
    });

    it('accepts GET /api/media with Sec-Fetch-Site: none', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media', {
        headers: { 'Sec-Fetch-Site': 'none' },
      });
      assert.equal(res.status, 200);
    });

    it('accepts GET /api/media without Sec-Fetch-Site', async () => {
      const res = await loopbackReq(ctx.port, 'GET', '/api/media');
      assert.equal(res.status, 200);
    });
  });

  // ── 4. LAN access control ────────────────────────────
  describe('4. LAN access control', { skip: !lanIP ? 'No LAN IP available' : undefined }, () => {
    it('rejects non-loopback request when LAN disabled (default server)', async () => {
      // The default ctx listens on 127.0.0.1 only, so a LAN request can't even connect.
      // We test with the LAN-enabled server but with an invalid cookie — the LAN server IS
      // running on 0.0.0.0 so we can connect.  Remove cookie to test the gate.
      const res = await lanReq(lanCtx.port, 'GET', '/api/media');
      assert.equal(res.status, 403, 'Non-loopback without cookie should be 403');
    });

    it('rejects non-loopback request with wrong cookie', async () => {
      const res = await lanReqWithToken(lanCtx.port, 'GET', '/api/media', 'wrong-token-value');
      assert.equal(res.status, 403);
    });

    it('accepts non-loopback request with valid cookie to allowed path', async () => {
      const res = await lanReqWithToken(lanCtx.port, 'GET', '/api/media', TEST_TOKEN);
      assert.equal(res.status, 200);
    });

    it('accepts non-loopback GET to allowed pages and static', async () => {
      for (const p of ['/deck.html', '/soundboard.html', '/soundboard',
                        '/obs.html', '/obs-chat.html', '/obs-alerts.html',
                        '/ksk-ui.js']) {
        const res = await lanReqWithToken(lanCtx.port, 'GET', p, TEST_TOKEN);
        assert.ok(res.status < 404, `Expected success for GET ${p}, got ${res.status}`);
      }
    });

    it('accepts non-loopback GET to allowed API endpoints', async () => {
      for (const p of ['/api/media', '/api/deck-settings', '/api/soundboard-settings',
                        '/api/tiktok/settings', '/api/counters', '/api/local-ip']) {
        const res = await lanReqWithToken(lanCtx.port, 'GET', p, TEST_TOKEN);
        assert.equal(res.status, 200, `Expected 200 for GET ${p}, got ${res.status}`);
      }
    });

    it('accepts non-loopback POST /trigger with valid cookie', async () => {
      const res = await lanReqWithToken(lanCtx.port, 'POST', '/trigger', TEST_TOKEN, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'test.png' }),
      });
      assert.equal(res.status, 200);
    });

    it('accepts non-loopback POST /hide and /stop-audio with valid cookie', async () => {
      const r1 = await lanReqWithToken(lanCtx.port, 'POST', '/hide', TEST_TOKEN);
      assert.equal(r1.status, 200);
      const r2 = await lanReqWithToken(lanCtx.port, 'POST', '/stop-audio', TEST_TOKEN);
      assert.equal(r2.status, 200);
    });

    it('rejects non-loopback request to loopback-only endpoints even with valid cookie', async () => {
      const json = { 'Content-Type': 'application/json' };
      const checks = [
        ['POST', '/upload'],
        ['DELETE', '/api/media/anything.png'],
        ['GET', '/api/backup'],
        ['POST', '/api/deck-settings'],
        ['POST', '/api/soundboard-settings'],
        ['POST', '/api/tiktok/settings'],
        ['POST', '/api/perf-settings'],
        ['POST', '/api/counters'],
        ['DELETE', '/api/counters/anything.txt'],
        ['POST', '/api/media/anything.png/settings'],
        ['GET', '/api/config'],
        ['POST', '/api/tiktok/connect'],
        ['POST', '/api/tiktok/disconnect'],
        ['POST', '/api/lan-access'],
        ['GET', '/api/lan-token'],
        ['POST', '/api/lan-revoke'],
      ];
      for (const [method, p] of checks) {
        const res = await lanReqWithToken(lanCtx.port, method, p, TEST_TOKEN, {
          headers: method === 'POST' ? json : {},
          body: method === 'POST' ? '{}' : null,
        });
        assert.equal(res.status, 403, `Expected 403 for ${method} ${p}, got ${res.status}`);
      }
    });

    it('rejects non-loopback request to disallowed pages (/, /index.html, /customdeck, /tiktok)', async () => {
      for (const p of ['/', '/index.html', '/customdeck', '/customdeck.html', '/tiktok', '/tiktok.html']) {
        const res = await lanReqWithToken(lanCtx.port, 'GET', p, TEST_TOKEN);
        assert.equal(res.status, 403, `Expected 403 for GET ${p}, got ${res.status}`);
      }
    });
  });

  // ── 5. lan-auth flow ──────────────────────────────────
  describe('5. lan-auth flow', { skip: !lanIP ? 'No LAN IP available' : undefined }, () => {
    it('GET /api/lan-auth with correct token returns 200 HTML meta refresh + Set-Cookie without leaking token', async () => {
      const res = await lanReq(lanCtx.port, 'GET', `/api/lan-auth?token=${TEST_TOKEN}`);
      assert.equal(res.status, 200);
      assert.match(String(res.headers['content-type'] || ''), /text\/html/i);
      const setCookie = res.headers['set-cookie'];
      assert.ok(setCookie, 'Expected Set-Cookie header');
      const cookieStr = Array.isArray(setCookie) ? setCookie[0] : setCookie;
      assert.ok(cookieStr.includes('ksk_lan='), 'Cookie name mismatch');
      assert.ok(cookieStr.includes('HttpOnly'), 'Missing HttpOnly');
      assert.ok(cookieStr.includes('SameSite=Strict'), 'Missing SameSite=Strict');
      assert.ok(cookieStr.includes('Max-Age='), 'Missing Max-Age');
      assert.match(res.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/deck\.html">/i);
      assert.equal(res.text.includes(TEST_TOKEN), false, 'Response HTML must not leak token');
      assert.doesNotMatch(res.text, /<script(?![^>]*\bsrc=)[^>]*>/i);
      assert.equal(res.text.includes('onclick='), false);
    });

    it('GET /api/lan-auth with custom redirect path in allowlist', async () => {
      const res = await lanReq(lanCtx.port, 'GET',
        `/api/lan-auth?token=${TEST_TOKEN}&redirect=/obs.html`);
      assert.equal(res.status, 200);
      assert.match(res.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/obs\.html">/i);
    });

    it('GET /api/lan-auth with wrong token returns 403', async () => {
      const res = await lanReq(lanCtx.port, 'GET', '/api/lan-auth?token=wrong-token');
      assert.equal(res.status, 403);
      assert.equal(res.headers['set-cookie'], undefined);
    });

    it('GET /api/lan-auth without token returns 400', async () => {
      const res = await lanReq(lanCtx.port, 'GET', '/api/lan-auth');
      assert.equal(res.status, 400);
    });

    it('GET /api/lan-auth sanitizes redirect outside allowlist to /deck.html', async () => {
      for (const bad of ['//evil.com', '/foo/../bar', '/index.html', '/api/backup', '/customdeck.html']) {
        const res = await lanReq(lanCtx.port, 'GET',
          `/api/lan-auth?token=${TEST_TOKEN}&redirect=${encodeURIComponent(bad)}`);
        assert.equal(res.status, 200, `Expected 200 fallback for ${bad}`);
        assert.match(res.text, /<meta\s+http-equiv="refresh"\s+content="0;url=\/deck\.html">/i,
          `Expected fallback to /deck.html for ${bad}`);
      }
    });
  });

  // ── 6. LAN toggle and revoke ──────────────────────────
  describe('6. LAN toggle and revoke', () => {
    it('POST /api/lan-access {enabled:true} from loopback generates token', async () => {
      const toggleCtx = await startTestServer();
      try {
        const res = await loopbackReq(toggleCtx.port, 'POST', '/api/lan-access', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true }),
        });
        assert.equal(res.status, 200);
        assert.equal(res.json().ok, true);
        assert.equal(res.json().enabled, true);

        const tokenRes = await loopbackReq(toggleCtx.port, 'GET', '/api/lan-token');
        assert.equal(tokenRes.status, 200);
        const data = tokenRes.json();
        assert.equal(data.enabled, true);
        assert.ok(data.token && data.token.length >= 32, 'Token should be a long hex string');
      } finally {
        await toggleCtx.stop();
      }
    });

    it('POST /api/lan-revoke from loopback regenerates token', async () => {
      const revokeCtx = await startTestServer({ lanEnabled: true, lanToken: TEST_TOKEN });
      try {
        const before = (await loopbackReq(revokeCtx.port, 'GET', '/api/lan-token')).json();
        assert.equal(before.token, TEST_TOKEN);

        const res = await loopbackReq(revokeCtx.port, 'POST', '/api/lan-revoke');
        assert.equal(res.status, 200);
        assert.equal(res.json().ok, true);

        const after = (await loopbackReq(revokeCtx.port, 'GET', '/api/lan-token')).json();
        assert.notEqual(after.token, TEST_TOKEN, 'Token should have changed after revoke');
        assert.ok(after.token && after.token.length >= 32);
      } finally {
        await revokeCtx.stop();
      }
    });

    it('POST /api/lan-access from non-loopback is rejected even with valid token', {
      skip: !lanIP ? 'No LAN IP available' : undefined,
    }, async () => {
      const res = await lanReqWithToken(lanCtx.port, 'POST', '/api/lan-access', TEST_TOKEN, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      });
      assert.equal(res.status, 403);
    });

    it('GET /api/lan-token from non-loopback is rejected', {
      skip: !lanIP ? 'No LAN IP available' : undefined,
    }, async () => {
      const res = await lanReqWithToken(lanCtx.port, 'GET', '/api/lan-token', TEST_TOKEN);
      assert.equal(res.status, 403);
    });

    it('POST /api/lan-access {enabled:false} clears token', async () => {
      const offCtx = await startTestServer({ lanEnabled: true, lanToken: TEST_TOKEN });
      try {
        const res = await loopbackReq(offCtx.port, 'POST', '/api/lan-access', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
        });
        assert.equal(res.status, 200);
        assert.equal(res.json().enabled, false);

        const tokenRes = (await loopbackReq(offCtx.port, 'GET', '/api/lan-token')).json();
        assert.equal(tokenRes.enabled, false);
        assert.equal(tokenRes.token, null);
      } finally {
        await offCtx.stop();
      }
    });

    it('rebinds cleanly to 0.0.0.0 and back even with an active Socket.IO WebSocket', async () => {
      const wsCtx = await startTestServer();
      let wsSocket = null;
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const pollToken = async (expectedEnabled, timeoutMs = 3000) => {
        const deadline = Date.now() + timeoutMs;
        let lastErr = null;
        while (Date.now() < deadline) {
          try {
            const res = await loopbackReq(wsCtx.port, 'GET', '/api/lan-token');
            if (res.status === 200) {
              const data = res.json();
              if (data.enabled === expectedEnabled) return data;
            }
          } catch (e) {
            lastErr = e;
          }
          await wait(100);
        }
        throw lastErr || new Error(`Timed out waiting for lan enabled=${expectedEnabled}`);
      };

      try {
        // Open a real Socket.IO WebSocket connection and keep it open
        wsSocket = await new Promise((resolve, reject) => {
          const req = http.request({
            host: '127.0.0.1',
            port: wsCtx.port,
            path: '/socket.io/?EIO=4&transport=websocket',
            headers: {
              Host: `127.0.0.1:${wsCtx.port}`,
              Origin: `http://127.0.0.1:${wsCtx.port}`,
              Connection: 'Upgrade',
              Upgrade: 'websocket',
              'Sec-WebSocket-Version': '13',
              'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
            },
          });
          req.on('upgrade', (res, socket) => {
            socket.on('error', () => {});
            resolve(socket);
          });
          req.on('response', (res) => {
            res.resume();
            reject(new Error(`Expected WebSocket upgrade, got HTTP ${res.statusCode}`));
          });
          req.on('error', reject);
          req.end();
        });

        // Toggle LAN ON while WebSocket is still open
        const onRes = await loopbackReq(wsCtx.port, 'POST', '/api/lan-access', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true }),
        });
        assert.equal(onRes.status, 200);
        assert.equal(onRes.json().enabled, true);

        await wait(300);
        const afterOn = await pollToken(true);
        assert.ok(afterOn.token && afterOn.token.length >= 32, 'Expected valid LAN token after rebind');

        // Toggle LAN OFF and confirm server stays responsive
        const offRes = await loopbackReq(wsCtx.port, 'POST', '/api/lan-access', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false }),
        });
        assert.equal(offRes.status, 200);
        assert.equal(offRes.json().enabled, false);

        await wait(300);
        const afterOff = await pollToken(false);
        assert.equal(afterOff.token, null);
      } finally {
        if (wsSocket) { try { wsSocket.destroy(); } catch {} }
        await wsCtx.stop();
      }
    });
  });

  // ── 7. Socket.IO handshake ────────────────────────────
  describe('7. Socket.IO handshake', () => {
    it('accepts polling handshake from loopback', async () => {
      const res = await loopbackReq(ctx.port, 'GET',
        '/socket.io/?transport=polling&EIO=4');
      assert.equal(res.status, 200);
    });

    it('rejects polling handshake with Host: evil.com', async () => {
      const res = await loopbackReq(ctx.port, 'GET',
        '/socket.io/?transport=polling&EIO=4', {
          headers: { Host: 'evil.com' },
        });
      assert.equal(res.status, 403);
    });

    it('rejects polling handshake with Sec-Fetch-Site: cross-site', async () => {
      const res = await loopbackReq(ctx.port, 'GET',
        '/socket.io/?transport=polling&EIO=4', {
          headers: { 'Sec-Fetch-Site': 'cross-site' },
        });
      assert.equal(res.status, 403);
    });

    it('rejects polling handshake from LAN without cookie', {
      skip: !lanIP ? 'No LAN IP available' : undefined,
    }, async () => {
      const res = await lanReq(lanCtx.port, 'GET',
        '/socket.io/?transport=polling&EIO=4');
      assert.equal(res.status, 403);
    });

    it('accepts polling handshake from LAN with valid cookie', {
      skip: !lanIP ? 'No LAN IP available' : undefined,
    }, async () => {
      const res = await lanReqWithToken(lanCtx.port, 'GET',
        '/socket.io/?transport=polling&EIO=4', TEST_TOKEN);
      assert.equal(res.status, 200);
    });
  });

  // ── 8. Restore cannot change LAN access ───────────────
  describe('8. Restore cannot change LAN access', () => {
    it('rejects restore zip containing config/lan_access.json', async () => {
      const zip = buildRawZip([
        { name: 'config/lan_access.json', content: JSON.stringify({ enabled: true, token: 'hijacked' }) },
      ]);
      const mp = buildMultipart([
        { field: 'backup', filename: 'evil-backup.zip', contentType: 'application/zip', content: zip },
      ]);
      const res = await loopbackReq(ctx.port, 'POST', '/api/restore', {
        headers: mp.headers,
        body: mp.body,
      });
      assert.equal(res.status, 400);
      const lanCfgPath = path.join(ctx.userDataDir, 'lan_access.json');
      if (fs.existsSync(lanCfgPath)) {
        const content = JSON.parse(fs.readFileSync(lanCfgPath, 'utf8'));
        assert.notEqual(content.token, 'hijacked', 'Restore should not overwrite lan_access.json');
      }
    });
  });

  // ── 9. Counter value limit from LAN ───────────────────
  describe('9. Counter value limit from LAN', {
    skip: !lanIP ? 'No LAN IP available' : undefined,
  }, () => {
    it('rejects POST /api/counters/:fn/value with >100 char value from LAN', async () => {
      // Create a counter via loopback first
      const createRes = await loopbackReq(lanCtx.port, 'POST', '/api/counters', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'LAN Limit Test' }),
      });
      assert.equal(createRes.status, 200);
      const cFile = createRes.json().filename;

      // Try setting a value >100 chars from LAN
      const longVal = 'x'.repeat(101);
      const res = await lanReqWithToken(lanCtx.port, 'POST',
        `/api/counters/${encodeURIComponent(cFile)}/value`, TEST_TOKEN, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: longVal }),
        });
      assert.equal(res.status, 400);

      // Verify value wasn't written
      const valRes = await loopbackReq(lanCtx.port, 'GET',
        `/api/counters/${encodeURIComponent(cFile)}/value`);
      assert.equal(valRes.json().value, '0');
    });

    it('accepts POST /api/counters/:fn/value with <=100 char value from LAN', async () => {
      const createRes = await loopbackReq(lanCtx.port, 'POST', '/api/counters', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'LAN OK Test' }),
      });
      assert.equal(createRes.status, 200);
      const cFile = createRes.json().filename;

      const res = await lanReqWithToken(lanCtx.port, 'POST',
        `/api/counters/${encodeURIComponent(cFile)}/value`, TEST_TOKEN, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: '42' }),
        });
      assert.equal(res.status, 200);

      const valRes = await loopbackReq(lanCtx.port, 'GET',
        `/api/counters/${encodeURIComponent(cFile)}/value`);
      assert.equal(valRes.json().value, '42');
    });

    it('allows POST /api/counters/:fn/op from LAN', async () => {
      const createRes = await loopbackReq(lanCtx.port, 'POST', '/api/counters', {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'LAN Op Test' }),
      });
      const cFile = createRes.json().filename;

      const incRes = await lanReqWithToken(lanCtx.port, 'POST',
        `/api/counters/${encodeURIComponent(cFile)}/op`, TEST_TOKEN, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'inc' }),
        });
      assert.equal(incRes.status, 200);
      assert.equal(incRes.json().value, 1);
    });
  });

  // ── 10. Loopback always works ─────────────────────────
  describe('10. Loopback always works regardless of LAN state', () => {
    it('loopback can access all endpoints on default server', async () => {
      const endpoints = [
        ['GET', '/api/media'],
        ['GET', '/api/deck-settings'],
        ['GET', '/api/soundboard-settings'],
        ['GET', '/api/tiktok/settings'],
        ['GET', '/api/counters'],
        ['GET', '/api/stats'],
        ['GET', '/api/config'],
        ['GET', '/api/perf-settings'],
        ['GET', '/api/lan-token'],
      ];
      for (const [method, p] of endpoints) {
        const res = await loopbackReq(ctx.port, method, p);
        assert.equal(res.status, 200, `Expected 200 for ${method} ${p}, got ${res.status}`);
      }
    });

    it('loopback can access all endpoints on LAN-enabled server', {
      skip: !lanIP ? 'No LAN IP available' : undefined,
    }, async () => {
      const endpoints = [
        ['GET', '/api/media'],
        ['GET', '/api/config'],
        ['GET', '/api/lan-token'],
        ['GET', '/api/stats'],
      ];
      for (const [method, p] of endpoints) {
        const res = await loopbackReq(lanCtx.port, method, p);
        assert.equal(res.status, 200, `Expected 200 for ${method} ${p}, got ${res.status}`);
      }
    });
  });
});
