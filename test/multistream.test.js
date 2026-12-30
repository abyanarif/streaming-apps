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

const chatAvatar = require('../public/js/chat-avatar.js');
const ytLib = require('../lib/youtube-live.js');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const TEST_TOKEN = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';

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

function httpReq(host, port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    let payload = null;
    if (body !== null) {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = String(payload.length);
    }
    const req = http.request({ host, port, method, path: urlPath, headers: reqHeaders, timeout: 8000 }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          text: buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8')),
        });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function waitForServer(port, proc, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (proc.exitCode !== null) throw new Error(`Server exited early with code ${proc.exitCode}`);
    try {
      const r = await httpReq('127.0.0.1', port, 'GET', '/api/stats');
      if (r.status === 200) return;
    } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error('Server did not become ready in time');
}

describe('Live Stream (Multistream TikTok + YouTube)', () => {
  let rootDir;
  let userDataDir;
  let port;
  let proc;
  let startupMarks = null;

  before(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-multistream-test-'));
    userDataDir = path.join(rootDir, 'user-data');
    const assetsDir = path.join(userDataDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(
      path.join(userDataDir, 'lan_access.json'),
      JSON.stringify({ enabled: true, token: TEST_TOKEN })
    );

    port = await getFreePort();
    proc = spawn(process.execPath, [SERVER_PATH], {
      cwd: userDataDir,
      env: {
        ...process.env,
        ELECTRON: '1',
        PORT: String(port),
        USER_DATA_DIR: userDataDir,
        ASSETS_DIR_OVERRIDE: assetsDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutBuf = '';
    proc.stdout.on('data', chunk => {
      stdoutBuf += chunk.toString('utf8');
      const m = stdoutBuf.match(/\[startup\] (\{[^\r\n]+\})/);
      if (m && !startupMarks) {
        try { startupMarks = JSON.parse(m[1]); } catch {}
      }
    });

    await waitForServer(port, proc);
    for (let i = 0; i < 20 && !startupMarks; i++) {
      await new Promise(r => setTimeout(r, 50));
    }
  });

  after(async () => {
    if (proc && proc.exitCode === null) {
      await new Promise(resolve => {
        proc.once('exit', resolve);
        proc.kill('SIGTERM');
        setTimeout(resolve, 2000);
      });
    }
    if (rootDir) {
      try { fs.rmSync(rootDir, { recursive: true, force: true }); } catch {}
    }
  });

  it('1) defaults perf.youtube to false, reports youtubeMs === 0, and blocks YouTube endpoints with 503', async () => {
    assert.ok(startupMarks, 'Missing [startup] JSON log');
    assert.equal(startupMarks.youtubeMs, 0);
    assert.ok(Array.isArray(startupMarks.lazyModules));
    assert.ok(startupMarks.lazyModules.includes('youtube-live'));

    const perfRes = await httpReq('127.0.0.1', port, 'GET', '/api/perf-settings');
    assert.equal(perfRes.status, 200);
    assert.equal(perfRes.json().youtube, false);

    const statusRes = await httpReq('127.0.0.1', port, 'GET', '/api/youtube/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json().enabled, false);
    assert.equal(statusRes.json().connected, false);

    const disabledEndpoints = [
      ['/api/youtube/connect', { target: '@tester' }],
      ['/api/youtube/disconnect', {}],
      ['/api/youtube/test-chat', {}],
      ['/api/youtube/test-superchat', {}],
      ['/api/youtube/test-membership', {}],
    ];
    for (const [ep, body] of disabledEndpoints) {
      const r = await httpReq('127.0.0.1', port, 'POST', ep, { body });
      assert.equal(r.status, 503, `Expected 503 for ${ep}`);
      assert.equal(r.json().code, 'YOUTUBE_DISABLED');
    }
  });

  it('2) tears down YouTube cleanly on perf disable and mode switch to tiktok', async () => {
    // Unit-level teardown verification extracted from server.js
    const src = fs.readFileSync(SERVER_PATH, 'utf8');
    const startIdx = src.indexOf('const YT_MODES = new Set(');
    const endIdx = src.indexOf('function playYouTubeAlertSound(');
    assert.ok(startIdx >= 0 && endIdx > startIdx, 'Could not locate YouTube teardown block in server.js');

    const emitted = [];
    const spamMap = new Map([['tiktok:u1', { count: 1 }], ['youtube:u1', { count: 2 }]]);
    let disconnectCalls = 0;
    let removedListeners = 0;
    const ctx = vm.createContext({
      Map, Set, Array, Number, String, Math, Date, Promise, Error, Object, JSON,
      ttConnected: true,
      ttViewers: 7,
      ttSpamMap: spamMap,
      YT_SETTINGS_FILE: 'nonexistent.json',
      fs: { readFileSync: () => { throw new Error('ENOENT'); } },
      chatAvatar,
      loadPerfSettings: () => ({ youtube: true }),
      io: { emit: (ev, payload) => emitted.push({ ev, payload: JSON.parse(JSON.stringify(payload)) }) },
    });
    vm.runInContext(
      `${src.slice(startIdx, endIdx)}
globalThis.__yt = {
  teardownYouTube,
  seed(client) {
    ytClient = client;
    ytConnected = true;
    ytConnecting = false;
    ytViewers = 13;
    ytVideoId = 'dQw4w9WgXcQ';
    ytChannelTitle = 'TestChannel';
  },
  getState: () => ({ hasClient: ytClient !== null, ytConnected, ytViewers, ytVideoId, ytChannelTitle }),
  getLiveViewersPayload
};`,
      ctx
    );

    ctx.__yt.seed({
      removeAllListeners: () => { removedListeners++; },
      disconnect: () => { disconnectCalls++; },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.__yt.getLiveViewersPayload())), { total: 20, tiktok: 7, youtube: 13 });

    await ctx.__yt.teardownYouTube('perf_disabled');
    assert.equal(removedListeners, 1);
    assert.equal(disconnectCalls, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.__yt.getState())), {
      hasClient: false,
      ytConnected: false,
      ytViewers: 0,
      ytVideoId: null,
      ytChannelTitle: '',
    });
    assert.equal(spamMap.has('youtube:u1'), false);
    assert.equal(spamMap.has('tiktok:u1'), true);
    assert.equal(emitted.some(e => e.ev === 'youtube-status' && e.payload.reason === 'perf_disabled'), true);
    assert.deepEqual(emitted.find(e => e.ev === 'live-viewers').payload, { total: 7, tiktok: 7, youtube: 0 });

    // Live server round-trip: enable -> double -> test-chat 200 -> switch tiktok -> disable 503
    const enRes = await httpReq('127.0.0.1', port, 'POST', '/api/perf-settings', { body: { youtube: true } });
    assert.equal(enRes.status, 200);
    assert.equal(enRes.json().settings.youtube, true);

    const modeDouble = await httpReq('127.0.0.1', port, 'POST', '/api/youtube/settings', { body: { mode: 'double', target: '@sample' } });
    assert.equal(modeDouble.status, 200);
    assert.equal(modeDouble.json().settings.mode, 'double');

    const tc = await httpReq('127.0.0.1', port, 'POST', '/api/youtube/test-chat');
    assert.equal(tc.status, 200);
    assert.equal(tc.json().payload.platform, 'youtube');

    const modeTT = await httpReq('127.0.0.1', port, 'POST', '/api/youtube/settings', { body: { mode: 'tiktok' } });
    assert.equal(modeTT.status, 200);
    assert.equal(modeTT.json().settings.mode, 'tiktok');

    const offRes = await httpReq('127.0.0.1', port, 'POST', '/api/perf-settings', { body: { youtube: false } });
    assert.equal(offRes.status, 200);
    const tcOff = await httpReq('127.0.0.1', port, 'POST', '/api/youtube/test-chat');
    assert.equal(tcOff.status, 503);
    assert.equal(tcOff.json().code, 'YOUTUBE_DISABLED');
  });

  it('3) serves /live and legacy /tiktok aliases while locking admin endpoints from LAN', async () => {
    for (const p of ['/live', '/tiktok', '/tiktok.html']) {
      const r = await httpReq('127.0.0.1', port, 'GET', p);
      assert.equal(r.status, 200, `Expected 200 for ${p}`);
      assert.ok(r.text.includes('id="live-connect-grid"'));
      assert.ok(r.text.includes('id="yt-cc"'));
      assert.equal(r.text.includes('id="live-mode-switcher"'), false, '3-mode switcher should be removed');
    }

    if (!lanIP) return;
    const cookieHeaders = { Host: `${lanIP}:${port}`, Cookie: `ksk_lan=${TEST_TOKEN}` };

    const deniedRoutes = [
      ['GET', '/live'],
      ['GET', '/api/youtube/settings'],
      ['POST', '/api/youtube/settings'],
      ['GET', '/api/youtube/status'],
      ['POST', '/api/youtube/connect'],
      ['POST', '/api/youtube/disconnect'],
      ['POST', '/api/youtube/test-chat'],
      ['GET', '/api/live/status'],
      ['POST', '/api/live/connect-all'],
      ['POST', '/api/live/disconnect-all'],
    ];
    for (const [m, p] of deniedRoutes) {
      const r = await httpReq(lanIP, port, m, p, { headers: cookieHeaders, body: m === 'POST' ? {} : null });
      assert.equal(r.status, 403, `Expected LAN 403 for ${m} ${p}`);
    }

    const noCookieOverlay = await httpReq(lanIP, port, 'GET', '/api/live/overlay-config', {
      headers: { Host: `${lanIP}:${port}` },
    });
    assert.equal(noCookieOverlay.status, 403);

    const okOverlay = await httpReq(lanIP, port, 'GET', '/api/live/overlay-config', { headers: cookieHeaders });
    assert.equal(okOverlay.status, 200);
    const cfg = okOverlay.json();
    assert.equal('target' in cfg, false, 'overlay-config must not expose channel target');
    assert.equal('password' in cfg, false);
    assert.equal(typeof cfg.showPlatformBadge, 'boolean');
    assert.equal(typeof cfg.youtubeShowAvatar, 'boolean');
  });

  it('4) parses YouTube targets/actions, enforces anti-SSRF & backlog guard, and runs shared commands with per-platform spam guard', async () => {
    assert.equal(ytLib.parseYouTubeTarget('@gamer_id').fetchUrl, 'https://www.youtube.com/@gamer_id/live');
    assert.equal(ytLib.parseYouTubeTarget('https://www.youtube.com/channel/UC1234567890abcd').fetchUrl, 'https://www.youtube.com/channel/UC1234567890abcd/live');
    assert.equal(ytLib.parseYouTubeTarget('https://www.youtube.com/watch?v=dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
    assert.equal(ytLib.parseYouTubeTarget('https://youtu.be/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
    assert.equal(ytLib.parseYouTubeTarget('https://www.youtube.com/live/dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
    assert.equal(ytLib.parseYouTubeTarget('dQw4w9WgXcQ').videoId, 'dQw4w9WgXcQ');
    for (const bad of ['http://www.youtube.com/@a', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'http://127.0.0.1:3000/live', 'javascript:alert(1)']) {
      assert.equal(ytLib.parseYouTubeTarget(bad), null, `Expected reject for ${bad}`);
    }

    const html = `
      <script>ytcfg.set({"INNERTUBE_API_KEY":"PUBKEY","INNERTUBE_CLIENT_VERSION":"2.20250101.00.00"});</script>
      <script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"dQw4w9WgXcQ","author":"TestCh","isLive":true}};</script>
      <script>var ytInitialData = {"contents":{"twoColumnWatchNextResults":{"conversationBar":{"liveChatRenderer":{"continuations":[{"timedContinuationData":{"continuation":"C1","timeoutMs":1000}}]}}}}};</script>
    `;
    const meta = ytLib.extractWatchMetadata(html);
    assert.equal(meta.ok, true);
    assert.equal(meta.videoId, 'dQw4w9WgXcQ');
    assert.equal(meta.channelTitle, 'TestCh');

    const offlineMeta = ytLib.extractWatchMetadata('<script>ytcfg.set({"INNERTUBE_API_KEY":"K"});</script>');
    assert.equal(offlineMeta.ok, false);
    assert.equal(offlineMeta.code, 'LIVE_OFFLINE');

    const actions = ytLib.parseLiveChatActions([
      {
        addChatItemAction: {
          item: {
            liveChatTextMessageRenderer: {
              id: 'm1',
              authorName: { simpleText: 'Alice' },
              authorExternalChannelId: 'UCa',
              authorPhoto: { thumbnails: [{ url: 'https://yt3.ggpht.com/a=s32', width: 32 }] },
              authorBadges: [{ liveChatAuthorBadgeRenderer: { icon: { iconType: 'MODERATOR' } } }],
              message: { runs: [{ text: 'Halo ' }, { emoji: { shortcuts: [':gg:'] } }] },
            },
          },
        },
      },
      {
        addChatItemAction: {
          item: {
            liveChatPaidMessageRenderer: {
              id: 'm2',
              authorName: { simpleText: 'Sultan' },
              authorExternalChannelId: 'UCs',
              purchaseAmountText: { simpleText: 'Rp50.000' },
              message: { runs: [{ text: 'Mantap!' }] },
            },
          },
        },
      },
      {
        addChatItemAction: {
          item: {
            liveChatMembershipItemRenderer: {
              id: 'm3',
              authorName: { simpleText: 'Bob' },
              authorExternalChannelId: 'UCb',
              headerSubtext: { simpleText: 'Welcome!' },
            },
          },
        },
      },
    ]);
    assert.equal(actions.length, 3);
    assert.equal(actions[0].comment, 'Halo :gg:');
    assert.equal(actions[0].messageParts, null);
    assert.deepEqual(actions[0].badges, ['moderator']);
    assert.equal(actions[1].isSuperChat, true);
    assert.equal(actions[1].amount, 'Rp50.000');
    assert.equal(actions[2].isMembership, true);

    // YouTube emoji parsing: standard Unicode emojiId vs custom emoji thumbnails & security fallback
    const emojiActions = ytLib.parseLiveChatActions([
      {
        addChatItemAction: {
          item: {
            liveChatTextMessageRenderer: {
              id: 'em-uni',
              authorName: { simpleText: 'Uci' },
              authorExternalChannelId: 'UCu',
              message: {
                runs: [
                  { text: 'Mantap ' },
                  { emoji: { emojiId: '😊', shortcuts: [':smiling_face_with_smiling_eyes:'] } },
                  { emoji: { emojiId: '❤️', isCustomEmoji: false, shortcuts: [':red_heart:'] } },
                ],
              },
            },
          },
        },
      },
      {
        addChatItemAction: {
          item: {
            liveChatTextMessageRenderer: {
              id: 'em-custom',
              authorName: { simpleText: 'Dina' },
              authorExternalChannelId: 'UCd',
              message: {
                runs: [
                  { text: 'Halo ' },
                  {
                    emoji: {
                      emojiId: 'UCabc/1',
                      isCustomEmoji: true,
                      shortcuts: [':hand-pink-waving:'],
                      image: { thumbnails: [{ url: 'https://yt3.ggpht.com/hand=w48-h48', width: 48 }] },
                    },
                  },
                  {
                    emoji: {
                      emojiId: 'UCabc/2',
                      isCustomEmoji: true,
                      shortcuts: [':gaming-gg:'],
                      image: { thumbnails: [{ url: 'https://www.youtube.com/s/gaming/emoji/7ff574f2/emoji.png', width: 48 }] },
                    },
                  },
                  {
                    emoji: {
                      emojiId: 'UCabc/bad1',
                      isCustomEmoji: true,
                      shortcuts: [':bad-watch:'],
                      image: { thumbnails: [{ url: 'https://www.youtube.com/watch?v=abc', width: 48 }] },
                    },
                  },
                  {
                    emoji: {
                      emojiId: 'UCabc/bad2',
                      isCustomEmoji: true,
                      shortcuts: [':bad-http:'],
                      image: { thumbnails: [{ url: 'http://yt3.ggpht.com/a.png', width: 48 }] },
                    },
                  },
                  {
                    emoji: {
                      emojiId: 'UCabc/bad3',
                      isCustomEmoji: true,
                      shortcuts: [':bad-evil:'],
                      image: { thumbnails: [{ url: 'https://evil.example/e.png', width: 48 }] },
                    },
                  },
                ],
              },
            },
          },
        },
      },
    ]);
    assert.equal(emojiActions[0].comment, 'Mantap 😊❤️');
    assert.equal(emojiActions[0].messageParts, null);
    assert.equal(emojiActions[1].comment, 'Halo :hand-pink-waving::gaming-gg::bad-watch::bad-http::bad-evil:');
    assert.deepEqual(emojiActions[1].messageParts, [
      { t: 'text', v: 'Halo ' },
      { t: 'emoji', url: 'https://yt3.ggpht.com/hand=w48-h48', alt: ':hand-pink-waving:' },
      { t: 'emoji', url: 'https://www.youtube.com/s/gaming/emoji/7ff574f2/emoji.png', alt: ':gaming-gg:' },
      { t: 'text', v: ':bad-watch::bad-http::bad-evil:' },
    ]);

    // Safe DOM rendering for custom emoji + error fallback to alt text
    const makeNode = (tagName) => {
      const attrs = new Map();
      const listeners = new Map();
      const node = {
        tagName: String(tagName).toUpperCase(),
        className: '',
        textContent: '',
        alt: '',
        title: '',
        src: '',
        children: [],
        parentNode: null,
        setAttribute(k, v) { attrs.set(k.toLowerCase(), String(v)); },
        getAttribute(k) { return attrs.has(k.toLowerCase()) ? attrs.get(k.toLowerCase()) : null; },
        hasAttribute(k) { return attrs.has(k.toLowerCase()); },
        removeAttribute(k) {
          attrs.delete(k.toLowerCase());
          if (k === 'src') node.src = '';
        },
        appendChild(ch) {
          ch.parentNode = node;
          node.children.push(ch);
          return ch;
        },
        replaceChild(next, old) {
          const idx = node.children.indexOf(old);
          if (idx >= 0) {
            old.parentNode = null;
            next.parentNode = node;
            node.children[idx] = next;
          }
          return old;
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
          const arr = listeners.get(type);
          if (!arr) return;
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchError() {
          for (const fn of [...(listeners.get('error') || [])]) fn();
        },
      };
      return node;
    };
    const fakeDoc = {
      createElement: (t) => makeNode(t),
      createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt), parentNode: null }),
    };
    const msgHost = makeNode('span');
    chatAvatar.renderMessageContent(msgHost, emojiActions[1].comment, emojiActions[1].messageParts, fakeDoc);
    assert.equal(msgHost.children.length, 4);
    const waveImg = msgHost.children[1];
    assert.equal(waveImg.tagName, 'IMG');
    assert.equal(waveImg.className, 'chat-emoji');
    assert.equal(waveImg.decoding, 'async');
    assert.equal(waveImg.referrerPolicy, 'no-referrer');
    assert.equal(waveImg.hasAttribute('onerror'), false);
    assert.equal(waveImg.src, 'https://yt3.ggpht.com/hand=w48-h48');
    assert.equal(waveImg.alt, ':hand-pink-waving:');
    waveImg.dispatchError();
    assert.equal(msgHost.children[1].nodeType, 3);
    assert.equal(msgHost.children[1].textContent, ':hand-pink-waving:');
    assert.equal(ytLib.parseViewersFromMetadata({
      actions: [{ updateViewershipAction: { viewCount: { videoViewCountRenderer: { viewCount: { runs: [{ text: '1.234' }] } } } } }],
    }), 1234);

    // Redirect SSRF guard
    const redirectClient = new ytLib.YouTubeLiveClient({
      fetchImpl: async () => ({ ok: true, status: 200, url: 'https://evil.example/x', text: async () => html }),
    });
    await assert.rejects(() => redirectClient.connect('@tester'), err => err.code === 'INVALID_REDIRECT');

    // Backlog guard & abort on disconnect
    let pollIdx = 0;
    let aborted = false;
    const emittedItems = [];
    const client = new ytLib.YouTubeLiveClient({
      chatPollFallbackMs: 1000,
      viewerPollIntervalMs: 60000,
      fetchImpl: async (url, init) => {
        if (url.endsWith('/live')) return { ok: true, status: 200, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', text: async () => html };
        pollIdx++;
        if (pollIdx === 1) {
          return {
            ok: true, status: 200, url,
            json: async () => ({
              continuationContents: {
                liveChatContinuation: {
                  actions: [{ addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'old-1', authorName: { simpleText: 'Old' }, authorExternalChannelId: 'UCo', message: { runs: [{ text: '!boom' }] } } } } }],
                  continuations: [{ timedContinuationData: { continuation: 'C2', timeoutMs: 1000 } }],
                },
              },
            }),
          };
        }
        return new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })); });
          setTimeout(() => resolve({
            ok: true, status: 200, url,
            json: async () => ({
              continuationContents: {
                liveChatContinuation: {
                  actions: [
                    { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'old-1', authorName: { simpleText: 'Old' }, authorExternalChannelId: 'UCo', message: { runs: [{ text: '!boom' }] } } } } },
                    { addChatItemAction: { item: { liveChatTextMessageRenderer: { id: 'new-1', authorName: { simpleText: 'New' }, authorExternalChannelId: 'UCn', message: { runs: [{ text: 'Halo' }] } } } } },
                  ],
                  continuations: [{ timedContinuationData: { continuation: 'C3', timeoutMs: 1000 } }],
                },
              },
            }),
          }), 20);
        });
      },
    });
    client.on('error', () => {});
    client.on('chat', it => emittedItems.push(it));
    await client.connect('@tester');
    await new Promise(r => setTimeout(r, 1200));
    client.disconnect();
    assert.equal(emittedItems.some(i => i.id === 'old-1'), false, 'Backlog message must be skipped');
    assert.equal(emittedItems.filter(i => i.id === 'new-1').length, 1);

    // Abort in-flight fetch on disconnect
    const hangClient = new ytLib.YouTubeLiveClient({
      fetchImpl: (_url, init) => new Promise((_res, rej) => {
        init.signal.addEventListener('abort', () => { aborted = true; rej(Object.assign(new Error('Aborted'), { name: 'AbortError' })); });
      }),
    });
    const pendingConn = hangClient.connect('@tester').catch(() => {});
    hangClient.disconnect();
    await pendingConn;
    assert.equal(aborted, true, 'disconnect() must abort in-flight request');

    // Shared command & per-platform spam guard isolation
    const srvSrc = fs.readFileSync(SERVER_PATH, 'utf8');
    const spamStart = srvSrc.indexOf('function isSpamBlocked(');
    const spamEnd = srvSrc.indexOf('function processTTCommand(');
    const evList = [];
    const cmdCtx = vm.createContext({
      Map, Date, Math, String, Number, Object, Array,
      ttSpamMap: new Map(),
      loadMeta: () => ({ 'boom.mp3': { volume: 1 } }),
      incrementTrigger: () => {},
      isAllowedMediaExt: () => true,
      MEDIA_DIR: '.',
      fs: { readdirSync: () => [] },
      io: { emit: (ev, payload) => evList.push({ ev, payload: JSON.parse(JSON.stringify(payload)) }) },
    });
    vm.runInContext(`${srvSrc.slice(spamStart, spamEnd)}\nglobalThis.__cmd = { processLiveCommand };`, cmdCtx);
    const ttCfg = { commands: { '!boom': { action: 'trigger', target: 'boom.mp3' } }, spamGuard: { enabled: true, cooldownMs: 5000, maxPerMinute: 10 } };
    cmdCtx.__cmd.processLiveCommand({ platform: 'tiktok', user: 'U1', userId: 'u1', comment: '!boom' }, ttCfg);
    cmdCtx.__cmd.processLiveCommand({ platform: 'youtube', user: 'U1', userId: 'u1', comment: '!boom' }, ttCfg);
    cmdCtx.__cmd.processLiveCommand({ platform: 'youtube', user: 'U1', userId: 'u1', comment: '!boom' }, ttCfg);
    assert.equal(evList.filter(e => e.ev === 'tiktok-cmd-triggered').length, 2, 'Same userId across platforms must be isolated');
    assert.equal(evList.filter(e => e.ev === 'tiktok-spam-blocked' && e.payload.platform === 'youtube').length, 1);
  });

  it('5) enforces YouTube avatar allowlist, strict CSP img-src, and zero PII on disk', async () => {
    assert.equal(chatAvatar.isAllowedAvatarUrl('https://yt3.ggpht.com/abc=s32'), 'https://yt3.ggpht.com/abc=s32');
    assert.equal(chatAvatar.isAllowedAvatarUrl('https://yt3.googleusercontent.com/xyz'), 'https://yt3.googleusercontent.com/xyz');
    for (const bad of ['http://yt3.ggpht.com/a', 'https://yt3.ggpht.com:8443/a', 'https://u:p@yt3.ggpht.com/a', 'https://yt3.ggpht.com.evil.com/a', 'https://evil-yt3.ggpht.com/a']) {
      assert.equal(chatAvatar.isAllowedAvatarUrl(bad), '', `Expected reject for ${bad}`);
    }

    const res = await httpReq('127.0.0.1', port, 'GET', '/api/live/overlay-config');
    const csp = String(res.headers['content-security-policy'] || '');
    const imgSrc = csp.match(/img-src\s+([^;]+)/i);
    assert.ok(imgSrc, 'Missing CSP img-src');
    const tokens = imgSrc[1].trim().split(/\s+/);
    for (const reqTok of ["'self'", 'https://*.tiktokcdn.com', 'https://*.tiktokcdn-us.com', 'https://yt3.ggpht.com', 'https://yt3.googleusercontent.com', 'https://lh3.googleusercontent.com', 'https://www.youtube.com/s/gaming/emoji/', 'https://www.youtube.com/s/emoji/']) {
      assert.ok(tokens.includes(reqTok), `Missing CSP token ${reqTok}`);
    }
    assert.equal(tokens.includes('https:'), false);
    assert.equal(tokens.includes('*'), false);

    const ytFile = path.join(userDataDir, 'youtube_settings.json');
    if (fs.existsSync(ytFile)) {
      const raw = fs.readFileSync(ytFile, 'utf8');
      assert.equal(/yt3\.ggpht\.com|yt3\.googleusercontent\.com|tiktokcdn/i.test(raw), false);
      assert.equal(/SultanYT|BudiYT/i.test(raw), false);
    }
  });

  it('6) passes static guardrails for CSP, CSS tokens, overlays, sprite icons, and i18n parity', () => {
    const tiktokHtml = fs.readFileSync(path.join(ROOT, 'public', 'tiktok.html'), 'utf8');
    assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(tiktokHtml), false);
    assert.equal(/\son(click|change|input|keydown|submit)\s*=/i.test(tiktokHtml), false);

    const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    assert.match(indexHtml, /id="perf-youtube"(?![^>]*on(?:change|click|input)=)/i);

    const tiktokCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'tiktok.css'), 'utf8');
    const msCssIdx = tiktokCss.indexOf('LIVE STREAM MULTISTREAM');
    assert.ok(msCssIdx > 0, 'Missing multistream CSS block');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(tiktokCss.slice(msCssIdx)), false, 'Raw hex forbidden in new CSS');

    const sprite = fs.readFileSync(path.join(ROOT, 'public', 'icons', 'sprite.svg'), 'utf8');
    for (const sym of ['radio', 'platform-tiktok', 'platform-youtube']) {
      assert.ok(sprite.includes(`<symbol id="${sym}"`), `Missing sprite symbol #${sym}`);
    }

    for (const f of ['public/obs-chat.html', 'public/overlay-chat.html', 'public/obs-alerts.html']) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.equal((h.match(/<script(?![^>]*\bsrc=)/gi) || []).length, 1, `${f} must keep exact 1 inline script`);
      assert.equal(/innerHTML/i.test(h), false, `${f} must not use innerHTML`);
      assert.equal(/backdrop-filter/i.test(h), false, `${f} must not use backdrop-filter`);
    }
    for (const f of ['public/obs-chat.html', 'public/overlay-chat.html']) {
      const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
      assert.ok(h.includes("socket.on('live-chat'"));
      assert.equal(h.includes("socket.on('tiktok-chat'"), false);
    }
    const alertsHtml = fs.readFileSync(path.join(ROOT, 'public', 'obs-alerts.html'), 'utf8');
    assert.ok(alertsHtml.includes("socket.on('live-alert'"));
    assert.ok(alertsHtml.includes("d.platform!=='youtube'"));

    const idLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
    const enLang = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));
    const idKeys = Object.keys(idLang).sort();
    const enKeys = Object.keys(enLang).sort();
    assert.deepEqual(idKeys, enKeys, 'lang/id.json and lang/en.json key parity mismatch');

    for (const k of idKeys) {
      if (k.startsWith('live_') || k.startsWith('perf_youtube_')) {
        assert.ok(typeof idLang[k] === 'string' && idLang[k].trim().length > 0, `Empty id key: ${k}`);
        assert.ok(typeof enLang[k] === 'string' && enLang[k].trim().length > 0, `Empty en key: ${k}`);
        assert.equal(/\banda\b/i.test(idLang[k]), false, `Use informal "kamu" instead of "Anda" in ${k}`);
      }
    }

    const tiktokJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'pages', 'tiktok.js'), 'utf8');
    const usedKeys = new Set([
      ...[...tiktokHtml.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g)].map(m => m[1]),
      ...[...indexHtml.matchAll(/data-i18n="([^"]+)"/g)].map(m => m[1]),
      ...[...tiktokJs.matchAll(/\b(?:tr|trFallback)\(\s*'([^']+)'/g)].map(m => m[1]),
    ]);
    for (const key of usedKeys) {
      assert.ok(key in idLang, `Missing key in lang/id.json: ${key}`);
      assert.ok(key in enLang, `Missing key in lang/en.json: ${key}`);
    }
  });
});
