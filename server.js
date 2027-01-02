const __T_ENTRY = Date.now();
const __T_FORK = Number(process.env.KSK_FORK_T0) || __T_ENTRY;
const __startupMarks = { forkToEntryMs: Math.max(0, __T_ENTRY - __T_FORK) };
function __timeStage(name, fn) {
  const t0 = Date.now();
  const res = fn();
  __startupMarks[name] = Date.now() - t0;
  return res;
}

const express = __timeStage('expressMs', () => require('express'));
const http = require('http');
const net = require('net');
const { Server } = __timeStage('socketioMs', () => require('socket.io'));
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
if (!globalThis.crypto && crypto.webcrypto) {
  globalThis.crypto = crypto.webcrypto;
}
const multer = __timeStage('multerMs', () => require('multer'));
const { execFile, execFileSync } = require('child_process');
const os = require('os');
const chatAvatar = require('./public/js/chat-avatar.js');
const ttLeaderboard = require('./lib/tiktok-leaderboard');
const subathonUtils = require('./lib/subathon-utils');
let TikTokLiveConnection = null;
let _tiktokLoaderPromise = null;
__startupMarks.tiktokImportKickoffMs = 0;

function loadTikTokConnector(loader = () => import('tiktok-live-connector')) {
  if (_tiktokLoaderPromise) return _tiktokLoaderPromise;
  const p = Promise.resolve()
    .then(() => loader())
    .then(mod => {
      const Ctor = mod && (mod.TikTokLiveConnection || mod.default?.TikTokLiveConnection || mod.default);
      if (typeof Ctor !== 'function') {
        throw new Error('Modul tiktok-live-connector tidak valid.');
      }
      TikTokLiveConnection = Ctor;
      return Ctor;
    })
    .catch(err => {
      if (_tiktokLoaderPromise === p) _tiktokLoaderPromise = null;
      const msg = err && err.message ? err.message : String(err);
      throw new Error(`Gagal memuat modul TikTok Live (tiktok-live-connector): ${msg}. Silakan coba lagi.`);
    });
  _tiktokLoaderPromise = p;
  return p;
}

const app = express();
const server = http.createServer(app);
const activeSockets = new Set();
server.on('connection', (socket) => {
  activeSockets.add(socket);
  socket.on('close', () => activeSockets.delete(socket));
});
const io = new Server(server, {
  allowRequest: (req, callback) => {
    const lanCfg = loadLanConfig();
    const allowedHosts = getAllowedHosts(lanCfg.enabled);
    const ip = req.socket?.remoteAddress || req.connection?.remoteAddress || '';
    const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

    const host = (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
    if (!allowedHosts.has(host)) {
      if (!loopback) recordLanLog(req, 'rejected', 'socket-host');
      return callback('Forbidden', false);
    }

    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
      if (!loopback) recordLanLog(req, 'rejected', 'socket-sfs');
      return callback('Forbidden', false);
    }

    const origin = req.headers.origin;
    if (origin) {
      try {
        if (!allowedHosts.has(new URL(origin).hostname.toLowerCase())) {
          if (!loopback) recordLanLog(req, 'rejected', 'socket-origin');
          return callback('Forbidden', false);
        }
      } catch {
        if (!loopback) recordLanLog(req, 'rejected', 'socket-origin');
        return callback('Forbidden', false);
      }
    }

    if (loopback) return callback(null, true);

    if (!lanCfg.enabled || !lanCfg.token) {
      recordLanLog(req, 'rejected', 'socket-lan-disabled');
      return callback('Forbidden', false);
    }

    const cookies = parseCookies(req.headers.cookie || '');
    const clientToken = cookies.ksk_lan;
    if (!clientToken) {
      recordLanLog(req, 'rejected', 'socket-missing-cookie');
      return callback('Forbidden', false);
    }

    const tokenBuf = Buffer.from(lanCfg.token, 'utf8');
    const clientBuf = Buffer.from(String(clientToken), 'utf8');
    if (tokenBuf.length !== clientBuf.length || !crypto.timingSafeEqual(tokenBuf, clientBuf)) {
      recordLanLog(req, 'rejected', 'socket-invalid-cookie');
      return callback('Forbidden', false);
    }
    callback(null, true);
  }
});

// ── PATHS ────────────────────────────────────────────────
// Kalau jalan di Electron → pakai USER_DATA_DIR dari env (AppData user)
// Kalau jalan biasa (Docker/dev) → pakai folder __dirname seperti biasa
const IS_ELECTRON = !!process.env.ELECTRON;
const BASE_DIR    = IS_ELECTRON
  ? process.env.USER_DATA_DIR
  : __dirname;

const MEDIA_DIR  = process.env.ASSETS_DIR_OVERRIDE || process.env.MEDIA_DIR || path.join(BASE_DIR, 'assets');
const META_FILE  = path.join(BASE_DIR, 'meta.json');
const THUMB_DIR  = path.join(BASE_DIR, 'thumbs');
const TEXT_DIR   = path.join(MEDIA_DIR, 'text');
const RESTORE_TMP_DIR    = path.join(BASE_DIR, '_restore_tmp');
const COUNTER_META      = path.join(BASE_DIR, 'counters.json');
const DECK_SETTINGS_FILE = path.join(BASE_DIR, 'deck_settings.json');
const SB_SETTINGS_FILE  = path.join(BASE_DIR, 'soundboard_settings.json');
const TT_SETTINGS_FILE  = path.join(BASE_DIR, 'tiktok_settings.json');
const STATS_FILE        = path.join(BASE_DIR, 'stats.json');
const PERF_FILE         = path.join(BASE_DIR, 'perf_settings.json');
const OBS_WS_SETTINGS_FILE = path.join(BASE_DIR, 'obs_ws_settings.json');
const YT_SETTINGS_FILE  = path.join(BASE_DIR, 'youtube_settings.json');
const DONATION_SETTINGS_FILE = path.join(BASE_DIR, 'donation_settings.json');
const SUBATHON_SETTINGS_FILE = path.join(BASE_DIR, 'subathon_settings.json');
const SUBATHON_STATE_FILE = path.join(BASE_DIR, 'subathon_state.json');
const AVATAR_SETTINGS_FILE = path.join(BASE_DIR, 'avatar_settings.json');
const AVATAR_ASSETS_DIR = path.join(BASE_DIR, 'avatar_assets');
const AVATAR_USER_TEMPLATES_DIR = path.join(BASE_DIR, 'avatar_templates');
const AVATAR_USER_TEMPLATES_INDEX = path.join(BASE_DIR, 'avatar_user_templates.json');

const MEDIA_EXTS = new Set(['.jpg','.jpeg','.png','.gif','.webp','.mp4','.webm','.mov','.mp3','.wav','.ogg']);
const ASSETS_SERVE_EXTS = new Set([...MEDIA_EXTS, '.txt']);
const RESTORE_ALLOWED_CONFIGS = new Set([
  'meta.json', 'counters.json', 'deck_settings.json',
  'soundboard_settings.json', 'tiktok_settings.json', 'youtube_settings.json', 'subathon_settings.json', 'config.json'
]);
const RESTORE_ALLOWED_THUMB_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const RESTORE_MAX_FILES = Number.isFinite(Number(process.env.RESTORE_MAX_FILES)) && Number(process.env.RESTORE_MAX_FILES) > 0
  ? Number(process.env.RESTORE_MAX_FILES)
  : 1000;
const RESTORE_MAX_TOTAL_BYTES = Number.isFinite(Number(process.env.RESTORE_MAX_TOTAL_BYTES)) && Number(process.env.RESTORE_MAX_TOTAL_BYTES) > 0
  ? Number(process.env.RESTORE_MAX_TOTAL_BYTES)
  : 1024 * 1024 * 1024; // 1 GB

// Resolve name strictly inside base directory; returns null on traversal or invalid input.
function safeJoin(base, name) {
  if (typeof name !== 'string' || !name || name.includes('\0')) return null;
  if (path.isAbsolute(name) || /^[a-zA-Z]:/.test(name) || name.startsWith('\\') || name.startsWith('/')) {
    return null;
  }
  const normalizedName = name.replace(/\\/g, '/');
  const resolvedBase = path.resolve(base);
  const resolved = path.resolve(resolvedBase, normalizedName);
  const rel = path.relative(resolvedBase, resolved);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || rel.startsWith('../') || path.isAbsolute(rel)) {
    return null;
  }
  return resolved;
}

// Validate a single-segment route filename without extra decodeURIComponent.
function resolveSingleFilename(base, rawParam) {
  if (typeof rawParam !== 'string' || !rawParam || rawParam.includes('\0')) return null;
  if (rawParam.includes('/') || rawParam.includes('\\') || rawParam === '.' || rawParam === '..') return null;
  if (/%2f|%5c|%00/i.test(rawParam)) return null;
  if (!safeJoin(base, rawParam)) return null;
  return rawParam;
}

function isAllowedMediaExt(filename) {
  return MEDIA_EXTS.has(path.extname(String(filename || '')).toLowerCase());
}

// ── LAN ACCESS ──────────────────────────────────────────
const LAN_FILE = path.join(BASE_DIR, 'lan_access.json');
let _lanConfigCache = null;

const ALLOWED_LAN_REDIRECTS = new Set([
  '/deck.html',
  '/soundboard.html',
  '/soundboard',
  '/obs.html',
  '/obs-chat.html',
  '/obs-alerts.html',
  '/obs-likes',
  '/obs-likes.html',
  '/obs-leaderboard',
  '/obs-leaderboard.html',
  '/obs-top-like',
  '/obs-top-like.html',
  '/obs-top-gift',
  '/obs-top-gift.html',
  '/obs-subathon',
  '/obs-subathon.html',
  '/obs-avatar',
  '/obs-avatar.html'
]);

const LAN_PUBLIC_NO_COOKIE_PATHS = new Set([
  '/api/lan-auth',
  '/pair',
  '/css/tokens.css',
  '/css/base.css',
  '/css/components.css',
  '/css/pages/lan.css',
  '/js/pages/pair.js',
  '/icons/logo.png'
]);

const PAIR_CODE_TTL_MS = Number.isFinite(Number(process.env.PAIR_CODE_TTL_MS)) && Number(process.env.PAIR_CODE_TTL_MS) > 0
  ? Number(process.env.PAIR_CODE_TTL_MS)
  : 2 * 60 * 1000;
const PAIR_MAX_ATTEMPTS = 5;
let _activePairCode = null; // { code, expiresAt, failedAttempts }

const LAN_LOG_MAX = 50;
const _lanLogs = [];

const VIRTUAL_ADAPTER_RE = /(vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|tailscale|zerotier|wireguard|nordlynx|openvpn|radmin|hamachi|loopback|teredo|isatap|\bvpn\b|\btun\d*|\btap\d*)/i;

function loadLanConfig() {
  if (_lanConfigCache) return _lanConfigCache;
  try {
    const parsed = JSON.parse(fs.readFileSync(LAN_FILE, 'utf8'));
    _lanConfigCache = {
      enabled: !!parsed?.enabled,
      token: typeof parsed?.token === 'string' && parsed.token ? parsed.token : null,
      selectedIp: typeof parsed?.selectedIp === 'string' && parsed.selectedIp ? parsed.selectedIp : null
    };
    return _lanConfigCache;
  } catch {
    return { enabled: false, token: null, selectedIp: null };
  }
}

function saveLanConfig(cfg) {
  const next = {
    enabled: !!cfg?.enabled,
    token: typeof cfg?.token === 'string' && cfg.token ? cfg.token : null,
    selectedIp: typeof cfg?.selectedIp === 'string' && cfg.selectedIp ? cfg.selectedIp : null
  };
  try {
    fs.writeFileSync(LAN_FILE, JSON.stringify(next, null, 2));
    _lanConfigCache = next;
    return true;
  } catch (err) {
    console.error('[lan] Failed to save lan config:', err?.code || 'WRITE_ERROR');
    return false;
  }
}

function notifyLanIpChanged() {
  if (typeof process.send === 'function') {
    try { process.send({ type: 'lan-ip-changed' }); } catch {}
  }
}

function sanitizeLanRedirect(raw) {
  if (typeof raw !== 'string') return '/deck.html';
  const trimmed = raw.trim();
  return ALLOWED_LAN_REDIRECTS.has(trimmed) ? trimmed : '/deck.html';
}

function sanitizeRemoteIp(req) {
  const raw = req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  return String(raw).replace(/^::ffff:/, '') || 'unknown';
}

function sanitizeReqPath(req) {
  const raw = req.path || String(req.url || '/').split('?')[0];
  return String(raw || '/').split('?')[0].slice(0, 120);
}

function recordLanLog(req, outcome, stage) {
  const entry = {
    ts: new Date().toISOString(),
    ip: sanitizeRemoteIp(req),
    method: String(req.method || 'GET').toUpperCase(),
    path: sanitizeReqPath(req),
    outcome,
    stage
  };
  _lanLogs.push(entry);
  if (_lanLogs.length > LAN_LOG_MAX) _lanLogs.shift();
  console.log(`[lan] ${entry.outcome} stage=${entry.stage} ip=${entry.ip} ${entry.method} ${entry.path}`);
}

function escHtmlText(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wantsHtml(req) {
  const m = String(req.method || '').toUpperCase();
  if (m !== 'GET') return false;
  const accept = String(req.headers.accept || '');
  return accept.includes('text/html');
}

function renderLanAuthSuccessHtml(redirectPath) {
  const safeRedirect = sanitizeLanRedirect(redirectPath);
  const escaped = escHtmlText(safeRedirect);
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="refresh" content="0;url=${escaped}">
<title>Menghubungkan - Stream Kit AIO</title>
<link rel="icon" type="image/png" href="/icons/logo.png">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/base.css">
<link rel="stylesheet" href="/css/components.css">
<link rel="stylesheet" href="/css/pages/lan.css">
</head>
<body class="lan-page">
  <main class="lan-card">
    <img class="lan-logo" src="/icons/logo.png" alt="Stream Kit AIO" width="48" height="48">
    <h1 class="lan-title">Terhubung ke Stream Kit AIO</h1>
    <p class="lan-desc">Sesi perangkat sudah aktif. Halaman akan berpindah otomatis dalam sekejap.</p>
    <a class="btn btn-primary lan-btn-full" href="${escaped}">Lanjut sekarang</a>
  </main>
</body>
</html>`;
}

function renderLanErrorHtml({ title, message, steps = [], showPairLink = false }) {
  const stepItems = steps.map(s => `<li>${escHtmlText(s)}</li>`).join('');
  const pairAction = showPairLink
    ? '<a class="btn btn-primary lan-btn-full" href="/pair">Masuk dengan kode 6 digit</a>'
    : '';
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escHtmlText(title)} - Stream Kit AIO</title>
<link rel="icon" type="image/png" href="/icons/logo.png">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/base.css">
<link rel="stylesheet" href="/css/components.css">
<link rel="stylesheet" href="/css/pages/lan.css">
</head>
<body class="lan-page">
  <main class="lan-card">
    <img class="lan-logo" src="/icons/logo.png" alt="Stream Kit AIO" width="48" height="48">
    <h1 class="lan-title">${escHtmlText(title)}</h1>
    <p class="lan-desc">${escHtmlText(message)}</p>
    ${stepItems ? `<ul class="lan-steps">${stepItems}</ul>` : ''}
    <div class="lan-actions">
      ${pairAction}
      <a class="btn btn-secondary lan-btn-full" href="/deck.html">Coba buka Deck lagi</a>
    </div>
  </main>
</body>
</html>`;
}

function renderPairPageHtml({ errorMsg = '', redirectPath = '/deck.html' } = {}) {
  const safeRedirect = sanitizeLanRedirect(redirectPath);
  const errBlock = errorMsg
    ? `<div id="pair-err" class="lan-alert lan-alert-error" role="alert">${escHtmlText(errorMsg)}</div>`
    : '<div id="pair-err" class="lan-alert lan-alert-error hidden" role="alert"></div>';
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Hubungkan Perangkat - Stream Kit AIO</title>
<link rel="icon" type="image/png" href="/icons/logo.png">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/base.css">
<link rel="stylesheet" href="/css/components.css">
<link rel="stylesheet" href="/css/pages/lan.css">
</head>
<body class="lan-page">
  <main class="lan-card">
    <img class="lan-logo" src="/icons/logo.png" alt="Stream Kit AIO" width="48" height="48">
    <h1 class="lan-title">Hubungkan ke Stream Kit AIO</h1>
    <p class="lan-desc">Masukkan kode 6 digit yang muncul di menu Hubungkan ke HP pada aplikasi di PC kamu.</p>
    ${errBlock}
    <form id="pair-form" class="lan-form" method="POST" action="/pair" novalidate>
      <input type="hidden" name="redirect" value="${escHtmlText(safeRedirect)}">
      <div class="input-group">
        <label class="input-label" for="pair-code">Kode pairing 6 digit</label>
        <input type="text" id="pair-code" name="code" class="input lan-code-input" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="000000" required>
      </div>
      <button type="submit" class="btn btn-primary lan-btn-full" id="pair-submit">
        <span class="btn-label">Hubungkan</span>
      </button>
    </form>
    <p class="lan-footnote">Kode berlaku 2 menit, sekali pakai, dan otomatis hangus setelah 5 kali salah. Untuk iOS "Add to Home Screen", tambahkan halaman ini atau masukkan kode sekali lagi saat dibuka dari Home Screen.</p>
  </main>
  <script src="/js/pages/pair.js"></script>
</body>
</html>`;
}

function sendLanReject(req, res, status, stage, htmlMeta) {
  if (!isLoopback(req)) recordLanLog(req, 'rejected', stage);
  if (wantsHtml(req) && htmlMeta) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(status).send(renderLanErrorHtml(htmlMeta));
  }
  return res.status(status).end();
}

function isAllowedCrossSiteDocNav(req, urlPath) {
  const m = String(req.method || '').toUpperCase();
  if (m !== 'GET' && m !== 'HEAD') return false;
  if (urlPath !== '/api/lan-auth' && urlPath !== '/pair') return false;
  const mode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
  const dest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  return mode === 'navigate' && dest === 'document';
}

function isLanNoCookieAllowed(method, urlPath) {
  const m = String(method || '').toUpperCase();
  if (urlPath === '/pair' && (m === 'GET' || m === 'HEAD' || m === 'POST')) return true;
  if (m !== 'GET' && m !== 'HEAD') return false;
  if (LAN_PUBLIC_NO_COOKIE_PATHS.has(urlPath)) return true;
  if (urlPath.startsWith('/fonts/')) return true;
  return false;
}

function createPairingCode() {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const expiresAt = Date.now() + PAIR_CODE_TTL_MS;
  _activePairCode = { code, expiresAt, failedAttempts: 0 };
  return { code, expiresAt, ttlMs: PAIR_CODE_TTL_MS };
}

function verifyPairingCode(rawCode) {
  if (!_activePairCode) return { ok: false, stage: 'pair-invalid' };
  if (Date.now() > _activePairCode.expiresAt) {
    _activePairCode = null;
    return { ok: false, stage: 'pair-expired' };
  }
  const normalized = String(rawCode ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    _activePairCode.failedAttempts += 1;
    if (_activePairCode.failedAttempts >= PAIR_MAX_ATTEMPTS) {
      _activePairCode = null;
      return { ok: false, stage: 'pair-locked' };
    }
    return { ok: false, stage: 'pair-invalid' };
  }
  const expectedBuf = Buffer.from(_activePairCode.code, 'utf8');
  const providedBuf = Buffer.from(normalized, 'utf8');
  const match = expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
  if (!match) {
    _activePairCode.failedAttempts += 1;
    if (_activePairCode.failedAttempts >= PAIR_MAX_ATTEMPTS) {
      _activePairCode = null;
      return { ok: false, stage: 'pair-locked' };
    }
    return { ok: false, stage: 'pair-invalid' };
  }
  _activePairCode = null;
  return { ok: true };
}

function isLoopback(req) {
  const ip = req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function getAllowedHosts(lanEnabled) {
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (!lanEnabled) return hosts;
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4') hosts.add(net.address);
    }
  }
  return hosts;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    cookies[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return cookies;
}

function isLanAllowedPath(method, urlPath) {
  const m = method.toUpperCase();
  const p = urlPath;

  if (m === 'GET' || m === 'HEAD') {
    if (p === '/deck.html' || p === '/soundboard.html' || p === '/soundboard' ||
        p === '/obs.html' || p === '/obs-chat.html' || p === '/obs-alerts.html' ||
        p === '/obs-likes' || p === '/obs-likes.html' ||
        p === '/obs-leaderboard' || p === '/obs-leaderboard.html' ||
        p === '/obs-top-like' || p === '/obs-top-like.html' ||
        p === '/obs-top-gift' || p === '/obs-top-gift.html' ||
        p === '/obs-subathon' || p === '/obs-subathon.html' ||
        p === '/obs-avatar' || p === '/obs-avatar.html') return true;
    if (p === '/pair') return true;
    if (p === '/ksk-ui.js') return true;
    if (p.startsWith('/lang/')) return true;
    if (/^\/assets\/avatars\/templates\/[^/]+$/.test(p)) return true;
    if (/^\/avatar-assets\/[^/]+$/.test(p)) return true;
    if (/^\/avatar-templates\/[^/]+$/.test(p)) return true;
    if (p.startsWith('/assets/')) return true;
    if (p.startsWith('/css/') || p.startsWith('/js/') || p.startsWith('/fonts/') || p.startsWith('/icons/')) return true;
    if (p === '/api/media' || p === '/api/deck-settings' || p === '/api/soundboard-settings' ||
        p === '/api/tiktok/settings' || p === '/api/tiktok/leaderboard' || p === '/api/counters' || p === '/api/local-ip' ||
        p === '/api/subathon/state' || p === '/api/subathon/settings' ||
        p === '/api/obs-ws/state' || p === '/api/live/overlay-config' ||
        p === '/api/avatar/state' || p === '/api/avatar/expressions' ||
        p === '/api/avatar/templates') return true;
    if (/^\/api\/thumb\/[^/]+$/.test(p)) return true;
    if (/^\/api\/counters\/[^/]+\/value$/.test(p)) return true;
    if (/^\/trigger\/[^/]+$/.test(p)) return true;
    if (p === '/hide' || p === '/stop-audio') return true;
    if (p === '/api/lan-auth') return true;
  }

  if (m === 'POST') {
    if (p === '/pair') return true;
    if (p === '/trigger' || p === '/hide' || p === '/stop-audio' || p === '/api/obs-ws/action' ||
        p === '/api/avatar/expr' || p === '/api/avatar/reset') return true;
    if (/^\/api\/counters\/[^/]+\/value$/.test(p)) return true;
    if (/^\/api\/counters\/[^/]+\/op$/.test(p)) return true;
  }

  return false;
}

// Bikin folder kalau belum ada
[MEDIA_DIR, THUMB_DIR, TEXT_DIR].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

console.log(`[paths] base=${BASE_DIR}`);
console.log(`[paths] media=${MEDIA_DIR}`);
console.log(`[paths] mode=${IS_ELECTRON ? 'electron' : 'standalone'}`);

// ── SECURITY MIDDLEWARE ──────────────────────────────────
app.use((req, res, next) => {
  const lanCfg = loadLanConfig();
  const allowedHosts = getAllowedHosts(lanCfg.enabled);
  const urlPath = req.path || req.url.split('?')[0];

  const host = (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  if (!allowedHosts.has(host)) {
    return sendLanReject(req, res, 403, 'host', {
      title: 'Alamat tidak dikenali',
      message: 'Alamat IP atau host yang dibuka tidak cocok dengan perangkat PC ini.',
      steps: [
        'Pastikan HP dan PC terhubung ke Wi-Fi yang sama.',
        'Periksa IP yang dipilih pada menu Hubungkan ke HP di PC.',
        'Scan ulang QR Code atau buka halaman kode 6 digit dengan IP terbaru.'
      ],
      showPairLink: false
    });
  }

  const sfs = req.headers['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
    if (!(sfs === 'cross-site' && isAllowedCrossSiteDocNav(req, urlPath))) {
      return sendLanReject(req, res, 403, 'sec-fetch-site', {
        title: 'Akses lintas situs ditolak',
        message: 'Permintaan ini diblokir untuk melindungi sesi lokal kamu.',
        steps: [
          'Buka tautan langsung dari browser HP atau pindai ulang QR Code.',
          'Jika membuka dari ikon Home Screen iOS, gunakan tombol kode 6 digit di bawah.'
        ],
        showPairLink: !!(lanCfg.enabled && lanCfg.token)
      });
    }
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      if (!allowedHosts.has(new URL(origin).hostname.toLowerCase())) {
        return sendLanReject(req, res, 403, 'origin', null);
      }
    } catch {
      return sendLanReject(req, res, 403, 'origin', null);
    }
  }

  if (isLoopback(req)) return next();

  if (!lanCfg.enabled || !lanCfg.token) {
    return sendLanReject(req, res, 403, 'lan-disabled', {
      title: 'Akses dari HP belum aktif',
      message: 'Fitur Akses HP (LAN) di PC sedang dimatikan.',
      steps: [
        'Buka Stream Kit AIO di PC lalu klik menu Hubungkan ke HP.',
        'Aktifkan Akses HP (LAN), lalu pindai QR Code atau gunakan kode 6 digit.'
      ],
      showPairLink: false
    });
  }

  if (!isLanAllowedPath(req.method, urlPath)) {
    return sendLanReject(req, res, 403, 'allowlist', {
      title: 'Halaman ini hanya untuk PC',
      message: 'Demi keamanan, pengaturan dan halaman admin hanya bisa dibuka langsung di PC.',
      steps: [
        'Gunakan Deck View atau Soundboard dari HP kamu.',
        'Jika sesi belum aktif, hubungkan perangkat memakai kode 6 digit.'
      ],
      showPairLink: true
    });
  }

  const cl = parseInt(req.headers['content-length'] || '0', 10);
  if (cl > 4096) {
    recordLanLog(req, 'rejected', 'payload-too-large');
    return res.status(413).end();
  }

  if (isLanNoCookieAllowed(req.method, urlPath)) {
    req._isLan = true;
    return next();
  }

  const cookies = parseCookies(req.headers.cookie || '');
  const clientToken = cookies.ksk_lan;
  if (!clientToken) {
    return sendLanReject(req, res, 403, 'missing-cookie', {
      title: 'Perangkat belum terhubung',
      message: 'Sesi browser di perangkat ini belum terpasang atau terpisah (misalnya saat dibuka dari ikon Home Screen iOS).',
      steps: [
        'Ketuk tombol di bawah untuk memasukkan kode 6 digit dari PC.',
        'Atau pindai ulang QR Code di menu Hubungkan ke HP pada PC.',
        'Pastikan profil Wi-Fi di Windows sudah disetel ke Private (bukan Public).'
      ],
      showPairLink: true
    });
  }

  const tokenBuf = Buffer.from(lanCfg.token, 'utf8');
  const clientBuf = Buffer.from(String(clientToken), 'utf8');
  if (tokenBuf.length !== clientBuf.length || !crypto.timingSafeEqual(tokenBuf, clientBuf)) {
    return sendLanReject(req, res, 403, 'invalid-cookie', {
      title: 'Sesi sudah tidak berlaku',
      message: 'Akses sebelumnya telah dicabut atau diperbarui dari PC.',
      steps: [
        'Hubungkan ulang dengan kode 6 digit atau pindai QR Code terbaru dari PC.'
      ],
      showPairLink: true
    });
  }

  req._isLan = true;
  if (req.method === 'GET' && (urlPath === '/deck.html' || urlPath === '/soundboard.html' || urlPath === '/soundboard')) {
    recordLanLog(req, 'ok', 'page-ok');
  }
  next();
});

// ── MIDDLEWARE ───────────────────────────────────────────
const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: " + chatAvatar.CHAT_IMG_CSP_SOURCES.join(' '),
  "media-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');

app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP_POLICY);
  next();
});
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: false, limit: '4kb' }));

// Static files — public folder ada di __dirname (folder app, bukan AppData)
// Di dev mode (non-packaged), selalu pakai __dirname
// Di packaged mode, pakai app.asar
const IS_PACKAGED = IS_ELECTRON && process.resourcesPath && !process.resourcesPath.includes('node_modules');
const APP_PATH = IS_PACKAGED
  ? path.join(process.resourcesPath, 'app.asar')
  : __dirname;

// Dedicated SVG template route mounted BEFORE express.static(public) and /assets (MEDIA_DIR) so nosniff is guaranteed and missing .svg returns 404.
const AVATAR_TEMPLATES_DIR = path.join(APP_PATH, 'public', 'assets', 'avatars', 'templates');
app.get('/assets/avatars/templates/:filename', (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const fname = resolveSingleFilename(AVATAR_TEMPLATES_DIR, req.params.filename);
  if (!fname) return res.status(400).end();
  const ext = path.extname(fname).toLowerCase();
  if (ext !== '.svg' && fname !== 'manifest.json') return res.status(403).end();
  const fullPath = safeJoin(AVATAR_TEMPLATES_DIR, fname);
  if (!fullPath || !fs.existsSync(fullPath)) return res.status(404).end();
  return res.sendFile(fullPath);
});

app.use(express.static(path.join(APP_PATH, 'public')));
app.use('/lang', express.static(path.join(APP_PATH, 'lang')));
app.get('/ksk-ui.js', (req, res) =>
  res.sendFile(path.join(APP_PATH, 'ksk-ui.js'))
);

// Route shortcuts
app.get('/customdeck', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'customdeck.html')));
app.get('/soundboard', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'soundboard.html')));
app.get('/live', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'tiktok.html')));
app.get('/tiktok', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'tiktok.html')));
app.get('/obs-likes', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-likes.html')));
app.get('/obs-leaderboard', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-leaderboard.html')));
app.get(['/obs-top-like', '/obs-top-like.html'], (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-leaderboard.html')));
app.get(['/obs-top-gift', '/obs-top-gift.html'], (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-leaderboard.html')));
app.get(['/obs-subathon', '/obs-subathon.html'], (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-subathon.html')));
app.get('/avatar', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'avatar.html')));
app.get('/obs-avatar', (req, res) => res.sendFile(path.join(APP_PATH, 'public', 'obs-avatar.html')));

// Raster-only custom avatar assets stored in BASE_DIR/avatar_assets/ (never SVG).
const AVATAR_ASSET_SERVE_EXTS = new Set(['.png', '.webp', '.gif']);
app.get('/avatar-assets/:filename', (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const fname = resolveSingleFilename(AVATAR_ASSETS_DIR, req.params.filename);
  if (!fname) return res.status(400).end();
  const ext = path.extname(fname).toLowerCase();
  if (!AVATAR_ASSET_SERVE_EXTS.has(ext)) return res.status(403).end();
  const fullPath = safeJoin(AVATAR_ASSETS_DIR, fname);
  if (!fullPath || !fs.existsSync(fullPath)) return res.status(404).end();
  return res.sendFile(fullPath);
});

// Sanitized user-imported SVG avatar templates stored in BASE_DIR/avatar_templates/.
app.get('/avatar-templates/:filename', (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const fname = resolveSingleFilename(AVATAR_USER_TEMPLATES_DIR, req.params.filename);
  if (!fname) return res.status(400).end();
  const ext = path.extname(fname).toLowerCase();
  if (ext !== '.svg') return res.status(403).end();
  const fullPath = safeJoin(AVATAR_USER_TEMPLATES_DIR, fname);
  if (!fullPath || !fs.existsSync(fullPath)) return res.status(404).end();
  res.type('image/svg+xml');
  return res.sendFile(fullPath);
});

// Assets dari folder data user — batasi ekstensi media & counter .txt + nosniff
app.use('/assets', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();

  let relPath;
  try {
    relPath = decodeURIComponent(req.path);
  } catch {
    return res.status(400).end();
  }
  const trimmed = relPath.replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('\\') || /%2f|%5c|%00/i.test(trimmed)) {
    return res.status(403).end();
  }
  const segments = trimmed.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..' || /^[a-zA-Z]:/.test(seg))) {
    return res.status(403).end();
  }
  const ext = path.extname(trimmed).toLowerCase();
  if (!ASSETS_SERVE_EXTS.has(ext)) {
    return res.status(403).end();
  }
  if (ext === '.txt' && (segments.length !== 2 || segments[0] !== 'text')) {
    return res.status(403).end();
  }
  if (!safeJoin(MEDIA_DIR, trimmed)) {
    return res.status(403).end();
  }
  next();
}, express.static(MEDIA_DIR, {
  dotfiles: 'deny',
  index: false,
  fallthrough: true,
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

// ── META HELPERS ─────────────────────────────────────────
function loadMeta() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return {}; }
}
function saveMeta(meta) {
  try { fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2)); return true; }
  catch(e) { console.error('saveMeta failed:', e.message); return false; }
}

// ── STATS HELPERS ────────────────────────────────────────
function loadStatsData() {
  try { return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8')); } catch { return { totalTriggers: 0 }; }
}
function saveStatsData(data) {
  try { fs.writeFileSync(STATS_FILE, JSON.stringify(data)); } catch(e) { console.error(e); }
}
function incrementTrigger() {
  const stats = loadStatsData();
  stats.totalTriggers = (stats.totalTriggers || 0) + 1;
  saveStatsData(stats);
}

app.get('/api/stats', (req, res) => {
  res.json(loadStatsData());
});

// ── FFMPEG CHECK (non-blocking, ffmpeg-static -> PATH) ───
function normalizeAsarUnpackedPath(binPath) {
  if (typeof binPath !== 'string' || !binPath) return '';
  if (/app\.asar\.unpacked/i.test(binPath)) return binPath;
  return binPath.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
}

function resolveFfmpegCandidates(requireFn = require, existsFn = fs.existsSync) {
  const candidates = [];
  try {
    const raw = requireFn('ffmpeg-static');
    const unpacked = normalizeAsarUnpackedPath(raw);
    if (unpacked && existsFn(unpacked)) {
      candidates.push({ bin: unpacked, source: 'ffmpeg-static' });
    }
  } catch {}
  candidates.push({ bin: 'ffmpeg', source: 'PATH' });
  return candidates;
}

let hasFfmpeg = false;
let ffmpegBin = 'ffmpeg';
let ffmpegSource = 'none';
let _ffmpegProbePromise = null;

function probeFfmpegAsync(candidates = resolveFfmpegCandidates(), execFn = execFile) {
  if (_ffmpegProbePromise) return _ffmpegProbePromise;
  const t0 = Date.now();
  _ffmpegProbePromise = (async () => {
    for (const cand of candidates) {
      const ok = await new Promise(resolve => {
        try {
          execFn(cand.bin, ['-version'], { timeout: 5000 }, err => resolve(!err));
        } catch {
          resolve(false);
        }
      });
      if (ok) {
        hasFfmpeg = true;
        ffmpegBin = cand.bin;
        ffmpegSource = cand.source;
        console.log(`ffmpeg: available (${cand.source}) [${Date.now() - t0}ms]`);
        return true;
      }
    }
    hasFfmpeg = false;
    ffmpegSource = 'none';
    console.log(`ffmpeg: not available — video thumbnails disabled [${Date.now() - t0}ms]`);
    return false;
  })();
  return _ffmpegProbePromise;
}

__timeStage('ffmpegCheckMs', () => {
  probeFfmpegAsync();
});

// ── MULTER ───────────────────────────────────────────────
const pendingUploadNames = new Set();

function sanitizeUploadName(originalname) {
  const raw = path.basename(String(originalname || '').replace(/\\/g, '/'));
  const safe = raw.replace(/[^a-zA-Z0-9._\-]/g, '_');
  const ext = path.extname(safe).toLowerCase();
  const base = safe.slice(0, safe.length - ext.length).replace(/^\.+/, '') || 'file';
  return { base, ext };
}

function allocateUploadFilename(dir, base, ext) {
  let i = 0;
  while (true) {
    const candidate = i === 0 ? `${base}${ext}` : `${base}-${i}${ext}`;
    const dest = safeJoin(dir, candidate);
    if (!dest) return null;
    if (!fs.existsSync(dest) && !pendingUploadNames.has(candidate)) {
      pendingUploadNames.add(candidate);
      return candidate;
    }
    i++;
  }
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, MEDIA_DIR),
  filename: (req, file, cb) => {
    const { base, ext } = sanitizeUploadName(file.originalname);
    const candidate = allocateUploadFilename(MEDIA_DIR, base, ext);
    if (!candidate) {
      const err = new Error('Invalid upload filename');
      err.status = 400;
      return cb(err);
    }
    if (!req._reservedUploadNames) req._reservedUploadNames = [];
    req._reservedUploadNames.push(candidate);
    cb(null, candidate);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!isAllowedMediaExt(file.originalname)) {
      const err = new Error(`Unsupported file type: ${path.extname(String(file.originalname || '')) || 'unknown'}`);
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  }
});

// ── MEDIA API ────────────────────────────────────────────
app.get('/api/media', (req, res) => {
  try {
    const meta = loadMeta();
    const files = fs.readdirSync(MEDIA_DIR)
      .filter(f => !f.startsWith('_') && isAllowedMediaExt(f) && safeJoin(MEDIA_DIR, f))
      .map(f => {
        const stat = fs.statSync(safeJoin(MEDIA_DIR, f));
        return { name: f, size: stat.size, mtime: stat.mtime, settings: meta[f] || null };
      });
    res.json(files);
  } catch(e) { console.error(e); res.json([]); }
});

app.post('/upload', (req, res) => {
  upload.any()(req, res, (err) => {
    if (req._reservedUploadNames) {
      for (const name of req._reservedUploadNames) pendingUploadNames.delete(name);
    }
    if (err) {
      if (Array.isArray(req.files)) {
        for (const f of req.files) {
          try { if (f.path && fs.existsSync(f.path)) fs.unlinkSync(f.path); } catch {}
        }
      }
      const status = err.status || (err instanceof multer.MulterError ? 400 : 400);
      return res.status(status).json({ ok: false, error: err.message });
    }
    if (!req.files || !req.files.length) return res.status(400).json({ ok: false, error: 'No files' });
    console.log('Uploaded:', req.files.map(f => f.filename));
    res.json({ ok: true, files: req.files.map(f => f.filename) });
  });
});

app.post('/api/media/:filename/settings', (req, res) => {
  const filename = resolveSingleFilename(MEDIA_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const meta = loadMeta();
  meta[filename] = req.body;
  res.json({ ok: saveMeta(meta) });
});

app.delete('/api/media/:filename', (req, res) => {
  try {
    const filename = resolveSingleFilename(MEDIA_DIR, req.params.filename);
    if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
    const fp = safeJoin(MEDIA_DIR, filename);
    const tp = safeJoin(THUMB_DIR, filename + '.jpg');
    if (!fp || !tp) return res.status(400).json({ ok: false, error: 'Invalid filename' });
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    if (fs.existsSync(tp)) fs.unlinkSync(tp);
    const meta = loadMeta();
    delete meta[filename];
    saveMeta(meta);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// ── THUMBNAIL ────────────────────────────────────────────
app.get('/api/thumb/:filename', async (req, res) => {
  const filename = resolveSingleFilename(MEDIA_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const videoPath = safeJoin(MEDIA_DIR, filename);
  const thumbPath = safeJoin(THUMB_DIR, filename + '.jpg');
  if (!videoPath || !thumbPath) return res.status(400).json({ ok: false, error: 'Invalid filename' });

  if (!fs.existsSync(videoPath)) return res.status(404).end();
  if (fs.existsSync(thumbPath)) return res.sendFile(thumbPath);
  if (_ffmpegProbePromise) await _ffmpegProbePromise;
  if (!hasFfmpeg) return res.status(503).end();
  if (!loadPerfSettings().thumbs) return res.status(503).json({disabled:true});

  execFile(ffmpegBin, [
    '-i', videoPath, '-ss', '00:00:01', '-vframes', '1',
    '-vf', 'scale=320:-2', '-pix_fmt', 'yuvj420p', '-q:v', '5', '-y', thumbPath
  ], { timeout: 15000 }, (err) => {
    if (err || !fs.existsSync(thumbPath)) return res.status(500).end();
    res.sendFile(thumbPath);
  });
});

// ── TRIGGER ──────────────────────────────────────────────
app.post('/trigger', (req, res) => {
  incrementTrigger();
  io.emit('show-media', req.body);
  res.json({ ok: true });
});
app.get('/trigger/:filename', (req, res) => {
  const filename = resolveSingleFilename(MEDIA_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  incrementTrigger();
  const meta = loadMeta();
  io.emit('show-media', { filename, ...(meta[filename] || {}) });
  res.json({ ok: true });
});
app.post('/hide', (req, res) => { io.emit('hide-media'); res.json({ ok: true }); });
app.get('/hide',  (req, res) => { io.emit('hide-media'); res.json({ ok: true }); });
app.post('/stop-audio', (req, res) => { io.emit('stop-audio'); res.json({ ok: true }); });
app.get('/stop-audio',  (req, res) => { io.emit('stop-audio'); res.json({ ok: true }); });

// ── COUNTER API ──────────────────────────────────────────
function loadCounterMeta() {
  try { return JSON.parse(fs.readFileSync(COUNTER_META, 'utf8')); } catch { return []; }
}
function saveCounterMeta(list) {
  try { fs.writeFileSync(COUNTER_META, JSON.stringify(list, null, 2)); return true; } catch { return false; }
}

app.get('/api/counters', (req, res) => res.json(loadCounterMeta()));

app.post('/api/counters', (req, res) => {
  const { name } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ ok: false, error: 'Nama wajib diisi' });
  const cleanName = String(name).trim().replace(/[<>"'`]/g, '');
  const filename = cleanName.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_\-\.]/g, '') + '.txt';
  const stem = filename.slice(0, -4);
  if (!stem || !/[a-zA-Z0-9]/.test(stem)) return res.status(400).json({ ok: false, error: 'Nama tidak valid' });
  const filepath = safeJoin(TEXT_DIR, filename);
  if (!filepath) return res.status(400).json({ ok: false, error: 'Nama tidak valid' });
  const list = loadCounterMeta();
  if (list.find(c => c.filename === filename)) return res.status(409).json({ ok: false, error: 'Counter sudah ada' });
  try {
    fs.writeFileSync(filepath, '0', 'utf8');
    list.push({ name: cleanName, filename, created: new Date().toISOString() });
    saveCounterMeta(list);
    res.json({ ok: true, filename, name: cleanName });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/api/counters/:filename/value', (req, res) => {
  const filename = resolveSingleFilename(TEXT_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const filepath = safeJoin(TEXT_DIR, filename);
  if (!filepath) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  if (!fs.existsSync(filepath)) return res.status(404).json({ ok: false });
  try { res.json({ ok: true, value: fs.readFileSync(filepath, 'utf8').trim() }); }
  catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/counters/:filename/value', (req, res) => {
  const filename = resolveSingleFilename(TEXT_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const filepath = safeJoin(TEXT_DIR, filename);
  if (!filepath) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  if (!fs.existsSync(filepath)) return res.status(404).json({ ok: false });
  const { value } = req.body || {};
  const strVal = String(value ?? '0');
  if (req._isLan && strVal.length > 100) return res.status(400).json({ ok: false, error: 'Value too long' });
  try { fs.writeFileSync(filepath, strVal, 'utf8'); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// Atomic counter op — server baca file, hitung, tulis, emit socket
app.post('/api/counters/:filename/op', (req, res) => {
  const filename = resolveSingleFilename(TEXT_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const filepath = safeJoin(TEXT_DIR, filename);
  if (!filepath) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  if (!fs.existsSync(filepath)) return res.status(404).json({ ok: false });
  const { op } = req.body || {};
  try {
    let cur = parseInt(fs.readFileSync(filepath, 'utf8').trim(), 10) || 0;
    if (op === 'inc') cur += 1;
    else if (op === 'dec') cur = Math.max(0, cur - 1);
    else if (op === 'reset') cur = 0;
    else return res.status(400).json({ ok: false, error: 'invalid op' });
    fs.writeFileSync(filepath, String(cur), 'utf8');
    io.emit('counter-updated', { filename, value: cur });
    res.json({ ok: true, value: cur });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.delete('/api/counters/:filename', (req, res) => {
  const filename = resolveSingleFilename(TEXT_DIR, req.params.filename);
  if (!filename) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  const filepath = safeJoin(TEXT_DIR, filename);
  if (!filepath) return res.status(400).json({ ok: false, error: 'Invalid filename' });
  try {
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
    saveCounterMeta(loadCounterMeta().filter(c => c.filename !== filename));
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// ── DECK SETTINGS ────────────────────────────────────────
const OBS_CARD_ID_RE = /^obs:[a-zA-Z0-9._-]{1,80}$/;
const OBS_CARD_ICON_RE = /^[a-z0-9-]{1,32}$/;
const OBS_CARD_ACTION_TYPES = new Set(['toggle-mute', 'toggle-source', 'save-replay']);
const OBS_CARD_MAX_COUNT = 200;

function sanitizeObsCards(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result = {};
  let count = 0;
  for (const [id, card] of Object.entries(raw)) {
    if (count >= OBS_CARD_MAX_COUNT) break;
    if (!OBS_CARD_ID_RE.test(id)) continue;
    if (!card || typeof card !== 'object' || Array.isArray(card)) continue;

    const label = typeof card.label === 'string' ? card.label.trim().slice(0, 60) : '';
    const icon = typeof card.icon === 'string' && OBS_CARD_ICON_RE.test(card.icon.trim())
      ? card.icon.trim()
      : undefined;

    if (card.kind === 'obs-scene') {
      const sceneName = typeof card.sceneName === 'string' ? card.sceneName.trim() : '';
      if (!sceneName || sceneName.length > 200) continue;
      const entry = {
        id,
        kind: 'obs-scene',
        label: label || sceneName.slice(0, 60),
        sceneName,
      };
      if (typeof card.transitionName === 'string') {
        const tr = card.transitionName.trim();
        if (tr && tr.length <= 120) entry.transitionName = tr;
      }
      if (card.transitionDuration !== undefined && card.transitionDuration !== null && card.transitionDuration !== '') {
        const dur = Number(card.transitionDuration);
        if (Number.isInteger(dur) && dur >= 50 && dur <= 20000) {
          entry.transitionDuration = dur;
        }
      }
      if (icon) entry.icon = icon;
      result[id] = entry;
      count++;
    } else if (card.kind === 'obs-action') {
      if (!OBS_CARD_ACTION_TYPES.has(card.actionType)) continue;
      const entry = {
        id,
        kind: 'obs-action',
        label: label || card.actionType,
        actionType: card.actionType,
      };
      if (card.actionType === 'toggle-mute') {
        const inputName = typeof card.inputName === 'string' ? card.inputName.trim() : '';
        if (!inputName || inputName.length > 200) continue;
        entry.inputName = inputName;
      } else if (card.actionType === 'toggle-source') {
        const sceneName = typeof card.sceneName === 'string' ? card.sceneName.trim() : '';
        const sceneItemId = Number(card.sceneItemId);
        if (!sceneName || sceneName.length > 200) continue;
        if (!Number.isInteger(sceneItemId) || sceneItemId < 0) continue;
        entry.sceneName = sceneName;
        entry.sceneItemId = sceneItemId;
      }
      if (icon) entry.icon = icon;
      result[id] = entry;
      count++;
    }
  }
  return result;
}

const AVATAR_CARD_ID_RE = /^av:[a-zA-Z0-9._-]{1,64}$/;
const AVATAR_CARD_COLORS = new Set(['primary', 'accent', 'success', 'warning', 'danger', 'live']);
const AVATAR_CARD_MODES = new Set(['toggle', 'timed']);
const AVATAR_CARD_MAX_COUNT = 100;

function sanitizeAvatarCards(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result = {};
  let count = 0;
  for (const [id, card] of Object.entries(raw)) {
    if (count >= AVATAR_CARD_MAX_COUNT) break;
    if (!AVATAR_CARD_ID_RE.test(id)) continue;
    if (!card || typeof card !== 'object' || Array.isArray(card)) continue;
    if (card.kind !== 'avatar-expr') continue;
    const exprId = typeof card.exprId === 'string' ? card.exprId.trim() : '';
    if (!exprId || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(exprId)) continue;
    const label = typeof card.label === 'string' ? card.label.trim().slice(0, 60) : exprId;
    const mode = typeof card.mode === 'string' && AVATAR_CARD_MODES.has(card.mode) ? card.mode : 'toggle';
    const entry = {
      id,
      kind: 'avatar-expr',
      label: label || exprId,
      exprId,
      mode,
    };
    if (mode === 'timed') {
      const dur = Number(card.durationMs);
      entry.durationMs = (Number.isInteger(dur) && dur >= 500 && dur <= 60000) ? dur : 3500;
    }
    if (typeof card.icon === 'string' && OBS_CARD_ICON_RE.test(card.icon.trim())) {
      entry.icon = card.icon.trim();
    }
    if (typeof card.color === 'string' && AVATAR_CARD_COLORS.has(card.color.trim())) {
      entry.color = card.color.trim();
    }
    result[id] = entry;
    count++;
  }
  return result;
}

function loadDeckSettings() {
  try { return JSON.parse(fs.readFileSync(DECK_SETTINGS_FILE, 'utf8')); } catch { return null; }
}
function saveDeckSettings(data) {
  try { fs.writeFileSync(DECK_SETTINGS_FILE, JSON.stringify(data, null, 2)); return true; }
  catch(e) { console.error('saveDeckSettings failed:', e.message); return false; }
}

app.get('/api/deck-settings', (req, res) => res.json(loadDeckSettings() || {}));
app.post('/api/deck-settings', (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ ok: false, error: 'Invalid deck settings' });
  }
  const existing = loadDeckSettings() || {};
  const next = { ...req.body };
  if (Object.prototype.hasOwnProperty.call(req.body, 'obsCards')) {
    next.obsCards = sanitizeObsCards(req.body.obsCards);
  } else if (existing.obsCards && typeof existing.obsCards === 'object' && !Array.isArray(existing.obsCards)) {
    next.obsCards = sanitizeObsCards(existing.obsCards);
  }
  if (Object.prototype.hasOwnProperty.call(req.body, 'avatarCards')) {
    next.avatarCards = sanitizeAvatarCards(req.body.avatarCards);
  } else if (existing.avatarCards && typeof existing.avatarCards === 'object' && !Array.isArray(existing.avatarCards)) {
    next.avatarCards = sanitizeAvatarCards(existing.avatarCards);
  }
  const ok = saveDeckSettings(next);
  if (ok) io.emit('deck-settings-updated', next);
  res.json({ ok });
});

// ── SOUNDBOARD SETTINGS ─────────────────────────────────
function loadSBSettings() {
  try { return JSON.parse(fs.readFileSync(SB_SETTINGS_FILE, 'utf8')); } catch { return {}; }
}
function saveSBSettings(data) {
  try { fs.writeFileSync(SB_SETTINGS_FILE, JSON.stringify(data, null, 2)); return true; }
  catch(e) { console.error('saveSBSettings failed:', e.message); return false; }
}

app.get('/api/soundboard-settings', (req, res) => res.json(loadSBSettings()));
app.post('/api/soundboard-settings', (req, res) => {
  const ok = saveSBSettings(req.body);
  res.json({ ok });
});

// ── TIKTOK LIVE INTEGRATION ─────────────────────────────
let ttConnection = null;
let ttConnected = false;
let ttRoomInfo = null;
let ttUsername = '';
let ttViewers = 0;
let ttTotalLikes = 0;
const ttLikesMap = new Map();
let ttLikesLastEmit = 0;
let ttLikesTimer = null;
const ttSpamMap = new Map();

function getTikTokLikesPayload() {
  const topLikers = Array.from(ttLikesMap.values())
    .sort((a, b) => b.likes - a.likes)
    .slice(0, 10)
    .map((entry, idx) => ({
      rank: idx + 1,
      id: entry.id,
      user: entry.user,
      uniqueId: entry.uniqueId,
      likes: entry.likes
    }));
  return {
    totalLikes: ttTotalLikes,
    topLikers
  };
}

function resetTikTokLikes() {
  ttTotalLikes = 0;
  ttLikesMap.clear();
  if (ttLikesTimer) { clearTimeout(ttLikesTimer); ttLikesTimer = null; }
  ttLikesLastEmit = Date.now();
  io.emit('tiktok-likes', getTikTokLikesPayload());
}

function scheduleTikTokLikesEmit() {
  const now = Date.now();
  const elapsed = now - ttLikesLastEmit;
  if (elapsed >= 1000) {
    if (ttLikesTimer) { clearTimeout(ttLikesTimer); ttLikesTimer = null; }
    ttLikesLastEmit = now;
    io.emit('tiktok-likes', getTikTokLikesPayload());
    return;
  }
  if (!ttLikesTimer) {
    ttLikesTimer = setTimeout(() => {
      ttLikesTimer = null;
      ttLikesLastEmit = Date.now();
      io.emit('tiktok-likes', getTikTokLikesPayload());
    }, 1000 - elapsed);
  }
}

function recordTikTokLike(d) {
  const u = ttUser(d);
  const delta = Math.max(0, Number(d?.count ?? d?.likeCount ?? 0) || 0);
  const roomTotal = Math.max(0, Number(d?.total ?? d?.totalLikeCount ?? 0) || 0);
  const key = u.id || u.uniqueId || u.nickname;
  if (delta > 0 && key) {
    const now = Date.now();
    const existing = ttLikesMap.get(key);
    if (existing) {
      existing.likes += delta;
      existing.user = u.nickname;
      if (u.uniqueId) existing.uniqueId = u.uniqueId;
      if (u.profilePic) existing.avatarUrl = u.profilePic;
      existing.updatedAt = now;
    } else {
      ttLikesMap.set(key, {
        id: key,
        user: u.nickname,
        uniqueId: u.uniqueId,
        avatarUrl: u.profilePic || '',
        likes: delta,
        updatedAt: now
      });
      if (ttLikesMap.size > 5000) {
        const sorted = Array.from(ttLikesMap.values()).sort((a, b) =>
          (b.likes - a.likes) || ((a.updatedAt || 0) - (b.updatedAt || 0))
        );
        ttLikesMap.clear();
        for (let i = 0; i < Math.min(500, sorted.length); i++) {
          ttLikesMap.set(sorted[i].id, sorted[i]);
        }
      }
    }
  }
  ttTotalLikes = roomTotal > 0 ? Math.max(ttTotalLikes, roomTotal) : ttTotalLikes + delta;
  scheduleTikTokLikesEmit();
  if (typeof scheduleTikTokLeaderboardEmit === 'function') scheduleTikTokLeaderboardEmit();
  return { user: u, delta, roomTotal };
}

function resolveRoomViewers(d, currentViewers = ttViewers) {
  const raw = d?.viewerCount ?? d?.total;
  if (raw === undefined || raw === null || raw === '') return currentViewers;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : currentViewers;
}

function handleRoomUserEvent(d) {
  console.log('[TikTok] roomUser raw:', d);
  ttViewers = resolveRoomViewers(d, ttViewers);
  io.emit('tiktok-viewers', { count: ttViewers, viewers: ttViewers });
}

function getTikTokStatusPayload(extra = {}) {
  return {
    connected: ttConnected,
    username: ttUsername,
    roomId: ttRoomInfo ? ttRoomInfo.roomId : null,
    viewers: ttConnected ? ttViewers : 0,
    likes: getTikTokLikesPayload(),
    ...extra
  };
}

const DEFAULT_LIKES_OVERLAY = { enabled: true, minLikes: 1 };

function buildTikTokLikeEvent(u, delta, roomTotal, isTest = false) {
  return {
    userId: String(u?.id || u?.uniqueId || u?.nickname || ''),
    uniqueId: String(u?.uniqueId || ''),
    user: String(u?.nickname || 'Anonymous'),
    likeCount: Math.max(0, Math.floor(Number(delta) || 0)),
    totalLikes: Math.max(0, Number(roomTotal) || 0),
    test: !!isTest
  };
}

function normalizeChatTiming(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : { autoHide: false, staySeconds: 15, fadeDurationMs: 500 };
  const autoHide = src.autoHide !== undefined ? !!src.autoHide : !!fb.autoHide;
  const rawStay = Number(src.staySeconds);
  const staySeconds = Number.isFinite(rawStay)
    ? Math.max(1, Math.min(300, Math.round(rawStay)))
    : (Number.isFinite(Number(fb.staySeconds)) ? Math.max(1, Math.min(300, Math.round(Number(fb.staySeconds)))) : 15);
  const rawFade = Number(src.fadeDurationMs);
  const fadeDurationMs = Number.isFinite(rawFade)
    ? Math.max(100, Math.min(5000, Math.round(rawFade)))
    : (Number.isFinite(Number(fb.fadeDurationMs)) ? Math.max(100, Math.min(5000, Math.round(Number(fb.fadeDurationMs)))) : 500);
  return { autoHide, staySeconds, fadeDurationMs };
}

function clampVolume(raw, fallback = 80) {
  const n = Number(raw);
  if (Number.isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
  const fb = Number(fallback);
  return Number.isFinite(fb) ? Math.max(0, Math.min(100, Math.round(fb))) : 80;
}

function normalizeAlertAudio(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : { masterVolume: 100, muted: false, localMonitor: false };
  return {
    masterVolume: clampVolume(src.masterVolume, fb.masterVolume ?? 100),
    muted: src.muted !== undefined ? !!src.muted : !!fb.muted,
    localMonitor: src.localMonitor !== undefined ? !!src.localMonitor : !!fb.localMonitor
  };
}

function computeAlertVolume(alertVol, alertAudio) {
  if (alertAudio && alertAudio.muted === true) return 0;
  const master = clampVolume(alertAudio?.masterVolume, 100);
  const vol = clampVolume(alertVol, 80);
  return Math.max(0, Math.min(100, Math.round((vol * master) / 100)));
}

function emitAlertSound(soundFile, alertVolume) {
  if (!soundFile || typeof soundFile !== 'string') return 0;
  const alertAudio = loadTTSettings().alertAudio;
  const vol = computeAlertVolume(alertVolume, alertAudio);
  if (vol <= 0) return 0;
  const meta = loadMeta();
  io.emit('show-media', { filename: soundFile, ...(meta[soundFile] || {}), volume: vol, _isAlertSound: true });
  return vol;
}

function loadTTSettings() {
  const defaults = {
    username: '',
    autoConnect: false,
    chatOverlay: { enabled: true, showMemberJoin: false, showAvatar: false, autoHide: false, staySeconds: 15, fadeDurationMs: 500, maxMessages: 15, fontSize: 14, opacity: 0.85, canvasW: 1920, canvasH: 1080, x: 30, y: 690, w: 420, h: 360 },
    likesOverlay: { ...DEFAULT_LIKES_OVERLAY },
    leaderboardOverlay: { ...ttLeaderboard.DEFAULT_LEADERBOARD_OVERLAY },
    commands: {},
    gifts: {},
    followAlert: { enabled: true, sound: '', volume: 80, animation: 'pop', message: 'Terima kasih {user}!' },
    alertAudio: { masterVolume: 100, muted: false, localMonitor: false },
    spamGuard: { enabled: true, cooldownMs: 5000, maxPerMinute: 10 },
    inGameOverlay: { enabled: false, showMemberJoin: false, showAvatar: false, autoHide: false, staySeconds: 15, fadeDurationMs: 500, opacity: 0.7, fontSize: 14, x: 30, y: 30, width: 380, height: 450 },
    activityLog: { showAvatar: false }
  };
  try {
    const parsed = JSON.parse(fs.readFileSync(TT_SETTINGS_FILE, 'utf8'));
    const rawMin = Number(parsed?.likesOverlay?.minLikes);
    const legacyShowMember = !!parsed?.chatOverlay?.showMemberJoin;
    const parsedChat = parsed?.chatOverlay && typeof parsed.chatOverlay === 'object' ? parsed.chatOverlay : {};
    const parsedIg = parsed?.inGameOverlay && typeof parsed.inGameOverlay === 'object' ? parsed.inGameOverlay : {};
    const parsedLog = parsed?.activityLog && typeof parsed.activityLog === 'object' ? parsed.activityLog : {};
    const parsedFollow = parsed?.followAlert && typeof parsed.followAlert === 'object' ? parsed.followAlert : {};
    return {
      ...defaults,
      ...parsed,
      followAlert: {
        ...defaults.followAlert,
        ...parsedFollow,
        volume: clampVolume(parsedFollow.volume, defaults.followAlert.volume)
      },
      alertAudio: normalizeAlertAudio(parsed?.alertAudio, defaults.alertAudio),
      chatOverlay: {
        ...defaults.chatOverlay,
        ...parsedChat,
        ...normalizeChatTiming(parsedChat, defaults.chatOverlay),
        showMemberJoin: legacyShowMember,
        showAvatar: !!parsedChat.showAvatar
      },
      likesOverlay: {
        enabled: parsed?.likesOverlay?.enabled !== undefined ? !!parsed.likesOverlay.enabled : DEFAULT_LIKES_OVERLAY.enabled,
        minLikes: Number.isFinite(rawMin) && rawMin >= 1 ? Math.floor(rawMin) : DEFAULT_LIKES_OVERLAY.minLikes
      },
      leaderboardOverlay: ttLeaderboard.normalizeLeaderboardOverlay(parsed?.leaderboardOverlay),
      inGameOverlay: {
        ...defaults.inGameOverlay,
        ...parsedIg,
        ...normalizeChatTiming(parsedIg, defaults.inGameOverlay),
        showMemberJoin: parsedIg.showMemberJoin !== undefined ? !!parsedIg.showMemberJoin : legacyShowMember,
        showAvatar: !!parsedIg.showAvatar
      },
      activityLog: {
        showAvatar: !!parsedLog.showAvatar
      }
    };
  } catch {
    return defaults;
  }
}
function saveTTSettings(data) {
  try { fs.writeFileSync(TT_SETTINGS_FILE, JSON.stringify(data, null, 2)); return true; }
  catch(e) { console.error('saveTTSettings failed:', e.message); return false; }
}

const ttGiftTracker = ttLeaderboard.createGiftLeaderboardTracker();
let ttLeaderboardLastEmit = 0;
let ttLeaderboardTimer = null;

function getTikTokLeaderboardPayload() {
  const topLikers = Array.from(ttLikesMap.values())
    .sort((a, b) => (b.likes - a.likes) || ((a.updatedAt || 0) - (b.updatedAt || 0)))
    .slice(0, 10)
    .map((entry, idx) => ({
      rank: idx + 1,
      id: entry.id,
      user: entry.user,
      uniqueId: entry.uniqueId,
      avatarUrl: entry.avatarUrl || '',
      likes: entry.likes
    }));
  return {
    likes: {
      totalLikes: ttTotalLikes,
      topLikers
    },
    gifts: ttGiftTracker.getSnapshot(10)
  };
}

function emitTikTokLeaderboardNow() {
  if (ttLeaderboardTimer) { clearTimeout(ttLeaderboardTimer); ttLeaderboardTimer = null; }
  ttLeaderboardLastEmit = Date.now();
  io.emit('tiktok-leaderboard', getTikTokLeaderboardPayload());
}

function scheduleTikTokLeaderboardEmit() {
  const now = Date.now();
  const elapsed = now - ttLeaderboardLastEmit;
  if (elapsed >= 1000) {
    emitTikTokLeaderboardNow();
    return;
  }
  if (!ttLeaderboardTimer) {
    ttLeaderboardTimer = setTimeout(() => {
      ttLeaderboardTimer = null;
      ttLeaderboardLastEmit = Date.now();
      io.emit('tiktok-leaderboard', getTikTokLeaderboardPayload());
    }, 1000 - elapsed);
  }
}

function resetTikTokGifts() {
  ttGiftTracker.reset();
}

function resetTikTokLeaderboard() {
  resetTikTokLikes();
  resetTikTokGifts();
  emitTikTokLeaderboardNow();
}

// ── SUBATHON TIMER ENGINE ───────────────────────────────
function writeJsonAtomic(filePath, data) {
  const json = JSON.stringify(data, null, 2);
  const tmpFile = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, json);
    fs.renameSync(tmpFile, filePath);
    return true;
  } catch {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    try { fs.writeFileSync(filePath, json); return true; }
    catch (err) { console.error('[subathon] write failed:', err?.message || err); return false; }
  }
}

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch { return null; }
}

const subathonEngine = subathonUtils.createSubathonEngine({
  settings: readJsonSafe(SUBATHON_SETTINGS_FILE),
  state: readJsonSafe(SUBATHON_STATE_FILE),
  isStartup: true
});

function persistSubathonSettings() {
  return writeJsonAtomic(SUBATHON_SETTINGS_FILE, subathonEngine.getSettings());
}

function persistSubathonState() {
  return writeJsonAtomic(SUBATHON_STATE_FILE, subathonEngine.getRawStateForPersist());
}

function handleSubathonContribution({ source, user, amount, giftName = '', test = false }) {
  const res = subathonEngine.applyContribution({ source, user, amount, giftName, test });
  if (res.ok && (res.applied || res.carryoverChanged)) {
    persistSubathonState();
    io.emit('subathon-state', res.state);
  }
  if (res.applied && res.addition) {
    io.emit('subathon-added', res.addition);
  }
  return res;
}

app.get('/api/subathon/settings', (req, res) => {
  res.json(subathonEngine.getSettings());
});

app.get('/api/subathon/state', (req, res) => {
  res.json(subathonEngine.getState());
});

app.post('/api/subathon/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const { settings, state } = subathonEngine.updateSettings(body);
  persistSubathonSettings();
  persistSubathonState();
  io.emit('subathon-state', state);
  res.json({ ok: true, settings, state });
});

app.post('/api/subathon/control', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
  const result = subathonEngine.control(action);
  if (!result.ok) return res.status(400).json(result);
  persistSubathonState();
  io.emit('subathon-state', result.state);
  res.json({ ok: true, state: result.state });
});

app.post('/api/subathon/adjust', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const deltaSeconds = Number(req.body?.deltaSeconds);
  if (!Number.isFinite(deltaSeconds)) {
    return res.status(400).json({ ok: false, error: 'Nilai perubahan detik tidak valid.' });
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Manual';
  const result = subathonEngine.adjustManual(deltaSeconds, reason);
  persistSubathonState();
  io.emit('subathon-state', result.state);
  if (result.addition) io.emit('subathon-added', result.addition);
  res.json({ ok: true, appliedSeconds: result.appliedSeconds, state: result.state });
});

app.post('/api/subathon/test', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const source = typeof body.source === 'string' ? body.source.trim() : 'saweria';
  const amount = Number(body.amount);
  const user = typeof body.user === 'string' ? body.user : '';
  const giftName = typeof body.giftName === 'string' ? body.giftName : '';
  const applyToTimer = body.applyToTimer === true;

  const result = subathonEngine.simulateTest({ source, user, amount, giftName, applyToTimer });
  if (applyToTimer) {
    if (result.applied || result.carryoverChanged) {
      persistSubathonState();
      io.emit('subathon-state', result.state);
    }
    if (result.applied && result.addition) {
      io.emit('subathon-added', result.addition);
    }
  } else if (result.addition) {
    io.emit('subathon-test', result.addition);
  }
  res.json(result);
});

function ttUser(d) {
  const u = d?.user || {};
  return {
    id: String(u.id || u.userId || u.secUid || u.displayId || u.uniqueId || ''),
    nickname: u.nickname||u.displayId||'Anonymous',
    uniqueId: u.displayId||'',
    profilePic: chatAvatar.extractSafeAvatarUrl(d)
  };
}

const MEMBER_ACTION_JOINED = 1;
const MEMBER_SAMPLE_LOG_LIMIT = 5;
let ttMemberSampleCount = 0;

function logMemberSample(d) {
  if (ttMemberSampleCount >= MEMBER_SAMPLE_LOG_LIMIT) return;
  ttMemberSampleCount++;
  console.log('[TikTok] member sample #' + ttMemberSampleCount + ':', {
    action: d?.action,
    actionDescription: typeof d?.actionDescription === 'string' ? d.actionDescription : '',
    enterType: d?.enterType,
    isSetToAdmin: !!d?.isSetToAdmin,
    displayStyle: d?.displayStyle,
    hasUser: !!d?.user,
    hasNickname: !!(d?.user && typeof d.user.nickname === 'string' && d.user.nickname.trim()),
    hasDisplayId: !!(d?.user && typeof d.user.displayId === 'string' && d.user.displayId.trim()),
    hasUserId: !!(d?.userId && String(d.userId) !== '0')
  });
}

function buildTikTokMemberEvent(d, isTest = false) {
  if (isTest) {
    const rawName = typeof d?.user === 'string'
      ? d.user
      : (typeof d?.user?.nickname === 'string' ? d.user.nickname : '');
    const user = rawName.trim().slice(0, 80) || 'ViewerBaru';
    const userId = String(d?.userId || d?.user?.id || ('test-member-' + Date.now()));
    const uniqueId = String(d?.uniqueId || d?.user?.displayId || '');
    return { userId, uniqueId, user, test: true };
  }
  if (!d || typeof d !== 'object') return null;
  if (d.isSetToAdmin === true) return null;
  if (Number(d.action) !== MEMBER_ACTION_JOINED) return null;
  const rawNick = typeof d.user?.nickname === 'string' ? d.user.nickname.trim() : '';
  const rawDisplay = typeof d.user?.displayId === 'string' ? d.user.displayId.trim() : '';
  if (!rawNick && !rawDisplay) return null;
  const user = rawNick || rawDisplay;
  const topUserId = d.userId && String(d.userId) !== '0' ? String(d.userId) : '';
  const userId = String(d.user?.id || d.user?.userId || topUserId || rawDisplay || user);
  return { userId, uniqueId: rawDisplay, user, test: false };
}

function createMemberJoinThrottler(
  emitFn,
  intervalMs = 1000,
  nowFn = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id)
) {
  let lastEmit = 0;
  let pending = null;
  let timer = null;

  function push(payload) {
    if (!payload) return;
    const now = nowFn();
    if (lastEmit === 0 || (now - lastEmit) >= intervalMs) {
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      pending = null;
      lastEmit = now;
      emitFn(payload);
      return;
    }
    pending = payload;
    if (timer === null) {
      const wait = Math.max(0, intervalMs - (now - lastEmit));
      timer = setTimer(() => {
        timer = null;
        const next = pending;
        pending = null;
        if (next) {
          lastEmit = nowFn();
          emitFn(next);
        }
      }, wait);
    }
  }

  function cancel() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    pending = null;
    lastEmit = 0;
  }

  return { push, cancel };
}

const ttMemberThrottler = createMemberJoinThrottler(ev => io.emit('tiktok-member', ev), 1000);
function ttGiftName(d) { return d.extendedGiftInfo?.name || ('Gift_'+d.giftId); }

function isSpamBlocked(uniqueId, settings) {
  const guard = settings.spamGuard;
  if (!guard || !guard.enabled) return false;
  const now = Date.now();
  let entry = ttSpamMap.get(uniqueId);
  if (!entry) { entry = { lastCmd:0, count:0, windowStart:now }; ttSpamMap.set(uniqueId, entry); }
  if (now - entry.windowStart > 60000) { entry.count = 0; entry.windowStart = now; }
  if (now - entry.lastCmd < (guard.cooldownMs || 5000)) return true;
  if (entry.count >= (guard.maxPerMinute || 10)) return true;
  entry.lastCmd = now;
  entry.count++;
  return false;
}

function processLiveCommand({ platform, user, userId, comment }, settings) {
  const trimmed = String(comment || '').trim();
  if (!trimmed.startsWith('!')) return;
  const cmd = trimmed.split(/\s+/)[0].toLowerCase();
  const mapping = settings?.commands?.[cmd];
  if (!mapping) return;
  const spamKey = `${platform}:${String(userId || user || 'anon')}`;
  if (isSpamBlocked(spamKey, settings)) {
    io.emit('tiktok-spam-blocked', { user: String(userId || user || ''), command: cmd, platform });
    return;
  }
  const safeUser = String(user || 'Anonymous');
  if (mapping.action === 'trigger' && mapping.target) {
    const meta = loadMeta();
    incrementTrigger();
    io.emit('show-media', { filename: mapping.target, ...(meta[mapping.target] || {}), _ttUser: safeUser, _platform: platform });
    io.emit('tiktok-cmd-triggered', { user: safeUser, command: cmd, target: mapping.target, platform });
  } else if (mapping.action === 'random_meme') {
    try {
      const files = fs.readdirSync(MEDIA_DIR).filter(f => !f.startsWith('_') && isAllowedMediaExt(f));
      if (files.length) {
        const pick = files[Math.floor(Math.random() * files.length)];
        const meta = loadMeta();
        incrementTrigger();
        io.emit('show-media', { filename: pick, ...(meta[pick] || {}), _ttUser: safeUser, _platform: platform });
        io.emit('tiktok-cmd-triggered', { user: safeUser, command: cmd, target: pick, platform });
      }
    } catch {}
  }
}

function processTTCommand(data, settings) {
  const u = ttUser(data);
  processLiveCommand({
    platform: 'tiktok',
    user: u.nickname,
    userId: u.uniqueId || u.id || u.nickname,
    comment: data.content || '',
  }, settings);
}

function processTTGift(data, settings) {
  const u = ttUser(data);
  const gName = ttGiftName(data);
  const repeatCount = data.repeatCount || 1;
  const { deltaCount, deltaDiamonds } = ttGiftTracker.recordGift(u, { ...data, giftName: gName });
  if (deltaCount > 0) scheduleTikTokLeaderboardEmit();
  if (deltaDiamonds > 0) {
    handleSubathonContribution({
      source: 'tiktok-gift',
      user: u.nickname,
      amount: deltaDiamonds,
      giftName: gName,
      test: false
    });
  }
  io.emit('tiktok-gift', {
    user: u.nickname, userId: u.uniqueId, profilePic: u.profilePic,
    giftName: gName, giftId: data.giftId, diamonds: data.extendedGiftInfo?.diamondCount||0,
    repeatCount, repeatEnd: !!data.repeatEnd
  });
  io.emit('live-alert', {
    id: `tt-gift-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    platform: 'tiktok',
    type: 'gift',
    user: u.nickname,
    message: `${gName} x${repeatCount}`,
    amount: gName,
    test: false,
  });
  dispatchAvatarReactionEvent('tiktok-gift', (Number(data.extendedGiftInfo?.diamondCount) || 0) * repeatCount);
  const mapping = settings.gifts[gName];
  if (!mapping) return;
  if (repeatCount > 1 && !data.repeatEnd) return;
  if (mapping.action === 'trigger' && mapping.target) {
    const meta = loadMeta();
    incrementTrigger();
    io.emit('show-media', { filename: mapping.target, ...(meta[mapping.target] || {}), _ttUser: u.nickname, _ttGift: gName });
  }
}

let ttConnectSeq = 0;

async function connectTikTok(username) {
  const mySeq = ++ttConnectSeq;
  const Connector = await loadTikTokConnector();
  if (mySeq !== ttConnectSeq) {
    throw new Error('Permintaan koneksi digantikan oleh permintaan baru.');
  }
  return new Promise((resolve, reject) => {
    ttMemberThrottler.cancel();
    ttMemberSampleCount = 0;
    if (ttConnection) { try { ttConnection.disconnect(); } catch {} ttConnection = null; }
    ttConnected = false; ttRoomInfo = null; ttViewers = 0;
    const clean = username.replace(/^@/, '');
    ttUsername = clean;

    ttConnection = new Connector(clean, {
      processInitialData: true, enableExtendedGiftInfo: true,
      enableWebsocketUpgrade: true, requestPollingIntervalMs: 2000,
    });

    ttConnection.connect().then(state => {
      ttConnected = true; ttRoomInfo = state;
      ttViewers = resolveRoomViewers({ viewerCount: state?.viewerCount ?? state?.roomInfo?.data?.user_count }, 0);
      resetTikTokLikes();
      resetTikTokGifts();
      emitTikTokLeaderboardNow();
      ttMemberThrottler.cancel();
      ttMemberSampleCount = 0;
      console.log(`[TikTok] Connected to ${clean} (room ${state.roomId})`);
      io.emit('tiktok-status', getTikTokStatusPayload());
      emitLiveViewers();

      ttConnection.on('chat', d => {
        const settings = loadTTSettings();
        const u = ttUser(d);
        const comment = d.content || '';
        io.emit('tiktok-chat', { user:u.nickname, userId:u.uniqueId, comment, profilePic:u.profilePic });
        io.emit('live-chat', buildLiveChatPayload({
          platform: 'tiktok',
          user: u.nickname,
          userId: u.uniqueId || u.id,
          comment,
          avatarUrl: u.profilePic,
          badges: [],
          isSuperChat: false,
          amount: null,
          isMembership: false,
          test: false,
        }));
        processTTCommand(d, settings);
      });

      ttConnection.on('gift', d => {
        const settings = loadTTSettings();
        processTTGift(d, settings);
      });

      ttConnection.on('follow', d => {
        const u = ttUser(d);
        io.emit('tiktok-follow', { user:u.nickname, userId:u.uniqueId, profilePic:u.profilePic });
        const settings = loadTTSettings();
        if (settings.followAlert && settings.followAlert.enabled) {
          if (settings.followAlert.sound) {
            emitAlertSound(settings.followAlert.sound, settings.followAlert.volume);
          }
          const message = (settings.followAlert.message||'Terima kasih {user}!').replace('{user}', u.nickname);
          const animation = settings.followAlert.animation||'pop';
          io.emit('tiktok-follow-alert', {
            user:u.nickname,
            message,
            animation
          });
          io.emit('live-alert', {
            id: `tt-follow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            platform: 'tiktok',
            type: 'follow',
            user: u.nickname,
            message,
            animation,
            test: false,
          });
          dispatchAvatarReactionEvent('tiktok-follow', 1);
        }
      });

      ttConnection.on('like', d => {
        const { user: u, delta, roomTotal } = recordTikTokLike(d);
        if (delta > 0) {
          io.emit('tiktok-like', buildTikTokLikeEvent(u, delta, roomTotal, false));
        }
      });

      ttConnection.on('roomUser', d => {
        handleRoomUserEvent(d);
        emitLiveViewers();
      });

      ttConnection.on('member', d => {
        logMemberSample(d);
        const ev = buildTikTokMemberEvent(d, false);
        if (ev) ttMemberThrottler.push(ev);
      });

      ttConnection.on('streamEnd', () => {
        ttConnected = false; ttViewers = 0;
        ttMemberThrottler.cancel();
        ttMemberSampleCount = 0;
        io.emit('tiktok-status', getTikTokStatusPayload({ reason:'stream_ended' }));
        emitLiveViewers();
        console.log('[TikTok] Stream ended');
      });

      ttConnection.on('disconnected', () => {
        ttConnected = false; ttViewers = 0;
        ttMemberThrottler.cancel();
        ttMemberSampleCount = 0;
        io.emit('tiktok-status', getTikTokStatusPayload({ reason:'disconnected' }));
        emitLiveViewers();
      });

      ttConnection.on('error', err => {
        console.error('[TikTok] Error:', err.message);
        io.emit('tiktok-error', { message:err.message });
      });

      resolve(state);
    }).catch(err => {
      ttConnected = false; ttViewers = 0;
      console.error('[TikTok] Connect failed:', err.message);
      reject(err);
    });
  });
}

function disconnectTikTok() {
  ttConnectSeq++;
  if (ttConnection) { try { ttConnection.disconnect(); } catch {} ttConnection = null; }
  ttConnected = false; ttRoomInfo = null; ttViewers = 0; ttSpamMap.clear();
  ttMemberThrottler.cancel();
  ttMemberSampleCount = 0;
  io.emit('tiktok-status', getTikTokStatusPayload({ reason:'manual' }));
  emitLiveViewers();
}

app.get('/api/tiktok/settings', (req, res) => res.json(loadTTSettings()));
app.post('/api/tiktok/settings', (req, res) => {
  const current = loadTTSettings();
  const merged = { ...current, ...req.body };
  if (req.body.chatOverlay) {
    merged.chatOverlay = {
      ...current.chatOverlay,
      ...req.body.chatOverlay,
      ...normalizeChatTiming(req.body.chatOverlay, current.chatOverlay),
      showMemberJoin: req.body.chatOverlay.showMemberJoin !== undefined
        ? !!req.body.chatOverlay.showMemberJoin
        : !!current.chatOverlay?.showMemberJoin,
      showAvatar: req.body.chatOverlay.showAvatar !== undefined
        ? !!req.body.chatOverlay.showAvatar
        : !!current.chatOverlay?.showAvatar
    };
  }
  if (req.body.likesOverlay) {
    const rawMin = Number(req.body.likesOverlay.minLikes);
    merged.likesOverlay = {
      ...(current.likesOverlay || DEFAULT_LIKES_OVERLAY),
      enabled: req.body.likesOverlay.enabled !== undefined ? !!req.body.likesOverlay.enabled : (current.likesOverlay?.enabled !== false),
      minLikes: Number.isFinite(rawMin) && rawMin >= 1 ? Math.floor(rawMin) : (current.likesOverlay?.minLikes || DEFAULT_LIKES_OVERLAY.minLikes)
    };
  }
  if (req.body.leaderboardOverlay && typeof req.body.leaderboardOverlay === 'object') {
    merged.leaderboardOverlay = ttLeaderboard.normalizeLeaderboardOverlay(
      req.body.leaderboardOverlay,
      current.leaderboardOverlay
    );
  }
  if (req.body.followAlert && typeof req.body.followAlert === 'object') {
    const nextFollow = { ...current.followAlert, ...req.body.followAlert };
    nextFollow.volume = clampVolume(req.body.followAlert.volume, current.followAlert?.volume ?? 80);
    merged.followAlert = nextFollow;
  }
  if (req.body.alertAudio && typeof req.body.alertAudio === 'object') {
    merged.alertAudio = normalizeAlertAudio(req.body.alertAudio, current.alertAudio);
  }
  if (req.body.spamGuard) merged.spamGuard = { ...current.spamGuard, ...req.body.spamGuard };
  if (req.body.inGameOverlay && typeof req.body.inGameOverlay === 'object') {
    const nextIg = { ...current.inGameOverlay, ...req.body.inGameOverlay };
    for (const key of ['x', 'y', 'width', 'height']) {
      const raw = req.body.inGameOverlay[key];
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        nextIg[key] = current.inGameOverlay?.[key];
      }
    }
    nextIg.showMemberJoin = req.body.inGameOverlay.showMemberJoin !== undefined
      ? !!req.body.inGameOverlay.showMemberJoin
      : !!current.inGameOverlay?.showMemberJoin;
    nextIg.showAvatar = req.body.inGameOverlay.showAvatar !== undefined
      ? !!req.body.inGameOverlay.showAvatar
      : !!current.inGameOverlay?.showAvatar;
    Object.assign(nextIg, normalizeChatTiming(req.body.inGameOverlay, current.inGameOverlay));
    merged.inGameOverlay = nextIg;
  }
  if (req.body.activityLog && typeof req.body.activityLog === 'object') {
    merged.activityLog = {
      showAvatar: req.body.activityLog.showAvatar !== undefined
        ? !!req.body.activityLog.showAvatar
        : !!current.activityLog?.showAvatar
    };
  } else {
    merged.activityLog = { showAvatar: !!current.activityLog?.showAvatar };
  }
  const ok = saveTTSettings(merged);
  if (ok) io.emit('tiktok-settings-updated', merged);
  res.json({ ok });
});

app.post('/api/tiktok/connect', async (req, res) => {
  if (!loadPerfSettings().tiktok) return res.json({ ok:false, error:'TikTok Live dimatikan di Performance Settings' });
  const { username } = req.body || {};
  if (!username || !username.trim()) return res.status(400).json({ ok:false, error:'Username required' });
  try {
    const state = await connectTikTok(username.trim());
    const settings = loadTTSettings();
    settings.username = username.trim();
    saveTTSettings(settings);
    res.json({ ok:true, roomId:state.roomId, viewers:ttViewers });
  } catch(e) { res.json({ ok:false, error:e.message }); }
});

app.post('/api/tiktok/disconnect', (req, res) => { disconnectTikTok(); res.json({ ok:true }); });

app.post('/api/tiktok/test-chat', (req, res) => {
  const names = ['TestUser', 'Viewer123', 'GamerPro', 'StreamFan', 'CoolGuy99'];
  const msgs = ['Halo kak! 👋', 'Semangat streamnya!', 'Wkwkwk ngakak 😂', 'Mantap kak 🔥', 'Gg wp!'];
  const user = names[Math.floor(Math.random()*names.length)];
  const comment = msgs[Math.floor(Math.random()*msgs.length)];
  io.emit('tiktok-chat', {
    user,
    comment,
    profilePic: chatAvatar.TEST_CHAT_AVATAR_PATH,
    test: true
  });
  io.emit('live-chat', buildLiveChatPayload({
    platform: 'tiktok',
    user,
    userId: 'test-tiktok-chat',
    comment,
    avatarUrl: chatAvatar.TEST_CHAT_AVATAR_PATH,
    badges: [],
    isSuperChat: false,
    amount: null,
    isMembership: false,
    test: true,
  }));
  res.json({ ok:true });
});

app.post('/api/tiktok/test-gift', (req, res) => {
  const names = ['TestUser', 'BigSpender', 'Generous1', 'FanBoy'];
  const gifts = [
    { name: 'Rose', diamonds: 1 },
    { name: 'Finger Heart', diamonds: 5 },
    { name: 'Drama Queen', diamonds: 50 },
    { name: 'Lion', diamonds: 500 },
    { name: 'TikTok Universe', diamonds: 1000 },
  ];
  const counts = [1, 5, 10, 50];
  const user = names[Math.floor(Math.random()*names.length)];
  const pick = gifts[Math.floor(Math.random()*gifts.length)];
  const giftName = pick.name;
  const repeatCount = counts[Math.floor(Math.random()*counts.length)];
  io.emit('tiktok-gift', { user, giftName, diamonds: pick.diamonds, repeatCount, repeatEnd: true });
  io.emit('live-alert', {
    id: `tt-test-gift-${Date.now()}`,
    platform: 'tiktok',
    type: 'gift',
    user,
    message: `${giftName} x${repeatCount}`,
    amount: giftName,
    test: true,
  });
  dispatchAvatarReactionEvent('tiktok-gift', pick.diamonds * repeatCount);
  res.json({ ok:true });
});

app.post('/api/tiktok/test-follow', (req, res) => {
  const settings = loadTTSettings();
  const names = ['NewFollower', 'JustJoined', 'FreshFan', 'CuriousViewer', 'StreamNewbie'];
  const user = names[Math.floor(Math.random()*names.length)];
  const message = user + ' joined the stream!';
  if (settings.followAlert?.sound) {
    emitAlertSound(settings.followAlert.sound, settings.followAlert.volume);
  }
  io.emit('tiktok-follow-alert', { user, message });
  io.emit('live-alert', {
    id: `tt-test-follow-${Date.now()}`,
    platform: 'tiktok',
    type: 'follow',
    user,
    message,
    animation: 'pop',
    test: true,
  });
  dispatchAvatarReactionEvent('tiktok-follow', 1);
  res.json({ ok:true });
});

app.post('/api/tiktok/test-like', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const settings = loadTTSettings();
  const minLikes = Math.max(1, Number(settings.likesOverlay?.minLikes) || 1);
  const names = ['TapMaster', 'NadiaLive', 'BudiGaming', 'SariStream', 'RakaGG'];
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const user = typeof body.user === 'string' && body.user.trim()
    ? body.user.trim().slice(0, 80)
    : names[Math.floor(Math.random() * names.length)];
  const userId = typeof body.userId === 'string' && body.userId.trim()
    ? body.userId.trim().slice(0, 80)
    : 'test-' + user.toLowerCase().replace(/\s+/g, '-');
  const rawCount = Number(body.likeCount);
  const likeCount = Number.isFinite(rawCount) && rawCount >= 1
    ? Math.floor(rawCount)
    : Math.max(minLikes, Math.floor(Math.random() * 21) + 5);

  const payload = buildTikTokLikeEvent({ id: userId, uniqueId: '', nickname: user }, likeCount, 0, true);
  io.emit('tiktok-like', payload);
  res.json({ ok: true, payload });
});

app.post('/api/tiktok/test-member', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const names = ['BudiGaming', 'NadiaLive', 'RakaGG', 'SariStream', 'FajarPlay'];
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const user = typeof body.user === 'string' && body.user.trim()
    ? body.user.trim().slice(0, 80)
    : names[Math.floor(Math.random() * names.length)];
  const payload = buildTikTokMemberEvent({ user, userId: 'test-member-' + Date.now() }, true);
  io.emit('tiktok-member', payload);
  res.json({ ok: true, payload });
});

app.get('/api/tiktok/status', (req, res) => {
  res.json(getTikTokStatusPayload());
});

app.get('/api/tiktok/likes', (req, res) => {
  res.json(getTikTokLikesPayload());
});

app.get('/api/tiktok/leaderboard', (req, res) => {
  res.json(getTikTokLeaderboardPayload());
});

app.post('/api/tiktok/test-leaderboard', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const rawScope = req.body && typeof req.body.scope === 'string' ? req.body.scope : 'all';
  const payload = ttLeaderboard.buildTestLeaderboardPayload(chatAvatar.TEST_CHAT_AVATAR_PATH, rawScope);
  io.emit('tiktok-leaderboard-test', payload);
  res.json({ ok: true, payload });
});

app.post('/api/tiktok/leaderboard/reset', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const rawScope = req.body && typeof req.body.scope === 'string' ? req.body.scope : 'all';
  const scope = rawScope === 'likes' || rawScope === 'gifts' ? rawScope : 'all';
  if (scope === 'likes') {
    resetTikTokLikes();
    emitTikTokLeaderboardNow();
  } else if (scope === 'gifts') {
    resetTikTokGifts();
    emitTikTokLeaderboardNow();
  } else {
    resetTikTokLeaderboard();
  }
  res.json({ ok: true, scope, payload: getTikTokLeaderboardPayload() });
});

// ── LOCAL IP (untuk QR / phone connect) ─────────────────
function isPrivateIPv4(ip) {
  return ip.startsWith('192.168.') ||
    ip.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

function listLanAdapters() {
  const nets = os.networkInterfaces();
  const raw = [];
  for (const name of Object.keys(nets)) {
    for (const item of nets[name] || []) {
      if (item.family === 'IPv4' && !item.internal) {
        const isLinkLocal = item.address.startsWith('169.254.');
        const isVirtual = VIRTUAL_ADAPTER_RE.test(name);
        const isPrivate = isPrivateIPv4(item.address);
        raw.push({
          name,
          address: item.address,
          isVirtual,
          isPrivate,
          isLinkLocal
        });
      }
    }
  }
  const nonLinkLocal = raw.filter(a => !a.isLinkLocal);
  const pool = nonLinkLocal.length ? nonLinkLocal : raw;
  const rank = (a) => {
    let score = 0;
    if (!a.isVirtual) score += 100;
    if (a.isPrivate) score += 50;
    if (a.address.startsWith('192.168.')) score += 20;
    if (/wi-?fi|wlan|wireless/i.test(a.name)) score += 10;
    else if (/ethernet/i.test(a.name)) score += 5;
    return score;
  };
  return pool
    .sort((a, b) => rank(b) - rank(a))
    .map(({ name, address, isVirtual }) => ({ name, address, isVirtual }));
}

function selectLocalIPv4() {
  const adapters = listLanAdapters();
  const cfg = loadLanConfig();
  if (cfg.selectedIp && adapters.some(a => a.address === cfg.selectedIp)) {
    return cfg.selectedIp;
  }
  return adapters[0] ? adapters[0].address : 'localhost';
}

app.get('/api/local-ip', (req, res) => {
  const adapters = listLanAdapters();
  const cfg = loadLanConfig();
  const ip = selectLocalIPv4();
  res.json({
    ip,
    port: PORT,
    selectedIp: cfg.selectedIp && adapters.some(a => a.address === cfg.selectedIp) ? cfg.selectedIp : null,
    adapters
  });
});

// ── CONFIG API ──────────────────────────────────────────
const CONFIG_FILE = path.join(BASE_DIR, 'config.json');
function loadAppConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}
app.get('/api/config', (req, res) => res.json(loadAppConfig()));

// ── AUDIO DEVICE SETTINGS (loopback-only, machine-local) ──
const AUDIO_SETTINGS_FILE = path.join(BASE_DIR, 'audio_settings.json');
const AUDIO_SETTINGS_DEFAULTS = { inputDeviceId: '', outputDeviceId: '' };

function normalizeAudioDeviceId(val) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 256);
}

function loadAudioSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(AUDIO_SETTINGS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...AUDIO_SETTINGS_DEFAULTS };
    return {
      inputDeviceId: normalizeAudioDeviceId(parsed.inputDeviceId),
      outputDeviceId: normalizeAudioDeviceId(parsed.outputDeviceId),
    };
  } catch {
    return { ...AUDIO_SETTINGS_DEFAULTS };
  }
}

function saveAudioSettings(data) {
  const next = {
    inputDeviceId: normalizeAudioDeviceId(data && data.inputDeviceId),
    outputDeviceId: normalizeAudioDeviceId(data && data.outputDeviceId),
  };
  const json = JSON.stringify(next, null, 2);
  const tmpFile = `${AUDIO_SETTINGS_FILE}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, json);
    try {
      fs.renameSync(tmpFile, AUDIO_SETTINGS_FILE);
    } catch {
      try { fs.unlinkSync(tmpFile); } catch {}
      fs.writeFileSync(AUDIO_SETTINGS_FILE, json);
    }
    return next;
  } catch (e) {
    try { fs.unlinkSync(tmpFile); } catch {}
    console.error('[audio-settings] Failed to save:', e?.code || 'WRITE_ERROR');
    return null;
  }
}

app.get('/api/audio-settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json(loadAudioSettings());
});

app.post('/api/audio-settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ ok: false, error: 'Invalid audio settings payload' });
  const current = loadAudioSettings();
  const merged = {
    inputDeviceId: body.inputDeviceId !== undefined ? body.inputDeviceId : current.inputDeviceId,
    outputDeviceId: body.outputDeviceId !== undefined ? body.outputDeviceId : current.outputDeviceId,
  };
  const saved = saveAudioSettings(merged);
  if (!saved) return res.status(500).json({ ok: false, error: 'Gagal menyimpan pengaturan audio.' });
  io.emit('audio-settings-updated', saved);
  res.json({ ok: true, settings: saved });
});

// ── PERFORMANCE SETTINGS ────────────────────────────────
const PERF_DEFAULTS = {
  tiktok: true,
  overlay: true,
  shortcuts: true,
  thumbs: true,
  obsWebsocket: false,
  youtube: false,
  donations: false,
  avatar: false,
  disableGpu: false,
  unloadWindowOnTray: true,
};

function loadPerfSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PERF_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...PERF_DEFAULTS };
    }
    return {
      ...PERF_DEFAULTS,
      ...parsed,
      obsWebsocket: parsed.obsWebsocket === true,
      youtube: parsed.youtube === true,
      donations: parsed.donations === true,
      avatar: parsed.avatar === true,
      disableGpu: parsed.disableGpu === true,
      unloadWindowOnTray: parsed.unloadWindowOnTray !== false,
    };
  } catch {
    return { ...PERF_DEFAULTS };
  }
}
function savePerfSettingsFile(s) {
  try { fs.writeFileSync(PERF_FILE, JSON.stringify(s, null, 2)); return true; }
  catch { return false; }
}
app.get('/api/perf-settings', (req, res) => res.json(loadPerfSettings()));
app.post('/api/perf-settings', async (req, res) => {
  const prev = loadPerfSettings();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const next = {
    ...prev,
    ...(typeof body.tiktok === 'boolean' ? { tiktok: body.tiktok } : {}),
    ...(typeof body.overlay === 'boolean' ? { overlay: body.overlay } : {}),
    ...(typeof body.shortcuts === 'boolean' ? { shortcuts: body.shortcuts } : {}),
    ...(typeof body.thumbs === 'boolean' ? { thumbs: body.thumbs } : {}),
    ...(typeof body.obsWebsocket === 'boolean' ? { obsWebsocket: body.obsWebsocket } : {}),
    ...(typeof body.youtube === 'boolean' ? { youtube: body.youtube } : {}),
    ...(typeof body.donations === 'boolean' ? { donations: body.donations } : {}),
    ...(typeof body.avatar === 'boolean' ? { avatar: body.avatar } : {}),
    ...(typeof body.disableGpu === 'boolean' ? { disableGpu: body.disableGpu } : {}),
    ...(typeof body.unloadWindowOnTray === 'boolean' ? { unloadWindowOnTray: body.unloadWindowOnTray } : {}),
  };
  savePerfSettingsFile(next);
  io.emit('perf-settings-updated', next);
  if (!next.obsWebsocket && (prev.obsWebsocket || obsClient || obsReconnectTimer)) {
    await teardownObsWs('perf_disabled');
  } else if (next.obsWebsocket && !prev.obsWebsocket) {
    obsStatus = { ...obsStatus, enabled: true, reason: obsStatus.connected ? 'connected' : 'idle' };
    emitObsWsStatus();
    emitObsWsState();
  }
  if (!next.youtube && (prev.youtube || ytClient || ytConnecting)) {
    await teardownYouTube('perf_disabled');
  } else if (next.youtube && !prev.youtube) {
    ytLastReason = ytConnected ? 'connected' : 'idle';
    ytLastError = null;
    emitYouTubeStatus();
  }
  if (!next.donations && prev.donations) {
    teardownDonations('perf_disabled');
  } else if (next.donations && !prev.donations) {
    const donSettings = loadDonationSettings();
    syncDonationsToElectron(true, donSettings);
    emitDonationSettingsUpdated(donSettings);
    emitDonationStatus();
  }
  if (!next.avatar && prev.avatar) {
    await teardownAvatar('perf_disabled');
  } else if (next.avatar && !prev.avatar) {
    await syncObsVoiceSubscription();
    emitAvatarState('perf_enabled');
  }
  res.json({ ok: true, settings: next });
});

// ── OBS WEBSOCKET (v5) INTEGRATION ──────────────────────
__startupMarks.obsWebsocketMs = 0;

const OBS_PW_MASK = '********';
const OBS_WS_DEFAULTS = {
  enabled: false,
  host: '127.0.0.1',
  port: 4455,
  password: '',
  autoConnect: false,
};
const OBS_HOSTNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

let ObsWebSocketCtor = null;
let _obsWsLoaderPromise = null;
let obsClient = null;
let obsConnectSeq = 0;
let obsReconnectTimer = null;
let obsInputRefreshTimer = null;
let obsReconnectAttempts = 0;
let obsManualDisconnect = false;

let obsStatus = {
  enabled: false,
  connected: false,
  connecting: false,
  reconnecting: false,
  reason: 'disabled',
  error: null,
};

let obsState = {
  currentScene: null,
  scenes: [],
  inputs: [],
  transitions: [],
  updatedAt: null,
};

function validateObsWsHost(raw) {
  if (typeof raw !== 'string') return null;
  const host = raw.trim();
  if (!host || host.length > 253) return null;
  if (/[\s/:\\?#@]/.test(host)) return null;
  if (host.toLowerCase() === 'localhost' || net.isIPv4(host) || OBS_HOSTNAME_RE.test(host)) {
    return host;
  }
  return null;
}

function validateObsWsPort(raw) {
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

function loadObsWsSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(OBS_WS_SETTINGS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...OBS_WS_DEFAULTS };
    }
    const host = validateObsWsHost(parsed.host) || OBS_WS_DEFAULTS.host;
    const port = validateObsWsPort(parsed.port) || OBS_WS_DEFAULTS.port;
    const password = typeof parsed.password === 'string' ? parsed.password.slice(0, 256) : '';
    return {
      enabled: parsed.enabled === true,
      host,
      port,
      password,
      autoConnect: parsed.autoConnect === true,
    };
  } catch {
    return { ...OBS_WS_DEFAULTS };
  }
}

function saveObsWsSettings(data) {
  const next = {
    enabled: data.enabled === true,
    host: validateObsWsHost(data.host) || OBS_WS_DEFAULTS.host,
    port: validateObsWsPort(data.port) || OBS_WS_DEFAULTS.port,
    password: typeof data.password === 'string' ? data.password.slice(0, 256) : '',
    autoConnect: data.autoConnect === true,
  };
  try {
    fs.writeFileSync(OBS_WS_SETTINGS_FILE, JSON.stringify(next, null, 2));
    return next;
  } catch (e) {
    console.error('[obs-ws] Failed to save settings:', e?.code || 'WRITE_ERROR');
    return null;
  }
}

function maskObsWsSettings(s) {
  const src = s || loadObsWsSettings();
  return {
    enabled: src.enabled === true,
    host: src.host,
    port: src.port,
    password: src.password ? OBS_PW_MASK : '',
    hasPassword: Boolean(src.password),
    autoConnect: src.autoConnect === true,
    perfEnabled: loadPerfSettings().obsWebsocket === true,
  };
}

// Single scene normalizer shared by GetSceneList and SceneListChanged (reversed to match OBS UI order).
function normalizeObsScenes(rawScenes) {
  if (!Array.isArray(rawScenes)) return [];
  const mapped = [];
  for (let i = 0; i < rawScenes.length; i++) {
    const item = rawScenes[i];
    if (!item || typeof item.sceneName !== 'string' || !item.sceneName) continue;
    const idx = Number.isFinite(Number(item.sceneIndex)) ? Number(item.sceneIndex) : i;
    mapped.push({ name: String(item.sceneName), index: idx });
  }
  mapped.reverse();
  return mapped;
}

function loadObsWsClass(loader = () => import('obs-websocket-js')) {
  if (ObsWebSocketCtor) return Promise.resolve(ObsWebSocketCtor);
  if (_obsWsLoaderPromise) return _obsWsLoaderPromise;
  const p = Promise.resolve()
    .then(() => loader())
    .then(mod => {
      const Ctor = mod && (mod.OBSWebSocket || mod.default?.OBSWebSocket || mod.default);
      if (typeof Ctor !== 'function') {
        throw new Error('Modul obs-websocket-js tidak valid.');
      }
      ObsWebSocketCtor = Ctor;
      return Ctor;
    })
    .catch(err => {
      if (_obsWsLoaderPromise === p) _obsWsLoaderPromise = null;
      const msg = err && err.message ? err.message : String(err);
      throw new Error(`Gagal memuat modul OBS WebSocket (obs-websocket-js): ${msg}.`);
    });
  _obsWsLoaderPromise = p;
  return p;
}

function getObsWsStatusPayload() {
  const perfEnabled = loadPerfSettings().obsWebsocket === true;
  return {
    ...obsStatus,
    enabled: perfEnabled,
  };
}

function getObsWsPublicState() {
  const perfEnabled = loadPerfSettings().obsWebsocket === true;
  if (!perfEnabled) {
    return {
      enabled: false,
      connected: false,
      connecting: false,
      currentScene: null,
      scenes: [],
      inputs: [],
      transitions: [],
      updatedAt: obsState.updatedAt,
    };
  }
  return {
    enabled: true,
    connected: obsStatus.connected === true,
    connecting: obsStatus.connecting === true,
    currentScene: obsState.currentScene,
    scenes: obsState.scenes,
    inputs: obsState.inputs,
    transitions: obsState.transitions,
    updatedAt: obsState.updatedAt,
  };
}

function emitObsWsStatus() {
  io.emit('obs-ws-status', getObsWsStatusPayload());
}

function emitObsWsState() {
  io.emit('obs-ws-state', getObsWsPublicState());
}

function formatObsConnectError(err) {
  const code = err && (err.code || err.status?.code);
  const msg = String(err && err.message ? err.message : err || '');
  if (code === 4009 || /auth/i.test(msg)) {
    return 'Autentikasi OBS gagal. Periksa password WebSocket Server di OBS.';
  }
  if (code === 'ECONNREFUSED' || /ECONNREFUSED/i.test(msg)) {
    return 'Koneksi ditolak. Pastikan OBS Studio terbuka dan WebSocket Server aktif.';
  }
  return msg || 'Gagal terhubung ke OBS WebSocket.';
}

async function refreshObsInputs(client) {
  const res = await client.call('GetInputList');
  const rawInputs = Array.isArray(res?.inputs) ? res.inputs : [];
  const validInputs = rawInputs.filter(inp => inp && typeof inp.inputName === 'string' && inp.inputName);
  if (!validInputs.length) return [];

  const batchReqs = validInputs.map(inp => ({
    requestType: 'GetInputMute',
    requestData: { inputName: inp.inputName },
  }));
  // haltOnFailure: false because non-audio inputs in GetInputList return errors for GetInputMute.
  const batchRes = await client.callBatch(batchReqs, { haltOnFailure: false });
  const inputs = [];
  for (let i = 0; i < validInputs.length; i++) {
    const r = Array.isArray(batchRes) ? batchRes[i] : null;
    if (r && r.requestStatus && r.requestStatus.result === true) {
      inputs.push({
        name: String(validInputs[i].inputName),
        kind: String(validInputs[i].inputKind || ''),
        muted: Boolean(r.responseData && r.responseData.inputMuted),
      });
    }
  }
  return inputs;
}

function scheduleObsInputRefresh(client) {
  if (obsInputRefreshTimer) clearTimeout(obsInputRefreshTimer);
  obsInputRefreshTimer = setTimeout(async () => {
    obsInputRefreshTimer = null;
    if (obsClient !== client || loadPerfSettings().obsWebsocket !== true) return;
    try {
      const inputs = await refreshObsInputs(client);
      if (obsClient !== client) return;
      obsState.inputs = inputs;
      obsState.updatedAt = new Date().toISOString();
      emitObsWsState();
    } catch {}
  }, 250);
  if (obsInputRefreshTimer && typeof obsInputRefreshTimer.unref === 'function') {
    obsInputRefreshTimer.unref();
  }
}

function clearObsTimers() {
  if (obsReconnectTimer) {
    clearTimeout(obsReconnectTimer);
    obsReconnectTimer = null;
  }
  if (obsInputRefreshTimer) {
    clearTimeout(obsInputRefreshTimer);
    obsInputRefreshTimer = null;
  }
}

function scheduleObsReconnect(seq) {
  if (obsReconnectTimer) {
    clearTimeout(obsReconnectTimer);
    obsReconnectTimer = null;
  }
  if (obsManualDisconnect) return;
  if (loadPerfSettings().obsWebsocket !== true) return;
  const cfg = loadObsWsSettings();
  if (!cfg.autoConnect) return;

  const delayMs = Math.min(30000, 2000 * (2 ** Math.min(obsReconnectAttempts, 4)));
  obsReconnectAttempts++;
  obsStatus = {
    ...obsStatus,
    enabled: true,
    connected: false,
    connecting: false,
    reconnecting: true,
    reason: 'reconnecting',
  };
  emitObsWsStatus();

  obsReconnectTimer = setTimeout(() => {
    obsReconnectTimer = null;
    if (seq !== obsConnectSeq || obsManualDisconnect) return;
    if (loadPerfSettings().obsWebsocket !== true) return;
    connectObsWs().catch(() => {});
  }, delayMs);
  if (obsReconnectTimer && typeof obsReconnectTimer.unref === 'function') {
    obsReconnectTimer.unref();
  }
}

async function teardownObsWs(reason = 'manual') {
  obsConnectSeq++;
  obsManualDisconnect = true;
  clearObsTimers();
  obsReconnectAttempts = 0;

  const client = obsClient;
  obsClient = null;
  if (client) {
    try {
      if (typeof client.removeAllListeners === 'function') client.removeAllListeners();
    } catch {}
    try {
      await client.disconnect();
    } catch {}
  }

  const perfEnabled = loadPerfSettings().obsWebsocket === true;
  obsStatus = {
    enabled: perfEnabled,
    connected: false,
    connecting: false,
    reconnecting: false,
    reason,
    error: null,
  };
  obsState = {
    currentScene: null,
    scenes: [],
    inputs: [],
    transitions: [],
    updatedAt: new Date().toISOString(),
  };
  emitObsWsStatus();
  emitObsWsState();
}

function attachObsClientListeners(client, mySeq) {
  client.on('CurrentProgramSceneChanged', (data) => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    if (data && typeof data.sceneName === 'string') {
      obsState.currentScene = data.sceneName;
      obsState.updatedAt = new Date().toISOString();
      emitObsWsState();
    }
  });

  client.on('SceneListChanged', (data) => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    obsState.scenes = normalizeObsScenes(data && data.scenes);
    if (obsState.currentScene && !obsState.scenes.some(s => s.name === obsState.currentScene)) {
      obsState.currentScene = obsState.scenes[0] ? obsState.scenes[0].name : null;
    }
    obsState.updatedAt = new Date().toISOString();
    emitObsWsState();
  });

  client.on('InputMuteStateChanged', (data) => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    if (!data || typeof data.inputName !== 'string') return;
    const target = obsState.inputs.find(inp => inp.name === data.inputName);
    if (target) {
      target.muted = Boolean(data.inputMuted);
      obsState.updatedAt = new Date().toISOString();
      emitObsWsState();
    } else {
      scheduleObsInputRefresh(client);
    }
  });

  client.on('InputCreated', () => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    scheduleObsInputRefresh(client);
  });
  client.on('InputRemoved', () => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    scheduleObsInputRefresh(client);
  });
  client.on('InputNameChanged', () => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    scheduleObsInputRefresh(client);
  });

  client.on('InputVolumeMeters', (data) => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    if (typeof handleObsVolumeMeters === 'function') {
      handleObsVolumeMeters(data);
    }
  });

  client.on('ConnectionClosed', () => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    obsClient = null;
    try {
      if (typeof client.removeAllListeners === 'function') client.removeAllListeners();
    } catch {}
    obsStatus = {
      enabled: loadPerfSettings().obsWebsocket === true,
      connected: false,
      connecting: false,
      reconnecting: false,
      reason: obsManualDisconnect ? 'manual' : 'closed',
      error: obsStatus.error,
    };
    obsState = {
      currentScene: null,
      scenes: [],
      inputs: [],
      transitions: [],
      updatedAt: new Date().toISOString(),
    };
    emitObsWsStatus();
    emitObsWsState();
    if (!obsManualDisconnect && loadPerfSettings().obsWebsocket === true && loadObsWsSettings().autoConnect) {
      scheduleObsReconnect(mySeq);
    }
  });

  client.on('ConnectionError', (err) => {
    if (obsClient !== client || mySeq !== obsConnectSeq) return;
    const msg = formatObsConnectError(err);
    console.error('[obs-ws] Connection error:', err?.code || 'ERROR');
    obsStatus = { ...obsStatus, error: msg };
    emitObsWsStatus();
  });
}

async function fetchInitialObsState(client) {
  const [sceneRes, transRes, inputs] = await Promise.all([
    client.call('GetSceneList'),
    client.call('GetSceneTransitionList').catch(() => ({ transitions: [] })),
    refreshObsInputs(client).catch(() => []),
  ]);
  const transitions = Array.isArray(transRes?.transitions)
    ? transRes.transitions.map(t => t && t.transitionName).filter(n => typeof n === 'string' && n)
    : [];
  return {
    currentScene: typeof sceneRes?.currentProgramSceneName === 'string' ? sceneRes.currentProgramSceneName : null,
    scenes: normalizeObsScenes(sceneRes?.scenes),
    inputs,
    transitions,
    updatedAt: new Date().toISOString(),
  };
}

async function connectObsWs(loader) {
  if (loadPerfSettings().obsWebsocket !== true) {
    const err = new Error('OBS WebSocket dimatikan di Performance Mode.');
    err.status = 503;
    err.code = 'OBS_WS_DISABLED';
    throw err;
  }

  const cfg = loadObsWsSettings();
  const host = validateObsWsHost(cfg.host);
  const port = validateObsWsPort(cfg.port);
  if (!host || !port) {
    const err = new Error('Host atau port OBS WebSocket tidak valid.');
    err.status = 400;
    throw err;
  }

  const mySeq = ++obsConnectSeq;
  obsManualDisconnect = false;
  clearObsTimers();

  const prevClient = obsClient;
  obsClient = null;
  if (prevClient) {
    try { if (typeof prevClient.removeAllListeners === 'function') prevClient.removeAllListeners(); } catch {}
    try { await prevClient.disconnect(); } catch {}
  }

  obsStatus = {
    enabled: true,
    connected: false,
    connecting: true,
    reconnecting: false,
    reason: 'connecting',
    error: null,
  };
  emitObsWsStatus();

  let client = null;
  try {
    const ObsCtor = await loadObsWsClass(loader);
    if (mySeq !== obsConnectSeq || loadPerfSettings().obsWebsocket !== true) {
      throw new Error('Permintaan koneksi OBS dibatalkan.');
    }

    client = new ObsCtor();
    const _obsEventSubs = (typeof getDesiredObsEventSubscriptions === 'function')
      ? getDesiredObsEventSubscriptions()
      : 2047;
    await client.connect(`ws://${host}:${port}`, cfg.password || undefined, {
      rpcVersion: 1,
      eventSubscriptions: _obsEventSubs,
    });

    if (mySeq !== obsConnectSeq || loadPerfSettings().obsWebsocket !== true) {
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { await client.disconnect(); } catch {}
      throw new Error('Permintaan koneksi OBS dibatalkan.');
    }

    obsClient = client;
    attachObsClientListeners(client, mySeq);

    const initialState = await fetchInitialObsState(client);
    if (mySeq !== obsConnectSeq || obsClient !== client || loadPerfSettings().obsWebsocket !== true) {
      throw new Error('Permintaan koneksi OBS dibatalkan.');
    }

    obsReconnectAttempts = 0;
    obsState = initialState;
    obsStatus = {
      enabled: true,
      connected: true,
      connecting: false,
      reconnecting: false,
      reason: 'connected',
      error: null,
    };
    emitObsWsStatus();
    emitObsWsState();
    console.log(`[obs-ws] Connected to ws://${host}:${port}`);
    return { status: getObsWsStatusPayload(), state: getObsWsPublicState() };
  } catch (err) {
    if (client && obsClient === client) {
      obsClient = null;
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { await client.disconnect(); } catch {}
    } else if (client) {
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { await client.disconnect(); } catch {}
    }
    if (mySeq === obsConnectSeq) {
      const msg = formatObsConnectError(err);
      obsStatus = {
        enabled: loadPerfSettings().obsWebsocket === true,
        connected: false,
        connecting: false,
        reconnecting: false,
        reason: 'error',
        error: msg,
      };
      emitObsWsStatus();
      emitObsWsState();
      if (!obsManualDisconnect && loadPerfSettings().obsWebsocket === true && loadObsWsSettings().autoConnect) {
        scheduleObsReconnect(mySeq);
      }
      const wrapped = new Error(msg);
      wrapped.code = err?.code || 'OBS_CONNECT_FAILED';
      throw wrapped;
    }
    throw err;
  }
}

function maybeAutoConnectObsWs() {
  if (loadPerfSettings().obsWebsocket !== true) return;
  const cfg = loadObsWsSettings();
  if (!cfg.enabled || !cfg.autoConnect) return;
  connectObsWs().catch(err => {
    console.error('[obs-ws] Auto-connect failed:', err?.message || 'ERROR');
  });
}

function requireObsWsEnabled(req, res, next) {
  if (loadPerfSettings().obsWebsocket !== true) {
    return res.status(503).json({
      ok: false,
      code: 'OBS_WS_DISABLED',
      error: 'OBS WebSocket dimatikan di Performance Mode.',
    });
  }
  next();
}

app.get('/api/obs-ws/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json({ ok: true, ...maskObsWsSettings(loadObsWsSettings()) });
});

app.post('/api/obs-ws/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const current = loadObsWsSettings();

  const host = body.host !== undefined ? validateObsWsHost(body.host) : current.host;
  if (!host) return res.status(400).json({ ok: false, error: 'Host tidak valid.' });

  const port = body.port !== undefined ? validateObsWsPort(body.port) : current.port;
  if (!port) return res.status(400).json({ ok: false, error: 'Port harus antara 1 dan 65535.' });

  let password = current.password;
  if (body.clearPassword === true) {
    password = '';
  } else if (typeof body.password === 'string') {
    if (body.password === '') password = '';
    else if (body.password !== OBS_PW_MASK) password = body.password.slice(0, 256);
  }

  const next = saveObsWsSettings({
    enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
    host,
    port,
    password,
    autoConnect: typeof body.autoConnect === 'boolean' ? body.autoConnect : current.autoConnect,
  });
  if (!next) return res.status(500).json({ ok: false, error: 'Gagal menyimpan pengaturan OBS WebSocket.' });
  res.json({ ok: true, ...maskObsWsSettings(next) });
});

app.post('/api/obs-ws/connect', requireObsWsEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  try {
    const result = await connectObsWs();
    res.json({ ok: true, ...result });
  } catch (err) {
    const status = err && err.status ? err.status : 502;
    res.status(status).json({
      ok: false,
      code: err?.code || 'OBS_CONNECT_FAILED',
      error: err?.message || 'Gagal terhubung ke OBS WebSocket.',
    });
  }
});

app.post('/api/obs-ws/disconnect', requireObsWsEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  await teardownObsWs('manual');
  res.json({ ok: true, status: getObsWsStatusPayload() });
});

app.get('/api/obs-ws/scene-items', requireObsWsEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const sceneName = typeof req.query.sceneName === 'string' ? req.query.sceneName.trim() : '';
  if (!sceneName || sceneName.length > 200) {
    return res.status(400).json({ ok: false, error: 'sceneName wajib diisi.' });
  }
  if (!obsClient || !obsStatus.connected) {
    return res.status(409).json({ ok: false, code: 'OBS_NOT_CONNECTED', error: 'OBS belum tersambung.' });
  }
  try {
    const r = await obsClient.call('GetSceneItemList', { sceneName });
    const items = Array.isArray(r?.sceneItems)
      ? r.sceneItems.map(it => ({
          sceneItemId: Number(it.sceneItemId),
          sourceName: String(it.sourceName || ''),
          enabled: Boolean(it.sceneItemEnabled),
        }))
      : [];
    res.json({ ok: true, sceneName, items });
  } catch (err) {
    res.status(502).json({
      ok: false,
      code: 'OBS_RPC_ERROR',
      error: err?.message || 'Gagal mengambil daftar source scene.',
    });
  }
});

app.get('/api/obs-ws/state', (req, res) => {
  res.json(getObsWsPublicState());
});

app.post('/api/obs-ws/action', requireObsWsEnabled, async (req, res) => {
  if (!obsClient || !obsStatus.connected) {
    return res.status(409).json({ ok: false, code: 'OBS_NOT_CONNECTED', error: 'OBS belum tersambung.' });
  }
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const type = body.type;

  try {
    if (type === 'switch-scene') {
      const sceneName = typeof body.sceneName === 'string' ? body.sceneName.trim() : '';
      if (!sceneName || sceneName.length > 200) {
        return res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'sceneName wajib diisi.' });
      }
      if (body.transitionName !== undefined && body.transitionName !== null && body.transitionName !== '') {
        if (typeof body.transitionName !== 'string' || body.transitionName.trim().length > 120) {
          return res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'transitionName tidak valid.' });
        }
        await obsClient.call('SetCurrentSceneTransition', { transitionName: body.transitionName.trim() });
      }
      if (body.transitionDuration !== undefined && body.transitionDuration !== null && body.transitionDuration !== '') {
        const dur = Number(body.transitionDuration);
        if (!Number.isInteger(dur) || dur < 50 || dur > 20000) {
          return res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'transitionDuration harus 50–20000 ms.' });
        }
        await obsClient.call('SetCurrentSceneTransitionDuration', { transitionDuration: dur });
      }
      await obsClient.call('SetCurrentProgramScene', { sceneName });
      obsState.currentScene = sceneName;
      obsState.updatedAt = new Date().toISOString();
      emitObsWsState();
      return res.json({ ok: true, type: 'switch-scene', currentScene: sceneName });
    }

    if (type === 'toggle-mute') {
      const inputName = typeof body.inputName === 'string' ? body.inputName.trim() : '';
      if (!inputName || inputName.length > 200) {
        return res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'inputName wajib diisi.' });
      }
      const r = await obsClient.call('ToggleInputMute', { inputName });
      const inputMuted = Boolean(r?.inputMuted);
      const target = obsState.inputs.find(inp => inp.name === inputName);
      if (target) {
        target.muted = inputMuted;
        obsState.updatedAt = new Date().toISOString();
        emitObsWsState();
      }
      return res.json({ ok: true, type: 'toggle-mute', inputName, inputMuted });
    }

    if (type === 'toggle-source') {
      const sceneName = typeof body.sceneName === 'string' ? body.sceneName.trim() : '';
      const sceneItemId = Number(body.sceneItemId);
      if (!sceneName || sceneName.length > 200 || !Number.isInteger(sceneItemId) || sceneItemId < 0 || typeof body.enabled !== 'boolean') {
        return res.status(400).json({
          ok: false,
          code: 'INVALID_ACTION',
          error: 'sceneName, sceneItemId (integer >= 0), dan enabled (boolean) wajib diisi.',
        });
      }
      await obsClient.call('SetSceneItemEnabled', {
        sceneName,
        sceneItemId,
        sceneItemEnabled: body.enabled,
      });
      return res.json({ ok: true, type: 'toggle-source', sceneName, sceneItemId, enabled: body.enabled });
    }

    if (type === 'save-replay') {
      await obsClient.call('SaveReplayBuffer');
      return res.json({ ok: true, type: 'save-replay' });
    }

    return res.status(400).json({ ok: false, code: 'INVALID_ACTION', error: 'Tipe aksi OBS tidak dikenal.' });
  } catch (err) {
    const code = err && (err.code || err.status?.code);
    const msg = type === 'save-replay' && code === 501
      ? 'Replay Buffer belum aktif di OBS.'
      : (err?.message || 'OBS menolak perintah tersebut.');
    return res.status(502).json({ ok: false, code: 'OBS_RPC_ERROR', error: msg });
  }
});

// ── YOUTUBE LIVE & UNIFIED MULTISTREAM ───────────────────
__startupMarks.youtubeMs = 0;

const YT_MODES = new Set(['tiktok', 'youtube', 'double']);
const YT_ALERT_ANIMS = new Set(['pop', 'slide', 'bounce']);
const YT_SETTINGS_DEFAULTS = {
  mode: 'tiktok',
  target: '',
  autoConnect: false,
  showPlatformBadge: false,
  showAvatar: false,
  superChatAlert: {
    enabled: true,
    sound: '',
    volume: 80,
    animation: 'pop',
    message: 'Super Chat {amount} dari {user}!',
  },
  membershipAlert: {
    enabled: true,
    sound: '',
    volume: 80,
    animation: 'pop',
    message: 'Selamat bergabung jadi member, {user}!',
  },
};

let YouTubeLiveClientCtor = null;
let _youtubeLoaderPromise = null;
let ytClient = null;
let ytConnectSeq = 0;
let ytConnected = false;
let ytConnecting = false;
let ytTarget = '';
let ytVideoId = null;
let ytChannelTitle = '';
let ytViewers = 0;
let ytLastReason = 'disabled';
let ytLastError = null;

function normalizeAlertConfig(raw, defaults) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const anim = typeof src.animation === 'string' && YT_ALERT_ANIMS.has(src.animation)
    ? src.animation
    : defaults.animation;
  const message = typeof src.message === 'string'
    ? src.message.slice(0, 200)
    : defaults.message;
  const sound = typeof src.sound === 'string' ? src.sound.trim().slice(0, 255) : defaults.sound;
  const volRaw = Number(src.volume);
  const fbVol = Number(defaults.volume);
  const volume = Number.isFinite(volRaw)
    ? Math.max(0, Math.min(100, Math.round(volRaw)))
    : (Number.isFinite(fbVol) ? Math.max(0, Math.min(100, Math.round(fbVol))) : 80);
  return {
    enabled: src.enabled !== undefined ? src.enabled === true : defaults.enabled,
    sound,
    volume,
    animation: anim,
    message,
  };
}

function normalizeYouTubeSettings(raw, fallback = YT_SETTINGS_DEFAULTS) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const mode = typeof src.mode === 'string' && YT_MODES.has(src.mode)
    ? src.mode
    : (YT_MODES.has(fallback.mode) ? fallback.mode : 'tiktok');
  const target = typeof src.target === 'string'
    ? src.target.trim().slice(0, 300)
    : String(fallback.target || '');
  return {
    mode,
    target,
    autoConnect: src.autoConnect !== undefined ? src.autoConnect === true : fallback.autoConnect === true,
    showPlatformBadge: src.showPlatformBadge !== undefined ? src.showPlatformBadge === true : fallback.showPlatformBadge === true,
    showAvatar: src.showAvatar !== undefined ? src.showAvatar === true : fallback.showAvatar === true,
    superChatAlert: normalizeAlertConfig(
      src.superChatAlert !== undefined ? src.superChatAlert : fallback.superChatAlert,
      YT_SETTINGS_DEFAULTS.superChatAlert
    ),
    membershipAlert: normalizeAlertConfig(
      src.membershipAlert !== undefined ? src.membershipAlert : fallback.membershipAlert,
      YT_SETTINGS_DEFAULTS.membershipAlert
    ),
  };
}

function loadYouTubeSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(YT_SETTINGS_FILE, 'utf8'));
    return normalizeYouTubeSettings(parsed, YT_SETTINGS_DEFAULTS);
  } catch {
    return normalizeYouTubeSettings({}, YT_SETTINGS_DEFAULTS);
  }
}

function saveYouTubeSettings(data) {
  const next = normalizeYouTubeSettings(data, YT_SETTINGS_DEFAULTS);
  try {
    fs.writeFileSync(YT_SETTINGS_FILE, JSON.stringify(next, null, 2));
    return next;
  } catch (e) {
    console.error('[youtube] Failed to save settings:', e?.code || 'WRITE_ERROR');
    return null;
  }
}

function getLiveOverlayConfig() {
  const s = loadYouTubeSettings();
  const bothConnected = Boolean(ttConnected && ytConnected);
  return {
    mode: s.mode,
    bothConnected,
    showPlatformBadge: bothConnected ? true : s.showPlatformBadge === true,
    youtubeShowAvatar: s.showAvatar === true,
    superChatAlertEnabled: s.superChatAlert.enabled === true,
    membershipAlertEnabled: s.membershipAlert.enabled === true,
    donationInChatOverlay: isDonationInChatOverlayEnabled(),
  };
}

function buildLiveChatPayload({
  id,
  platform,
  user,
  userId,
  comment,
  messageParts,
  avatarUrl,
  badges,
  isSuperChat,
  amount,
  isMembership,
  test,
}) {
  const safeAvatar = chatAvatar.isAllowedAvatarUrl(String(avatarUrl || ''), { allowTestLocal: !!test });
  const safeParts = chatAvatar.sanitizeMessageParts(messageParts);
  return {
    id: id || `${platform}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    platform: platform === 'youtube' ? 'youtube' : 'tiktok',
    user: String(user || 'Anonymous'),
    userId: String(userId || ''),
    comment: String(comment || ''),
    ...(safeParts ? { messageParts: safeParts } : {}),
    avatarUrl: safeAvatar,
    badges: Array.isArray(badges) ? badges.slice(0, 6).map(String) : [],
    isSuperChat: isSuperChat === true,
    amount: isSuperChat === true && amount ? String(amount) : null,
    isMembership: isMembership === true,
    test: test === true,
  };
}

function getLiveViewersPayload() {
  const tt = ttConnected ? Math.max(0, Number(ttViewers) || 0) : 0;
  const yt = ytConnected ? Math.max(0, Number(ytViewers) || 0) : 0;
  return { total: tt + yt, tiktok: tt, youtube: yt };
}

function emitLiveViewers() {
  io.emit('live-viewers', getLiveViewersPayload());
}

function getYouTubeStatusPayload(extra = {}) {
  const perfEnabled = loadPerfSettings().youtube === true;
  return {
    enabled: perfEnabled,
    connected: perfEnabled && ytConnected === true,
    connecting: perfEnabled && ytConnecting === true,
    target: ytTarget || loadYouTubeSettings().target,
    videoId: perfEnabled && ytConnected ? ytVideoId : null,
    channelTitle: perfEnabled && ytConnected ? ytChannelTitle : '',
    viewers: perfEnabled && ytConnected ? Math.max(0, Number(ytViewers) || 0) : 0,
    reason: perfEnabled ? ytLastReason : 'disabled',
    error: perfEnabled ? ytLastError : null,
    ...extra,
  };
}

function emitYouTubeStatus(extra = {}) {
  io.emit('youtube-status', getYouTubeStatusPayload(extra));
}

function clearYouTubeSpamEntries() {
  for (const key of Array.from(ttSpamMap.keys())) {
    if (key.startsWith('youtube:')) ttSpamMap.delete(key);
  }
}

// Lazy CJS loader so resources/app.asar resolves cleanly in Electron 28 with 0ms startup cost.
function loadYouTubeConnector(loader = () => require(path.join(APP_PATH, 'lib', 'youtube-live.js'))) {
  if (YouTubeLiveClientCtor) return Promise.resolve(YouTubeLiveClientCtor);
  if (_youtubeLoaderPromise) return _youtubeLoaderPromise;
  const p = Promise.resolve()
    .then(() => loader())
    .then(mod => {
      const Ctor = mod && (mod.YouTubeLiveClient || mod.default?.YouTubeLiveClient);
      if (typeof Ctor !== 'function') {
        throw new Error('Modul youtube-live tidak valid.');
      }
      YouTubeLiveClientCtor = Ctor;
      return Ctor;
    })
    .catch(err => {
      if (_youtubeLoaderPromise === p) _youtubeLoaderPromise = null;
      const msg = err && err.message ? err.message : String(err);
      throw new Error(`Gagal memuat modul YouTube Live: ${msg}`);
    });
  _youtubeLoaderPromise = p;
  return p;
}

async function teardownYouTube(reason = 'manual') {
  ytConnectSeq++;
  const client = ytClient;
  ytClient = null;
  if (client) {
    try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
    try { await client.disconnect(); } catch {}
  }
  ytConnected = false;
  ytConnecting = false;
  ytViewers = 0;
  ytVideoId = null;
  ytChannelTitle = '';
  ytLastReason = reason;
  ytLastError = null;
  clearYouTubeSpamEntries();
  emitYouTubeStatus({ reason });
  emitLiveViewers();
}

function playYouTubeAlertSound(soundFile, alertVolume = 80) {
  emitAlertSound(soundFile, alertVolume);
}

async function connectYouTube(rawTarget, loader) {
  if (loadPerfSettings().youtube !== true) {
    const err = new Error('YouTube Live dimatikan di Performance Mode.');
    err.status = 503;
    err.code = 'YOUTUBE_DISABLED';
    throw err;
  }

  const target = String(rawTarget || loadYouTubeSettings().target || '').trim();
  if (!target) {
    const err = new Error('Masukkan @handle atau URL Live YouTube terlebih dahulu.');
    err.status = 400;
    err.code = 'TARGET_REQUIRED';
    throw err;
  }

  const mySeq = ++ytConnectSeq;
  if (ytClient) {
    const prev = ytClient;
    ytClient = null;
    try { if (typeof prev.removeAllListeners === 'function') prev.removeAllListeners(); } catch {}
    try { prev.disconnect(); } catch {}
  }

  ytConnected = false;
  ytConnecting = true;
  ytViewers = 0;
  ytVideoId = null;
  ytChannelTitle = '';
  ytTarget = target;
  ytLastReason = 'connecting';
  ytLastError = null;
  emitYouTubeStatus();
  emitLiveViewers();

  let client = null;
  try {
    const ClientCtor = await loadYouTubeConnector(loader);
    if (mySeq !== ytConnectSeq || loadPerfSettings().youtube !== true) {
      const err = new Error('Permintaan koneksi YouTube dibatalkan.');
      err.code = 'ABORTED';
      throw err;
    }

    client = new ClientCtor();
    ytClient = client;

    client.on('chat', (item) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      const ttSettings = loadTTSettings();
      io.emit('live-chat', buildLiveChatPayload({
        id: item.id,
        platform: 'youtube',
        user: item.user,
        userId: item.userId,
        comment: item.comment,
        messageParts: item.messageParts,
        avatarUrl: item.avatarUrl,
        badges: item.badges,
        isSuperChat: item.isSuperChat,
        amount: item.amount,
        isMembership: item.isMembership,
        test: false,
      }));
      processLiveCommand({
        platform: 'youtube',
        user: item.user,
        userId: item.userId,
        comment: item.comment,
      }, ttSettings);
    });

    client.on('superchat', (item) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      const ytCfg = loadYouTubeSettings();
      if (!ytCfg.superChatAlert.enabled) return;
      playYouTubeAlertSound(ytCfg.superChatAlert.sound, ytCfg.superChatAlert.volume);
      const message = (ytCfg.superChatAlert.message || 'Super Chat {amount} dari {user}!')
        .replace('{user}', item.user || 'Anonymous')
        .replace('{amount}', item.amount || '');
      io.emit('live-alert', {
        id: `yt-sc-${item.id || Date.now()}`,
        platform: 'youtube',
        type: 'superchat',
        user: item.user || 'Anonymous',
        message,
        amount: item.amount || '',
        animation: ytCfg.superChatAlert.animation || 'pop',
        test: false,
      });
      dispatchAvatarReactionEvent('youtube-superchat', item.amount || 1);
    });

    client.on('membership', (item) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      const ytCfg = loadYouTubeSettings();
      if (!ytCfg.membershipAlert.enabled) return;
      playYouTubeAlertSound(ytCfg.membershipAlert.sound, ytCfg.membershipAlert.volume);
      const message = (ytCfg.membershipAlert.message || 'Selamat bergabung jadi member, {user}!')
        .replace('{user}', item.user || 'Anonymous');
      io.emit('live-alert', {
        id: `yt-mem-${item.id || Date.now()}`,
        platform: 'youtube',
        type: 'membership',
        user: item.user || 'Anonymous',
        message,
        animation: ytCfg.membershipAlert.animation || 'pop',
        test: false,
      });
      dispatchAvatarReactionEvent('youtube-membership', 1);
    });

    client.on('viewers', (data) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      const count = Number(data && data.viewers);
      if (Number.isFinite(count) && count >= 0) {
        ytViewers = Math.floor(count);
        emitYouTubeStatus();
        emitLiveViewers();
      }
    });

    client.on('streamEnd', () => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      ytClient = null;
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      ytConnected = false;
      ytConnecting = false;
      ytViewers = 0;
      ytVideoId = null;
      ytChannelTitle = '';
      ytLastReason = 'stream_ended';
      emitYouTubeStatus({ reason: 'stream_ended' });
      emitLiveViewers();
    });

    client.on('disconnected', (info) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      ytClient = null;
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      ytConnected = false;
      ytConnecting = false;
      ytViewers = 0;
      ytVideoId = null;
      ytChannelTitle = '';
      ytLastReason = info?.reason || 'disconnected';
      ytLastError = info?.error || null;
      emitYouTubeStatus();
      emitLiveViewers();
    });

    client.on('error', (info) => {
      if (ytClient !== client || mySeq !== ytConnectSeq) return;
      ytLastError = info?.message || 'Error polling YouTube Live.';
      console.error('[youtube] Poll error:', ytLastError);
      emitYouTubeStatus();
    });

    const state = await client.connect(target);
    if (mySeq !== ytConnectSeq || ytClient !== client || loadPerfSettings().youtube !== true) {
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { client.disconnect(); } catch {}
      const err = new Error('Permintaan koneksi YouTube dibatalkan.');
      err.code = 'ABORTED';
      throw err;
    }

    ytConnected = true;
    ytConnecting = false;
    ytVideoId = state.videoId || null;
    ytChannelTitle = state.channelTitle || '';
    ytViewers = Math.max(0, Number(state.viewers) || 0);
    ytTarget = state.target || target;
    ytLastReason = 'connected';
    ytLastError = null;
    emitYouTubeStatus();
    emitLiveViewers();
    console.log(`[youtube] Connected to ${ytTarget} (video ${ytVideoId || 'unknown'})`);
    return getYouTubeStatusPayload();
  } catch (err) {
    if (client && ytClient === client) {
      ytClient = null;
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { client.disconnect(); } catch {}
    } else if (client) {
      try { if (typeof client.removeAllListeners === 'function') client.removeAllListeners(); } catch {}
      try { client.disconnect(); } catch {}
    }
    if (mySeq === ytConnectSeq) {
      ytConnected = false;
      ytConnecting = false;
      ytViewers = 0;
      ytVideoId = null;
      ytChannelTitle = '';
      ytLastReason = err?.code || 'error';
      ytLastError = err?.message || 'Gagal terhubung ke YouTube Live.';
      emitYouTubeStatus();
      emitLiveViewers();
    }
    throw err;
  }
}

function maybeAutoConnectYouTube() {
  if (loadPerfSettings().youtube !== true) return;
  const cfg = loadYouTubeSettings();
  if (!cfg.autoConnect || !cfg.target) return;
  connectYouTube(cfg.target).catch(err => {
    console.error('[youtube] Auto-connect failed:', err?.message || 'ERROR');
  });
}

function requireYouTubeEnabled(req, res, next) {
  if (loadPerfSettings().youtube !== true) {
    return res.status(503).json({
      ok: false,
      code: 'YOUTUBE_DISABLED',
      error: 'YouTube Live dimatikan di Performance Mode.',
    });
  }
  next();
}

app.get('/api/live/overlay-config', (req, res) => {
  res.json(getLiveOverlayConfig());
});

app.get('/api/youtube/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json(loadYouTubeSettings());
});

app.post('/api/youtube/settings', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const current = loadYouTubeSettings();
  const mergedRaw = {
    ...current,
    ...body,
    superChatAlert: body.superChatAlert && typeof body.superChatAlert === 'object'
      ? { ...current.superChatAlert, ...body.superChatAlert }
      : current.superChatAlert,
    membershipAlert: body.membershipAlert && typeof body.membershipAlert === 'object'
      ? { ...current.membershipAlert, ...body.membershipAlert }
      : current.membershipAlert,
  };
  const next = saveYouTubeSettings(mergedRaw);
  if (!next) return res.status(500).json({ ok: false, error: 'Gagal menyimpan pengaturan YouTube Live.' });
  if (next.mode === 'tiktok' && (current.mode !== 'tiktok' || ytClient || ytConnected || ytConnecting)) {
    await teardownYouTube('mode_changed');
  }
  io.emit('youtube-settings-updated', next);
  res.json({ ok: true, settings: next });
});

app.get('/api/youtube/status', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json(getYouTubeStatusPayload());
});

app.post('/api/youtube/connect', requireYouTubeEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const rawTarget = typeof req.body?.target === 'string' ? req.body.target.trim() : '';
  if (!rawTarget) return res.status(400).json({ ok: false, code: 'TARGET_REQUIRED', error: 'Target YouTube wajib diisi.' });
  try {
    const status = await connectYouTube(rawTarget);
    const current = loadYouTubeSettings();
    saveYouTubeSettings({ ...current, target: rawTarget });
    res.json({ ok: true, ...status });
  } catch (err) {
    const httpStatus = err && err.status ? err.status : 400;
    res.status(httpStatus).json({
      ok: false,
      code: err?.code || 'YOUTUBE_CONNECT_FAILED',
      error: err?.message || 'Gagal terhubung ke YouTube Live.',
    });
  }
});

app.post('/api/youtube/disconnect', requireYouTubeEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  await teardownYouTube('manual');
  res.json({ ok: true, status: getYouTubeStatusPayload() });
});

app.post('/api/youtube/test-chat', requireYouTubeEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const names = ['BudiYT', 'SariLive', 'RakaPlay', 'NadiaStream'];
  const msgs = ['Halo dari YouTube!', 'Mantap banget streamnya!', 'Gaskeun terus!'];
  const user = names[Math.floor(Math.random() * names.length)];
  const comment = msgs[Math.floor(Math.random() * msgs.length)];
  const payload = buildLiveChatPayload({
    id: `yt-test-chat-${Date.now()}`,
    platform: 'youtube',
    user,
    userId: 'test-youtube-chat',
    comment,
    avatarUrl: chatAvatar.TEST_CHAT_AVATAR_PATH,
    badges: ['member'],
    isSuperChat: false,
    amount: null,
    isMembership: false,
    test: true,
  });
  io.emit('live-chat', payload);
  res.json({ ok: true, payload });
});

app.post('/api/youtube/test-superchat', requireYouTubeEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const ytCfg = loadYouTubeSettings();
  const user = (typeof req.body?.user === 'string' && req.body.user.trim().slice(0, 80)) || 'SultanYT';
  const amount = (typeof req.body?.amount === 'string' && req.body.amount.trim().slice(0, 40)) || 'Rp50.000';
  const comment = (typeof req.body?.comment === 'string' && req.body.comment.trim().slice(0, 200)) || 'Semangat terus live-nya!';
  const chatPayload = buildLiveChatPayload({
    id: `yt-test-sc-${Date.now()}`,
    platform: 'youtube',
    user,
    userId: 'test-youtube-sc',
    comment,
    avatarUrl: chatAvatar.TEST_CHAT_AVATAR_PATH,
    badges: [],
    isSuperChat: true,
    amount,
    isMembership: false,
    test: true,
  });
  const message = (ytCfg.superChatAlert.message || 'Super Chat {amount} dari {user}!')
    .replace('{user}', user)
    .replace('{amount}', amount);
  const alertPayload = {
    id: `yt-test-sc-alert-${Date.now()}`,
    platform: 'youtube',
    type: 'superchat',
    user,
    message,
    amount,
    animation: ytCfg.superChatAlert.animation || 'pop',
    test: true,
  };
  io.emit('live-chat', chatPayload);
  io.emit('live-alert', alertPayload);
  playYouTubeAlertSound(ytCfg.superChatAlert.sound, ytCfg.superChatAlert.volume);
  dispatchAvatarReactionEvent('youtube-superchat', amount || 1);
  res.json({ ok: true, chat: chatPayload, alert: alertPayload });
});

app.post('/api/youtube/test-membership', requireYouTubeEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const ytCfg = loadYouTubeSettings();
  const user = (typeof req.body?.user === 'string' && req.body.user.trim().slice(0, 80)) || 'MemberBaru';
  const comment = 'Baru saja bergabung menjadi member!';
  const chatPayload = buildLiveChatPayload({
    id: `yt-test-mem-${Date.now()}`,
    platform: 'youtube',
    user,
    userId: 'test-youtube-mem',
    comment,
    avatarUrl: chatAvatar.TEST_CHAT_AVATAR_PATH,
    badges: ['member'],
    isSuperChat: false,
    amount: null,
    isMembership: true,
    test: true,
  });
  const message = (ytCfg.membershipAlert.message || 'Selamat bergabung jadi member, {user}!')
    .replace('{user}', user);
  const alertPayload = {
    id: `yt-test-mem-alert-${Date.now()}`,
    platform: 'youtube',
    type: 'membership',
    user,
    message,
    animation: ytCfg.membershipAlert.animation || 'pop',
    test: true,
  };
  io.emit('live-chat', chatPayload);
  io.emit('live-alert', alertPayload);
  playYouTubeAlertSound(ytCfg.membershipAlert.sound, ytCfg.membershipAlert.volume);
  dispatchAvatarReactionEvent('youtube-membership', 1);
  res.json({ ok: true, chat: chatPayload, alert: alertPayload });
});

app.get('/api/live/status', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const ytCfg = loadYouTubeSettings();
  res.json({
    mode: ytCfg.mode,
    tiktok: getTikTokStatusPayload(),
    youtube: getYouTubeStatusPayload(),
    viewers: getLiveViewersPayload(),
  });
});

app.post('/api/live/connect-all', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const ytCfg = loadYouTubeSettings();
  const ttCfg = loadTTSettings();
  const perf = loadPerfSettings();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const ttUserInp = String(body.tiktokUsername ?? ttCfg.username ?? '').trim();
  const ytTargetInp = String(body.youtubeTarget ?? ytCfg.target ?? '').trim();

  if (!ttUserInp && !ytTargetInp) {
    return res.status(400).json({
      ok: false,
      error: 'Isi minimal satu akun TikTok atau YouTube terlebih dahulu.',
    });
  }

  const results = { tiktok: null, youtube: null };
  const tasks = [];

  if (ttUserInp) {
    if (!perf.tiktok) {
      results.tiktok = { ok: false, code: 'TIKTOK_DISABLED', error: 'TikTok Live dimatikan di Performance Settings' };
    } else {
      tasks.push(
        connectTikTok(ttUserInp)
          .then(st => {
            saveTTSettings({ ...loadTTSettings(), username: ttUserInp });
            results.tiktok = { ok: true, roomId: st.roomId, viewers: ttViewers };
          })
          .catch(err => {
            results.tiktok = { ok: false, error: err?.message || 'Gagal terhubung ke TikTok Live.' };
          })
      );
    }
  }

  if (ytTargetInp) {
    if (!perf.youtube) {
      results.youtube = { ok: false, code: 'YOUTUBE_DISABLED', error: 'YouTube Live dimatikan di Performance Mode.' };
    } else {
      tasks.push(
        connectYouTube(ytTargetInp)
          .then(st => {
            saveYouTubeSettings({ ...loadYouTubeSettings(), target: ytTargetInp });
            results.youtube = { ok: true, ...st };
          })
          .catch(err => {
            results.youtube = { ok: false, code: err?.code || 'YOUTUBE_CONNECT_FAILED', error: err?.message || 'Gagal terhubung ke YouTube Live.' };
          })
      );
    }
  }

  await Promise.allSettled(tasks);
  res.json({ ok: true, mode: ytCfg.mode, results, viewers: getLiveViewersPayload() });
});

app.post('/api/live/disconnect-all', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  disconnectTikTok();
  await teardownYouTube('manual');
  res.json({ ok: true, viewers: getLiveViewersPayload() });
});

// ── LOCAL DONATIONS (SAWERIA & SOCIABUZZ) ────────────────
__startupMarks.donationsMs = 0;

let _donationUtils = null;
const _donationRateWindows = new Map();
const _donationDedupKeys = new Map();
const _donationTriggerCooldowns = new Map();
const DONATION_RATE_WINDOW_MS = 5000;
const DONATION_RATE_MAX = 10;
const DONATION_DEDUP_MAX = 500;
const DONATION_DEDUP_TTL_MS = 4000;

let _donationRuntimeStatus = {
  saweria: { state: 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
  sociabuzz: { state: 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
};

// Lazy CJS loader so resources/app.asar resolves cleanly in Electron 28 with 0ms startup cost.
function loadDonationUtils() {
  if (!_donationUtils) {
    _donationUtils = require(path.join(APP_PATH, 'lib', 'donation-utils.js'));
  }
  return _donationUtils;
}

function sendToElectronParent(msg) {
  if (typeof process.send === 'function') {
    try { process.send(msg); } catch {}
  }
}

function readDonationSettingsRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DONATION_SETTINGS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadDonationSettings() {
  const utils = loadDonationUtils();
  const parsed = readDonationSettingsRaw();
  return utils.normalizeDonationSettings(parsed || {}, utils.DONATION_DEFAULTS);
}

function saveDonationSettings(data) {
  const utils = loadDonationUtils();
  const next = utils.normalizeDonationSettings(data, utils.DONATION_DEFAULTS);
  const json = JSON.stringify(next, null, 2);
  const tmpFile = `${DONATION_SETTINGS_FILE}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, json);
    try {
      fs.renameSync(tmpFile, DONATION_SETTINGS_FILE);
    } catch {
      try { fs.unlinkSync(tmpFile); } catch {}
      fs.writeFileSync(DONATION_SETTINGS_FILE, json);
    }
    return next;
  } catch (e) {
    try { fs.unlinkSync(tmpFile); } catch {}
    console.error('[donations] Failed to save settings:', e?.code || 'WRITE_ERROR');
    return null;
  }
}

function isDonationInChatOverlayEnabled() {
  if (loadPerfSettings().donations !== true) return false;
  const raw = readDonationSettingsRaw();
  if (!raw) return false;
  if ((raw.inGameDisplay || 'piggyback_chat') !== 'piggyback_chat') return false;
  return Boolean(
    (raw.saweria && raw.saweria.mode === 'local_bridge') ||
    (raw.sociabuzz && raw.sociabuzz.mode === 'local_bridge')
  );
}

function getDonationStatusPayload() {
  const perfEnabled = loadPerfSettings().donations === true;
  if (!perfEnabled) {
    return {
      enabled: false,
      electronRuntime: IS_ELECTRON && typeof process.send === 'function',
      inGameDisplay: 'piggyback_chat',
      estimatedRamMb: { min: 0, max: 0, display: 0, activeWindows: 0 },
      platforms: {
        saweria: { mode: 'off', effectiveMode: 'off', hasUrl: false, state: 'disabled', health: 'ok', fallbackRecommended: false, fallbackActive: false, errorCode: null },
        sociabuzz: { mode: 'off', effectiveMode: 'off', hasUrl: false, state: 'disabled', health: 'ok', fallbackRecommended: false, fallbackActive: false, errorCode: null },
      },
    };
  }
  const utils = loadDonationUtils();
  const s = loadDonationSettings();
  const est = utils.computeDonationRamEstimate(s, true);
  const buildPlat = (key) => {
    const cfg = s[key];
    const rt = _donationRuntimeStatus[key] || {};
    const hasUrl = Boolean(cfg.overlayUrl);
    const active = cfg.mode !== 'off' && hasUrl;
    return {
      mode: cfg.mode,
      effectiveMode: active ? (rt.effectiveMode && rt.effectiveMode !== 'off' ? rt.effectiveMode : cfg.mode) : 'off',
      hasUrl,
      state: active ? (rt.state || 'idle') : 'idle',
      health: rt.health || 'ok',
      fallbackRecommended: rt.fallbackRecommended === true,
      fallbackActive: rt.fallbackActive === true,
      errorCode: rt.errorCode || null,
    };
  };
  return {
    enabled: true,
    electronRuntime: IS_ELECTRON && typeof process.send === 'function',
    inGameDisplay: s.inGameDisplay,
    estimatedRamMb: est,
    platforms: {
      saweria: buildPlat('saweria'),
      sociabuzz: buildPlat('sociabuzz'),
    },
  };
}

function getMaskedDonationSettingsPayload(settings) {
  const utils = loadDonationUtils();
  const perfEnabled = loadPerfSettings().donations === true;
  const s = settings || loadDonationSettings();
  const estimatedRamMb = utils.computeDonationRamEstimate(s, perfEnabled);
  return {
    ...utils.maskDonationSettings(s, { perfEnabled, estimatedRamMb }),
    donationInChatOverlay: perfEnabled && s.inGameDisplay === 'piggyback_chat' &&
      (s.saweria.mode === 'local_bridge' || s.sociabuzz.mode === 'local_bridge'),
  };
}

function emitDonationStatus() {
  io.emit('donation-status', getDonationStatusPayload());
}

// ── REACTIVE AVATAR STUDIO ───────────────────────────────
__startupMarks.avatarMs = 0;

let _avatarUtils = null;
let _avatarVoiceState = null;
let _avatarLastEmittedVoice = null;
let _avatarVoiceHoldTimer = null;
let _avatarActiveExpr = 'neutral';
let _avatarActiveMode = 'base'; // 'base' | 'toggle' | 'timed' | 'reaction'
let _avatarPrevToggleExpr = null;
let _avatarExprExpiresAt = null;
let _avatarExprTimer = null;
const _avatarCooldowns = new Map();
const _avatarReactionQueue = [];
let _avatarUploadMiddleware = null;

function loadAvatarUtils() {
  if (!_avatarUtils) {
    _avatarUtils = require(path.join(APP_PATH, 'lib', 'avatar-utils.js'));
  }
  return _avatarUtils;
}

function readAvatarSettingsRaw() {
  try {
    const parsed = JSON.parse(fs.readFileSync(AVATAR_SETTINGS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readAvatarVoiceSourceRaw() {
  const raw = readAvatarSettingsRaw();
  return (raw && raw.voiceSource === 'local-mic') ? 'local-mic' : 'obs-ws';
}

function getDesiredObsEventSubscriptions() {
  if (loadPerfSettings().avatar === true && readAvatarVoiceSourceRaw() === 'obs-ws') {
    return 67583; // EventSubscription.All (2047) | InputVolumeMeters (1 << 16)
  }
  return 2047;
}

async function syncObsVoiceSubscription() {
  if (!obsClient || typeof obsClient.reidentify !== 'function') return;
  try {
    await obsClient.reidentify({ eventSubscriptions: getDesiredObsEventSubscriptions() });
  } catch (e) {
    console.warn('[avatar] OBS reidentify skipped:', e && e.message ? e.message : 'ERROR');
  }
}

function loadAvatarSettings() {
  const utils = loadAvatarUtils();
  const raw = readAvatarSettingsRaw();
  return utils.normalizeAvatarSettings(raw || {}, utils.AVATAR_DEFAULTS);
}

function saveAvatarSettings(data) {
  const utils = loadAvatarUtils();
  const next = utils.normalizeAvatarSettings(data, utils.AVATAR_DEFAULTS);
  const json = JSON.stringify(next, null, 2);
  const tmpFile = `${AVATAR_SETTINGS_FILE}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, json);
    try {
      fs.renameSync(tmpFile, AVATAR_SETTINGS_FILE);
    } catch {
      try { fs.unlinkSync(tmpFile); } catch {}
      fs.writeFileSync(AVATAR_SETTINGS_FILE, json);
    }
    return next;
  } catch (e) {
    try { fs.unlinkSync(tmpFile); } catch {}
    console.error('[avatar] Failed to save settings:', e?.code || 'WRITE_ERROR');
    return null;
  }
}

function requireAvatarEnabled(req, res, next) {
  if (loadPerfSettings().avatar !== true) {
    return res.status(503).json({
      ok: false,
      code: 'AVATAR_DISABLED',
      error: 'Reactive Avatar Studio dimatikan di Performance Mode.',
    });
  }
  next();
}

function getAvatarPublicState() {
  const perfEnabled = loadPerfSettings().avatar === true;
  if (!perfEnabled) {
    return {
      enabled: false,
      activeExpr: 'neutral',
      baseExpr: 'neutral',
      mode: 'base',
      expiresAt: null,
      templateId: 'gamer-hoodie-cozy',
      colors: {
        skin: '#ffd6bd',
        hair: '#5b4b8a',
        outfit: '#2f9e95',
        accent: '#ffc43d',
        eye: '#3b6fd8',
        outline: '#241c38',
      },
      mirror: false,
      physics: { breathing: true, bounce: true, shake: true, intensity: 1 },
      autoBlink: true,
      blinkMinMs: 2600,
      blinkMaxMs: 5800,
      blinkDurMs: 130,
      voiceSource: readAvatarVoiceSourceRaw(),
      expressions: [],
      activeQueueSize: 0,
    };
  }
  const utils = loadAvatarUtils();
  const s = loadAvatarSettings();
  const validActive = utils.isValidExprId(_avatarActiveExpr, s) ? _avatarActiveExpr : s.baseExpr;
  return {
    enabled: true,
    activeExpr: validActive,
    baseExpr: s.baseExpr,
    mode: _avatarActiveMode,
    expiresAt: _avatarExprExpiresAt,
    templateId: s.templateId,
    colors: s.colors,
    mirror: s.obsCanvas.mirror === true,
    physics: s.physics,
    autoBlink: s.autoBlink === true,
    blinkMinMs: s.blinkMinMs,
    blinkMaxMs: s.blinkMaxMs,
    blinkDurMs: s.blinkDurMs,
    voiceSource: s.voiceSource,
    expressions: utils.buildPublicExpressionsList(s),
    activeQueueSize: _avatarReactionQueue.length,
  };
}

function emitAvatarState(source = 'runtime') {
  io.emit('avatar-state', { ...getAvatarPublicState(), source });
}

function clearAvatarTimers() {
  if (_avatarExprTimer) {
    clearTimeout(_avatarExprTimer);
    _avatarExprTimer = null;
  }
  if (_avatarVoiceHoldTimer) {
    clearTimeout(_avatarVoiceHoldTimer);
    _avatarVoiceHoldTimer = null;
  }
}

function returnAvatarAfterTimed() {
  const s = loadAvatarSettings();
  if (_avatarReactionQueue.length > 0) {
    const next = _avatarReactionQueue.shift();
    applyAvatarExprInternal(next.exprId, 'reaction', next.durationMs, 'reaction-queue');
    return;
  }
  if (_avatarPrevToggleExpr && loadAvatarUtils().isValidExprId(_avatarPrevToggleExpr, s)) {
    _avatarActiveExpr = _avatarPrevToggleExpr;
    _avatarActiveMode = 'toggle';
    _avatarExprExpiresAt = null;
  } else {
    _avatarPrevToggleExpr = null;
    _avatarActiveExpr = s.baseExpr;
    _avatarActiveMode = 'base';
    _avatarExprExpiresAt = null;
  }
  emitAvatarState('auto-return');
}

function applyAvatarExprInternal(exprId, mode, durationMs, source = 'manual') {
  if (_avatarExprTimer) {
    clearTimeout(_avatarExprTimer);
    _avatarExprTimer = null;
  }
  const s = loadAvatarSettings();
  if (mode === 'toggle') {
    if (_avatarActiveMode === 'toggle' && _avatarActiveExpr === exprId && exprId !== s.baseExpr) {
      _avatarPrevToggleExpr = null;
      _avatarActiveExpr = s.baseExpr;
      _avatarActiveMode = 'base';
      _avatarExprExpiresAt = null;
    } else {
      _avatarPrevToggleExpr = exprId === s.baseExpr ? null : exprId;
      _avatarActiveExpr = exprId;
      _avatarActiveMode = exprId === s.baseExpr ? 'base' : 'toggle';
      _avatarExprExpiresAt = null;
    }
    emitAvatarState(source);
    return;
  }
  const dur = Math.max(500, Math.min(60000, Math.round(Number(durationMs) || 3500)));
  _avatarActiveExpr = exprId;
  _avatarActiveMode = mode;
  _avatarExprExpiresAt = Date.now() + dur;
  emitAvatarState(source);
  _avatarExprTimer = setTimeout(() => {
    _avatarExprTimer = null;
    if (loadPerfSettings().avatar !== true) return;
    returnAvatarAfterTimed();
  }, dur);
  if (typeof _avatarExprTimer.unref === 'function') _avatarExprTimer.unref();
}

function resetAvatarExprInternal(source = 'reset') {
  if (_avatarExprTimer) {
    clearTimeout(_avatarExprTimer);
    _avatarExprTimer = null;
  }
  _avatarReactionQueue.length = 0;
  _avatarPrevToggleExpr = null;
  const s = loadAvatarSettings();
  _avatarActiveExpr = s.baseExpr;
  _avatarActiveMode = 'base';
  _avatarExprExpiresAt = null;
  emitAvatarState(source);
}

function enqueueAvatarReaction(rule, source = 'reaction') {
  const utils = loadAvatarUtils();
  if (_avatarActiveMode !== 'reaction') {
    applyAvatarExprInternal(rule.exprId, 'reaction', rule.durationMs, source);
    return true;
  }
  if (_avatarReactionQueue.length >= utils.AVATAR_MAX_QUEUE) {
    _avatarReactionQueue.shift();
  }
  _avatarReactionQueue.push({
    exprId: rule.exprId,
    durationMs: rule.durationMs,
    priority: Number(rule.priority || 1),
  });
  _avatarReactionQueue.sort((a, b) => b.priority - a.priority);
  emitAvatarState('reaction-queued');
  return true;
}

function dispatchAvatarReactionEvent(source, rawAmount) {
  if (loadPerfSettings().avatar !== true) return null;
  try {
    const utils = loadAvatarUtils();
    const s = loadAvatarSettings();
    if (!s.reactionsEnabled) return null;
    const amount = utils.parseNumericAmount(rawAmount);
    const now = Date.now();
    const winner = utils.matchHighestTierReaction(s.reactionRules, source, amount, _avatarCooldowns, now);
    if (!winner) return null;
    if (!utils.isValidExprId(winner.exprId, s)) return null;
    _avatarCooldowns.set(winner.id, now);
    enqueueAvatarReaction(winner, `reaction:${source}`);
    return winner;
  } catch {
    return null;
  }
}

function processAvatarVoiceDb(rawDb) {
  if (loadPerfSettings().avatar !== true) return;
  const utils = loadAvatarUtils();
  const s = loadAvatarSettings();
  const now = Date.now();
  const next = utils.stepVoiceState(_avatarVoiceState, rawDb, now, s);
  _avatarVoiceState = next;
  if (_avatarVoiceHoldTimer) {
    clearTimeout(_avatarVoiceHoldTimer);
    _avatarVoiceHoldTimer = null;
  }
  if (next.state !== 'idle' && next.holdUntilMs > now) {
    const waitMs = Math.max(40, (next.holdUntilMs - now) + 20);
    _avatarVoiceHoldTimer = setTimeout(() => {
      _avatarVoiceHoldTimer = null;
      if (loadPerfSettings().avatar !== true) return;
      if (_avatarVoiceState && _avatarVoiceState.state !== 'idle' && Date.now() >= (_avatarVoiceState.holdUntilMs || 0)) {
        const idleFrame = { state: 'idle', db: -60, level: 0, holdUntilMs: 0 };
        _avatarVoiceState = idleFrame;
        const payload = { state: 'idle', level: 0, db: -60, ts: Date.now() };
        _avatarLastEmittedVoice = payload;
        io.emit('avatar-voice', payload);
      }
    }, waitMs);
    if (typeof _avatarVoiceHoldTimer.unref === 'function') _avatarVoiceHoldTimer.unref();
  }
  if (utils.shouldEmitVoiceFrame(_avatarLastEmittedVoice, next, now, 40, 0.03)) {
    const payload = { state: next.state, level: next.level, db: next.db, ts: now };
    _avatarLastEmittedVoice = payload;
    io.emit('avatar-voice', payload);
  }
}

function handleObsVolumeMeters(data) {
  if (loadPerfSettings().avatar !== true) return;
  if (readAvatarVoiceSourceRaw() !== 'obs-ws') return;
  if (!data || !Array.isArray(data.inputs) || data.inputs.length === 0) return;
  const utils = loadAvatarUtils();
  const s = loadAvatarSettings();
  const target = utils.selectObsMeterInput(data.inputs, s.obsInputName);
  if (!target) return;
  const peak = utils.extractObsMeterPeak(target.inputLevelsMul);
  const db = utils.linearToDb(peak);
  processAvatarVoiceDb(db);
}

async function teardownAvatar(reason = 'manual') {
  clearAvatarTimers();
  _avatarCooldowns.clear();
  _avatarReactionQueue.length = 0;
  _avatarPrevToggleExpr = null;
  _avatarExprExpiresAt = null;
  _avatarActiveMode = 'base';
  _avatarActiveExpr = 'neutral';
  _avatarVoiceState = null;
  const now = Date.now();
  const idleVoice = { state: 'idle', level: 0, db: -60, ts: now };
  _avatarLastEmittedVoice = idleVoice;
  await syncObsVoiceSubscription();
  io.emit('avatar-voice', idleVoice);
  emitAvatarState(reason);
}

function deleteAvatarAssetFileSafe(filename) {
  if (typeof filename !== 'string' || !filename) return;
  const clean = resolveSingleFilename(AVATAR_ASSETS_DIR, filename);
  if (!clean) return;
  const full = safeJoin(AVATAR_ASSETS_DIR, clean);
  if (!full) return;
  try { if (fs.existsSync(full)) fs.unlinkSync(full); } catch {}
}

function getAvatarUploadMiddleware() {
  if (!_avatarUploadMiddleware) {
    _avatarUploadMiddleware = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 2 * 1024 * 1024, files: 1 },
    }).single('file');
  }
  return _avatarUploadMiddleware;
}

let _avatarSvgUploadMiddleware = null;
function getAvatarSvgUploadMiddleware() {
  if (!_avatarSvgUploadMiddleware) {
    _avatarSvgUploadMiddleware = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: 512 * 1024, files: 1 },
    }).single('file');
  }
  return _avatarSvgUploadMiddleware;
}

function loadBuiltinAvatarTemplates() {
  try {
    const manifestPath = path.join(AVATAR_TEMPLATES_DIR, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return [];
    const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const list = Array.isArray(data && data.templates) ? data.templates : [];
    return list
      .filter(t => t && typeof t.id === 'string' && typeof t.file === 'string' && /^[a-zA-Z0-9._-]+\.svg$/i.test(t.file))
      .map(t => ({
        ...t,
        isCustomTemplate: false,
        url: `/assets/avatars/templates/${t.file}`,
      }));
  } catch {
    return [];
  }
}

function loadUserAvatarTemplates() {
  try {
    if (!fs.existsSync(AVATAR_USER_TEMPLATES_INDEX)) return [];
    const data = JSON.parse(fs.readFileSync(AVATAR_USER_TEMPLATES_INDEX, 'utf8'));
    const list = Array.isArray(data) ? data : (Array.isArray(data && data.templates) ? data.templates : []);
    const out = [];
    for (const t of list) {
      if (!t || typeof t.id !== 'string' || typeof t.file !== 'string') continue;
      if (!/^user-[a-z0-9][a-z0-9_-]{1,42}$/.test(t.id)) continue;
      const cleanFile = resolveSingleFilename(AVATAR_USER_TEMPLATES_DIR, t.file);
      if (!cleanFile || path.extname(cleanFile).toLowerCase() !== '.svg') continue;
      const fullPath = safeJoin(AVATAR_USER_TEMPLATES_DIR, cleanFile);
      if (!fullPath || !fs.existsSync(fullPath)) continue;
      out.push({
        id: t.id,
        name: typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 40) : t.id,
        file: cleanFile,
        style: typeof t.style === 'string' && t.style.trim() ? t.style.trim().slice(0, 40) : 'Custom SVG',
        author: 'User',
        defaultColors: t.defaultColors && typeof t.defaultColors === 'object' ? t.defaultColors : undefined,
        createdAt: typeof t.createdAt === 'string' ? t.createdAt : null,
        isCustomTemplate: true,
        url: `/avatar-templates/${cleanFile}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function saveUserAvatarTemplates(list) {
  const json = JSON.stringify({ version: 1, templates: Array.isArray(list) ? list : [] }, null, 2);
  const tmpFile = `${AVATAR_USER_TEMPLATES_INDEX}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, json);
    try {
      fs.renameSync(tmpFile, AVATAR_USER_TEMPLATES_INDEX);
    } catch {
      try { fs.unlinkSync(tmpFile); } catch {}
      fs.writeFileSync(AVATAR_USER_TEMPLATES_INDEX, json);
    }
    return true;
  } catch (e) {
    try { fs.unlinkSync(tmpFile); } catch {}
    console.error('[avatar] Failed to save user templates index:', e?.code || 'WRITE_ERROR');
    return false;
  }
}

function getMergedAvatarTemplates() {
  return [...loadBuiltinAvatarTemplates(), ...loadUserAvatarTemplates()];
}

function deleteUserAvatarTemplateFileSafe(filename) {
  if (typeof filename !== 'string' || !filename) return;
  const clean = resolveSingleFilename(AVATAR_USER_TEMPLATES_DIR, filename);
  if (!clean || path.extname(clean).toLowerCase() !== '.svg') return;
  const full = safeJoin(AVATAR_USER_TEMPLATES_DIR, clean);
  if (!full) return;
  try { if (fs.existsSync(full)) fs.unlinkSync(full); } catch {}
}

app.get('/api/avatar/templates', (req, res) => {
  res.json({ version: 1, templates: getMergedAvatarTemplates() });
});

app.post('/api/avatar/templates/import', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const contentType = String(req.headers['content-type'] || '').toLowerCase();

  const handleImport = (rawSvg, rawName, origFilename) => {
    const utils = loadAvatarUtils();
    const current = loadUserAvatarTemplates();
    if (current.length >= utils.AVATAR_MAX_USER_TEMPLATES) {
      return res.status(400).json({ ok: false, error: `Maksimal ${utils.AVATAR_MAX_USER_TEMPLATES} template SVG kustom.` });
    }
    const checked = utils.sanitizeUserSvgTemplate(rawSvg);
    if (!checked.ok) {
      return res.status(checked.status || 400).json({
        ok: false,
        error: checked.error,
        missingLayers: checked.missingLayers,
      });
    }
    const fileStem = origFilename ? path.basename(String(origFilename), path.extname(String(origFilename))) : '';
    const displayName = String(rawName || fileStem || 'Custom SVG')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 40) || 'Custom SVG';
    const slugBase = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 26) || 'avatar';
    const id = `user-${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const file = `${id}.svg`;
    if (!fs.existsSync(AVATAR_USER_TEMPLATES_DIR)) fs.mkdirSync(AVATAR_USER_TEMPLATES_DIR, { recursive: true });
    const dest = safeJoin(AVATAR_USER_TEMPLATES_DIR, file);
    if (!dest) return res.status(400).json({ ok: false, error: 'Nama file template tidak aman.' });
    try {
      fs.writeFileSync(dest, checked.svg, 'utf8');
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan file template SVG.' });
    }
    const entry = {
      id,
      name: displayName,
      file,
      style: 'Custom SVG',
      author: 'User',
      defaultColors: checked.defaultColors,
      createdAt: new Date().toISOString(),
    };
    const nextList = [...current.map(({ isCustomTemplate, url, ...rest }) => rest), entry];
    if (!saveUserAvatarTemplates(nextList)) {
      try { fs.unlinkSync(dest); } catch {}
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan indeks template SVG.' });
    }
    const merged = getMergedAvatarTemplates();
    io.emit('avatar-templates-updated', { templates: merged });
    return res.json({
      ok: true,
      template: { ...entry, isCustomTemplate: true, url: `/avatar-templates/${file}` },
      templates: merged,
    });
  };

  if (contentType.includes('multipart/form-data')) {
    getAvatarSvgUploadMiddleware()(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ ok: false, error: 'Ukuran file SVG maksimal 512 KB.' });
        }
        return res.status(400).json({ ok: false, error: 'Upload file SVG gagal.' });
      }
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ ok: false, error: 'File SVG tidak ditemukan.' });
      }
      const ext = path.extname(String(req.file.originalname || '')).toLowerCase();
      const mime = String(req.file.mimetype || '').toLowerCase();
      if (ext && ext !== '.svg' && !mime.includes('svg')) {
        return res.status(400).json({ ok: false, error: 'Hanya file .svg yang diizinkan.' });
      }
      return handleImport(req.file.buffer, req.body && req.body.name, req.file.originalname);
    });
    return;
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  return handleImport(body.svg, body.name, '');
});

app.delete('/api/avatar/templates/:id', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const id = String(req.params.id || '').trim().toLowerCase();
  const current = loadUserAvatarTemplates();
  const idx = current.findIndex(t => t.id === id);
  if (idx < 0) return res.status(404).json({ ok: false, error: 'Template SVG kustom tidak ditemukan.' });
  const removed = current[idx];
  const nextRaw = current
    .filter(t => t.id !== id)
    .map(({ isCustomTemplate, url, ...rest }) => rest);
  if (!saveUserAvatarTemplates(nextRaw)) {
    return res.status(500).json({ ok: false, error: 'Gagal memperbarui indeks template SVG.' });
  }
  deleteUserAvatarTemplateFileSafe(removed.file);

  let settings = loadAvatarSettings();
  if (settings.templateId === id) {
    settings.templateId = 'gamer-hoodie-cozy';
    const saved = saveAvatarSettings(settings);
    if (saved) settings = saved;
    io.emit('avatar-settings-updated', { ...settings, perfEnabled: true });
    emitAvatarState('template-deleted');
  }
  const merged = getMergedAvatarTemplates();
  io.emit('avatar-templates-updated', { templates: merged });
  res.json({ ok: true, templates: merged, settings });
});

app.get('/api/avatar/state', (req, res) => {
  res.json(getAvatarPublicState());
});

app.get('/api/avatar/expressions', (req, res) => {
  if (loadPerfSettings().avatar !== true) {
    return res.json({ enabled: false, expressions: [] });
  }
  const utils = loadAvatarUtils();
  const s = loadAvatarSettings();
  res.json({ enabled: true, expressions: utils.buildPublicExpressionsList(s) });
});

app.post('/api/avatar/expr', requireAvatarEnabled, (req, res) => {
  const utils = loadAvatarUtils();
  const s = loadAvatarSettings();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const exprId = typeof body.exprId === 'string' ? body.exprId.trim() : '';
  if (!utils.isValidExprId(exprId, s)) {
    return res.status(400).json({ ok: false, error: 'Ekspresi avatar tidak valid.' });
  }
  const customMatch = s.customExpressions.find(c => c.id === exprId);
  const builtinMatch = utils.BUILTIN_EXPRESSIONS.find(b => b.id === exprId);
  const fallbackMode = (customMatch && customMatch.mode) || (builtinMatch && builtinMatch.mode) || 'toggle';
  const mode = (body.mode === 'toggle' || body.mode === 'timed') ? body.mode : fallbackMode;
  const fallbackDur = (customMatch && customMatch.durationMs) || (builtinMatch && builtinMatch.durationMs) || 3500;
  const durationMs = mode === 'timed' ? (Number(body.durationMs) || fallbackDur) : 0;
  applyAvatarExprInternal(exprId, mode, durationMs, 'trigger');
  res.json({ ok: true, state: getAvatarPublicState() });
});

app.post('/api/avatar/reset', requireAvatarEnabled, (req, res) => {
  resetAvatarExprInternal('reset');
  res.json({ ok: true, state: getAvatarPublicState() });
});

app.get('/api/avatar/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const s = loadAvatarSettings();
  res.json({ ...s, perfEnabled: loadPerfSettings().avatar === true });
});

app.post('/api/avatar/settings', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ ok: false, error: 'Invalid settings payload' });
  const cur = loadAvatarSettings();
  const merged = {
    ...cur,
    ...body,
    colors: body.colors && typeof body.colors === 'object' ? { ...cur.colors, ...body.colors } : cur.colors,
    physics: body.physics && typeof body.physics === 'object' ? { ...cur.physics, ...body.physics } : cur.physics,
    obsCanvas: body.obsCanvas && typeof body.obsCanvas === 'object' ? { ...cur.obsCanvas, ...body.obsCanvas } : cur.obsCanvas,
    customExpressions: Array.isArray(body.customExpressions) ? body.customExpressions : cur.customExpressions,
    reactionRules: Array.isArray(body.reactionRules) ? body.reactionRules : cur.reactionRules,
  };
  const saved = saveAvatarSettings(merged);
  if (!saved) return res.status(500).json({ ok: false, error: 'Gagal menyimpan pengaturan avatar.' });

  const perfEnabled = loadPerfSettings().avatar === true;
  if (!perfEnabled) {
    // Draft save allowed while disabled (no runtime activation or OBS WS subscription).
    return res.json({ ok: true, perfEnabled: false, draft: true, settings: saved });
  }
  await syncObsVoiceSubscription();
  io.emit('avatar-settings-updated', { ...saved, perfEnabled: true });
  emitAvatarState('settings-updated');
  res.json({ ok: true, perfEnabled: true, settings: saved });
});

app.post('/api/avatar/custom', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const utils = loadAvatarUtils();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!body) return res.status(400).json({ ok: false, error: 'Payload ekspresi tidak valid.' });
  const s = loadAvatarSettings();
  let rawId = typeof body.id === 'string' ? body.id.trim().toLowerCase() : '';
  if (!rawId) {
    const slugBase = String(body.label || 'expr').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'expr';
    rawId = `custom-${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
  }
  const existingIdx = s.customExpressions.findIndex(c => c.id === rawId);
  if (existingIdx < 0 && s.customExpressions.length >= utils.AVATAR_MAX_CUSTOM_EXPRS) {
    return res.status(400).json({ ok: false, error: `Maksimal ${utils.AVATAR_MAX_CUSTOM_EXPRS} ekspresi kustom.` });
  }
  const prevImages = existingIdx >= 0 ? s.customExpressions[existingIdx].images : { idle: null, talk: null, blink: null, shout: null };
  const norm = utils.normalizeCustomExpression({
    id: rawId,
    label: body.label,
    icon: body.icon,
    color: body.color,
    mode: body.mode,
    durationMs: body.durationMs,
    images: prevImages,
  });
  if (!norm) {
    return res.status(400).json({ ok: false, error: 'ID atau nama ekspresi kustom tidak valid.' });
  }
  if (existingIdx >= 0) s.customExpressions[existingIdx] = norm;
  else s.customExpressions.push(norm);
  const saved = saveAvatarSettings(s);
  if (!saved) return res.status(500).json({ ok: false, error: 'Gagal menyimpan ekspresi kustom.' });
  io.emit('avatar-settings-updated', { ...saved, perfEnabled: true });
  emitAvatarState('custom-saved');
  res.json({ ok: true, expression: norm, settings: saved });
});

app.delete('/api/avatar/custom/:id', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const id = String(req.params.id || '').trim().toLowerCase();
  const s = loadAvatarSettings();
  const idx = s.customExpressions.findIndex(c => c.id === id);
  if (idx < 0) return res.status(404).json({ ok: false, error: 'Ekspresi kustom tidak ditemukan.' });
  const removed = s.customExpressions.splice(idx, 1)[0];
  if (removed && removed.images) {
    for (const slot of ['idle', 'talk', 'blink', 'shout']) {
      if (removed.images[slot]) deleteAvatarAssetFileSafe(removed.images[slot]);
    }
  }
  if (s.baseExpr === id) s.baseExpr = 'neutral';
  if (_avatarActiveExpr === id) {
    _avatarActiveExpr = s.baseExpr;
    _avatarActiveMode = 'base';
    _avatarExprExpiresAt = null;
  }
  if (_avatarPrevToggleExpr === id) _avatarPrevToggleExpr = null;
  const saved = saveAvatarSettings(s);
  if (!saved) return res.status(500).json({ ok: false, error: 'Gagal menghapus ekspresi kustom.' });
  io.emit('avatar-settings-updated', { ...saved, perfEnabled: true });
  emitAvatarState('custom-deleted');
  res.json({ ok: true, settings: saved });
});

app.post('/api/avatar/custom/:id/asset/:slot', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const utils = loadAvatarUtils();
  const id = String(req.params.id || '').trim().toLowerCase();
  const slot = String(req.params.slot || '').trim().toLowerCase();
  if (!utils.VALID_SLOTS.has(slot)) {
    return res.status(400).json({ ok: false, error: 'Slot gambar tidak valid.' });
  }
  const s = loadAvatarSettings();
  const expr = s.customExpressions.find(c => c.id === id);
  if (!expr) return res.status(404).json({ ok: false, error: 'Ekspresi kustom tidak ditemukan.' });

  getAvatarUploadMiddleware()(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ ok: false, error: 'Ukuran gambar maksimal 2 MB.' });
      }
      return res.status(400).json({ ok: false, error: 'Upload gambar gagal.' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ ok: false, error: 'File gambar tidak ditemukan.' });
    }
    const detected = utils.detectImageBufferType(req.file.buffer);
    if (!detected) {
      return res.status(400).json({ ok: false, error: 'Format gambar harus PNG, WebP, atau GIF valid (SVG tidak diizinkan).' });
    }
    if (!fs.existsSync(AVATAR_ASSETS_DIR)) fs.mkdirSync(AVATAR_ASSETS_DIR, { recursive: true });
    const filename = `${id}-${slot}-${crypto.randomBytes(4).toString('hex')}${detected.ext}`;
    const dest = safeJoin(AVATAR_ASSETS_DIR, filename);
    if (!dest) return res.status(400).json({ ok: false, error: 'Nama file tidak aman.' });
    const oldFile = expr.images[slot];
    try {
      fs.writeFileSync(dest, req.file.buffer);
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan file gambar.' });
    }
    expr.images[slot] = filename;
    const saved = saveAvatarSettings(s);
    if (!saved) {
      try { fs.unlinkSync(dest); } catch {}
      return res.status(500).json({ ok: false, error: 'Gagal memperbarui pengaturan ekspresi.' });
    }
    if (oldFile && oldFile !== filename) deleteAvatarAssetFileSafe(oldFile);
    io.emit('avatar-settings-updated', { ...saved, perfEnabled: true });
    emitAvatarState('custom-asset-updated');
    res.json({ ok: true, filename, url: `/avatar-assets/${filename}`, expression: expr });
  });
});

app.delete('/api/avatar/custom/:id/asset/:slot', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const utils = loadAvatarUtils();
  const id = String(req.params.id || '').trim().toLowerCase();
  const slot = String(req.params.slot || '').trim().toLowerCase();
  if (!utils.VALID_SLOTS.has(slot)) {
    return res.status(400).json({ ok: false, error: 'Slot gambar tidak valid.' });
  }
  const s = loadAvatarSettings();
  const expr = s.customExpressions.find(c => c.id === id);
  if (!expr) return res.status(404).json({ ok: false, error: 'Ekspresi kustom tidak ditemukan.' });
  const oldFile = expr.images[slot];
  expr.images[slot] = null;
  const saved = saveAvatarSettings(s);
  if (!saved) return res.status(500).json({ ok: false, error: 'Gagal memperbarui ekspresi.' });
  if (oldFile) deleteAvatarAssetFileSafe(oldFile);
  io.emit('avatar-settings-updated', { ...saved, perfEnabled: true });
  emitAvatarState('custom-asset-deleted');
  res.json({ ok: true, expression: expr });
});

app.post('/api/avatar/test-reaction', requireAvatarEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const utils = loadAvatarUtils();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const source = typeof body.source === 'string' && utils.VALID_REACTION_SOURCES.has(body.source) ? body.source : 'saweria';
  const amount = utils.parseNumericAmount(body.amount);
  const s = loadAvatarSettings();
  const winner = utils.matchHighestTierReaction(s.reactionRules, source, amount, null, Date.now());
  if (!winner || !utils.isValidExprId(winner.exprId, s)) {
    return res.json({ ok: false, matched: null, message: 'Tidak ada aturan reaksi aktif yang cocok.' });
  }
  enqueueAvatarReaction(winner, `test:${source}`);
  res.json({ ok: true, matched: winner, state: getAvatarPublicState() });
});

function cleanupAvatarOnExit() {
  clearAvatarTimers();
  _avatarCooldowns.clear();
  _avatarReactionQueue.length = 0;
}

function emitDonationSettingsUpdated(settings) {
  io.emit('donation-settings-updated', getMaskedDonationSettingsPayload(settings));
}

function syncDonationsToElectron(perfEnabled, settings, opts = {}) {
  sendToElectronParent({
    type: 'donations-sync',
    perfEnabled: perfEnabled === true,
    settings: perfEnabled === true ? (settings || loadDonationSettings()) : null,
    forceReload: Boolean(opts && opts.forceReload),
  });
}

function teardownDonations(reason = 'manual') {
  _donationRateWindows.clear();
  _donationDedupKeys.clear();
  _donationTriggerCooldowns.clear();
  _donationRuntimeStatus = {
    saweria: { state: reason === 'perf_disabled' ? 'disabled' : 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
    sociabuzz: { state: reason === 'perf_disabled' ? 'disabled' : 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
  };
  syncDonationsToElectron(false, null);
  emitDonationStatus();
  if (_donationUtils) {
    emitDonationSettingsUpdated(loadDonationSettings());
  }
  console.log(`[donations] teardown reason=${reason}`);
}

function checkDonationRateAndDedup(platform, fingerprint, nowMs = Date.now()) {
  const arr = (_donationRateWindows.get(platform) || []).filter(ts => nowMs - ts < DONATION_RATE_WINDOW_MS);
  if (arr.length >= DONATION_RATE_MAX) {
    _donationRateWindows.set(platform, arr);
    return { allowed: false, reason: 'rate_limit' };
  }
  if (fingerprint) {
    const ttlMs = typeof DONATION_DEDUP_TTL_MS === 'number' ? DONATION_DEDUP_TTL_MS : 4000;
    let seen = _donationDedupKeys.get(platform);
    if (!seen) {
      seen = new Map();
      _donationDedupKeys.set(platform, seen);
    }
    const key = String(fingerprint).slice(0, 128);
    const exp = Number(seen.get(key)) || 0;
    if (exp > nowMs) {
      return { allowed: false, reason: 'duplicate' };
    }
    seen.set(key, nowMs + ttlMs);
    while (seen.size > DONATION_DEDUP_MAX) {
      const oldest = seen.keys().next().value;
      seen.delete(oldest);
    }
  }
  arr.push(nowMs);
  _donationRateWindows.set(platform, arr);
  return { allowed: true };
}

async function executeObsActionForTrigger(obsPayload) {
  if (!obsPayload || typeof obsPayload !== 'object') {
    return { ok: false, skipped: true, reason: 'invalid_payload' };
  }
  if (loadPerfSettings().obsWebsocket !== true) {
    return { ok: false, skipped: true, reason: 'obs_disabled' };
  }
  if (!obsClient || !obsStatus.connected) {
    return { ok: false, skipped: true, reason: 'obs_offline' };
  }
  try {
    const type = obsPayload.type;
    if (type === 'switch-scene' && typeof obsPayload.sceneName === 'string' && obsPayload.sceneName.trim()) {
      const sceneName = obsPayload.sceneName.trim();
      if (typeof obsPayload.transitionName === 'string' && obsPayload.transitionName.trim()) {
        await obsClient.call('SetCurrentSceneTransition', { transitionName: obsPayload.transitionName.trim() });
      }
      if (Number.isInteger(obsPayload.transitionDuration) && obsPayload.transitionDuration >= 50 && obsPayload.transitionDuration <= 20000) {
        await obsClient.call('SetCurrentSceneTransitionDuration', { transitionDuration: obsPayload.transitionDuration });
      }
      await obsClient.call('SetCurrentProgramScene', { sceneName });
      obsState.currentScene = sceneName;
      obsState.updatedAt = new Date().toISOString();
      emitObsWsState();
      return { ok: true, type: 'switch-scene' };
    }
    if (type === 'toggle-mute' && typeof obsPayload.inputName === 'string' && obsPayload.inputName.trim()) {
      const r = await obsClient.call('ToggleInputMute', { inputName: obsPayload.inputName.trim() });
      const target = obsState.inputs.find(inp => inp.name === obsPayload.inputName.trim());
      if (target) {
        target.muted = Boolean(r?.inputMuted);
        obsState.updatedAt = new Date().toISOString();
        emitObsWsState();
      }
      return { ok: true, type: 'toggle-mute' };
    }
    if (type === 'toggle-source' && typeof obsPayload.sceneName === 'string' && Number.isInteger(obsPayload.sceneItemId) && typeof obsPayload.enabled === 'boolean') {
      await obsClient.call('SetSceneItemEnabled', {
        sceneName: obsPayload.sceneName.trim(),
        sceneItemId: obsPayload.sceneItemId,
        sceneItemEnabled: obsPayload.enabled,
      });
      return { ok: true, type: 'toggle-source' };
    }
    if (type === 'save-replay') {
      await obsClient.call('SaveReplayBuffer');
      return { ok: true, type: 'save-replay' };
    }
    return { ok: false, skipped: true, reason: 'invalid_type' };
  } catch {
    return { ok: false, skipped: true, reason: 'obs_error' };
  }
}

async function runDonationTriggers(event, settings) {
  const utils = loadDonationUtils();
  const nowMs = Date.now();
  const winners = utils.selectDonationTriggers(settings.triggers, event, _donationTriggerCooldowns, nowMs);
  const executed = [];
  const skipped = [];

  for (const rule of winners) {
    if (rule.actionType === 'media') {
      if (!rule.target) {
        skipped.push({ id: rule.id, actionType: rule.actionType, reason: 'no_target' });
        continue;
      }
      const meta = loadMeta();
      io.emit('show-media', { filename: rule.target, ...(meta[rule.target] || {}) });
      if (rule.cooldownMs > 0) _donationTriggerCooldowns.set(rule.id, nowMs + rule.cooldownMs);
      executed.push({ id: rule.id, actionType: rule.actionType });
    } else if (rule.actionType === 'obs-scene' || rule.actionType === 'obs-action') {
      const obsRes = await executeObsActionForTrigger(rule.obsPayload);
      if (obsRes.ok) {
        if (rule.cooldownMs > 0) _donationTriggerCooldowns.set(rule.id, nowMs + rule.cooldownMs);
        executed.push({ id: rule.id, actionType: rule.actionType });
      } else {
        skipped.push({ id: rule.id, actionType: rule.actionType, reason: obsRes.reason });
      }
    }
  }
  return { executed, skipped };
}

function playDonationAlertSound(settings) {
  emitAlertSound(settings?.alertStyle?.sound, settings?.alertStyle?.volume);
}

async function handleIncomingDonationEvent(rawPayload) {
  if (loadPerfSettings().donations !== true) return;
  if (!rawPayload || typeof rawPayload !== 'object') return;
  const platform = rawPayload.platform;
  if (platform !== 'saweria' && platform !== 'sociabuzz') return;

  const settings = loadDonationSettings();
  // Never emit local alerts/triggers in official_embed or off mode (prevent duplicate audio).
  if (settings[platform].mode !== 'local_bridge') return;

  const gate = checkDonationRateAndDedup(platform, rawPayload.fingerprint);
  if (!gate.allowed) return;

  const utils = loadDonationUtils();
  let parsed = null;
  if (typeof rawPayload.rawText === 'string' && rawPayload.rawText.trim()) {
    parsed = utils.parseDonationText(platform, rawPayload.rawText);
  }
  console.log(`[donations] event platform=${platform} parsed=${Boolean(parsed && parsed.ok)}`);
  if (!parsed || !parsed.ok) return;

  const alertPayload = {
    id: `don-${platform}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    platform,
    type: 'donation',
    user: parsed.user,
    amount: parsed.amount,
    amountFormatted: parsed.amountFormatted,
    currency: 'IDR',
    message: parsed.message,
    animation: settings.alertStyle.animation || 'pop',
    durationMs: settings.alertStyle.durationMs || 5500,
    inChatOverlay: isDonationInChatOverlayEnabled(),
    test: false,
  };

  io.emit('live-alert', alertPayload);
  playDonationAlertSound(settings);
  dispatchAvatarReactionEvent(platform, parsed.amount);
  handleSubathonContribution({
    source: platform,
    user: parsed.user,
    amount: parsed.amount,
    test: false
  });
  await runDonationTriggers(alertPayload, settings);
}

process.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'donation-runtime-status' && msg.status && typeof msg.status === 'object') {
    for (const p of ['saweria', 'sociabuzz']) {
      if (msg.status[p] && typeof msg.status[p] === 'object') {
        _donationRuntimeStatus[p] = {
          ..._donationRuntimeStatus[p],
          state: String(msg.status[p].state || 'idle'),
          health: String(msg.status[p].health || 'ok'),
          effectiveMode: String(msg.status[p].effectiveMode || 'off'),
          fallbackRecommended: msg.status[p].fallbackRecommended === true,
          fallbackActive: msg.status[p].fallbackActive === true,
          errorCode: msg.status[p].errorCode ? String(msg.status[p].errorCode).slice(0, 64) : null,
        };
      }
    }
    emitDonationStatus();
  } else if (msg.type === 'donation-event') {
    handleIncomingDonationEvent(msg.payload).catch(() => {});
  } else if (msg.type === 'donation-bounds-update' && msg.bounds && typeof msg.bounds === 'object') {
    const utils = loadDonationUtils();
    const current = loadDonationSettings();
    const kind = msg.kind;
    if (kind === 'popup') {
      current.popupBounds = utils.normalizeBounds(msg.bounds, current.popupBounds);
      saveDonationSettings(current);
    } else if (kind === 'saweria' || kind === 'sociabuzz') {
      current[kind] = {
        ...current[kind],
        bounds: utils.normalizeBounds(msg.bounds, current[kind].bounds),
      };
      saveDonationSettings(current);
    }
  }
});

function requireDonationsEnabled(req, res, next) {
  if (loadPerfSettings().donations !== true) {
    return res.status(503).json({
      ok: false,
      code: 'DONATIONS_DISABLED',
      error: 'Fitur donasi dimatikan di Performance Mode.',
    });
  }
  next();
}

app.get('/api/donations/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json(getMaskedDonationSettingsPayload());
});

app.post('/api/donations/settings', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const utils = loadDonationUtils();
  const current = loadDonationSettings();
  const draft = {
    ...current,
    inGameDisplay: body.inGameDisplay !== undefined ? body.inGameDisplay : current.inGameDisplay,
    popupBounds: body.popupBounds !== undefined ? body.popupBounds : current.popupBounds,
    alertStyle: body.alertStyle && typeof body.alertStyle === 'object'
      ? { ...current.alertStyle, ...body.alertStyle }
      : current.alertStyle,
    triggers: body.triggers !== undefined ? body.triggers : current.triggers,
    saweria: { ...current.saweria },
    sociabuzz: { ...current.sociabuzz },
  };

  for (const p of utils.DONATION_PLATFORMS) {
    const incoming = body[p];
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) continue;
    if (incoming.mode !== undefined) {
      if (!utils.DONATION_MODES.includes(incoming.mode)) {
        return res.status(400).json({ ok: false, code: 'INVALID_MODE', error: `Mode ${p} tidak valid.` });
      }
      draft[p].mode = incoming.mode;
    }
    if (typeof incoming.autoFallbackToEmbed === 'boolean') {
      draft[p].autoFallbackToEmbed = incoming.autoFallbackToEmbed;
    }
    if (incoming.bounds !== undefined) {
      draft[p].bounds = incoming.bounds;
    }
    if (incoming.overlayUrl !== undefined) {
      const resolved = utils.resolveSubmittedOverlayUrl(p, incoming.overlayUrl, current[p].overlayUrl);
      if (!resolved.ok) {
        return res.status(400).json({ ok: false, code: 'INVALID_URL', error: resolved.error });
      }
      draft[p].overlayUrl = resolved.url;
    }
  }

  if (body.inGameDisplay !== undefined && !utils.INGAME_DISPLAY_MODES.includes(body.inGameDisplay)) {
    return res.status(400).json({ ok: false, code: 'INVALID_DISPLAY', error: 'Mode tampilan in-game tidak valid.' });
  }

  const next = saveDonationSettings(draft);
  if (!next) {
    return res.status(500).json({ ok: false, error: 'Gagal menyimpan pengaturan donasi.' });
  }

  const perfEnabled = loadPerfSettings().donations === true;
  if (perfEnabled) {
    const shouldForceReload = body.reload === true || body.saweria !== undefined || body.sociabuzz !== undefined;
    syncDonationsToElectron(true, next, { forceReload: shouldForceReload });
  } else {
    syncDonationsToElectron(false, null);
  }
  emitDonationSettingsUpdated(next);
  emitDonationStatus();
  console.log(`[donations] settings updated saweria=${next.saweria.mode} sociabuzz=${next.sociabuzz.mode}`);
  res.json({ ok: true, settings: getMaskedDonationSettingsPayload(next) });
});

app.get('/api/donations/status', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json(getDonationStatusPayload());
});

app.post('/api/donations/test', requireDonationsEnabled, async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const utils = loadDonationUtils();
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const platform = body.platform === 'sociabuzz' ? 'sociabuzz' : 'saweria';
  const user = (typeof body.user === 'string' && body.user.trim().slice(0, 80)) || 'DonaturTes';
  const amount = Math.max(1000, utils.parseIdrAmount(body.amount !== undefined ? body.amount : 25000) || 25000);
  const message = (typeof body.message === 'string' && body.message.trim().slice(0, 240)) || 'Semangat live-nya!';
  const settings = loadDonationSettings();

  const alertPayload = {
    id: `don-test-${platform}-${Date.now()}`,
    platform,
    type: 'donation',
    user,
    amount,
    amountFormatted: utils.formatIdrAmount(amount),
    currency: 'IDR',
    message,
    animation: settings.alertStyle.animation || 'pop',
    durationMs: settings.alertStyle.durationMs || 5500,
    inChatOverlay: isDonationInChatOverlayEnabled(),
    test: true,
  };

  io.emit('live-alert', alertPayload);
  if (settings[platform].mode === 'local_bridge' || body.playSound === true) {
    playDonationAlertSound(settings);
  }
  dispatchAvatarReactionEvent(platform, amount);
  let triggers = { executed: [], skipped: [] };
  const allowTriggers = body.runTriggers !== false && (settings[platform].mode === 'local_bridge' || body.forceTriggers === true);
  if (allowTriggers) {
    triggers = await runDonationTriggers(alertPayload, settings);
  }
  res.json({ ok: true, alert: alertPayload, triggers });
});

app.post('/api/donations/reconnect', requireDonationsEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : 'all';
  if (platform !== 'saweria' && platform !== 'sociabuzz' && platform !== 'all') {
    return res.status(400).json({ ok: false, code: 'INVALID_PLATFORM', error: 'Platform tidak valid.' });
  }
  sendToElectronParent({ type: 'donations-reconnect', platform });
  res.json({ ok: true, platform, electronRuntime: IS_ELECTRON && typeof process.send === 'function' });
});

app.post('/api/donations/fallback', requireDonationsEnabled, (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const platform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : '';
  if (platform !== 'saweria' && platform !== 'sociabuzz') {
    return res.status(400).json({ ok: false, code: 'INVALID_PLATFORM', error: 'Platform tidak valid.' });
  }
  const current = loadDonationSettings();
  if (!current[platform].overlayUrl) {
    return res.status(400).json({ ok: false, code: 'URL_REQUIRED', error: 'URL overlay belum disimpan untuk platform ini.' });
  }
  const next = saveDonationSettings({
    ...current,
    [platform]: { ...current[platform], mode: 'official_embed' },
  });
  if (!next) {
    return res.status(500).json({ ok: false, error: 'Gagal beralih ke mode Overlay Resmi.' });
  }
  _donationRuntimeStatus[platform] = {
    ..._donationRuntimeStatus[platform],
    state: 'idle',
    health: 'ok',
    effectiveMode: 'official_embed',
    fallbackRecommended: false,
    fallbackActive: true,
    errorCode: null,
  };
  syncDonationsToElectron(true, next);
  emitDonationSettingsUpdated(next);
  emitDonationStatus();
  console.log(`[donations] fallback platform=${platform} mode=official_embed`);
  res.json({ ok: true, settings: getMaskedDonationSettingsPayload(next), status: getDonationStatusPayload() });
});

// Choose folder — hanya works di Electron (via dialog)
app.post('/api/choose-folder', async (req, res) => {
  if (!IS_ELECTRON) return res.json({ ok: false, error: 'Only available in Electron' });
  // Kirim request ke Electron main process lewat IPC tidak bisa dari server
  // User harus pilih dari Settings di Electron window
  res.json({ ok: false, error: 'Use Electron Settings dialog' });
});

// ── LAN ACCESS API ──────────────────────────────────────
let _winDiagCache = { ts: 0, data: null };

function probeTcpReachable(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    if (!host || host === 'localhost') return resolve({ ok: false, reason: 'no-lan-ip' });
    const sock = net.createConnection({ host, port: Number(port), timeout: timeoutMs });
    let done = false;
    const finish = (ok, reason) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch {}
      resolve({ ok, reason });
    };
    sock.once('connect', () => finish(true, 'connected'));
    sock.once('timeout', () => finish(false, 'timeout'));
    sock.once('error', (err) => finish(false, err?.code || 'error'));
  });
}

function inspectWindowsNetworkReadOnly(force = false) {
  if (process.platform !== 'win32' || process.env.KSK_SKIP_WIN_DIAG === '1') {
    return Promise.resolve({
      platform: process.platform,
      networkProfile: 'unknown',
      isPublicNetwork: false,
      firewallPrivateAllowed: null,
      isPackagedApp: !!IS_PACKAGED
    });
  }
  const now = Date.now();
  if (!force && _winDiagCache.data && now - _winDiagCache.ts < 15000) {
    return Promise.resolve(_winDiagCache.data);
  }
  return new Promise((resolve) => {
    const exeName = path.basename(process.execPath || '').toLowerCase();
    const psCmd = [
      "$ErrorActionPreference='SilentlyContinue';",
      "$profiles=@(Get-NetConnectionProfile | Select-Object -Property NetworkCategory);",
      "$cat='Unknown';",
      "if($profiles.Count -gt 0){",
      "  if($profiles | Where-Object { $_.NetworkCategory -eq 'Public' }){ $cat='Public' }",
      "  elseif($profiles | Where-Object { $_.NetworkCategory -eq 'Private' }){ $cat='Private' }",
      "  elseif($profiles | Where-Object { $_.NetworkCategory -eq 'DomainAuthenticated' }){ $cat='Domain' }",
      "  else { $cat=[string]$profiles[0].NetworkCategory }",
      "}",
      "$fwPriv=$false;",
      "$exe='" + exeName.replace(/'/g, "''") + "';",
      "$apps=@(Get-NetFirewallApplicationFilter | Where-Object { $_.Program -and $_.Program.ToLower().EndsWith($exe) });",
      "foreach($a in $apps){",
      "  $r=$a | Get-NetFirewallRule;",
      "  if($r -and $r.Enabled -eq 'True' -and $r.Direction -eq 'Inbound' -and $r.Action -eq 'Allow' -and ([string]$r.Profile -match 'Private|Any')){ $fwPriv=$true; break }",
      "}",
      "@{ networkProfile=$cat; firewallPrivateAllowed=$fwPriv } | ConvertTo-Json -Compress"
    ].join(' ');

    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { timeout: 10000 }, (err, stdout) => {
      let data = {
        platform: 'win32',
        networkProfile: 'Unknown',
        isPublicNetwork: false,
        firewallPrivateAllowed: null,
        isPackagedApp: !!IS_PACKAGED
      };
      if (!err && stdout) {
        try {
          const parsed = JSON.parse(stdout.trim());
          const prof = String(parsed.networkProfile || 'Unknown');
          data = {
            platform: 'win32',
            networkProfile: prof,
            isPublicNetwork: prof.toLowerCase() === 'public',
            firewallPrivateAllowed: typeof parsed.firewallPrivateAllowed === 'boolean' ? parsed.firewallPrivateAllowed : null,
            isPackagedApp: !!IS_PACKAGED
          };
        } catch {}
      }
      _winDiagCache = { ts: Date.now(), data };
      resolve(data);
    });
  });
}

app.get('/api/lan-auth', (req, res) => {
  const lanCfg = loadLanConfig();
  if (!lanCfg.enabled || !lanCfg.token) {
    if (wantsHtml(req)) {
      return sendLanReject(req, res, 403, 'lan-disabled', {
        title: 'Akses dari HP belum aktif',
        message: 'Aktifkan Akses HP (LAN) di PC terlebih dahulu sebelum memindai QR Code.',
        steps: ['Buka Stream Kit AIO di PC -> menu Hubungkan ke HP -> Aktifkan Akses HP (LAN).'],
        showPairLink: false
      });
    }
    return res.status(403).json({ ok: false, error: 'LAN access is disabled' });
  }
  const token = req.query.token;
  if (!token) {
    if (!isLoopback(req)) recordLanLog(req, 'rejected', 'missing-token');
    if (wantsHtml(req)) {
      return sendLanReject(req, res, 400, 'missing-token', {
        title: 'Tautan tidak lengkap',
        message: 'Tautan QR yang dibuka tidak lengkap.',
        steps: ['Pindai ulang QR Code dari PC atau gunakan kode 6 digit.'],
        showPairLink: true
      });
    }
    return res.status(400).json({ ok: false, error: 'Token required' });
  }

  const tokenBuf = Buffer.from(lanCfg.token, 'utf8');
  const clientBuf = Buffer.from(String(token), 'utf8');
  if (tokenBuf.length !== clientBuf.length || !crypto.timingSafeEqual(tokenBuf, clientBuf)) {
    if (wantsHtml(req)) {
      return sendLanReject(req, res, 403, 'invalid-token', {
        title: 'QR Code sudah tidak berlaku',
        message: 'Akses sebelumnya mungkin sudah dicabut atau diperbarui di PC.',
        steps: ['Pindai QR Code terbaru dari PC atau masuk dengan kode 6 digit.'],
        showPairLink: true
      });
    }
    if (!isLoopback(req)) recordLanLog(req, 'rejected', 'invalid-token');
    return res.status(403).json({ ok: false, error: 'Invalid token' });
  }

  const maxAge = 30 * 24 * 60 * 60;
  const redirect = sanitizeLanRedirect(req.query.redirect);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie',
    `ksk_lan=${encodeURIComponent(lanCfg.token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!isLoopback(req)) recordLanLog(req, 'ok', 'auth-ok');
  return res.status(200).send(renderLanAuthSuccessHtml(redirect));
});

app.get('/pair', (req, res) => {
  const lanCfg = loadLanConfig();
  if (!lanCfg.enabled || !lanCfg.token) {
    return sendLanReject(req, res, 403, 'lan-disabled', {
      title: 'Akses dari HP belum aktif',
      message: 'Aktifkan Akses HP (LAN) di PC terlebih dahulu.',
      steps: ['Buka Stream Kit AIO di PC -> menu Hubungkan ke HP -> Aktifkan Akses HP (LAN).'],
      showPairLink: false
    });
  }
  const redirect = sanitizeLanRedirect(req.query.redirect);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderPairPageHtml({ redirectPath: redirect }));
});

app.post('/pair', (req, res) => {
  const lanCfg = loadLanConfig();
  const isJsonReq = String(req.headers.accept || '').includes('application/json') ||
    String(req.headers['content-type'] || '').includes('application/json');
  if (!lanCfg.enabled || !lanCfg.token) {
    if (!isLoopback(req)) recordLanLog(req, 'rejected', 'lan-disabled');
    if (isJsonReq) return res.status(403).json({ ok: false, error: 'Akses LAN belum aktif.' });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(403).send(renderLanErrorHtml({
      title: 'Akses dari HP belum aktif',
      message: 'Aktifkan Akses HP (LAN) di PC terlebih dahulu.',
      steps: ['Buka Stream Kit AIO di PC -> menu Hubungkan ke HP -> Aktifkan Akses HP (LAN).'],
      showPairLink: false
    }));
  }

  const rawCode = req.body?.code;
  const redirect = sanitizeLanRedirect(req.body?.redirect);
  const check = verifyPairingCode(rawCode);
  if (!check.ok) {
    if (!isLoopback(req)) recordLanLog(req, 'rejected', check.stage);
    const errText = check.stage === 'pair-locked'
      ? 'Kode hangus karena terlalu banyak percobaan gagal. Buat kode baru di PC.'
      : check.stage === 'pair-expired'
        ? 'Kode sudah kedaluwarsa. Buat kode baru di PC.'
        : 'Kode tidak valid atau sudah digunakan. Periksa lagi atau buat kode baru di PC.';
    if (isJsonReq) return res.status(403).json({ ok: false, error: errText, stage: check.stage });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(403).send(renderPairPageHtml({ errorMsg: errText, redirectPath: redirect }));
  }

  const maxAge = 30 * 24 * 60 * 60;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie',
    `ksk_lan=${encodeURIComponent(lanCfg.token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`);
  if (!isLoopback(req)) recordLanLog(req, 'ok', 'pair-ok');

  if (isJsonReq) {
    return res.status(200).json({ ok: true, redirect });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderLanAuthSuccessHtml(redirect));
});

app.post('/api/lan-pair-code', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const cfg = loadLanConfig();
  if (!cfg.enabled || !cfg.token) {
    return res.status(400).json({ ok: false, error: 'Aktifkan akses LAN terlebih dahulu.' });
  }
  const created = createPairingCode();
  const ip = selectLocalIPv4();
  res.json({
    ok: true,
    code: created.code,
    expiresAt: created.expiresAt,
    ttlMs: created.ttlMs,
    maxAttempts: PAIR_MAX_ATTEMPTS,
    shortUrl: `http://${ip}:${PORT}/pair`
  });
});

app.post('/api/lan-adapter', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const adapters = listLanAdapters();
  const requested = req.body?.ip ? String(req.body.ip).trim() : null;
  if (requested && !adapters.some(a => a.address === requested)) {
    return res.status(400).json({ ok: false, error: 'Adapter/IP tidak ditemukan pada perangkat ini.' });
  }
  const current = loadLanConfig();
  const next = { ...current, selectedIp: requested || null };
  if (!saveLanConfig(next)) {
    return res.status(500).json({ ok: false, error: 'Gagal menyimpan pilihan adapter jaringan.' });
  }
  notifyLanIpChanged();
  const effectiveIp = selectLocalIPv4();
  res.json({ ok: true, ip: effectiveIp, selectedIp: next.selectedIp, adapters });
});

app.get('/api/lan-logs', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  res.json({ ok: true, logs: _lanLogs.slice(-20).reverse() });
});

app.get('/api/lan-diagnostics', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const cfg = loadLanConfig();
  const adapters = listLanAdapters();
  const ip = selectLocalIPv4();
  const addrInfo = server.address();
  const listeningAll = !!(addrInfo && typeof addrInfo === 'object' && (addrInfo.address === '0.0.0.0' || addrInfo.address === '::'));
  const winDiag = await inspectWindowsNetworkReadOnly(req.query.refresh === '1');
  res.json({
    ok: true,
    enabled: !!cfg.enabled,
    listeningAll,
    ip,
    port: PORT,
    adapters,
    selectedIp: cfg.selectedIp && adapters.some(a => a.address === cfg.selectedIp) ? cfg.selectedIp : null,
    ...winDiag,
    recentLogs: _lanLogs.slice(-10).reverse()
  });
});

app.post('/api/lan-test', async (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const cfg = loadLanConfig();
  const adapters = listLanAdapters();
  const ip = selectLocalIPv4();
  const addrInfo = server.address();
  const listeningAll = !!(addrInfo && typeof addrInfo === 'object' && (addrInfo.address === '0.0.0.0' || addrInfo.address === '::'));
  const [tcpCheck, winDiag] = await Promise.all([
    cfg.enabled ? probeTcpReachable(ip, PORT) : Promise.resolve({ ok: false, reason: 'lan-disabled' }),
    inspectWindowsNetworkReadOnly(true)
  ]);
  res.json({
    ok: true,
    enabled: !!cfg.enabled,
    listeningAll,
    ip,
    port: PORT,
    tcpReachable: tcpCheck.ok,
    tcpReason: tcpCheck.reason,
    adapters,
    ...winDiag,
    recentLogs: _lanLogs.slice(-10).reverse()
  });
});

app.post('/api/lan-access', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const { enabled } = req.body || {};
  const current = loadLanConfig();

  if (enabled) {
    const next = {
      ...current,
      enabled: true,
      token: current.token || crypto.randomBytes(32).toString('hex')
    };
    if (!saveLanConfig(next)) {
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan konfigurasi akses LAN.' });
    }
    res.json({ ok: true, enabled: true });
    setTimeout(() => rebindServer('0.0.0.0'), 100);
  } else {
    _activePairCode = null;
    const next = {
      ...current,
      enabled: false,
      token: null
    };
    if (!saveLanConfig(next)) {
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan konfigurasi akses LAN.' });
    }
    res.json({ ok: true, enabled: false });
    setTimeout(() => {
      disconnectLanSockets();
      rebindServer('127.0.0.1');
    }, 100);
  }
});

app.get('/api/lan-token', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const cfg = loadLanConfig();
  res.json({ ok: true, enabled: cfg.enabled, token: cfg.token, selectedIp: cfg.selectedIp || null });
});

app.post('/api/lan-revoke', (req, res) => {
  if (!isLoopback(req)) return res.status(403).json({ ok: false, error: 'Forbidden' });
  const current = loadLanConfig();
  if (!current.enabled) return res.json({ ok: false, error: 'LAN access is not enabled' });
  _activePairCode = null;
  const next = {
    ...current,
    token: crypto.randomBytes(32).toString('hex')
  };
  if (!saveLanConfig(next)) {
    return res.status(500).json({ ok: false, error: 'Gagal menyimpan token baru akses LAN.' });
  }
  disconnectLanSockets();
  res.json({ ok: true });
});

// ── BACKUP & RESTORE (lazy-loaded) ──────────────────────
__startupMarks.archiverMs = 0;
__startupMarks.unzipperMs = 0;

let _archiverPromise = null;
function loadArchiver(loader = () => require('archiver')) {
  if (_archiverPromise) return _archiverPromise;
  const p = Promise.resolve()
    .then(() => loader())
    .then(mod => {
      if (typeof mod !== 'function') throw new Error('Modul archiver tidak valid.');
      return mod;
    })
    .catch(err => {
      if (_archiverPromise === p) _archiverPromise = null;
      const msg = err && err.message ? err.message : String(err);
      throw new Error(`Gagal memuat modul backup (archiver): ${msg}. Silakan coba lagi.`);
    });
  _archiverPromise = p;
  return p;
}

let _unzipperPromise = null;
function loadUnzipper(loader = () => require('unzipper')) {
  if (_unzipperPromise) return _unzipperPromise;
  const p = Promise.resolve()
    .then(() => loader())
    .then(mod => {
      if (!mod || !mod.Open || typeof mod.Open.file !== 'function') {
        throw new Error('Modul unzipper tidak valid.');
      }
      return mod;
    })
    .catch(err => {
      if (_unzipperPromise === p) _unzipperPromise = null;
      const msg = err && err.message ? err.message : String(err);
      throw new Error(`Gagal memuat modul restore (unzipper): ${msg}. Silakan coba lagi.`);
    });
  _unzipperPromise = p;
  return p;
}

app.get('/api/backup', async (req, res) => {
  let archiver;
  try {
    archiver = await loadArchiver();
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = 'KSK-Backup-' + timestamp + '.zip';

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');

  const archive = archiver('zip', { zlib: { level: 5 } });
  archive.on('error', err => { console.error('Backup error:', err); res.status(500).end(); });
  archive.pipe(res);

  // Config files
  const configFiles = ['meta.json', 'counters.json', 'deck_settings.json', 'soundboard_settings.json', 'tiktok_settings.json', 'youtube_settings.json', 'subathon_settings.json', 'config.json'];
  for (const f of configFiles) {
    const fp = path.join(BASE_DIR, f);
    if (fs.existsSync(fp)) archive.file(fp, { name: 'config/' + f });
  }

  // Assets folder (memes + text counters)
  if (fs.existsSync(MEDIA_DIR)) {
    archive.directory(MEDIA_DIR, 'assets');
  }

  // Thumbs folder
  if (fs.existsSync(THUMB_DIR)) {
    archive.directory(THUMB_DIR, 'thumbs');
  }

  archive.finalize();
});

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function validateRestoreEntry(entry) {
  const rawPath = entry.path;
  if (typeof rawPath !== 'string' || !rawPath || rawPath.includes('\0')) {
    return { error: 'Invalid archive entry path' };
  }
  if (rawPath.startsWith('/') || rawPath.startsWith('\\') || /^[a-zA-Z]:/.test(rawPath)) {
    return { error: 'Absolute path not allowed in archive' };
  }

  const unixMode = (entry.vars && entry.vars.externalFileAttributes >>> 16) || 0;
  if ((unixMode & 0o170000) === 0o120000) {
    return { error: 'Symlinks are not allowed in archive' };
  }

  const normalized = rawPath.replace(/\\/g, '/');
  const trimmed = entry.type === 'Directory' ? normalized.replace(/\/+$/, '') : normalized;
  if (!trimmed) return { skip: true };

  const segments = trimmed.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..' || /^[a-zA-Z]:/.test(seg))) {
    return { error: `Unsafe path in archive: ${rawPath}` };
  }

  if (entry.type === 'Directory') {
    if (!['config', 'assets', 'thumbs'].includes(segments[0])) {
      return { error: `Unexpected directory in archive: ${rawPath}` };
    }
    return { skip: true };
  }

  if (segments[0] === 'config') {
    if (segments.length !== 2 || !RESTORE_ALLOWED_CONFIGS.has(segments[1])) {
      return { error: `Disallowed config entry in archive: ${rawPath}` };
    }
    const dest = safeJoin(BASE_DIR, segments[1]);
    if (!dest) return { error: `Invalid config destination: ${rawPath}` };
    return { kind: 'config', name: segments[1], rel: trimmed, dest };
  }

  if (segments[0] === 'assets') {
    if (segments.length < 2) return { error: `Invalid asset entry: ${rawPath}` };
    const subPath = segments.slice(1).join('/');
    const ext = path.extname(subPath).toLowerCase();
    if (ext === '.txt') {
      if (segments.length !== 3 || segments[1] !== 'text') {
        return { error: `Disallowed text asset path in archive: ${rawPath}` };
      }
    } else if (!MEDIA_EXTS.has(ext)) {
      return { error: `Disallowed asset extension in archive: ${rawPath}` };
    }
    const dest = safeJoin(MEDIA_DIR, subPath);
    if (!dest) return { error: `Invalid asset destination: ${rawPath}` };
    return { kind: 'asset', rel: trimmed, dest };
  }

  if (segments[0] === 'thumbs') {
    if (segments.length !== 2) {
      return { error: `Invalid thumbnail path in archive: ${rawPath}` };
    }
    const subPath = segments[1];
    const ext = path.extname(subPath).toLowerCase();
    if (!RESTORE_ALLOWED_THUMB_EXTS.has(ext)) {
      return { error: `Disallowed thumbnail extension in archive: ${rawPath}` };
    }
    const dest = safeJoin(THUMB_DIR, subPath);
    if (!dest) return { error: `Invalid thumbnail destination: ${rawPath}` };
    return { kind: 'thumb', rel: trimmed, dest };
  }

  return { error: `Unexpected path in archive: ${rawPath}` };
}

function validateConfigJsonFile(fname, filePath) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return `Invalid JSON in config/${fname}`;
  }
  if (fname === 'counters.json') {
    if (!Array.isArray(parsed)) return `config/${fname} must be a JSON array`;
  } else if (!isPlainObject(parsed)) {
    return `config/${fname} must be a JSON object`;
  }
  return null;
}

function streamEntryToFile(entry, destPath, remainingBytes) {
  return new Promise((resolve, reject) => {
    let written = 0;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const out = fs.createWriteStream(destPath);
    const stream = entry.stream();
    stream.on('data', (chunk) => {
      written += chunk.length;
      if (written > remainingBytes) {
        const err = new Error('Backup exceeds maximum allowed extracted size');
        err.status = 400;
        stream.destroy();
        out.destroy();
        fail(err);
      }
    });
    stream.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve(written);
      }
    });
    stream.pipe(out);
  });
}

const restoreStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      fs.mkdirSync(RESTORE_TMP_DIR, { recursive: true });
      cb(null, RESTORE_TMP_DIR);
    } catch (e) { cb(e); }
  },
  filename: (req, file, cb) => cb(null, `upload-${crypto.randomUUID()}.zip`),
});
const restoreUpload = multer({ storage: restoreStorage, limits: { fileSize: 2 * 1024 * 1024 * 1024 } });

app.post('/api/restore', (req, res) => {
  restoreUpload.single('backup')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ ok: false, error: uploadErr.message });
    }
    if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded' });

    let unzipper;
    try {
      unzipper = await loadUnzipper();
    } catch (e) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(500).json({ ok: false, error: e.message });
    }

    const zipPath = req.file.path;
    const stageDir = safeJoin(RESTORE_TMP_DIR, `stage-${crypto.randomUUID()}`);
    if (!stageDir) {
      try { fs.unlinkSync(zipPath); } catch {}
      return res.status(500).json({ ok: false, error: 'Failed to initialize staging directory' });
    }

    try {
      const zip = await unzipper.Open.file(zipPath);
      const plan = [];
      let declaredBytes = 0;

      // Phase 1: validate every entry before writing anything.
      for (const entry of zip.files) {
        const check = validateRestoreEntry(entry);
        if (check.error) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        if (check.skip) continue;
        if (plan.length >= RESTORE_MAX_FILES) {
          return res.status(400).json({ ok: false, error: `Backup exceeds maximum file count (${RESTORE_MAX_FILES})` });
        }
        const est = Number(entry.uncompressedSize) || 0;
        if (est < 0) {
          return res.status(400).json({ ok: false, error: 'Invalid archive entry size' });
        }
        declaredBytes += est;
        if (declaredBytes > RESTORE_MAX_TOTAL_BYTES) {
          return res.status(400).json({ ok: false, error: 'Backup exceeds maximum allowed extracted size' });
        }
        plan.push({ entry, ...check });
      }

      // Phase 2: extract to staging dir while enforcing actual byte total and JSON validity.
      fs.mkdirSync(stageDir, { recursive: true });
      let totalWritten = 0;
      const staged = [];

      for (const item of plan) {
        const stagePath = safeJoin(stageDir, item.rel);
        if (!stagePath) {
          return res.status(400).json({ ok: false, error: `Unsafe staging path: ${item.rel}` });
        }
        fs.mkdirSync(path.dirname(stagePath), { recursive: true });
        const written = await streamEntryToFile(item.entry, stagePath, RESTORE_MAX_TOTAL_BYTES - totalWritten);
        totalWritten += written;
        if (item.kind === 'config') {
          const jsonErr = validateConfigJsonFile(item.name, stagePath);
          if (jsonErr) {
            return res.status(400).json({ ok: false, error: jsonErr });
          }
        }
        staged.push({ ...item, stagePath });
      }

      // Phase 3: commit validated files to final destinations.
      let restoredFiles = 0;
      let restoredConfigs = 0;
      for (const item of staged) {
        fs.mkdirSync(path.dirname(item.dest), { recursive: true });
        fs.copyFileSync(item.stagePath, item.dest);
        if (item.kind === 'config') restoredConfigs++;
        else if (item.kind === 'asset') restoredFiles++;
      }

      res.json({ ok: true, restoredFiles, restoredConfigs });
    } catch(e) {
      console.error('Restore error:', e);
      const status = e.status === 400 ? 400 : 500;
      res.status(status).json({ ok: false, error: e.message });
    } finally {
      try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch {}
      try { if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true }); } catch {}
    }
  });
});

// ── SOCKET ───────────────────────────────────────────────
io.on('connection', s => {
  console.log('Client connected:', s.id);
  s.emit('obs-ws-status', getObsWsStatusPayload());
  s.emit('obs-ws-state', getObsWsPublicState());
  s.emit('youtube-status', getYouTubeStatusPayload());
  s.emit('live-viewers', getLiveViewersPayload());
  s.emit('donation-status', getDonationStatusPayload());
  s.emit('avatar-state', getAvatarPublicState());

  s.on('avatar-voice-input', (payload) => {
    const addr = s.handshake?.address || '';
    const isSockLoopback = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    if (!isSockLoopback) return;
    if (loadPerfSettings().avatar !== true) return;
    if (readAvatarVoiceSourceRaw() !== 'local-mic') return;
    if (!payload || typeof payload !== 'object') return;
    const db = Number(payload.db);
    if (!Number.isFinite(db)) return;
    processAvatarVoiceDb(db);
  });
});

// ── REBIND HELPERS ──────────────────────────────────────
function disconnectLanSockets() {
  for (const [, socket] of io.sockets.sockets) {
    const addr = socket.handshake?.address || '';
    if (addr !== '127.0.0.1' && addr !== '::1' && addr !== '::ffff:127.0.0.1') {
      socket.disconnect(true);
    }
  }
}

let isRebinding = false;
let pendingRebindAddr = null;

function rebindServer(addr) {
  if (isRebinding) {
    pendingRebindAddr = addr;
    return;
  }
  isRebinding = true;
  pendingRebindAddr = null;

  const finish = () => {
    isRebinding = false;
    if (pendingRebindAddr) {
      const nextAddr = pendingRebindAddr;
      pendingRebindAddr = null;
      rebindServer(nextAddr);
    }
  };

  const doListen = () => {
    const onErr = (err) => {
      console.error(`[rebind] listen error on ${addr}:${PORT}:`, err.message);
      if (addr !== '127.0.0.1') {
        server.listen(PORT, '127.0.0.1', () => {
          console.log(`[rebind] Fallback to 127.0.0.1:${PORT}`);
          finish();
        });
      } else {
        finish();
      }
    };
    server.once('error', onErr);
    server.listen(PORT, addr, () => {
      server.removeListener('error', onErr);
      console.log(`[rebind] Listening on ${addr}:${PORT}`);
      finish();
    });
  };

  if (!server.listening) {
    doListen();
    return;
  }

  server.close(doListen);
  try { io.disconnectSockets(true); } catch {}
  for (const sock of activeSockets) {
    try { sock.destroy(); } catch {}
  }
  activeSockets.clear();
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

// ── START ────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const _lanInit = loadLanConfig();
const LISTEN_ADDR = _lanInit.enabled ? '0.0.0.0' : '127.0.0.1';
server.listen(PORT, LISTEN_ADDR, () => {
  __startupMarks.entryToListenMs = Date.now() - __T_ENTRY;
  __startupMarks.forkToListenMs = Date.now() - __T_FORK;
  __startupMarks.lazyModules = ['tiktok-live-connector', 'archiver', 'unzipper', 'obs-websocket-js', 'youtube-live', 'donations', 'avatar'];
  console.log('[startup] ' + JSON.stringify(__startupMarks));
  console.log(`KSK Server | port:${PORT} | listen:${LISTEN_ADDR} | media:${MEDIA_DIR} | ffmpeg:${hasFfmpeg}`);
  setImmediate(() => {
    maybeAutoConnectObsWs();
    maybeAutoConnectYouTube();
    if (loadPerfSettings().donations === true) {
      syncDonationsToElectron(true, loadDonationSettings());
    }
  });
});

function cleanupObsOnExit() {
  obsConnectSeq++;
  obsManualDisconnect = true;
  clearObsTimers();
  if (obsClient) {
    try { if (typeof obsClient.removeAllListeners === 'function') obsClient.removeAllListeners(); } catch {}
    try { obsClient.disconnect(); } catch {}
    obsClient = null;
  }
}
function cleanupYouTubeOnExit() {
  ytConnectSeq++;
  if (ytClient) {
    try { if (typeof ytClient.removeAllListeners === 'function') ytClient.removeAllListeners(); } catch {}
    try { ytClient.disconnect(); } catch {}
    ytClient = null;
  }
}
function cleanupDonationsOnExit() {
  _donationRateWindows.clear();
  _donationDedupKeys.clear();
  _donationTriggerCooldowns.clear();
}
process.on('exit', () => {
  cleanupObsOnExit();
  cleanupYouTubeOnExit();
  cleanupDonationsOnExit();
  cleanupAvatarOnExit();
});