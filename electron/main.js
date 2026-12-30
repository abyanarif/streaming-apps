const { app, BrowserWindow, Tray, Menu, shell, nativeImage, dialog, ipcMain, globalShortcut } = require('electron');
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
const PERF_DEFAULTS = { tiktok: true, overlay: true, shortcuts: true, thumbs: true, obsWebsocket: false, youtube: false };
function loadPerfSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PERF_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...PERF_DEFAULTS };
    return { ...PERF_DEFAULTS, ...parsed, obsWebsocket: parsed.obsWebsocket === true, youtube: parsed.youtube === true };
  } catch {
    return { ...PERF_DEFAULTS };
  }
}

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
    if (msg && msg.type === 'lan-ip-changed') {
      rebuildTrayMenu();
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
      preload: path.join(__dirname, 'preload.js'),
    },
    show: false,
  });
  

  mainPageLoaded = false;
  clearTryLoadTimer();
  mainWindow.loadFile(path.join(__dirname, '..', 'public', 'loading.html')).catch(err => {
    log(`loading.html error: ${err.message}`);
  });
  tryLoadTimer = setTimeout(() => {
    tryLoadTimer = null;
    tryLoad(0);
  }, 250);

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
  mainWindow.on('close', e => { if (!app.isQuitting) { e.preventDefault(); mainWindow.hide(); } });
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
  tray.on('double-click', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); });
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const ip = getLocalIP();
  const scLabel = shortcutsEnabled ? '⌨ Shortcut: ON  — Klik untuk matikan' : '⌨ Shortcut: OFF — Klik untuk aktifkan';
  const menu = Menu.buildFromTemplate([
    { label: 'Stream Kit AIO', enabled: false },
    { type: 'separator' },
    { label: '🏠 Buka Dashboard', click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } else createWindow(); } },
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
  });
  log('Overlay window created');
}

function toggleOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) {
    saveOverlayBounds();
    overlayWin.close();
    overlayWin = null;
    overlayEditMode = false;
    log('Overlay closed');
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

// ── GLOBAL SHORTCUT ──────────────────────────────────────
const registeredDeckShortcuts = new Set();
const RESERVED_OVERLAY_SHORTCUTS = new Set([
  'ctrl+shift+o',
  'ctrl+shift+p',
  'commandorcontrol+shift+o',
  'commandorcontrol+shift+p'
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
ipcMain.on('toggle-overlay', () => toggleOverlay());
ipcMain.on('toggle-overlay-edit', () => toggleOverlayEditMode());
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
  if (mainWindow) { if (!mainWindow.isVisible()) mainWindow.show(); mainWindow.focus(); }
});

// ── APP EVENTS ───────────────────────────────────────────
app.whenReady().then(() => {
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
app.on('before-quit', () => { saveOverlayBounds(); killServerProcess(); logStream.end(); });
app.on('will-quit', () => {
  killServerProcess();
  globalShortcut.unregisterAll();
});
process.on('exit', () => killServerProcess());
process.on('SIGINT', () => { app.isQuitting = true; killServerProcess(); app.quit(); });
process.on('SIGTERM', () => { app.isQuitting = true; killServerProcess(); app.quit(); });