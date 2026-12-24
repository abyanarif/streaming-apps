const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { execFile, execFileSync } = require('child_process');
let TikTokLiveConnection;
const tiktokReady = import('tiktok-live-connector').then(mod => {
  TikTokLiveConnection = mod.TikTokLiveConnection || mod.default?.TikTokLiveConnection || mod.default;
});

const app = express();
const server = http.createServer(app);
const io = new Server(server);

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
const COUNTER_META      = path.join(BASE_DIR, 'counters.json');
const DECK_SETTINGS_FILE = path.join(BASE_DIR, 'deck_settings.json');
const SB_SETTINGS_FILE  = path.join(BASE_DIR, 'soundboard_settings.json');
const TT_SETTINGS_FILE  = path.join(BASE_DIR, 'tiktok_settings.json');
const STATS_FILE        = path.join(BASE_DIR, 'stats.json');
const PERF_FILE         = path.join(BASE_DIR, 'perf_settings.json');

// Bikin folder kalau belum ada
[MEDIA_DIR, THUMB_DIR, TEXT_DIR].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

console.log(`[paths] base=${BASE_DIR}`);
console.log(`[paths] media=${MEDIA_DIR}`);
console.log(`[paths] mode=${IS_ELECTRON ? 'electron' : 'standalone'}`);

// ── MIDDLEWARE ───────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));

// Static files — public folder ada di __dirname (folder app, bukan AppData)
// Di dev mode (non-packaged), selalu pakai __dirname
// Di packaged mode, pakai app.asar
const IS_PACKAGED = IS_ELECTRON && process.resourcesPath && !process.resourcesPath.includes('node_modules');
const APP_PATH = IS_PACKAGED
  ? path.join(process.resourcesPath, 'app.asar')
  : __dirname;

app.use(express.static(path.join(APP_PATH, 'public')));
app.use('/lang', express.static(path.join(APP_PATH, 'lang')));
app.get('/ksk-ui.js', (req, res) =>
  res.sendFile(path.join(APP_PATH, 'ksk-ui.js'))
);

// Route shortcuts
app.get('/customdeck', (req, res) => res.sendFile(path.join(__dirname, 'public', 'customdeck.html')));
app.get('/soundboard', (req, res) => res.sendFile(path.join(__dirname, 'public', 'soundboard.html')));
app.get('/tiktok', (req, res) => res.sendFile(path.join(__dirname, 'public', 'tiktok.html')));

// Assets dari folder data user
app.use('/assets', express.static(MEDIA_DIR));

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

// ── FFMPEG CHECK ─────────────────────────────────────────
let hasFfmpeg = false;
try {
  execFileSync('ffmpeg', ['-version'], { timeout: 3000 });
  hasFfmpeg = true;
  console.log('ffmpeg: available');
} catch {
  console.log('ffmpeg: not available — video thumbnails disabled');
}

// ── MULTER ───────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, MEDIA_DIR),
  filename: (req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._\-]/g, '_');
    cb(null, safe);
  }
});
const upload = multer({ storage, limits: { fileSize: 500 * 1024 * 1024 } });

// ── MEDIA API ────────────────────────────────────────────
app.get('/api/media', (req, res) => {
  try {
    const meta = loadMeta();
    const exts = ['.jpg','.jpeg','.png','.gif','.webp','.mp4','.webm','.mov','.mp3','.wav','.ogg'];
    const files = fs.readdirSync(MEDIA_DIR)
      .filter(f => !f.startsWith('_') && exts.includes(path.extname(f).toLowerCase()))
      .map(f => {
        const stat = fs.statSync(path.join(MEDIA_DIR, f));
        return { name: f, size: stat.size, mtime: stat.mtime, settings: meta[f] || null };
      });
    res.json(files);
  } catch(e) { console.error(e); res.json([]); }
});

app.post('/upload', upload.any(), (req, res) => {
  if (!req.files || !req.files.length) return res.status(400).json({ ok: false, error: 'No files' });
  console.log('Uploaded:', req.files.map(f => f.filename));
  res.json({ ok: true, files: req.files.map(f => f.filename) });
});

app.post('/api/media/:filename/settings', (req, res) => {
  const filename = decodeURIComponent(req.params.filename);
  const meta = loadMeta();
  meta[filename] = req.body;
  res.json({ ok: saveMeta(meta) });
});

app.delete('/api/media/:filename', (req, res) => {
  try {
    const filename = decodeURIComponent(req.params.filename);
    const fp = path.join(MEDIA_DIR, filename);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
    const tp = path.join(THUMB_DIR, filename + '.jpg');
    if (fs.existsSync(tp)) fs.unlinkSync(tp);
    const meta = loadMeta();
    delete meta[filename];
    saveMeta(meta);
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// ── THUMBNAIL ────────────────────────────────────────────
app.get('/api/thumb/:filename', (req, res) => {
  const filename = decodeURIComponent(req.params.filename);
  const videoPath = path.join(MEDIA_DIR, filename);
  const thumbPath = path.join(THUMB_DIR, filename + '.jpg');

  if (!fs.existsSync(videoPath)) return res.status(404).end();
  if (fs.existsSync(thumbPath)) return res.sendFile(thumbPath);
  if (!hasFfmpeg) return res.status(503).end();
  if (!loadPerfSettings().thumbs) return res.status(503).json({disabled:true});

  execFile('ffmpeg', [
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
  incrementTrigger();
  const filename = decodeURIComponent(req.params.filename);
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
  if (!filename.replace('.txt','')) return res.status(400).json({ ok: false, error: 'Nama tidak valid' });
  const filepath = path.join(TEXT_DIR, filename);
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
  const filename = path.basename(decodeURIComponent(req.params.filename));
  const filepath = path.join(TEXT_DIR, filename);
  if (!fs.existsSync(filepath)) return res.status(404).json({ ok: false });
  try { res.json({ ok: true, value: fs.readFileSync(filepath, 'utf8').trim() }); }
  catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/counters/:filename/value', (req, res) => {
  const filename = path.basename(decodeURIComponent(req.params.filename));
  const filepath = path.join(TEXT_DIR, filename);
  if (!fs.existsSync(filepath)) return res.status(404).json({ ok: false });
  const { value } = req.body || {};
  try { fs.writeFileSync(filepath, String(value ?? '0'), 'utf8'); res.json({ ok: true }); }
  catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// Atomic counter op — server baca file, hitung, tulis, emit socket
app.post('/api/counters/:filename/op', (req, res) => {
  const filename = path.basename(decodeURIComponent(req.params.filename));
  const filepath = path.join(TEXT_DIR, filename);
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
  const filename = path.basename(decodeURIComponent(req.params.filename));
  const filepath = path.join(TEXT_DIR, filename);
  try {
    if (fs.existsSync(filepath)) fs.unlinkSync(filepath);
    saveCounterMeta(loadCounterMeta().filter(c => c.filename !== filename));
    res.json({ ok: true });
  } catch(e) { res.status(500).json({ ok: false, error: e.message }); }
});

// ── DECK SETTINGS ────────────────────────────────────────
function loadDeckSettings() {
  try { return JSON.parse(fs.readFileSync(DECK_SETTINGS_FILE, 'utf8')); } catch { return null; }
}
function saveDeckSettings(data) {
  try { fs.writeFileSync(DECK_SETTINGS_FILE, JSON.stringify(data, null, 2)); return true; }
  catch(e) { console.error('saveDeckSettings failed:', e.message); return false; }
}

app.get('/api/deck-settings', (req, res) => res.json(loadDeckSettings() || {}));
app.post('/api/deck-settings', (req, res) => {
  const ok = saveDeckSettings(req.body);
  if (ok) io.emit('deck-settings-updated', req.body);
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
const ttSpamMap = new Map();

function loadTTSettings() {
  try { return JSON.parse(fs.readFileSync(TT_SETTINGS_FILE, 'utf8')); }
  catch { return { username:'', autoConnect:false, chatOverlay:{enabled:true,maxMessages:15,fontSize:14,opacity:0.85,canvasW:1920,canvasH:1080,x:30,y:690,w:420,h:360}, commands:{}, gifts:{}, followAlert:{enabled:true,sound:'',animation:'pop',message:'Terima kasih {user}!'}, spamGuard:{enabled:true,cooldownMs:5000,maxPerMinute:10}, inGameOverlay:{enabled:false,opacity:0.7,fontSize:14,x:30,y:30,width:380,height:450} }; }
}
function saveTTSettings(data) {
  try { fs.writeFileSync(TT_SETTINGS_FILE, JSON.stringify(data, null, 2)); return true; }
  catch(e) { console.error('saveTTSettings failed:', e.message); return false; }
}

function ttUser(d) {
  const u = d?.user || {};
  return { nickname: u.nickname||u.displayId||'Anonymous', uniqueId: u.displayId||'', profilePic: u.avatarLarge?.urlList?.[0]||u.avatarThumb?.urlList?.[0]||'' };
}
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

function processTTCommand(data, settings) {
  const comment = (data.content || '').trim();
  if (!comment.startsWith('!')) return;
  const cmd = comment.split(/\s+/)[0].toLowerCase();
  const mapping = settings.commands[cmd];
  if (!mapping) return;
  const u = ttUser(data);
  if (isSpamBlocked(u.uniqueId, settings)) {
    io.emit('tiktok-spam-blocked', { user: u.uniqueId, command: cmd });
    return;
  }
  if (mapping.action === 'trigger' && mapping.target) {
    const meta = loadMeta();
    incrementTrigger();
    io.emit('show-media', { filename: mapping.target, ...(meta[mapping.target] || {}), _ttUser: u.nickname });
    io.emit('tiktok-cmd-triggered', { user: u.nickname, command: cmd, target: mapping.target });
  } else if (mapping.action === 'random_meme') {
    try {
      const exts = ['.mp3','.wav','.ogg','.mp4','.webm','.mov','.jpg','.jpeg','.png','.gif','.webp'];
      const files = fs.readdirSync(MEDIA_DIR).filter(f => !f.startsWith('_') && exts.includes(path.extname(f).toLowerCase()));
      if (files.length) {
        const pick = files[Math.floor(Math.random() * files.length)];
        const meta = loadMeta();
        incrementTrigger();
        io.emit('show-media', { filename: pick, ...(meta[pick] || {}), _ttUser: u.nickname });
        io.emit('tiktok-cmd-triggered', { user: u.nickname, command: cmd, target: pick });
      }
    } catch {}
  }
}

function processTTGift(data, settings) {
  const u = ttUser(data);
  const gName = ttGiftName(data);
  io.emit('tiktok-gift', {
    user: u.nickname, userId: u.uniqueId, profilePic: u.profilePic,
    giftName: gName, giftId: data.giftId, diamonds: data.extendedGiftInfo?.diamondCount||0,
    repeatCount: data.repeatCount||1, repeatEnd: !!data.repeatEnd
  });
  const mapping = settings.gifts[gName];
  if (!mapping) return;
  if (data.repeatCount > 1 && !data.repeatEnd) return;
  if (mapping.action === 'trigger' && mapping.target) {
    const meta = loadMeta();
    incrementTrigger();
    io.emit('show-media', { filename: mapping.target, ...(meta[mapping.target] || {}), _ttUser: u.nickname, _ttGift: gName });
  }
}

async function connectTikTok(username) {
  await tiktokReady;
  return new Promise((resolve, reject) => {
    if (ttConnection) { try { ttConnection.disconnect(); } catch {} ttConnection = null; }
    ttConnected = false; ttRoomInfo = null;
    const clean = username.replace(/^@/, '');
    ttUsername = clean;

    ttConnection = new TikTokLiveConnection(clean, {
      processInitialData: true, enableExtendedGiftInfo: true,
      enableWebsocketUpgrade: true, requestPollingIntervalMs: 2000,
    });

    ttConnection.connect().then(state => {
      ttConnected = true; ttRoomInfo = state;
      console.log(`[TikTok] Connected to ${clean} (room ${state.roomId})`);
      io.emit('tiktok-status', { connected:true, username:clean, roomId:state.roomId, viewers:state.viewerCount||0 });

      ttConnection.on('chat', d => {
        const settings = loadTTSettings();
        const u = ttUser(d);
        io.emit('tiktok-chat', { user:u.nickname, userId:u.uniqueId, comment:d.content||'', profilePic:u.profilePic });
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
            const meta = loadMeta();
            io.emit('show-media', { filename:settings.followAlert.sound, ...(meta[settings.followAlert.sound]||{}) });
          }
          io.emit('tiktok-follow-alert', {
            user:u.nickname,
            message:(settings.followAlert.message||'Terima kasih {user}!').replace('{user}', u.nickname),
            animation:settings.followAlert.animation||'pop'
          });
        }
      });

      ttConnection.on('like', d => {
        const u = ttUser(d);
        io.emit('tiktok-like', { user:u.nickname, userId:u.uniqueId, likeCount:d.count||0, totalLikes:d.total||0 });
      });

      ttConnection.on('roomUser', d => { io.emit('tiktok-viewers', { count:d.totalUser||d.total||0 }); });

      ttConnection.on('streamEnd', () => {
        ttConnected = false;
        io.emit('tiktok-status', { connected:false, reason:'stream_ended' });
        console.log('[TikTok] Stream ended');
      });

      ttConnection.on('disconnected', () => {
        ttConnected = false;
        io.emit('tiktok-status', { connected:false, reason:'disconnected' });
      });

      ttConnection.on('error', err => {
        console.error('[TikTok] Error:', err.message);
        io.emit('tiktok-error', { message:err.message });
      });

      resolve(state);
    }).catch(err => {
      ttConnected = false;
      console.error('[TikTok] Connect failed:', err.message);
      reject(err);
    });
  });
}

function disconnectTikTok() {
  if (ttConnection) { try { ttConnection.disconnect(); } catch {} ttConnection = null; }
  ttConnected = false; ttRoomInfo = null; ttSpamMap.clear();
  io.emit('tiktok-status', { connected:false, reason:'manual' });
}

app.get('/api/tiktok/settings', (req, res) => res.json(loadTTSettings()));
app.post('/api/tiktok/settings', (req, res) => {
  const current = loadTTSettings();
  const merged = { ...current, ...req.body };
  if (req.body.chatOverlay) merged.chatOverlay = { ...current.chatOverlay, ...req.body.chatOverlay };
  if (req.body.followAlert) merged.followAlert = { ...current.followAlert, ...req.body.followAlert };
  if (req.body.spamGuard) merged.spamGuard = { ...current.spamGuard, ...req.body.spamGuard };
  if (req.body.inGameOverlay) merged.inGameOverlay = { ...current.inGameOverlay, ...req.body.inGameOverlay };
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
    res.json({ ok:true, roomId:state.roomId, viewers:state.viewerCount||0 });
  } catch(e) { res.json({ ok:false, error:e.message }); }
});

app.post('/api/tiktok/disconnect', (req, res) => { disconnectTikTok(); res.json({ ok:true }); });

app.get('/api/tiktok/status', (req, res) => {
  res.json({ connected:ttConnected, username:ttUsername, roomId:ttRoomInfo?ttRoomInfo.roomId:null, viewers:ttRoomInfo?(ttRoomInfo.viewerCount||0):0 });
});

// ── LOCAL IP (untuk QR / phone connect) ─────────────────
const os = require('os');
app.get('/api/local-ip', (req, res) => {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        return res.json({ ip: net.address, port: PORT });
      }
    }
  }
  res.json({ ip: 'localhost', port: PORT });
});

// ── CONFIG API ──────────────────────────────────────────
const CONFIG_FILE = path.join(BASE_DIR, 'config.json');
function loadAppConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}
app.get('/api/config', (req, res) => res.json(loadAppConfig()));

// ── PERFORMANCE SETTINGS ────────────────────────────────
function loadPerfSettings() {
  try { return JSON.parse(fs.readFileSync(PERF_FILE, 'utf8')); }
  catch { return { tiktok: true, overlay: true, shortcuts: true, thumbs: true }; }
}
function savePerfSettingsFile(s) {
  try { fs.writeFileSync(PERF_FILE, JSON.stringify(s, null, 2)); return true; }
  catch { return false; }
}
app.get('/api/perf-settings', (req, res) => res.json(loadPerfSettings()));
app.post('/api/perf-settings', (req, res) => {
  const s = { ...loadPerfSettings(), ...req.body };
  savePerfSettingsFile(s);
  io.emit('perf-settings-updated', s);
  res.json({ ok: true });
});

// Choose folder — hanya works di Electron (via dialog)
app.post('/api/choose-folder', async (req, res) => {
  if (!IS_ELECTRON) return res.json({ ok: false, error: 'Only available in Electron' });
  // Kirim request ke Electron main process lewat IPC tidak bisa dari server
  // User harus pilih dari Settings di Electron window
  res.json({ ok: false, error: 'Use Electron Settings dialog' });
});

// ── BACKUP & RESTORE ────────────────────────────────────
const archiver = (() => { try { return require('archiver'); } catch { return null; } })();
const unzipper = (() => { try { return require('unzipper'); } catch { return null; } })();

app.get('/api/backup', (req, res) => {
  if (!archiver) return res.status(500).json({ ok: false, error: 'archiver not installed. Run: npm install archiver' });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = 'KSK-Backup-' + timestamp + '.zip';

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');

  const archive = archiver('zip', { zlib: { level: 5 } });
  archive.on('error', err => { console.error('Backup error:', err); res.status(500).end(); });
  archive.pipe(res);

  // Config files
  const configFiles = ['meta.json', 'counters.json', 'deck_settings.json', 'soundboard_settings.json', 'tiktok_settings.json', 'config.json'];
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

const restoreUpload = multer({ dest: path.join(BASE_DIR, '_restore_tmp'), limits: { fileSize: 2 * 1024 * 1024 * 1024 } });
app.post('/api/restore', restoreUpload.single('backup'), async (req, res) => {
  if (!unzipper) return res.status(500).json({ ok: false, error: 'unzipper not installed. Run: npm install unzipper' });
  if (!req.file) return res.status(400).json({ ok: false, error: 'No file uploaded' });

  const zipPath = req.file.path;
  try {
    const zip = await unzipper.Open.file(zipPath);
    let restoredFiles = 0;
    let restoredConfigs = 0;

    for (const entry of zip.files) {
      if (entry.type === 'Directory') continue;
      const rel = entry.path.replace(/\\/g, '/');

      if (rel.startsWith('config/')) {
        const fname = path.basename(rel);
        const allowed = ['meta.json', 'counters.json', 'deck_settings.json', 'soundboard_settings.json', 'tiktok_settings.json', 'config.json'];
        if (allowed.includes(fname)) {
          const dest = path.join(BASE_DIR, fname);
          const content = await entry.buffer();
          fs.writeFileSync(dest, content);
          restoredConfigs++;
        }
      } else if (rel.startsWith('assets/')) {
        const subPath = rel.slice('assets/'.length);
        if (!subPath) continue;
        const dest = path.join(MEDIA_DIR, subPath);
        const dir = path.dirname(dest);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const content = await entry.buffer();
        fs.writeFileSync(dest, content);
        restoredFiles++;
      } else if (rel.startsWith('thumbs/')) {
        const subPath = rel.slice('thumbs/'.length);
        if (!subPath) continue;
        const dest = path.join(THUMB_DIR, subPath);
        const content = await entry.buffer();
        fs.writeFileSync(dest, content);
      }
    }

    try { fs.unlinkSync(zipPath); } catch {}
    try { fs.rmdirSync(path.join(BASE_DIR, '_restore_tmp')); } catch {}

    res.json({ ok: true, restoredFiles, restoredConfigs });
  } catch(e) {
    try { fs.unlinkSync(zipPath); } catch {}
    console.error('Restore error:', e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── SOCKET ───────────────────────────────────────────────
io.on('connection', s => console.log('Client connected:', s.id));

// ── START ────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`KSK Server | port:${PORT} | media:${MEDIA_DIR} | ffmpeg:${hasFfmpeg}`);
});