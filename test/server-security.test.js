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

function waitForServer(port, proc, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (proc.exitCode !== null) {
        return reject(new Error(`Server exited early with code ${proc.exitCode}`));
      }
      const req = http.get({ host: '127.0.0.1', port, path: '/api/stats', timeout: 500 }, res => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          return reject(new Error('Server did not start in time'));
        }
        setTimeout(check, 150);
      });
      req.on('timeout', () => req.destroy());
    };
    check();
  });
}

async function startTestServer(extraEnv = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-sec-test-'));
  const userDataDir = path.join(rootDir, 'user-data');
  const assetsDir = path.join(userDataDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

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
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', d => { stdout += d.toString(); });
  proc.stderr.on('data', d => { stderr += d.toString(); });

  await waitForServer(port, proc);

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
    thumbsDir: path.join(userDataDir, 'thumbs'),
    textDir: path.join(assetsDir, 'text'),
    getLogs: () => ({ stdout, stderr }),
    stop,
  };
}

function rawRequest(port, method, rawPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: rawPath, headers }, res => {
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

// Minimal uncompressed ZIP builder that preserves exact literal entry names (including .. and \).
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
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

async function postRestoreZip(port, zipBuffer) {
  const mp = buildMultipart([
    { field: 'backup', filename: 'test-backup.zip', contentType: 'application/zip', content: zipBuffer },
  ]);
  return rawRequest(port, 'POST', '/api/restore', { headers: mp.headers, body: mp.body });
}

describe('server.js security hardening', () => {
  let ctx;

  before(async () => {
    ctx = await startTestServer();
  });

  after(async () => {
    if (ctx) await ctx.stop();
  });

  describe('1. Zip Slip & validation in POST /api/restore', () => {
    it('blocks assets/../.. Zip Slip and writes nothing before validation finishes', async () => {
      const escapedPath = path.join(ctx.rootDir, 'escaped-assets.txt');
      const siblingPath = path.join(ctx.assetsDir, 'should-not-exist-a.png');
      const zip = buildRawZip([
        { name: 'assets/should-not-exist-a.png', content: PNG_1X1 },
        { name: 'assets/../../escaped-assets.txt', content: 'pwned' },
      ]);
      const res = await postRestoreZip(ctx.port, zip);
      assert.equal(res.status, 400);
      assert.equal(fs.existsSync(escapedPath), false, 'Zip Slip wrote outside assets/');
      assert.equal(fs.existsSync(siblingPath), false, 'Valid sibling written despite invalid entry');
    });

    it('blocks thumbs/../.. Zip Slip', async () => {
      const escapedPath = path.join(ctx.rootDir, 'escaped-thumbs.txt');
      const zip = buildRawZip([
        { name: 'thumbs/../../escaped-thumbs.txt', content: 'pwned' },
      ]);
      const res = await postRestoreZip(ctx.port, zip);
      assert.equal(res.status, 400);
      assert.equal(fs.existsSync(escapedPath), false, 'Zip Slip wrote outside thumbs/');
    });

    it('blocks backslash traversal and config/.. entries', async () => {
      const escapedBs = path.join(ctx.rootDir, 'escaped-backslash.txt');
      const zipBs = buildRawZip([
        { name: 'assets\\..\\..\\escaped-backslash.txt', content: 'pwned' },
      ]);
      const resBs = await postRestoreZip(ctx.port, zipBs);
      assert.equal(resBs.status, 400);
      assert.equal(fs.existsSync(escapedBs), false, 'Backslash Zip Slip wrote outside assets/');

      const escapedCfg = path.join(ctx.rootDir, 'escaped-config.json');
      const zipCfg = buildRawZip([
        { name: 'config/../meta.json', content: '{}' },
      ]);
      const resCfg = await postRestoreZip(ctx.port, zipCfg);
      assert.equal(resCfg.status, 400);
      assert.equal(fs.existsSync(escapedCfg), false);
    });

    it('rejects invalid JSON or wrong shape in config/*.json without modifying existing data', async () => {
      const metaPath = path.join(ctx.userDataDir, 'meta.json');
      const originalMeta = JSON.stringify({ 'keep.png': { displayName: 'Keep' } }, null, 2);
      fs.writeFileSync(metaPath, originalMeta);

      const badJsonZip = buildRawZip([
        { name: 'assets/partial-bad-json.png', content: PNG_1X1 },
        { name: 'config/meta.json', content: '{invalid json' },
      ]);
      const res1 = await postRestoreZip(ctx.port, badJsonZip);
      assert.equal(res1.status, 400);
      assert.equal(fs.readFileSync(metaPath, 'utf8'), originalMeta);
      assert.equal(fs.existsSync(path.join(ctx.assetsDir, 'partial-bad-json.png')), false);

      const badShapeZip = buildRawZip([
        { name: 'config/counters.json', content: '{"not":"an-array"}' },
      ]);
      const res2 = await postRestoreZip(ctx.port, badShapeZip);
      assert.equal(res2.status, 400);
    });

    it('rejects disallowed extensions and unexpected top-level paths in restore zip', async () => {
      const zipHtml = buildRawZip([
        { name: 'assets/evil.html', content: '<script>alert(1)</script>' },
      ]);
      const res1 = await postRestoreZip(ctx.port, zipHtml);
      assert.equal(res1.status, 400);
      assert.equal(fs.existsSync(path.join(ctx.assetsDir, 'evil.html')), false);

      const zipOther = buildRawZip([
        { name: 'unexpected/file.png', content: PNG_1X1 },
      ]);
      const res2 = await postRestoreZip(ctx.port, zipOther);
      assert.equal(res2.status, 400);
    });

    it('rejects restore zip exceeding maximum file count', async () => {
      const entries = [];
      for (let i = 0; i < 1005; i++) {
        entries.push({ name: `assets/f${i}.png`, content: PNG_1X1 });
      }
      const zip = buildRawZip(entries);
      const res = await postRestoreZip(ctx.port, zip);
      assert.equal(res.status, 400);
      assert.equal(fs.existsSync(path.join(ctx.assetsDir, 'f0.png')), false);
    });

    it('rejects restore zip exceeding maximum extracted byte size', async () => {
      const limitedCtx = await startTestServer({ RESTORE_MAX_TOTAL_BYTES: '512' });
      try {
        const zip = buildRawZip([
          { name: 'assets/big.png', content: Buffer.alloc(1024, 0x41) },
        ]);
        const res = await postRestoreZip(limitedCtx.port, zip);
        assert.equal(res.status, 400);
        assert.equal(fs.existsSync(path.join(limitedCtx.assetsDir, 'big.png')), false);
      } finally {
        await limitedCtx.stop();
      }
    });
  });

  describe('2. Path traversal in media, thumbnail, settings, and counter endpoints', () => {
    it('blocks traversal in DELETE /api/media/:filename (encoded & double-encoded)', async () => {
      const victim = path.join(ctx.userDataDir, 'victim-delete.png');
      fs.writeFileSync(victim, PNG_1X1);

      const res1 = await rawRequest(ctx.port, 'DELETE', '/api/media/..%2Fvictim-delete.png');
      const res2 = await rawRequest(ctx.port, 'DELETE', '/api/media/..%252Fvictim-delete.png');
      const res3 = await rawRequest(ctx.port, 'DELETE', '/api/media/..%5Cvictim-delete.png');

      assert.equal(res1.status, 400);
      assert.equal(res2.status, 400);
      assert.equal(res3.status, 400);
      assert.equal(fs.existsSync(victim), true, 'Traversal deleted file outside assets/');
    });

    it('blocks traversal in GET /api/thumb/:filename (encoded & double-encoded)', async () => {
      const outsideVideo = path.join(ctx.userDataDir, 'secret-thumb.mp4');
      const outsideThumb = path.join(ctx.userDataDir, 'secret-thumb.mp4.jpg');
      fs.writeFileSync(outsideVideo, 'video');
      fs.writeFileSync(outsideThumb, 'SECRET_THUMB_BYTES');

      const res1 = await rawRequest(ctx.port, 'GET', '/api/thumb/..%2Fsecret-thumb.mp4');
      const res2 = await rawRequest(ctx.port, 'GET', '/api/thumb/..%252Fsecret-thumb.mp4');

      assert.equal(res1.status, 400);
      assert.equal(res2.status, 400);
      assert.equal(res1.text.includes('SECRET_THUMB_BYTES'), false);
      assert.equal(res2.text.includes('SECRET_THUMB_BYTES'), false);
    });

    it('blocks traversal in POST /api/media/:filename/settings (encoded & double-encoded)', async () => {
      const body = JSON.stringify({ displayName: 'Injected' });
      const headers = { 'Content-Type': 'application/json' };

      const res1 = await rawRequest(ctx.port, 'POST', '/api/media/..%2Fevil.png/settings', { headers, body });
      const res2 = await rawRequest(ctx.port, 'POST', '/api/media/..%252Fevil.png/settings', { headers, body });

      assert.equal(res1.status, 400);
      assert.equal(res2.status, 400);
      const meta = JSON.parse(fs.readFileSync(path.join(ctx.userDataDir, 'meta.json'), 'utf8'));
      assert.equal(meta['../evil.png'], undefined);
      assert.equal(meta['..%2Fevil.png'], undefined);
    });

    it('blocks traversal in counter endpoints', async () => {
      const secret = path.join(ctx.assetsDir, 'outside-counter.txt');
      fs.writeFileSync(secret, '999');

      const r1 = await rawRequest(ctx.port, 'GET', '/api/counters/..%2Foutside-counter.txt/value');
      const r2 = await rawRequest(ctx.port, 'DELETE', '/api/counters/..%2Foutside-counter.txt');
      const r3 = await rawRequest(ctx.port, 'GET', '/api/counters/..%252Foutside-counter.txt/value');

      assert.equal(r1.status, 400);
      assert.equal(r2.status, 400);
      assert.equal(r3.status, 400);
      assert.equal(fs.existsSync(secret), true);
    });
  });

  describe('3. POST /upload allowlist & no overwrite + /assets hardening', () => {
    it('rejects disallowed extensions (.html, .svg, .js, .txt) and does not save them', async () => {
      for (const badName of ['xss.html', 'xss.svg', 'payload.js', 'notes.txt']) {
        const mp = buildMultipart([
          { field: 'files', filename: badName, contentType: 'text/html', content: '<script>alert(1)</script>' },
        ]);
        const res = await rawRequest(ctx.port, 'POST', '/upload', { headers: mp.headers, body: mp.body });
        assert.equal(res.status, 400, `Expected 400 for ${badName}, got ${res.status}`);
        assert.equal(fs.existsSync(path.join(ctx.assetsDir, badName)), false, `${badName} was saved to assets/`);
      }
    });

    it('appends suffix when uploading duplicate filename without overwriting original', async () => {
      const firstContent = Buffer.concat([PNG_1X1, Buffer.from('FIRST')]);
      const secondContent = Buffer.concat([PNG_1X1, Buffer.from('SECOND')]);

      const mp1 = buildMultipart([{ field: 'files', filename: 'dup-test.png', contentType: 'image/png', content: firstContent }]);
      const r1 = await rawRequest(ctx.port, 'POST', '/upload', { headers: mp1.headers, body: mp1.body });
      assert.equal(r1.status, 200);
      const d1 = r1.json();
      assert.equal(d1.ok, true);
      assert.equal(d1.files[0], 'dup-test.png');

      const mp2 = buildMultipart([{ field: 'files', filename: 'dup-test.png', contentType: 'image/png', content: secondContent }]);
      const r2 = await rawRequest(ctx.port, 'POST', '/upload', { headers: mp2.headers, body: mp2.body });
      assert.equal(r2.status, 200);
      const d2 = r2.json();
      assert.equal(d2.ok, true);
      assert.notEqual(d2.files[0], 'dup-test.png', 'Second upload overwrote original filename');
      assert.deepEqual(fs.readFileSync(path.join(ctx.assetsDir, 'dup-test.png')), firstContent);
      assert.deepEqual(fs.readFileSync(path.join(ctx.assetsDir, d2.files[0])), secondContent);
    });

    it('rejects mixed batch containing disallowed file without leaving orphaned files', async () => {
      const mp = buildMultipart([
        { field: 'files', filename: 'mixed-ok.png', contentType: 'image/png', content: PNG_1X1 },
        { field: 'files', filename: 'mixed-bad.html', contentType: 'text/html', content: '<h1>xss</h1>' },
      ]);
      const res = await rawRequest(ctx.port, 'POST', '/upload', { headers: mp.headers, body: mp.body });
      assert.equal(res.status, 400);
      assert.equal(fs.existsSync(path.join(ctx.assetsDir, 'mixed-ok.png')), false);
      assert.equal(fs.existsSync(path.join(ctx.assetsDir, 'mixed-bad.html')), false);
    });

    it('serves /assets with X-Content-Type-Options: nosniff and only allows media + counter .txt', async () => {
      fs.writeFileSync(path.join(ctx.assetsDir, 'serve-ok.png'), PNG_1X1);
      fs.writeFileSync(path.join(ctx.assetsDir, 'serve-bad.html'), '<h1>bad</h1>');
      fs.writeFileSync(path.join(ctx.assetsDir, 'serve-bad.svg'), '<svg></svg>');
      fs.writeFileSync(path.join(ctx.assetsDir, 'top-level.txt'), 'not a counter');
      fs.mkdirSync(ctx.textDir, { recursive: true });
      fs.writeFileSync(path.join(ctx.textDir, 'ok-counter.txt'), '42');

      const rImg = await rawRequest(ctx.port, 'GET', '/assets/serve-ok.png');
      assert.equal(rImg.status, 200);
      assert.equal(rImg.headers['x-content-type-options'], 'nosniff');

      const rCounter = await rawRequest(ctx.port, 'GET', '/assets/text/ok-counter.txt');
      assert.equal(rCounter.status, 200);
      assert.equal(rCounter.headers['x-content-type-options'], 'nosniff');
      assert.equal(rCounter.text, '42');

      for (const blocked of ['/assets/serve-bad.html', '/assets/serve-bad.svg', '/assets/top-level.txt']) {
        const r = await rawRequest(ctx.port, 'GET', blocked);
        assert.equal(r.status, 403, `Expected 403 for ${blocked}, got ${r.status}`);
        assert.equal(r.headers['x-content-type-options'], 'nosniff');
      }
    });
  });

  describe('4. Normal workflow regression checks', () => {
    it('supports upload, settings, thumbnail, counter, backup, delete, and restore', async () => {
      const wfCtx = await startTestServer();
      try {
        // Upload media
        const mp = buildMultipart([
          { field: 'files', filename: 'clip.png', contentType: 'image/png', content: PNG_1X1 },
        ]);
        const up = await rawRequest(wfCtx.port, 'POST', '/upload', { headers: mp.headers, body: mp.body });
        assert.equal(up.status, 200);
        const uploadedName = up.json().files[0];

        // List media
        const mediaList = (await rawRequest(wfCtx.port, 'GET', '/api/media')).json();
        assert.equal(mediaList.some(m => m.name === uploadedName), true);

        // Save media settings
        const setRes = await rawRequest(
          wfCtx.port,
          'POST',
          `/api/media/${encodeURIComponent(uploadedName)}/settings`,
          { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: 'Clip Uji', volume: 75 }) }
        );
        assert.equal(setRes.status, 200);
        assert.equal(setRes.json().ok, true);

        // Cached thumbnail
        fs.writeFileSync(path.join(wfCtx.thumbsDir, uploadedName + '.jpg'), Buffer.from('FAKE_JPG_THUMB'));
        const thumbRes = await rawRequest(wfCtx.port, 'GET', `/api/thumb/${encodeURIComponent(uploadedName)}`);
        assert.equal(thumbRes.status, 200);
        assert.equal(thumbRes.text, 'FAKE_JPG_THUMB');

        // Counter CRUD + atomic ops + /assets/text access
        const cCreate = await rawRequest(wfCtx.port, 'POST', '/api/counters', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Kills Test' }),
        });
        assert.equal(cCreate.status, 200);
        const cFile = cCreate.json().filename;

        const inc1 = (await rawRequest(wfCtx.port, 'POST', `/api/counters/${encodeURIComponent(cFile)}/op`, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'inc' }),
        })).json();
        const inc2 = (await rawRequest(wfCtx.port, 'POST', `/api/counters/${encodeURIComponent(cFile)}/op`, {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'inc' }),
        })).json();
        assert.equal(inc1.value, 1);
        assert.equal(inc2.value, 2);

        const cVal = (await rawRequest(wfCtx.port, 'GET', `/api/counters/${encodeURIComponent(cFile)}/value`)).json();
        assert.equal(cVal.value, '2');

        const cAsset = await rawRequest(wfCtx.port, 'GET', `/assets/text/${encodeURIComponent(cFile)}`);
        assert.equal(cAsset.status, 200);
        assert.equal(cAsset.text, '2');

        // Backup
        const backupRes = await rawRequest(wfCtx.port, 'GET', '/api/backup');
        assert.equal(backupRes.status, 200);
        assert.ok(backupRes.body.length > 0);

        // Delete media & counter
        const delMedia = (await rawRequest(wfCtx.port, 'DELETE', `/api/media/${encodeURIComponent(uploadedName)}`)).json();
        assert.equal(delMedia.ok, true);
        assert.equal(fs.existsSync(path.join(wfCtx.assetsDir, uploadedName)), false);
        assert.equal(fs.existsSync(path.join(wfCtx.thumbsDir, uploadedName + '.jpg')), false);

        const delCounter = (await rawRequest(wfCtx.port, 'DELETE', `/api/counters/${encodeURIComponent(cFile)}`)).json();
        assert.equal(delCounter.ok, true);
        assert.equal(fs.existsSync(path.join(wfCtx.textDir, cFile)), false);

        // Restore from the real backup zip
        const restoreRes = await postRestoreZip(wfCtx.port, backupRes.body);
        assert.equal(restoreRes.status, 200);
        assert.equal(restoreRes.json().ok, true);

        assert.equal(fs.existsSync(path.join(wfCtx.assetsDir, uploadedName)), true);
        assert.equal(fs.existsSync(path.join(wfCtx.thumbsDir, uploadedName + '.jpg')), true);
        assert.equal(fs.existsSync(path.join(wfCtx.textDir, cFile)), true);

        const restoredMeta = JSON.parse(fs.readFileSync(path.join(wfCtx.userDataDir, 'meta.json'), 'utf8'));
        assert.equal(restoredMeta[uploadedName].displayName, 'Clip Uji');
        const restoredCounterVal = (await rawRequest(wfCtx.port, 'GET', `/api/counters/${encodeURIComponent(cFile)}/value`)).json();
        assert.equal(restoredCounterVal.value, '2');
      } finally {
        await wfCtx.stop();
      }
    });
  });
});
