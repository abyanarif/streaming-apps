const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');

const chatAvatar = require('../public/js/chat-avatar.js');

const ROOT = path.join(__dirname, '..');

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

function httpRequest(port, method, reqPath, body = null) {
  return new Promise((resolve, reject) => {
    const headers = {};
    let payload = null;
    if (body !== null) {
      payload = Buffer.from(JSON.stringify(body));
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers,
      timeout: 8000
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        text: Buffer.concat(chunks).toString('utf8')
      }));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function waitForServer(port, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await httpRequest(port, 'GET', '/api/tiktok/settings');
      if (res.status === 200) return;
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('Server did not become ready in time');
}

function createFakeEl(tagName) {
  const attrs = new Map();
  const listeners = new Map();
  const classSet = new Set();
  const el = {
    tagName: String(tagName || 'div').toUpperCase(),
    className: '',
    textContent: '',
    children: [],
    parentNode: null,
    isConnected: true,
    _kskReleaseAvatar: null,
    classList: {
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
      contains: (c) => classSet.has(c)
    },
    setAttribute: (k, v) => {
      attrs.set(k.toLowerCase(), String(v));
      if (k === 'class') el.className = String(v);
    },
    getAttribute: (k) => attrs.has(k.toLowerCase()) ? attrs.get(k.toLowerCase()) : null,
    removeAttribute: (k) => {
      attrs.delete(k.toLowerCase());
      if (k === 'src') delete el.src;
    },
    hasAttribute: (k) => attrs.has(k.toLowerCase()),
    appendChild: (child) => {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild: (child) => {
      const idx = el.children.indexOf(child);
      if (idx >= 0) el.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener: (type, fn) => {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent: (type) => {
      const arr = [...(listeners.get(type) || [])];
      arr.forEach(fn => fn({ type, target: el }));
    },
    listenerCount: (type) => (listeners.get(type) || []).length,
    querySelector: (sel) => {
      for (const ch of el.children) {
        if (sel.startsWith('.') && ch.className.split(/\s+/).includes(sel.slice(1))) return ch;
        const found = ch.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll: (sel) => {
      const out = [];
      const sels = sel.split(',').map(s => s.trim());
      const visit = (node) => {
        for (const ch of node.children) {
          const matched = sels.some(s => {
            if (s === 'img.avatar-img') return ch.tagName === 'IMG' && ch.className.split(/\s+/).includes('avatar-img');
            if (s.startsWith('.')) return ch.className.split(/\s+/).includes(s.slice(1));
            return false;
          });
          if (matched) out.push(ch);
          visit(ch);
        }
      };
      visit(el);
      return out;
    }
  };
  return el;
}

describe('chat-avatar helper', () => {
  it('prioritizes avatarThumb over avatarLarge and skips invalid URLs', () => {
    const goodThumb = 'https://p16-common-sign.tiktokcdn.com/tos-alisg-avt-0068/abc.jpeg?x-expires=1';
    const goodLarge = 'https://p19-common-sign.tiktokcdn-us.com/tos-useast5-avt-0068/xyz.jpeg';

    assert.equal(
      chatAvatar.extractSafeAvatarUrl({
        user: {
          avatarThumb: { urlList: ['http://p16-common-sign.tiktokcdn.com/bad.jpg', 'https://evil.example/a.jpg', goodThumb] },
          avatarLarge: { urlList: [goodLarge] }
        }
      }),
      goodThumb
    );

    assert.equal(
      chatAvatar.extractSafeAvatarUrl({
        user: {
          avatarThumb: { urlList: ['data:image/png;base64,abc'] },
          avatarLarge: { urlList: [goodLarge] }
        }
      }),
      goodLarge
    );
  });

  it('rejects non-HTTPS, disallowed domains, spoofing, credentials, and non-443 ports', () => {
    const badUrls = [
      'http://p16-common-sign.tiktokcdn.com/a.jpg',
      'data:image/svg+xml,<svg/>',
      'javascript:alert(1)',
      'https://evil.com/a.jpg',
      'https://tiktokcdn.com/a.jpg',
      'https://tiktokcdn.com.evil.com/a.jpg',
      'https://p16-evil-tiktokcdn.com/a.jpg',
      'https://user:pass@p16-common-sign.tiktokcdn.com/a.jpg',
      'https://p16-common-sign.tiktokcdn.com:8443/a.jpg',
      '/icons/logo.png'
    ];
    for (const u of badUrls) {
      assert.equal(chatAvatar.isAllowedAvatarUrl(u, { allowTestLocal: false }), '', `Expected reject for ${u}`);
    }
    assert.equal(chatAvatar.isAllowedAvatarUrl('/icons/logo.png', { allowTestLocal: true }), '/icons/logo.png');
    assert.equal(chatAvatar.isAllowedAvatarUrl('https://p16-common-sign.tiktokcdn.com/ok.jpg'), 'https://p16-common-sign.tiktokcdn.com/ok.jpg');
    assert.equal(chatAvatar.isAllowedAvatarUrl('https://p19-common-sign.tiktokcdn-us.com/ok.jpg'), 'https://p19-common-sign.tiktokcdn-us.com/ok.jpg');
  });

  it('creates zero img elements when disabled or URL disallowed', () => {
    let imgCreated = 0;
    const fakeDoc = {
      createElement: (tag) => {
        if (String(tag).toLowerCase() === 'img') imgCreated++;
        return createFakeEl(tag);
      }
    };

    const holderOff = createFakeEl('div');
    const rOff = chatAvatar.mountChatAvatar({
      containerEl: holderOff,
      initial: 'b',
      url: 'https://p16-common-sign.tiktokcdn.com/ok.jpg',
      enabled: false,
      doc: fakeDoc
    });
    assert.equal(rOff.requested, false);
    assert.equal(imgCreated, 0);
    assert.equal(holderOff.querySelector('.avatar-initial').textContent, 'B');

    const holderBad = createFakeEl('div');
    const rBad = chatAvatar.mountChatAvatar({
      containerEl: holderBad,
      initial: 'x',
      url: 'https://evil.example/avatar.jpg',
      enabled: true,
      doc: fakeDoc
    });
    assert.equal(rBad.requested, false);
    assert.equal(imgCreated, 0);
    assert.equal(holderBad.querySelector('.avatar-initial').textContent, 'X');
  });

  it('shows initial first, swaps on load, falls back on error, and releases src on eviction', () => {
    const fakeDoc = { createElement: (tag) => createFakeEl(tag) };

    const row = createFakeEl('div');
    const holder = createFakeEl('div');
    holder.className = 'msg-avatar';
    row.appendChild(holder);

    const res = chatAvatar.mountChatAvatar({
      containerEl: holder,
      initial: 'n',
      url: 'https://p16-common-sign.tiktokcdn.com/ok.jpg',
      enabled: true,
      doc: fakeDoc
    });
    assert.equal(res.requested, true);
    assert.equal(res.img.decoding, 'async');
    assert.equal(res.img.referrerPolicy, 'no-referrer');
    assert.equal(res.img.hasAttribute('onerror'), false);
    assert.equal(holder.classList.contains('has-photo'), false);

    res.img.naturalWidth = 64;
    res.img.dispatchEvent('load');
    assert.equal(holder.classList.contains('has-photo'), true);

    chatAvatar.releaseRowAvatars(row);
    assert.equal(holder.classList.contains('has-photo'), false);
    assert.equal(res.img.hasAttribute('src'), false);
    assert.equal(holder.children.filter(c => c.tagName === 'IMG').length, 0);
    assert.equal(res.img.listenerCount('load'), 0);
    assert.equal(res.img.listenerCount('error'), 0);

    // Error fallback keeps initial visible and cleans up img
    const holderErr = createFakeEl('div');
    const resErr = chatAvatar.mountChatAvatar({
      containerEl: holderErr,
      initial: 'z',
      url: 'https://p19-common-sign.tiktokcdn-us.com/fail.jpg',
      enabled: true,
      doc: fakeDoc
    });
    resErr.img.dispatchEvent('error');
    assert.equal(holderErr.classList.contains('has-photo'), false);
    assert.equal(holderErr.querySelector('.avatar-initial').textContent, 'Z');
    assert.equal(holderErr.children.filter(c => c.tagName === 'IMG').length, 0);
  });
});

describe('chat-avatar server integration & CSP', () => {
  let tmpDir;
  let port;
  let proc;

  after(async () => {
    if (proc && proc.exitCode === null) proc.kill();
    if (tmpDir) {
      await new Promise(r => setTimeout(r, 200));
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  });

  it('defaults all 3 toggles off, serves strict CSP img-src, isolates partial updates, and emits local test avatar', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-avatar-test-'));
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });

    // Seed legacy settings without showAvatar or activityLog
    fs.writeFileSync(path.join(tmpDir, 'tiktok_settings.json'), JSON.stringify({
      username: 'legacy_user',
      chatOverlay: { enabled: true, showMemberJoin: true, theme: 'bersih' },
      inGameOverlay: { enabled: false, showMemberJoin: false, opacity: 0.7 }
    }));

    port = await getFreePort();
    proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: tmpDir,
      env: {
        ...process.env,
        ELECTRON: '1',
        PORT: String(port),
        USER_DATA_DIR: tmpDir,
        ASSETS_DIR_OVERRIDE: assetsDir
      },
      stdio: 'ignore'
    });
    await waitForServer(port);

    // 1. Legacy defaults all false
    const get1 = await httpRequest(port, 'GET', '/api/tiktok/settings');
    assert.equal(get1.status, 200);
    const s1 = JSON.parse(get1.text);
    assert.equal(s1.chatOverlay.showAvatar, false);
    assert.equal(s1.inGameOverlay.showAvatar, false);
    assert.equal(s1.activityLog.showAvatar, false);

    // 2. CSP img-src strictly lists observed TikTok CDN apex wildcards (no bare https: or *)
    const csp = String(get1.headers['content-security-policy'] || '');
    const imgSrcMatch = csp.match(/img-src\s+([^;]+)/i);
    assert.ok(imgSrcMatch, 'CSP img-src missing');
    const imgTokens = imgSrcMatch[1].trim().split(/\s+/);
    assert.ok(imgTokens.includes("'self'"));
    assert.ok(imgTokens.includes('https://*.tiktokcdn.com'));
    assert.ok(imgTokens.includes('https://*.tiktokcdn-us.com'));
    assert.ok(!imgTokens.includes('https:'), 'CSP must not allow bare https:');
    assert.ok(!imgTokens.includes('*'), 'CSP must not allow *');

    // 3. Partial updates keep toggles independent
    await httpRequest(port, 'POST', '/api/tiktok/settings', { activityLog: { showAvatar: true } });
    const s2 = JSON.parse((await httpRequest(port, 'GET', '/api/tiktok/settings')).text);
    assert.equal(s2.activityLog.showAvatar, true);
    assert.equal(s2.chatOverlay.showAvatar, false);
    assert.equal(s2.inGameOverlay.showAvatar, false);

    await httpRequest(port, 'POST', '/api/tiktok/settings', { chatOverlay: { showAvatar: true } });
    const s3 = JSON.parse((await httpRequest(port, 'GET', '/api/tiktok/settings')).text);
    assert.equal(s3.activityLog.showAvatar, true);
    assert.equal(s3.chatOverlay.showAvatar, true);
    assert.equal(s3.inGameOverlay.showAvatar, false);

    // 4. test-chat emits local static test avatar with test: true without writing avatar URL to disk
    const openRes = await httpRequest(port, 'GET', '/socket.io/?EIO=4&transport=polling');
    const sidMatch = openRes.text.match(/"sid":"([^"]+)"/);
    assert.ok(sidMatch, 'Failed to open Engine.IO polling session');
    const sid = sidMatch[1];

    // Connect default Socket.IO namespace
    await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: `/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8', 'Content-Length': 2 }
      }, (res) => { res.resume(); res.on('end', resolve); });
      req.on('error', reject);
      req.write('40');
      req.end();
    });

    const pollPromise = httpRequest(port, 'GET', `/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`);
    await new Promise(r => setTimeout(r, 80));
    const tcRes = await httpRequest(port, 'POST', '/api/tiktok/test-chat');
    assert.equal(tcRes.status, 200);

    let ev = null;
    const firstPoll = await pollPromise;
    let combined = firstPoll.text;
    for (let attempt = 0; attempt < 3 && !ev; attempt++) {
      const m = combined.match(/42\["tiktok-chat",(\{[^}]+\})\]/);
      if (m) {
        ev = JSON.parse(m[1]);
        break;
      }
      const next = await httpRequest(port, 'GET', `/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`);
      combined += '\n' + next.text;
    }
    assert.ok(ev, 'Expected tiktok-chat event payload in Socket.IO polling stream');

    assert.equal(ev.test, true);
    assert.equal(ev.profilePic, '/icons/logo.png');

    const diskRaw = fs.readFileSync(path.join(tmpDir, 'tiktok_settings.json'), 'utf8');
    assert.ok(!/tiktokcdn\.com/i.test(diskRaw), 'settings file must not store viewer avatar URLs');
    assert.ok(!diskRaw.includes('/icons/logo.png'), 'settings file must not store test avatar URL');
  });
});

describe('overlay contrast & avatar hygiene', () => {
  it('keeps transparent canvas, all 6 themes, dark scrim on bersih, and --ov-alpha', () => {
    const obsHtml = fs.readFileSync(path.join(ROOT, 'public', 'obs-chat.html'), 'utf8');
    const igHtml = fs.readFileSync(path.join(ROOT, 'public', 'overlay-chat.html'), 'utf8');
    const themes = ['gelembung', 'bubble', 'anime', 'pixel', 'cozy'];

    for (const [name, html] of [['obs-chat.html', obsHtml], ['overlay-chat.html', igHtml]]) {
      assert.match(html, /html,body\{[^}]*background:transparent/, `${name} must keep transparent background`);
      assert.match(html, /data-theme="bersih"/, `${name} must default to bersih theme`);
      for (const t of themes) {
        assert.match(html, new RegExp(`\\[data-theme="${t}"\\]`), `${name} missing theme ${t}`);
      }
      assert.match(html, /--ov-alpha/, `${name} must drive scrim opacity with --ov-alpha`);
      assert.doesNotMatch(html, /background:rgba\(255,255,255,\.03\)/, `${name} must not use invisible white-on-white row scrim`);
      assert.doesNotMatch(html, /document\.body\.style\.opacity\s*=/, `${name} must not dim text via body.style.opacity`);
      assert.doesNotMatch(html, /getElementById\('chat'\)\.style\.opacity\s*=/, `${name} must not dim text via #chat.style.opacity`);
      assert.doesNotMatch(html, /onerror\s*=/i, `${name} must not use inline onerror`);
      assert.match(html, /\/js\/chat-avatar\.js/, `${name} must load chat-avatar.js`);
      assert.match(html, /releaseRowAvatars/, `${name} must release avatar refs on eviction`);
    }
    assert.match(igHtml, /#header\{[^}]*rgba\(10,12,18/, 'overlay-chat #header must have dark scrim');
    assert.doesNotMatch(obsHtml, /member-bar[^>]*<img/i, 'member-bar must not render avatar images');
    assert.doesNotMatch(igHtml, /member-bar[^>]*<img/i, 'member-bar must not render avatar images');
  });
});
