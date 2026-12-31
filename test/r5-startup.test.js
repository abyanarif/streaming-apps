'use strict';

const { describe, it } = require('node:test');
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
const MAIN_PATH = path.join(ROOT, 'electron', 'main.js');
const LOADING_HTML = path.join(ROOT, 'public', 'loading.html');
const NOTICES_PATH = path.join(ROOT, 'THIRD_PARTY_NOTICES.txt');
const PKG_PATH = path.join(ROOT, 'package.json');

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

function httpReq(port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buf,
          text: buf.toString('utf8')
        });
      });
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

function extractHelperBlock(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  const e = src.indexOf(endMarker);
  assert.ok(s >= 0 && e > s, `Could not extract block from "${startMarker}" to "${endMarker}"`);
  return src.slice(s, e);
}

describe('R5: startup instrumentation, lazy-loading & ffmpeg-static', () => {
  it('emits [startup] with zero eager cost for lazy modules and async ffmpeg-static probe', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r5-startup-'));
    const assetsDir = path.join(rootDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const port = await getFreePort();
    const t0 = Date.now();

    const stdoutLines = [];
    const proc = spawn(process.execPath, [SERVER_PATH], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        ELECTRON: '1',
        USER_DATA_DIR: rootDir,
        ASSETS_DIR_OVERRIDE: assetsDir,
        KSK_FORK_T0: String(t0)
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for startup logs')), 15000);
        let buf = '';
        let gotStartup = false;
        let gotListen = false;
        let gotFfmpeg = false;

        proc.stdout.on('data', chunk => {
          buf += chunk.toString('utf8');
          const parts = buf.split(/\r?\n/);
          buf = parts.pop() || '';
          for (const line of parts) {
            stdoutLines.push(line);
            if (line.startsWith('[startup] {')) gotStartup = true;
            if (line.includes('KSK Server | port:')) gotListen = true;
            if (/^ffmpeg: available \(ffmpeg-static\)/.test(line)) gotFfmpeg = true;
            if (gotStartup && gotListen && gotFfmpeg) {
              clearTimeout(timer);
              resolve();
            }
          }
        });
        proc.once('exit', code => {
          clearTimeout(timer);
          if (!(gotStartup && gotListen && gotFfmpeg)) {
            reject(new Error(`Server exited early (${code}); stdout: ${stdoutLines.join(' | ')}`));
          }
        });
      });

      const marksLine = stdoutLines.find(l => l.startsWith('[startup] {'));
      assert.ok(marksLine, 'Missing [startup] JSON timing line');
      const marks = JSON.parse(marksLine.slice('[startup] '.length));
      assert.equal(marks.tiktokImportKickoffMs, 0);
      assert.equal(marks.archiverMs, 0);
      assert.equal(marks.unzipperMs, 0);
      assert.equal(marks.obsWebsocketMs, 0);
      assert.equal(marks.youtubeMs, 0);
      assert.equal(marks.donationsMs, 0);
      assert.equal(marks.avatarMs, 0);
      assert.ok(marks.ffmpegCheckMs < 100, `ffmpegCheckMs must be non-blocking (<100ms), got ${marks.ffmpegCheckMs}`);
      assert.deepEqual(marks.lazyModules, ['tiktok-live-connector', 'archiver', 'unzipper', 'obs-websocket-js', 'youtube-live', 'donations', 'avatar']);
      const startupIdx = stdoutLines.findIndex(l => l.startsWith('[startup] {'));
      const listenIdx = stdoutLines.findIndex(l => l.includes('KSK Server | port:'));
      assert.ok(startupIdx < listenIdx, '[startup] summary should print before KSK Server ready line');
    } finally {
      if (proc.exitCode === null) {
        await new Promise(resolve => {
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(resolve, 2000);
        });
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('caches lazy-load promises for concurrent calls and allows retry after failure', async () => {
    const src = fs.readFileSync(SERVER_PATH, 'utf8');
    const tiktokBlock = extractHelperBlock(src, 'let TikTokLiveConnection = null;', 'const app = express();');
    const backupBlock = extractHelperBlock(src, 'let _archiverPromise = null;', "app.get('/api/backup'");
    const ctx = vm.createContext({
      Promise, Error, Date, console,
      __startupMarks: {},
      require: () => { throw new Error('unused'); }
    });
    vm.runInContext(
      `${tiktokBlock}
${backupBlock}
globalThis.__lazy = { loadTikTokConnector, loadArchiver, loadUnzipper };`,
      ctx
    );

    const { loadTikTokConnector, loadArchiver, loadUnzipper } = ctx.__lazy;

    // TikTok: fail once -> clear promise with clear message -> concurrent retry calls loader only once
    await assert.rejects(
      () => loadTikTokConnector(async () => { throw new Error('network boom'); }),
      /Gagal memuat modul TikTok Live \(tiktok-live-connector\): network boom/
    );
    let ttCalls = 0;
    class FakeConn {}
    const ttLoader = () => {
      ttCalls++;
      return new Promise(resolve => setTimeout(() => resolve({ TikTokLiveConnection: FakeConn }), 10));
    };
    const [tt1, tt2] = await Promise.all([loadTikTokConnector(ttLoader), loadTikTokConnector(ttLoader)]);
    assert.equal(ttCalls, 1);
    assert.equal(tt1, FakeConn);
    assert.equal(tt2, FakeConn);

    // Archiver: fail once -> retry -> cached
    await assert.rejects(
      () => loadArchiver(() => { throw new Error('disk err'); }),
      /Gagal memuat modul backup \(archiver\): disk err/
    );
    let archCalls = 0;
    const fakeArch = () => ({});
    const [a1, a2] = await Promise.all([
      loadArchiver(() => { archCalls++; return Promise.resolve(fakeArch); }),
      loadArchiver(() => { archCalls++; return Promise.resolve(fakeArch); })
    ]);
    assert.equal(archCalls, 1);
    assert.equal(a1, fakeArch);
    assert.equal(a2, fakeArch);

    // Unzipper: fail once -> retry -> cached
    await assert.rejects(
      () => loadUnzipper(() => ({})),
      /Modul unzipper tidak valid/
    );
    let unzipCalls = 0;
    const fakeUnzip = { Open: { file: async () => ({ files: [] }) } };
    const [u1, u2] = await Promise.all([
      loadUnzipper(() => { unzipCalls++; return Promise.resolve(fakeUnzip); }),
      loadUnzipper(() => { unzipCalls++; return Promise.resolve(fakeUnzip); })
    ]);
    assert.equal(unzipCalls, 1);
    assert.equal(u1, fakeUnzip);
    assert.equal(u2, fakeUnzip);
  });

  it('handles concurrent connect calls, lazy backup, and lazy restore without crashing', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r5-integ-'));
    const assetsDir = path.join(rootDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const sampleFile = path.join(assetsDir, 'sample.png');
    const samplePng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex'
    );
    fs.writeFileSync(sampleFile, samplePng);
    const port = await getFreePort();

    const proc = spawn(process.execPath, [SERVER_PATH], {
      cwd: ROOT,
      env: {
        ...process.env,
        PORT: String(port),
        ELECTRON: '1',
        USER_DATA_DIR: rootDir,
        ASSETS_DIR_OVERRIDE: assetsDir
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Server startup timeout')), 15000);
        const poll = () => {
          httpReq(port, 'GET', '/api/stats')
            .then(r => { if (r.status === 200) { clearTimeout(timer); resolve(); } else setTimeout(poll, 150); })
            .catch(() => setTimeout(poll, 150));
        };
        poll();
      });

      // Concurrent connect calls (invalid/offline username triggers lazy-load concurrently without crashing)
      const [c1, c2] = await Promise.all([
        httpReq(port, 'POST', '/api/tiktok/connect', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'definitely_not_live_user_ksk_r5_a' })
        }),
        httpReq(port, 'POST', '/api/tiktok/connect', {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'definitely_not_live_user_ksk_r5_b' })
        })
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      assert.equal(JSON.parse(c1.text).ok, false);
      assert.equal(JSON.parse(c2.text).ok, false);

      // Server remains healthy after concurrent connects
      assert.equal((await httpReq(port, 'GET', '/api/stats')).status, 200);

      // Lazy backup
      const backupRes = await httpReq(port, 'GET', '/api/backup');
      assert.equal(backupRes.status, 200);
      assert.match(String(backupRes.headers['content-type'] || ''), /application\/zip/);
      assert.ok(backupRes.buf.length > 50, 'Expected non-empty zip backup');

      // Delete sample and restore via lazy unzipper
      fs.unlinkSync(sampleFile);
      assert.equal(fs.existsSync(sampleFile), false);

      const boundary = '----ksk-r5-boundary-' + Date.now();
      const bodyBuf = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="backup"; filename="backup.zip"\r\nContent-Type: application/zip\r\n\r\n`),
        backupRes.buf,
        Buffer.from(`\r\n--${boundary}--\r\n`)
      ]);
      const restoreRes = await httpReq(port, 'POST', '/api/restore', {
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(bodyBuf.length)
        },
        body: bodyBuf
      });
      assert.equal(restoreRes.status, 200, restoreRes.text);
      assert.equal(JSON.parse(restoreRes.text).ok, true);
      assert.equal(fs.existsSync(sampleFile), true);
      assert.deepEqual(fs.readFileSync(sampleFile), samplePng);
    } finally {
      if (proc.exitCode === null) {
        await new Promise(resolve => {
          proc.once('exit', resolve);
          proc.kill('SIGTERM');
          setTimeout(resolve, 2000);
        });
      }
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });

  it('normalizes ffmpeg-static path to app.asar.unpacked and falls back to PATH', async () => {
    const src = fs.readFileSync(SERVER_PATH, 'utf8');
    const block = extractHelperBlock(src, 'function normalizeAsarUnpackedPath(', "__timeStage('ffmpegCheckMs'");
    const logs = [];
    const ctx = vm.createContext({
      Promise, Date,
      fs: { existsSync: () => false },
      require: () => { throw new Error('missing'); },
      execFile: (_bin, _args, _opts, cb) => cb(new Error('nope')),
      console: { log: (...args) => logs.push(args.join(' ')) }
    });
    vm.runInContext(
      `${block}
globalThis.__ff = { normalizeAsarUnpackedPath, resolveFfmpegCandidates, probeFfmpegAsync, getState: () => ({ hasFfmpeg, ffmpegBin, ffmpegSource }) };`,
      ctx
    );

    const { normalizeAsarUnpackedPath, resolveFfmpegCandidates, probeFfmpegAsync, getState } = ctx.__ff;
    assert.equal(
      normalizeAsarUnpackedPath('C:\\App\\resources\\app.asar\\node_modules\\ffmpeg-static\\ffmpeg.exe'),
      'C:\\App\\resources\\app.asar.unpacked\\node_modules\\ffmpeg-static\\ffmpeg.exe'
    );
    assert.equal(
      normalizeAsarUnpackedPath('C:\\App\\resources\\app.asar.unpacked\\node_modules\\ffmpeg-static\\ffmpeg.exe'),
      'C:\\App\\resources\\app.asar.unpacked\\node_modules\\ffmpeg-static\\ffmpeg.exe'
    );

    const candsStatic = resolveFfmpegCandidates(
      () => 'C:\\App\\resources\\app.asar\\node_modules\\ffmpeg-static\\ffmpeg.exe',
      p => p.includes('app.asar.unpacked')
    );
    assert.deepEqual(JSON.parse(JSON.stringify(candsStatic)), [
      { bin: 'C:\\App\\resources\\app.asar.unpacked\\node_modules\\ffmpeg-static\\ffmpeg.exe', source: 'ffmpeg-static' },
      { bin: 'ffmpeg', source: 'PATH' }
    ]);

    const candsMissing = resolveFfmpegCandidates(() => { throw new Error('not installed'); }, () => false);
    assert.deepEqual(JSON.parse(JSON.stringify(candsMissing)), [{ bin: 'ffmpeg', source: 'PATH' }]);

    const ok = await probeFfmpegAsync(candsStatic, (bin, _args, _opts, cb) => {
      cb(bin === 'ffmpeg' ? null : new Error('static failed'));
    });
    assert.equal(ok, true);
    assert.deepEqual(JSON.parse(JSON.stringify(getState())), {
      hasFfmpeg: true,
      ffmpegBin: 'ffmpeg',
      ffmpegSource: 'PATH'
    });
    assert.ok(logs.some(l => l.includes('ffmpeg: available (PATH)')));
  });

  it('provides loading.html, non-premature error handling in main.js, and bundled FFmpeg license notices', () => {
    assert.ok(fs.existsSync(LOADING_HTML));
    const html = fs.readFileSync(LOADING_HTML, 'utf8');
    assert.equal(/<script/i.test(html), false);
    assert.equal(/\sonclick\s*=/i.test(html), false);
    assert.ok(html.includes('prefers-reduced-motion: reduce'));
    assert.ok(html.includes('Menyiapkan server lokal'));

    const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8');
    assert.ok(mainSrc.includes('KSK_FORK_T0'));
    assert.ok(mainSrc.includes('function isServerAlive()'));
    assert.ok(mainSrc.includes("path.join(__dirname, '..', 'public', 'loading.html')"));
    assert.equal(mainSrc.includes("dialog.showErrorBox('Error', 'Server gagal start."), false);
    assert.equal(mainSrc.includes('attempts < 40'), false);
    assert.ok(mainSrc.includes("serverProcess.on('error'"));
    assert.ok(mainSrc.includes('scheduleTryLoad(0)'));

    assert.ok(fs.existsSync(NOTICES_PATH));
    const notices = fs.readFileSync(NOTICES_PATH, 'utf8');
    assert.ok(notices.includes('GPL-3.0-or-later'));
    assert.ok(notices.includes('6.1.1'));
    assert.ok(notices.includes('gyan.dev'));

    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
    assert.equal(pkg.build.nsis.license, 'THIRD_PARTY_NOTICES.txt');
    const targets = (pkg.build.extraFiles || []).map(f => f.to);
    assert.ok(targets.includes('THIRD_PARTY_NOTICES.txt'));
    assert.ok(targets.includes('FFMPEG-LICENSE.txt'));
    assert.deepEqual(pkg.build.asarUnpack, ['node_modules/ffmpeg-static/**']);

    assert.ok(mainSrc.includes("path.join(process.resourcesPath, 'app.asar', 'server.js')"));
    assert.ok(mainSrc.includes('cwd: USER_DATA'));

    const serverSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    assert.equal(/writeFileSync\([^)]*__dirname/.test(serverSrc), false);
    assert.equal(/createWriteStream\([^)]*__dirname/.test(serverSrc), false);
    assert.equal(/mkdirSync\([^)]*__dirname/.test(serverSrc), false);
  });
});
