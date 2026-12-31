const { app, BrowserWindow, Tray, Menu, shell, nativeImage, dialog, ipcMain, globalShortcut, session } = require('electron');
const path = require('path');
const { fork } = require('child_process');
const os = require('os');
const fs = require('fs');

// ── SINGLE INSTANCE LOCK ─────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }

// ── USER DATA PATHS ──────────────────────────────────────
const USER_DATA  = app.getPath('userData');
const ASSETS_DIR = path.join(USER_DATA, 'assets');
const THUMBS_DIR = path.join(USER_DATA, 'thumbs');
const TEXT_DIR   = path.join(USER_DATA, 'assets', 'text');
const LOG_FILE   = path.join(USER_DATA, 'app.log');
const CONFIG_FILE = path.join(USER_DATA, 'config.json');

[ASSETS_DIR, THUMBS_DIR, TEXT_DIR].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// ── CONFIG ───────────────────────────────────────────────
function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}
function saveConfig(cfg) {
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2)); } catch {}
}

// ── LOGGING ─────────────────────────────────────────────
const logStream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  logStream.write(line + '\n');
}

// ── PERF SETTINGS ──────────────────────────────────────
const PERF_FILE = path.join(USER_DATA, 'perf_settings.json');
const PERF_DEFAULTS = { tiktok: true, overlay: true, shortcuts: true, thumbs: true, obsWebsocket: false, youtube: false, donations: false, avatar: false, disableGpu: false, unloadWindowOnTray: true };
function loadPerfSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PERF_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...PERF_DEFAULTS };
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

// Optional low-RAM mode: must run before app.whenReady().
const _startupPerf = loadPerfSettings();
if (_startupPerf.disableGpu === true) {
  app.disableHardwareAcceleration();
}
// Allow loopback AudioContext (Avatar local mic auto-resume) without requiring a fresh user gesture per page.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ── STATE ───────────────────────────────────────────────
let mainWindow = null;
let overlayWin = null;
let overlayEditMode = false;
let tray = null;
let serverProcess = null;
let serverStartupFailed = false;
let serverEaddrInUse = false;
let serverListening = false;
let mainPageLoaded = false;
let tryLoadTimer = null;
const PORT = 3000;
let shortcutsEnabled = false; // default OFF

function isServerAlive() {
  return Boolean(serverProcess && serverProcess.exitCode === null && !serverProcess.killed && !serverStartupFailed);
}

function clearTryLoadTimer() {
  if (tryLoadTimer) {
    clearTimeout(tryLoadTimer);
    tryLoadTimer = null;
  }
}

function scheduleTryLoad(attempts = 0) {
  clearTryLoadTimer();
  if (!mainWindow || mainWindow.isDestroyed() || mainPageLoaded || serverStartupFailed) return;
  tryLoadTimer = setTimeout(() => {
    tryLoadTimer = null;
    tryLoad(attempts);
  }, attempts === 0 ? 0 : 250);
}

function tryLoad(attempts = 0) {
  if (!mainWindow || mainWindow.isDestroyed() || mainPageLoaded || serverStartupFailed) return;
  if (!isServerAlive()) return;
  if (!serverListening) {
    if (attempts > 0 && attempts % 20 === 0) {
      log(`Waiting for server to start (${Math.round(attempts * 0.25)}s elapsed)...`);
    }
    scheduleTryLoad(attempts + 1);
    return;
  }
  const http = require('http');
  const req = http.get(`http://127.0.0.1:${PORT}/`, (res) => {
    res.resume();
    if (!mainWindow || mainWindow.isDestroyed() || mainPageLoaded || serverStartupFailed || !serverListening) return;
    log(`Server ready (attempt ${attempts})`);
    mainWindow.loadURL(`http://127.0.0.1:${PORT}/`).then(() => {
      log('Page loaded successfully');
    }).catch(err => {
      log(`loadURL error: ${err.message}`);
    });
  });
  req.on('error', () => {
    if (isServerAlive() && !mainPageLoaded) scheduleTryLoad(attempts + 1);
  });
  req.setTimeout(1000, () => req.destroy());
}

const VIRTUAL_ADAPTER_RE = /(vethernet|wsl|hyper-v|virtualbox|vbox|vmware|vmnet|docker|tailscale|zerotier|wireguard|nordlynx|openvpn|radmin|hamachi|loopback|teredo|isatap|\bvpn\b|\btun\d*|\btap\d*)/i;

function getSelectedLanIp() {
  try {
    const raw = fs.readFileSync(path.join(USER_DATA, 'lan_access.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed?.selectedIp === 'string' && parsed.selectedIp ? parsed.selectedIp : null;
  } catch {
    return null;
  }
}

function getLocalIP() {
  const nets = os.networkInterfaces();
  const raw = [];
  const isPrivateLan = ip =>
    ip.startsWith('192.168.') ||
    ip.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        raw.push({
          name,
          address: net.address,
          isVirtual: VIRTUAL_ADAPTER_RE.test(name),
          isPrivate: isPrivateLan(net.address),
          isLinkLocal: net.address.startsWith('169.254.')
        });
      }
    }
  }
  const nonLinkLocal = raw.filter(a => !a.isLinkLocal);
  const pool = nonLinkLocal.length ? nonLinkLocal : raw;
  const rank = a => {
    let score = 0;
    if (!a.isVirtual) score += 100;
    if (a.isPrivate) score += 50;
    if (a.address.startsWith('192.168.')) score += 20;
    if (/wi-?fi|wlan|wireless/i.test(a.name)) score += 10;
    else if (/ethernet/i.test(a.name)) score += 5;
    return score;
  };
  pool.sort((a, b) => rank(b) - rank(a));
  const selectedIp = getSelectedLanIp();
  if (selectedIp && pool.some(a => a.address === selectedIp)) return selectedIp;
  return pool[0] ? pool[0].address : 'localhost';
}

function killServerProcess() {
  if (!serverProcess) return;
  try { serverProcess.kill(); } catch {}
  serverProcess = null;
  serverListening = false;
}

// ── START SERVER ─────────────────────────────────────────
function startServer() {
  serverStartupFailed = false;
  serverEaddrInUse = false;
  serverListening = false;

  const cfg = loadConfig();
  const assetsDir = cfg.assetsDir || ASSETS_DIR;

  const serverPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar', 'server.js')
    : path.join(__dirname, '..', 'server.js');

  log(`=== Stream Kit AIO starting ===`);
  log(`Version: ${app.getVersion()}`);
  log(`Platform: ${process.platform}`);
  log(`User data: ${USER_DATA}`);
  log(`Local IP: ${getLocalIP()}`);
  log(`Starting server: ${serverPath}`);

  serverProcess = fork(serverPath, [], {
    cwd: USER_DATA,
    env: {
      ...process.env,
      PORT: String(PORT),
      USER_DATA_DIR: USER_DATA,
      ASSETS_DIR_OVERRIDE: assetsDir,
      ELECTRON: '1',
      KSK_FORK_T0: String(Date.now()),
    },
    silent: true,
  });

  serverProcess.on('error', err => {
    log(`Server fork error: ${err.message}`);
    if (!app.isQuitting && !serverStartupFailed) {
      serverStartupFailed = true;
      clearTryLoadTimer();
      dialog.showErrorBox('Server Gagal Start', `Server gagal dijalankan: ${err.message}\n\nLog: ${LOG_FILE}`);
      app.isQuitting = true;
      app.quit();
    }
  });

  serverProcess.stdout.on('data', d => {
    const msg = d.toString().trim();
    if (msg.includes('KSK Server | port:')) {
      serverListening = true;
      if (mainWindow && !mainWindow.isDestroyed() && !mainPageLoaded) {
        scheduleTryLoad(0);
      }
    }
    log(`[server] ${msg}`);
  });
  serverProcess.stderr.on('data', d => {
    const msg = d.toString().trim();
    if (msg.includes('EADDRINUSE')) serverEaddrInUse = true;
    log(`[server:err] ${msg}`);
  });
  serverProcess.on('message', msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'lan-ip-changed') {
      rebuildTrayMenu();
    } else if (msg.type === 'donations-sync') {
      reconcileDonationWindows(msg.perfEnabled === true, msg.settings || null, msg.forceReload === true);
    } else if (msg.type === 'donations-reconnect') {
      reconnectDonationPlatform(typeof msg.platform === 'string' ? msg.platform : 'all');
    }
  });
  serverProcess.on('exit', code => {
    log(`Server exited: ${code}`);
    serverProcess = null;
    serverListening = false;
    if (!app.isQuitting && code !== 0) {
      serverStartupFailed = true;
      const detail = serverEaddrInUse
        ? `Port ${PORT} sedang dipakai proses lain (kemungkinan node server.js atau instance Stream Kit AIO lama).\nTutup proses tersebut lalu buka ulang aplikasi.\n\nLog: ${LOG_FILE}`
        : `Server gagal berjalan (kode keluar ${code}).\n\nLog: ${LOG_FILE}`;
      dialog.showErrorBox('Server Gagal Start', detail);
      app.isQuitting = true;
      app.quit();
    }
  });
}

// ── WINDOW ───────────────────────────────────────────────
function createWindow() {
  Menu.setApplicationMenu(null);
  const cfg = loadConfig();
  const bgColor = cfg.theme === 'light' ? '#EDE9F8' : '#0A0518';
  mainWindow = new BrowserWindow({
    width: 1200, height: 720, minWidth: 800, minHeight: 560,
    title: 'Stream Kit AIO',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: bgColor,

    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });
  

  mainPageLoaded = false;
  clearTryLoadTimer();
  if (serverListening) {
    mainWindow.loadURL(`http://127.0.0.1:${PORT}/`).catch(err => {
      log(`reopen loadURL error: ${err.message}`);
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'public', 'loading.html')).catch(err => {
      log(`loading.html error: ${err.message}`);
    });
    tryLoadTimer = setTimeout(() => {
      tryLoadTimer = null;
      tryLoad(0);
    }, 250);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const proto = new URL(url).protocol;
      if (proto === 'http:' || proto === 'https:') shell.openExternal(url);
    } catch {}
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    try {
      const parsed = new URL(url);
      const allowed = parsed.origin === `http://127.0.0.1:${PORT}` || parsed.origin === `http://localhost:${PORT}`;
      if (!allowed) {
        e.preventDefault();
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') shell.openExternal(url);
      }
    } catch { e.preventDefault(); }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const curUrl = mainWindow.webContents.getURL();
    const isAppUrl = curUrl.startsWith(`http://127.0.0.1:${PORT}/`) || curUrl.startsWith(`http://localhost:${PORT}/`);
    if (isAppUrl) {
      mainPageLoaded = true;
      clearTryLoadTimer();
      if (!mainWindow.isVisible()) mainWindow.show();
      log('Window shown (did-finish-load)');
    } else {
      log('Loading screen ready');
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
      log('Window shown (loading)');
    }
  });
  mainWindow.on('close', e => {
    if (!app.isQuitting) {
      e.preventDefault();
      if (shouldKeepMainWindowAliveOnTray()) {
        mainWindow.hide();
      } else {
        log('Main window unloaded to tray (RAM saver)');
        mainWindow.destroy();
      }
    }
  });
  mainWindow.on('closed', () => {
    clearTryLoadTimer();
    mainPageLoaded = false;
    mainWindow = null;
  });

  // Debug: log any page load errors
  mainWindow.webContents.on('did-fail-load', (e, code, desc, url) => {
    log(`did-fail-load: code=${code} desc=${desc} url=${url}`);
    // Retry loading after a short delay if it failed
    if (code !== -3) { // -3 = aborted (intentional), skip retry
      setTimeout(() => {
        log('Retrying loadURL after failure...');
        mainWindow.loadURL(`http://127.0.0.1:${PORT}/`).catch(err => {
          log(`Retry loadURL error: ${err.message}`);
        });
      }, 2000);
    }
  });

  mainWindow.webContents.on('console-message', (e, level, msg) => {
    if (level >= 2) log(`[renderer] ${msg}`);
  });
}

// ── TRAY ────────────────────────────────────────────────
function readAvatarVoiceSource() {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'avatar_settings.json'), 'utf8'));
    if (parsed && parsed.voiceSource === 'local-mic') return 'local-mic';
  } catch {}
  return 'obs-ws';
}

function shouldKeepMainWindowAliveOnTray() {
  const perf = loadPerfSettings();
  if (perf.unloadWindowOnTray === false) return true;
  if (shortcutsEnabled === true) return true;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const curPath = new URL(mainWindow.webContents.getURL()).pathname;
      if (perf.avatar === true && readAvatarVoiceSource() === 'local-mic') {
        return true;
      }
      if (curPath === '/live' || curPath === '/tiktok' || curPath === '/tiktok.html') {
        const parsed = JSON.parse(fs.readFileSync(path.join(USER_DATA, 'tiktok_settings.json'), 'utf8'));
        if (parsed && parsed.alertAudio && parsed.alertAudio.localMonitor === true) return true;
      }
    }
  } catch {}
  return false;
}

function showOrCreateMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  } else {
    createWindow();
  }
}

function createTray() {
  const iconPaths = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'build', 'icon.ico'),
  ];

  let icon = nativeImage.createEmpty();
  for (const p of iconPaths) {
    if (fs.existsSync(p)) {
      try {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) { icon = img.resize({ width: 16, height: 16 }); break; }
      } catch(e) { log(`Icon load failed: ${e.message}`); }
    }
  }

  tray = new Tray(icon);
  tray.setToolTip('Stream Kit AIO');
  tray.on('double-click', () => showOrCreateMainWindow());
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const ip = getLocalIP();
  const scLabel = shortcutsEnabled ? '⌨ Shortcut: ON  — Klik untuk matikan' : '⌨ Shortcut: OFF — Klik untuk aktifkan';
  const menu = Menu.buildFromTemplate([
    { label: 'Stream Kit AIO', enabled: false },
    { type: 'separator' },
    { label: '🏠 Buka Dashboard', click: () => showOrCreateMainWindow() },
    { label: '🌐 Buka UI di Browser', click: () => shell.openExternal(`http://127.0.0.1:${PORT}/`) },
    { label: '🎮 Buka Deck View', click: () => shell.openExternal(`http://127.0.0.1:${PORT}/deck.html`) },
    { type: 'separator' },
    { label: scLabel, click: () => toggleShortcutsFromTray() },
    { label: overlayWin ? '💬 Chat Overlay: ON  — Klik untuk tutup' : '💬 Chat Overlay: OFF — Klik untuk buka', click: () => { toggleOverlay(); rebuildTrayMenu(); } },
    { type: 'separator' },
    { label: `🌐 ${ip}:${PORT}`, enabled: false },
    { type: 'separator' },
    { label: '📋 Lihat Log', click: () => shell.openPath(LOG_FILE) },
    { label: '📂 Folder Data', click: () => shell.openPath(USER_DATA) },
    { label: '📝 Folder Counter', click: () => shell.openPath(TEXT_DIR) },
    { type: 'separator' },
    { label: '❌ Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
}

function toggleShortcutsFromTray() {
  shortcutsEnabled = !shortcutsEnabled;
  rebuildTrayMenu();
  // Broadcast ke semua window (deck.html & index.html)
  BrowserWindow.getAllWindows().forEach(win => {
    win.webContents.send('shortcut-state-changed', shortcutsEnabled);
  });
  log(`Shortcut toggled from tray: ${shortcutsEnabled}`);
}


// ── IN-GAME CHAT OVERLAY WINDOW ─────────────────────────
let overlayBoundsSaveTimer = null;

function normalizeOverlayBounds(ig) {
  const src = ig && typeof ig === 'object' ? ig : {};
  const x = Number.isFinite(src.x) ? Math.round(src.x) : 30;
  const y = Number.isFinite(src.y) ? Math.round(src.y) : 30;
  const width = (Number.isFinite(src.width) && src.width >= 200 && src.width <= 4000) ? Math.round(src.width) : 380;
  const height = (Number.isFinite(src.height) && src.height >= 140 && src.height <= 4000) ? Math.round(src.height) : 450;
  return { x, y, width, height };
}

function loadOverlayBounds() {
  try {
    const TT_FILE = path.join(USER_DATA, 'tiktok_settings.json');
    const data = JSON.parse(fs.readFileSync(TT_FILE, 'utf8'));
    return normalizeOverlayBounds(data.inGameOverlay);
  } catch { return normalizeOverlayBounds(null); }
}

function scheduleSaveOverlayBounds() {
  if (overlayBoundsSaveTimer) clearTimeout(overlayBoundsSaveTimer);
  overlayBoundsSaveTimer = setTimeout(() => {
    overlayBoundsSaveTimer = null;
    saveOverlayBounds();
  }, 150);
}

function saveOverlayBounds() {
  if (overlayBoundsSaveTimer) {
    clearTimeout(overlayBoundsSaveTimer);
    overlayBoundsSaveTimer = null;
  }
  if (!overlayWin || overlayWin.isDestroyed()) return;
  try {
    const b = overlayWin.getBounds();
    const TT_FILE = path.join(USER_DATA, 'tiktok_settings.json');
    let data = {};
    try { data = JSON.parse(fs.readFileSync(TT_FILE, 'utf8')); } catch {}
    if (!data.inGameOverlay || typeof data.inGameOverlay !== 'object') data.inGameOverlay = {};
    data.inGameOverlay.x = Math.round(b.x);
    data.inGameOverlay.y = Math.round(b.y);
    data.inGameOverlay.width = Math.round(b.width);
    data.inGameOverlay.height = Math.round(b.height);
    fs.writeFileSync(TT_FILE, JSON.stringify(data, null, 2));
  } catch (e) { log('saveOverlayBounds error: ' + e.message); }
}

function getOverlayStatesPayload() {
  const chatOverlay = Boolean(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible());
  const donationOverlay = Boolean(
    (donationPopupWin && !donationPopupWin.isDestroyed() && donationPopupWin.isVisible()) ||
    DONATION_PLATFORMS.some(p => donationEmbedWins[p] && !donationEmbedWins[p].win.isDestroyed() && donationEmbedWins[p].win.isVisible())
  );
  return { chatOverlay, donationOverlay };
}

function broadcastOverlayStates() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('overlay-state-changed', getOverlayStatesPayload());
    } catch {}
  }
}

function createOverlayWindow(startInEditMode = false) {
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (startInEditMode && !overlayEditMode) toggleOverlayEditMode();
    overlayWin.focus();
    return;
  }
  const bounds = loadOverlayBounds();
  overlayWin = new BrowserWindow({
    width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y,
    minWidth: 200, minHeight: 140,
    transparent: true, frame: false, alwaysOnTop: true,
    skipTaskbar: true, resizable: true, focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  overlayEditMode = false;
  overlayWin.setIgnoreMouseEvents(true, { forward: true });
  overlayWin.loadURL(`http://127.0.0.1:${PORT}/overlay-chat.html`);
  if (startInEditMode) {
    overlayWin.webContents.once('did-finish-load', () => {
      if (overlayWin && !overlayWin.isDestroyed() && !overlayEditMode) toggleOverlayEditMode();
    });
  }
  overlayWin.on('move', () => scheduleSaveOverlayBounds());
  overlayWin.on('resize', () => scheduleSaveOverlayBounds());
  overlayWin.on('moved', () => saveOverlayBounds());
  overlayWin.on('resized', () => {
    saveOverlayBounds();
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.webContents.send('overlay-resized');
  });
  overlayWin.on('close', () => saveOverlayBounds());
  overlayWin.on('closed', () => {
    if (overlayBoundsSaveTimer) {
      clearTimeout(overlayBoundsSaveTimer);
      overlayBoundsSaveTimer = null;
    }
    overlayWin = null;
    overlayEditMode = false;
    broadcastOverlayStates();
  });
  log('Overlay window created');
  broadcastOverlayStates();
}

function toggleOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) {
    saveOverlayBounds();
    overlayWin.close();
    overlayWin = null;
    overlayEditMode = false;
    log('Overlay closed');
    broadcastOverlayStates();
  } else {
    if (!loadPerfSettings().overlay) { log('Overlay disabled in perf settings'); return; }
    createOverlayWindow(false);
  }
}

function toggleOverlayEditMode() {
  if (!overlayWin || overlayWin.isDestroyed()) {
    if (!loadPerfSettings().overlay) { log('Overlay disabled in perf settings'); return; }
    createOverlayWindow(true);
    return;
  }
  overlayEditMode = !overlayEditMode;
  if (overlayEditMode) {
    overlayWin.setIgnoreMouseEvents(false);
    overlayWin.setFocusable(true);
    overlayWin.focus();
    overlayWin.webContents.send('overlay-edit-mode', true);
    log('Overlay edit mode ON');
  } else {
    saveOverlayBounds();
    overlayWin.setIgnoreMouseEvents(true, { forward: true });
    overlayWin.setFocusable(false);
    overlayWin.webContents.send('overlay-edit-mode', false);
    log('Overlay edit mode OFF');
  }
}

// ── HARDENED DONATIONS WINDOWS (SAWERIA & SOCIABUZZ) ─────
const DONATION_SETTINGS_FILE = path.join(USER_DATA, 'donation_settings.json');
const DONATION_PLATFORMS = ['saweria', 'sociabuzz'];
const DONATION_EMBED_PARTITION = 'ksk-donations-embed';
const DONATION_BRIDGE_PARTITION = 'ksk-donations-bridge';
const DONATION_RATE_WINDOW_MS = 5000;
const DONATION_RATE_MAX = 10;
const DONATION_DEDUP_MAX = 500;
const DONATION_DEDUP_TTL_MS = 4000;
const DONATION_EMBED_BASE_CSS = 'html,body{overflow:hidden!important;background:transparent!important;}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important;}';
const DONATION_EDIT_CSS = 'html,body{outline:2px dashed #f59e0b!important;outline-offset:-2px!important;-webkit-app-region:drag!important;cursor:move!important;}body::before{content:"EDIT MODE — Ctrl+Shift+J";position:fixed;top:0;left:0;right:0;z-index:2147483647;padding:3px 8px;background:rgba(180,83,9,.92);color:#fff;font:700 10px/1.2 sans-serif;text-align:center;-webkit-app-region:drag;cursor:move;}';

let _donationUtils = null;
let donationPerfActive = false;
let donationSettingsCache = null;
let donationShortcutsRegistered = false;
let donationEditMode = false;
let donationPopupWin = null;
let donationPopupBoundsTimer = null;
let donationEmbedWins = { saweria: null, sociabuzz: null }; // { win, url, editCssKey, boundsTimer }
let donationBridgeWins = { saweria: null, sociabuzz: null }; // { win, url, failCount }
let donationPartitionsConfigured = false;
const donationRateWindows = new Map();
const donationDedupKeys = new Map();
const donationRuntimeStatus = {
  saweria: { state: 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
  sociabuzz: { state: 'idle', health: 'ok', effectiveMode: 'off', fallbackRecommended: false, fallbackActive: false, errorCode: null },
};

function getDonationUtils() {
  if (!_donationUtils) {
    const modPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar', 'lib', 'donation-utils.js')
      : path.join(__dirname, '..', 'lib', 'donation-utils.js');
    _donationUtils = require(modPath);
  }
  return _donationUtils;
}

function sendDonationStatusToServer() {
  if (!serverProcess || serverProcess.killed || serverProcess.exitCode !== null) return;
  try {
    serverProcess.send({
      type: 'donation-runtime-status',
      status: donationRuntimeStatus,
    });
  } catch {}
}

function configureDonationPartitions() {
  if (donationPartitionsConfigured) return;
  donationPartitionsConfigured = true;
  for (const part of [DONATION_EMBED_PARTITION, DONATION_BRIDGE_PARTITION]) {
    const sess = session.fromPartition(part);
    sess.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    if (typeof sess.setPermissionCheckHandler === 'function') {
      sess.setPermissionCheckHandler(() => false);
    }
  }
}

function isAllowedDonationNav(platform, rawUrl) {
  try {
    return getDonationUtils().validateDonationUrl(platform, rawUrl).ok === true;
  } catch {
    return false;
  }
}

function attachExternalNavGuards(win, platform) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, navUrl) => {
    if (!isAllowedDonationNav(platform, navUrl)) {
      e.preventDefault();
    }
  });
  win.webContents.on('will-redirect', (e, navUrl) => {
    if (!isAllowedDonationNav(platform, navUrl)) {
      e.preventDefault();
    }
  });
}

function saveDonationBoundsToDisk(kind, bounds) {
  const safeBounds = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(200, Math.min(4000, Math.round(bounds.width))),
    height: Math.max(120, Math.min(4000, Math.round(bounds.height))),
  };
  if (donationSettingsCache && typeof donationSettingsCache === 'object') {
    if (kind === 'popup') {
      donationSettingsCache.popupBounds = safeBounds;
    } else if (kind === 'saweria' || kind === 'sociabuzz') {
      if (!donationSettingsCache[kind] || typeof donationSettingsCache[kind] !== 'object') {
        donationSettingsCache[kind] = {};
      }
      donationSettingsCache[kind].bounds = safeBounds;
    }
  }
  if (serverProcess && !serverProcess.killed && serverProcess.exitCode === null) {
    try {
      serverProcess.send({ type: 'donation-bounds-update', kind, bounds: safeBounds });
      return;
    } catch {}
  }
  try {
    const raw = fs.readFileSync(DONATION_SETTINGS_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.schemaVersion !== 'number') {
      return;
    }
    if (kind === 'popup') {
      data.popupBounds = safeBounds;
    } else if (kind === 'saweria' || kind === 'sociabuzz') {
      if (!data[kind] || typeof data[kind] !== 'object') data[kind] = {};
      data[kind].bounds = safeBounds;
    } else {
      return;
    }
    const tmpFile = `${DONATION_SETTINGS_FILE}.tmp.${process.pid}.${Date.now()}`;
    const json = JSON.stringify(data, null, 2);
    fs.writeFileSync(tmpFile, json);
    try {
      fs.renameSync(tmpFile, DONATION_SETTINGS_FILE);
    } catch {
      try { fs.unlinkSync(tmpFile); } catch {}
      fs.writeFileSync(DONATION_SETTINGS_FILE, json);
    }
  } catch {}
}

function destroyDonationEntry(map, platform) {
  const entry = map[platform];
  if (!entry) return;
  map[platform] = null;
  if (entry.boundsTimer) {
    clearTimeout(entry.boundsTimer);
    entry.boundsTimer = null;
  }
  try {
    if (entry.win && !entry.win.isDestroyed()) {
      entry.win.destroy();
    }
  } catch {}
  broadcastOverlayStates();
}

function destroyDonationPopup() {
  if (donationPopupBoundsTimer) {
    clearTimeout(donationPopupBoundsTimer);
    donationPopupBoundsTimer = null;
  }
  if (donationPopupWin) {
    const w = donationPopupWin;
    donationPopupWin = null;
    try {
      if (!w.isDestroyed()) w.destroy();
    } catch {}
  }
  broadcastOverlayStates();
}

function syncDonationShortcuts(shouldRegister) {
  if (shouldRegister && !donationShortcutsRegistered) {
    try {
      globalShortcut.register('Ctrl+Shift+D', () => toggleDonationOverlay());
      globalShortcut.register('Ctrl+Shift+J', () => toggleDonationOverlayEditMode());
      donationShortcutsRegistered = true;
      log('Registered Ctrl+Shift+D / Ctrl+Shift+J for donations overlay');
    } catch (e) {
      log('Failed to register donation shortcuts: ' + e.message);
    }
  } else if (!shouldRegister && donationShortcutsRegistered) {
    try { globalShortcut.unregister('Ctrl+Shift+D'); } catch {}
    try { globalShortcut.unregister('Ctrl+Shift+J'); } catch {}
    donationShortcutsRegistered = false;
    log('Unregistered donation shortcuts');
  }
}

function createOfficialEmbedWindow(platform, cfg) {
  configureDonationPartitions();
  const bounds = getDonationUtils().normalizeBounds(cfg.bounds, { x: 40, y: platform === 'saweria' ? 40 : 120, width: 640, height: 500 });
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 200,
    minHeight: 120,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
      partition: DONATION_EMBED_PARTITION,
      preload: undefined,
    },
  });
  attachExternalNavGuards(win, platform);
  win.setIgnoreMouseEvents(true, { forward: true });

  const entry = { win, url: cfg.overlayUrl, editCssKey: null, boundsTimer: null };
  donationEmbedWins[platform] = entry;

  const scheduleSave = () => {
    if (entry.boundsTimer) clearTimeout(entry.boundsTimer);
    entry.boundsTimer = setTimeout(() => {
      entry.boundsTimer = null;
      if (!win.isDestroyed()) saveDonationBoundsToDisk(platform, win.getBounds());
    }, 150);
  };
  win.on('move', scheduleSave);
  win.on('resize', scheduleSave);
  win.on('moved', () => { if (!win.isDestroyed()) saveDonationBoundsToDisk(platform, win.getBounds()); });
  win.on('resized', () => { if (!win.isDestroyed()) saveDonationBoundsToDisk(platform, win.getBounds()); });
  win.on('closed', () => {
    if (entry.boundsTimer) { clearTimeout(entry.boundsTimer); entry.boundsTimer = null; }
    if (donationEmbedWins[platform] === entry) donationEmbedWins[platform] = null;
    broadcastOverlayStates();
  });

  donationRuntimeStatus[platform] = {
    ...donationRuntimeStatus[platform],
    state: 'connecting',
    health: 'ok',
    effectiveMode: 'official_embed',
    fallbackRecommended: false,
    errorCode: null,
  };
  sendDonationStatusToServer();
  broadcastOverlayStates();

  win.webContents.on('did-finish-load', () => {
    if (donationEmbedWins[platform] !== entry) return;
    win.webContents.insertCSS(DONATION_EMBED_BASE_CSS).catch(() => {});
    donationRuntimeStatus[platform] = {
      ...donationRuntimeStatus[platform],
      state: 'ready',
      health: 'ok',
      effectiveMode: 'official_embed',
      errorCode: null,
    };
    sendDonationStatusToServer();
    log(`[donations] platform=${platform} mode=official_embed status=ready`);
  });
  win.webContents.on('did-fail-load', (_e, code) => {
    if (code === -3 || donationEmbedWins[platform] !== entry) return;
    donationRuntimeStatus[platform] = {
      ...donationRuntimeStatus[platform],
      state: 'failed',
      health: 'failed',
      effectiveMode: 'official_embed',
      errorCode: `LOAD_${code}`,
    };
    sendDonationStatusToServer();
  });

  win.loadURL(cfg.overlayUrl).catch(() => {});
}

function handleBridgeFailure(platform, entry, errorCode) {
  if (donationBridgeWins[platform] !== entry) return;
  entry.failCount += 1;
  if (entry.failCount < 2) {
    donationRuntimeStatus[platform] = {
      ...donationRuntimeStatus[platform],
      state: 'degraded',
      health: 'degraded',
      effectiveMode: 'local_bridge',
      fallbackRecommended: true,
      errorCode,
    };
    sendDonationStatusToServer();
    return;
  }
  const cfg = donationSettingsCache && donationSettingsCache[platform];
  if (cfg && cfg.autoFallbackToEmbed === true && isAllowedDonationNav(platform, cfg.overlayUrl)) {
    destroyDonationEntry(donationBridgeWins, platform);
    donationRuntimeStatus[platform] = {
      state: 'connecting',
      health: 'ok',
      effectiveMode: 'official_embed',
      fallbackRecommended: false,
      fallbackActive: true,
      errorCode: null,
    };
    createOfficialEmbedWindow(platform, cfg);
    log(`[donations] platform=${platform} auto-fallback=official_embed`);
    return;
  }
  donationRuntimeStatus[platform] = {
    ...donationRuntimeStatus[platform],
    state: 'failed',
    health: 'failed',
    effectiveMode: 'local_bridge',
    fallbackRecommended: true,
    errorCode,
  };
  sendDonationStatusToServer();
}

function createLocalBridgeWindow(platform, cfg) {
  configureDonationPartitions();
  const win = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    focusable: false,
    width: 400,
    height: 300,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
      partition: DONATION_BRIDGE_PARTITION,
      preload: path.join(__dirname, 'preload-donation-bridge.js'),
    },
  });
  attachExternalNavGuards(win, platform);
  // Force mute BEFORE loadURL so hidden bridge never produces duplicate audio.
  win.webContents.setAudioMuted(true);

  const entry = { win, url: cfg.overlayUrl, failCount: 0 };
  donationBridgeWins[platform] = entry;

  donationRuntimeStatus[platform] = {
    ...donationRuntimeStatus[platform],
    state: 'connecting',
    health: 'ok',
    effectiveMode: 'local_bridge',
    fallbackRecommended: false,
    fallbackActive: false,
    errorCode: null,
  };
  sendDonationStatusToServer();

  win.webContents.on('did-finish-load', () => {
    if (donationBridgeWins[platform] !== entry) return;
    entry.failCount = 0;
    donationRuntimeStatus[platform] = {
      ...donationRuntimeStatus[platform],
      state: 'ready',
      health: 'ok',
      effectiveMode: 'local_bridge',
      fallbackRecommended: false,
      errorCode: null,
    };
    sendDonationStatusToServer();
    log(`[donations] platform=${platform} mode=local_bridge status=ready`);
  });
  win.webContents.on('did-fail-load', (_e, code) => {
    if (code === -3) return;
    handleBridgeFailure(platform, entry, `LOAD_${code}`);
  });
  win.webContents.on('render-process-gone', () => {
    handleBridgeFailure(platform, entry, 'RENDER_CRASH');
  });
  win.on('closed', () => {
    if (donationBridgeWins[platform] === entry) donationBridgeWins[platform] = null;
  });

  win.loadURL(cfg.overlayUrl).catch(() => {});
}

function createDonationPopupWindow(boundsRaw, startInEditMode = false) {
  if (donationPopupWin && !donationPopupWin.isDestroyed()) {
    if (startInEditMode && !donationEditMode) toggleDonationOverlayEditMode();
    return;
  }
  const bounds = getDonationUtils().normalizeBounds(boundsRaw, { x: 420, y: 32, width: 440, height: 180 });
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 200,
    minHeight: 120,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  donationPopupWin = win;
  const localOrigin = `http://127.0.0.1:${PORT}`;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => {
    try {
      if (new URL(url).origin !== localOrigin) e.preventDefault();
    } catch { e.preventDefault(); }
  });
  win.webContents.on('will-redirect', (e, url) => {
    try {
      if (new URL(url).origin !== localOrigin) e.preventDefault();
    } catch { e.preventDefault(); }
  });
  win.setIgnoreMouseEvents(true, { forward: true });

  const scheduleSave = () => {
    if (donationPopupBoundsTimer) clearTimeout(donationPopupBoundsTimer);
    donationPopupBoundsTimer = setTimeout(() => {
      donationPopupBoundsTimer = null;
      if (!win.isDestroyed()) saveDonationBoundsToDisk('popup', win.getBounds());
    }, 150);
  };
  win.on('move', scheduleSave);
  win.on('resize', scheduleSave);
  win.on('moved', () => { if (!win.isDestroyed()) saveDonationBoundsToDisk('popup', win.getBounds()); });
  win.on('resized', () => { if (!win.isDestroyed()) saveDonationBoundsToDisk('popup', win.getBounds()); });
  win.on('closed', () => {
    if (donationPopupBoundsTimer) { clearTimeout(donationPopupBoundsTimer); donationPopupBoundsTimer = null; }
    if (donationPopupWin === win) donationPopupWin = null;
    broadcastOverlayStates();
  });

  if (startInEditMode) {
    win.webContents.once('did-finish-load', () => {
      if (donationPopupWin === win && !win.isDestroyed() && donationEditMode) {
        win.webContents.send('donation-overlay-edit-mode', true);
      }
    });
  }
  win.loadURL(`${localOrigin}/overlay-donation.html`).catch(() => {});
  log('[donations] popup window created');
  broadcastOverlayStates();
}

function destroyAllDonationWindows() {
  for (const p of DONATION_PLATFORMS) {
    destroyDonationEntry(donationEmbedWins, p);
    destroyDonationEntry(donationBridgeWins, p);
  }
  destroyDonationPopup();
  donationEditMode = false;
  donationRateWindows.clear();
  donationDedupKeys.clear();
  broadcastOverlayStates();
}

// Single source of truth for donation window lifecycle (exclusive per platform).
function reconcileDonationWindows(perfEnabled, settings, forceReload = false) {
  donationPerfActive = perfEnabled === true;
  if (!donationPerfActive || !settings || typeof settings !== 'object') {
    syncDonationShortcuts(false);
    destroyAllDonationWindows();
    for (const p of DONATION_PLATFORMS) {
      donationRuntimeStatus[p] = {
        state: 'disabled',
        health: 'ok',
        effectiveMode: 'off',
        fallbackRecommended: false,
        fallbackActive: false,
        errorCode: null,
      };
    }
    sendDonationStatusToServer();
    broadcastOverlayStates();
    return;
  }

  donationSettingsCache = settings;
  const allowShortcuts = loadPerfSettings().overlay !== false;
  syncDonationShortcuts(allowShortcuts);

  let hasBridge = false;
  for (const p of DONATION_PLATFORMS) {
    const cfg = settings[p];
    const mode = cfg && cfg.mode;
    const urlValid = Boolean(cfg && cfg.overlayUrl && isAllowedDonationNav(p, cfg.overlayUrl));

    if (!urlValid || mode === 'off') {
      destroyDonationEntry(donationEmbedWins, p);
      destroyDonationEntry(donationBridgeWins, p);
      donationRuntimeStatus[p] = {
        state: 'idle',
        health: 'ok',
        effectiveMode: 'off',
        fallbackRecommended: false,
        fallbackActive: false,
        errorCode: null,
      };
      continue;
    }

    if (mode === 'official_embed') {
      destroyDonationEntry(donationBridgeWins, p);
      const existing = donationEmbedWins[p];
      if (forceReload || !existing || existing.win.isDestroyed() || existing.url !== cfg.overlayUrl) {
        destroyDonationEntry(donationEmbedWins, p);
        createOfficialEmbedWindow(p, cfg);
      } else {
        const b = getDonationUtils().normalizeBounds(cfg.bounds, { x: 40, y: p === 'saweria' ? 40 : 120, width: 640, height: 500 });
        const cur = existing.win.getBounds();
        if (cur.width !== b.width || cur.height !== b.height) {
          existing.win.setSize(b.width, b.height);
        }
      }
      continue;
    }

    if (mode === 'local_bridge') {
      hasBridge = true;
      destroyDonationEntry(donationEmbedWins, p);
      const existing = donationBridgeWins[p];
      if (forceReload || !existing || existing.win.isDestroyed() || existing.url !== cfg.overlayUrl) {
        destroyDonationEntry(donationBridgeWins, p);
        createLocalBridgeWindow(p, cfg);
      }
    }
  }

  if (hasBridge && settings.inGameDisplay === 'separate_window') {
    if (!donationPopupWin || donationPopupWin.isDestroyed()) {
      createDonationPopupWindow(settings.popupBounds, donationEditMode);
    }
  } else {
    destroyDonationPopup();
  }
  sendDonationStatusToServer();
  broadcastOverlayStates();
}

function reconnectDonationPlatform(platform) {
  if (!donationPerfActive || !donationSettingsCache) return;
  const targets = platform === 'saweria' || platform === 'sociabuzz' ? [platform] : DONATION_PLATFORMS;
  for (const p of targets) {
    destroyDonationEntry(donationEmbedWins, p);
    destroyDonationEntry(donationBridgeWins, p);
  }
  reconcileDonationWindows(true, donationSettingsCache);
}

function toggleDonationOverlay() {
  if (!donationPerfActive) return;
  const hasAnyWindow = Boolean(
    (donationPopupWin && !donationPopupWin.isDestroyed()) ||
    DONATION_PLATFORMS.some(p => donationEmbedWins[p] && !donationEmbedWins[p].win.isDestroyed())
  );
  if (hasAnyWindow) {
    for (const p of DONATION_PLATFORMS) {
      const e = donationEmbedWins[p];
      if (e && !e.win.isDestroyed()) {
        if (e.win.isVisible()) e.win.hide();
        else e.win.showInactive();
      }
    }
    if (donationPopupWin && !donationPopupWin.isDestroyed()) {
      if (donationPopupWin.isVisible()) donationPopupWin.hide();
      else donationPopupWin.showInactive();
    }
    broadcastOverlayStates();
    return;
  }
  if (donationSettingsCache && donationSettingsCache.inGameDisplay === 'separate_window') {
    createDonationPopupWindow(donationSettingsCache.popupBounds, false);
  }
}

async function toggleDonationOverlayEditMode() {
  if (!donationPerfActive) return;
  donationEditMode = !donationEditMode;
  for (const p of DONATION_PLATFORMS) {
    const e = donationEmbedWins[p];
    if (!e || e.win.isDestroyed()) continue;
    if (donationEditMode) {
      e.win.setIgnoreMouseEvents(false);
      e.win.setFocusable(true);
      e.win.show();
      e.win.focus();
      try {
        if (!e.editCssKey) {
          e.editCssKey = await e.win.webContents.insertCSS(DONATION_EDIT_CSS);
        }
      } catch {}
    } else {
      saveDonationBoundsToDisk(p, e.win.getBounds());
      if (e.editCssKey) {
        try { await e.win.webContents.removeInsertedCSS(e.editCssKey); } catch {}
        e.editCssKey = null;
      }
      e.win.setIgnoreMouseEvents(true, { forward: true });
      e.win.setFocusable(false);
    }
  }
  if (donationPopupWin && !donationPopupWin.isDestroyed()) {
    if (donationEditMode) {
      donationPopupWin.setIgnoreMouseEvents(false);
      donationPopupWin.setFocusable(true);
      donationPopupWin.show();
      donationPopupWin.focus();
      donationPopupWin.webContents.send('donation-overlay-edit-mode', true);
    } else {
      saveDonationBoundsToDisk('popup', donationPopupWin.getBounds());
      donationPopupWin.setIgnoreMouseEvents(true, { forward: true });
      donationPopupWin.setFocusable(false);
      donationPopupWin.webContents.send('donation-overlay-edit-mode', false);
    }
  }
}

ipcMain.on('donation-bridge-event', (event, data) => {
  if (!donationPerfActive || !data || typeof data !== 'object') return;
  const platform = data.platform;
  if (platform !== 'saweria' && platform !== 'sociabuzz') return;
  const entry = donationBridgeWins[platform];
  if (!entry || entry.win.isDestroyed() || event.sender !== entry.win.webContents) return;
  const cfg = donationSettingsCache && donationSettingsCache[platform];
  if (!cfg || cfg.mode !== 'local_bridge') return;

  const rawText = typeof data.rawText === 'string' ? data.rawText.trim() : '';
  const fingerprint = typeof data.fingerprint === 'string' ? data.fingerprint.trim() : '';
  if (!rawText || rawText.length > 600 || !fingerprint || fingerprint.length > 128) return;

  const now = Date.now();
  const times = (donationRateWindows.get(platform) || []).filter(ts => now - ts < DONATION_RATE_WINDOW_MS);
  if (times.length >= DONATION_RATE_MAX) {
    donationRateWindows.set(platform, times);
    return;
  }
  let seen = donationDedupKeys.get(platform);
  if (!seen) {
    seen = new Map();
    donationDedupKeys.set(platform, seen);
  }
  const exp = Number(seen.get(fingerprint)) || 0;
  if (exp > now) return;
  seen.set(fingerprint, now + DONATION_DEDUP_TTL_MS);
  while (seen.size > DONATION_DEDUP_MAX) {
    const oldest = seen.keys().next().value;
    seen.delete(oldest);
  }
  times.push(now);
  donationRateWindows.set(platform, times);

  if (serverProcess && !serverProcess.killed && serverProcess.exitCode === null) {
    try {
      serverProcess.send({
        type: 'donation-event',
        payload: { platform, rawText, fingerprint, ts: now },
      });
      log(`[donations] bridge event forwarded platform=${platform}`);
    } catch {}
  }
});

// ── GLOBAL SHORTCUT ──────────────────────────────────────
const registeredDeckShortcuts = new Set();
const RESERVED_OVERLAY_SHORTCUTS = new Set([
  'ctrl+shift+o',
  'ctrl+shift+p',
  'ctrl+shift+d',
  'ctrl+shift+j',
  'commandorcontrol+shift+o',
  'commandorcontrol+shift+p',
  'commandorcontrol+shift+d',
  'commandorcontrol+shift+j'
]);
const ALLOWED_SHORTCUT_ACTION_TYPES = new Set([
  'card',
  'tab',
  'counter_inc',
  'counter_dec',
  'counter_res'
]);

ipcMain.on('register-shortcuts', (event, shortcuts) => {
  for (const combo of registeredDeckShortcuts) {
    try { globalShortcut.unregister(combo); } catch {}
  }
  registeredDeckShortcuts.clear();

  if (!shortcuts || !Array.isArray(shortcuts)) return;

  const MAX_SHORTCUTS = 100;
  shortcuts.slice(0, MAX_SHORTCUTS).forEach(sc => {
    if (!sc || typeof sc.combo !== 'string' || !sc.combo.trim() || sc.combo.length > 50) return;
    const normalizedCombo = sc.combo.trim().toLowerCase();
    if (RESERVED_OVERLAY_SHORTCUTS.has(normalizedCombo)) return;

    let safeAction = null;
    if (typeof sc.action === 'string' && sc.action.length > 0 && sc.action.length <= 200) {
      safeAction = sc.action;
    } else if (
      sc.action &&
      typeof sc.action === 'object' &&
      ALLOWED_SHORTCUT_ACTION_TYPES.has(sc.action.type) &&
      typeof sc.action.target === 'string' &&
      sc.action.target.length > 0 &&
      sc.action.target.length <= 200
    ) {
      safeAction = { type: sc.action.type, target: sc.action.target };
    }
    if (!safeAction) return;

    try {
      const ok = globalShortcut.register(sc.combo, () => {
        if (mainWindow) {
          mainWindow.webContents.send('shortcut-triggered', safeAction);
        }
      });
      if (ok) registeredDeckShortcuts.add(sc.combo);
    } catch (err) {
      log(`Gagal register shortcut: ${sc.combo}`);
    }
  });
});
// ── IPC ──────────────────────────────────────────────────
// Renderer beritahu main saat user toggle shortcut
ipcMain.on('set-shortcut-enabled', (event, enabled) => {
  shortcutsEnabled = !!enabled;
  rebuildTrayMenu();
  // Broadcast ke window lain
  BrowserWindow.getAllWindows().forEach(win => {
    if (win.webContents !== event.sender) {
      win.webContents.send('shortcut-state-changed', shortcutsEnabled);
    }
  });
  log(`Shortcut set from renderer: ${shortcutsEnabled}`);
});

ipcMain.on('open-text-folder', () => {
  if (!fs.existsSync(TEXT_DIR)) fs.mkdirSync(TEXT_DIR, { recursive: true });
  shell.openPath(TEXT_DIR);
});
ipcMain.handle('get-config', () => loadConfig());
const ALLOWED_CONFIG_VALIDATORS = {
  theme: (v) => v === 'dark' || v === 'light',
};
ipcMain.handle('save-config', (e, cfg) => {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return { ok: false, error: 'Invalid config' };
  const current = loadConfig();
  const safe = { ...current };
  for (const [key, validate] of Object.entries(ALLOWED_CONFIG_VALIDATORS)) {
    if (Object.prototype.hasOwnProperty.call(cfg, key)) {
      if (!validate(cfg[key])) return { ok: false, error: `Invalid value for ${key}` };
      safe[key] = cfg[key];
    }
  }
  saveConfig(safe);
  return { ok: true };
});
ipcMain.handle('choose-folder', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'], title: 'Pilih Folder Assets' });
  if (r.canceled) return null;
  const chosen = r.filePaths[0];
  const current = loadConfig();
  current.assetsDir = chosen;
  saveConfig(current);
  return chosen;
});
ipcMain.handle('get-local-ip', () => getLocalIP());
ipcMain.handle('get-overlay-states', () => getOverlayStatesPayload());
ipcMain.on('toggle-overlay', () => toggleOverlay());
ipcMain.on('toggle-overlay-edit', () => toggleOverlayEditMode());
ipcMain.on('toggle-donation-overlay', () => toggleDonationOverlay());
ipcMain.on('toggle-donation-overlay-edit', () => toggleDonationOverlayEditMode());
ipcMain.on('set-donation-overlay-bounds', (e, bounds) => {
  if (!donationPopupWin || donationPopupWin.isDestroyed() || !bounds || typeof bounds !== 'object') return;
  const cur = donationPopupWin.getBounds();
  const width = (Number.isFinite(bounds.width) && bounds.width >= 200 && bounds.width <= 4000) ? Math.round(bounds.width) : cur.width;
  const height = (Number.isFinite(bounds.height) && bounds.height >= 120 && bounds.height <= 4000) ? Math.round(bounds.height) : cur.height;
  if (bounds.x === undefined && bounds.y === undefined) {
    donationPopupWin.setSize(width, height);
    if (bounds.final) saveDonationBoundsToDisk('popup', donationPopupWin.getBounds());
    else {
      if (donationPopupBoundsTimer) clearTimeout(donationPopupBoundsTimer);
      donationPopupBoundsTimer = setTimeout(() => {
        donationPopupBoundsTimer = null;
        if (donationPopupWin && !donationPopupWin.isDestroyed()) saveDonationBoundsToDisk('popup', donationPopupWin.getBounds());
      }, 150);
    }
    return;
  }
  const x = Number.isFinite(bounds.x) ? Math.round(bounds.x) : cur.x;
  const y = Number.isFinite(bounds.y) ? Math.round(bounds.y) : cur.y;
  donationPopupWin.setBounds({ x, y, width, height });
  saveDonationBoundsToDisk('popup', donationPopupWin.getBounds());
});
ipcMain.on('set-overlay-bounds', (e, bounds) => {
  if (!overlayWin || overlayWin.isDestroyed() || !bounds || typeof bounds !== 'object') return;
  const cur = overlayWin.getBounds();
  const width = (Number.isFinite(bounds.width) && bounds.width >= 200 && bounds.width <= 4000) ? Math.round(bounds.width) : cur.width;
  const height = (Number.isFinite(bounds.height) && bounds.height >= 140 && bounds.height <= 4000) ? Math.round(bounds.height) : cur.height;
  if (bounds.x === undefined && bounds.y === undefined) {
    overlayWin.setSize(width, height);
    if (bounds.final) saveOverlayBounds();
    else scheduleSaveOverlayBounds();
    return;
  }
  const x = Number.isFinite(bounds.x) ? Math.round(bounds.x) : cur.x;
  const y = Number.isFinite(bounds.y) ? Math.round(bounds.y) : cur.y;
  overlayWin.setBounds({ x, y, width, height });
  saveOverlayBounds();
});

// ── SECOND INSTANCE ──────────────────────────────────────
app.on('second-instance', () => {
  showOrCreateMainWindow();
});

// ── APP EVENTS ───────────────────────────────────────────
let defaultMediaPermConfigured = false;
function configureDefaultSessionPermissions() {
  if (defaultMediaPermConfigured) return;
  defaultMediaPermConfigured = true;
  try {
    const defaultSess = session.defaultSession;
    defaultSess.setPermissionRequestHandler((wc, permission, cb, details) => {
      try {
        if (mainWindow && !mainWindow.isDestroyed() && wc === mainWindow.webContents) {
          const reqUrl = (details && (details.requestingUrl || details.securityOrigin)) || wc.getURL() || '';
          const parsedUrl = new URL(reqUrl);
          const origin = parsedUrl.origin;
          const curPath = parsedUrl.pathname;
          const isLoopbackOrigin = origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}`;
          const isAudioSettingsPath = curPath === '/' || curPath === '/index.html' || curPath === '/avatar' || curPath === '/avatar.html';
          if (isLoopbackOrigin && (permission === 'clipboard-sanitized-write' || permission === 'clipboard-write' || permission === 'speaker-selection')) {
            return cb(true);
          }
          if (permission === 'media' && isLoopbackOrigin && (loadPerfSettings().avatar === true || isAudioSettingsPath)) {
            return cb(true);
          }
        }
      } catch {}
      cb(false);
    });
  } catch (e) {
    log('Failed to configure default session permission handler: ' + e.message);
  }
}

app.whenReady().then(() => {
  log(`Hardware acceleration: ${_startupPerf.disableGpu ? 'DISABLED (low-RAM mode)' : 'ENABLED'}`);
  configureDefaultSessionPermissions();
  startServer(); createWindow(); createTray();
  const perf = loadPerfSettings();
  try {
    if (perf.overlay !== false) {
      globalShortcut.register('Ctrl+Shift+O', () => toggleOverlay());
      log('Registered Ctrl+Shift+O for overlay toggle');
      globalShortcut.register('Ctrl+Shift+P', () => toggleOverlayEditMode());
      log('Registered Ctrl+Shift+P for overlay edit mode');
    } else {
      log('Overlay shortcuts skipped (disabled in perf settings)');
    }
  } catch(e) { log('Failed to register overlay shortcuts: ' + e.message); }
});
app.on('window-all-closed', e => e.preventDefault());
app.on('before-quit', () => { saveOverlayBounds(); syncDonationShortcuts(false); destroyAllDonationWindows(); killServerProcess(); logStream.end(); });
app.on('will-quit', () => {
  syncDonationShortcuts(false);
  destroyAllDonationWindows();
  killServerProcess();
  globalShortcut.unregisterAll();
});
process.on('exit', () => killServerProcess());
process.on('SIGINT', () => { app.isQuitting = true; killServerProcess(); app.quit(); });
process.on('SIGTERM', () => { app.isQuitting = true; killServerProcess(); app.quit(); });