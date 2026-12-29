/* dashboard.js — index.html page logic */

const socket = io();
window.socket = socket;

/* ── LUCIDE ICON HELPER ───────────────────────────────── */
function icon(name, cls) {
  return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="/icons/sprite.svg#${name}"/></svg>`;
}

/* ── ESCAPE HELPERS ───────────────────────────────────── */
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* ── TOAST ────────────────────────────────────────────── */
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  container.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

/* ── CLIPBOARD ────────────────────────────────────────── */
function cp(url) {
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Copied!'));
  else {
    const t = document.createElement('textarea');
    t.value = url;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    document.body.removeChild(t);
    toast('Copied!');
  }
}
function copyUrl() { cp(baseUrl + '/'); }

/* ── MODAL HELPERS (using <dialog>) ───────────────────── */
function openModal(id) {
  const el = document.getElementById(id);
  if (el && el.showModal) el.showModal();
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el && el.close) el.close();
}
document.addEventListener('click', (e) => {
  if (e.target.tagName === 'DIALOG' && e.target.classList.contains('modal')) {
    e.target.close();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const sc = document.getElementById('sc-tutor-overlay');
    if (sc) sc.remove();
  }
});

/* ── ELECTRON IPC ─────────────────────────────────────── */
if (window.kskElectron && window.kskElectron.onShortcutStateChanged) {
  window.kskElectron.onShortcutStateChanged((enabled) => {
    localStorage.setItem('shortcuts_enabled', String(enabled));
    updateScToggleUI(enabled);
  });
}

try {
  const _kskIdxChannel = new BroadcastChannel('ksk');
  _kskIdxChannel.onmessage = (e) => {
    if (e.data && e.data.type === 'shortcuts_toggle') {
      localStorage.setItem('shortcuts_enabled', String(e.data.enabled));
      updateScToggleUI(e.data.enabled);
    }
  };
} catch {}

if (window.kskElectron && window.kskElectron.onShortcutTriggered && !window._globalScInit) {
  window._globalScInit = true;
  window.kskElectron.onShortcutTriggered((action) => {
    if (action.type === 'card' || typeof action === 'string') {
      const target = typeof action === 'string' ? action : action.target;
      fetch('/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: target })
      }).catch(err => console.error(err));
      toast('Shortcut Triggered!');
    } else if (action.type && action.type.startsWith('counter_')) {
      const opMap = { counter_inc: 'inc', counter_dec: 'dec', counter_res: 'reset' };
      const op = opMap[action.type];
      if (!op) return;
      fetch('/api/counters/' + encodeURIComponent(action.target) + '/op', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op })
      }).catch(err => console.error(err));
    }
  });
}

/* ── SOCKET EVENTS ────────────────────────────────────── */
socket.on('show-media', () => { setTimeout(loadStats, 400); });
socket.on('tiktok-status', () => loadTTQuickStatus());
socket.on('tiktok-settings-updated', () => loadTTQuickStatus());
socket.on('perf-settings-updated', (s) => {
  if (s && typeof s === 'object') {
    const merged = { ...PERF_DEFAULTS, ...s };
    localStorage.setItem('perf_settings', JSON.stringify(merged));
    applyPerfToUI(merged);
    loadTTQuickStatus();
  }
});
socket.on('tiktok-viewers', d => {
  const panel = document.getElementById('tt-quick-panel');
  const el = document.getElementById('tt-quick-viewers');
  if (!el || !panel || !panel.classList.contains('live')) return;
  const count = Number(d && (d.count ?? d.viewers ?? d.viewerCount));
  if (!Number.isFinite(count)) return;
  el.classList.add('visible');
  el.querySelector('span').textContent = count;
});

/* ── BASE URL ─────────────────────────────────────────── */
let baseUrl = 'http://127.0.0.1:3000';
(async () => {
  try {
    const r = await fetch('/api/local-ip');
    const d = await r.json();
    baseUrl = 'http://' + d.ip + ':' + d.port;
    const urlDisp = document.getElementById('url-disp');
    if (urlDisp) urlDisp.textContent = d.ip + ':' + d.port;
    const phoneDisp = document.getElementById('phone-url-disp');
    if (phoneDisp) phoneDisp.textContent = baseUrl + '/deck.html';
  } catch {
    const urlDisp = document.getElementById('url-disp');
    if (urlDisp) urlDisp.textContent = '127.0.0.1:3000';
    const phoneDisp = document.getElementById('phone-url-disp');
    if (phoneDisp) phoneDisp.textContent = baseUrl + '/deck.html';
  }
})();

/* ── STATS ────────────────────────────────────────────── */
async function loadStats() {
  try {
    const r = await fetch('/api/media');
    const files = await r.json();
    const el = document.getElementById('stat-files');
    if (el) el.textContent = files.length;
    let bytes = 0;
    files.forEach(f => bytes += f.size || 0);
    const sizeEl = document.getElementById('stat-size');
    if (sizeEl) sizeEl.textContent = bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : (bytes / 1024).toFixed(0) + ' KB';
  } catch {}
  try {
    const rs = await fetch('/api/stats');
    const s = await rs.json();
    const el = document.getElementById('stat-triggers');
    if (el) el.textContent = (s.totalTriggers || 0).toLocaleString();
  } catch {}
}
loadStats();

/* ── CONNECT HELPERS ──────────────────────────────────── */
async function waitForServerReady(fetcher, retries = 8, delayMs = 250) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetcher();
      if (res) return res;
    } catch (e) {
      lastErr = e;
    }
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  if (lastErr) throw lastErr;
  return null;
}

window.addEventListener('ksk-lan-changed', () => loadLanState());
document.getElementById('dash-connect-card')?.addEventListener('click', (e) => {
  e.preventDefault();
  if (typeof KSK !== 'undefined' && KSK.openConnect) KSK.openConnect();
});

/* ── KD COUNTER ───────────────────────────────────────── */
async function loadKDCounters() {
  try {
    const r = await fetch('/api/counters');
    const counters = await r.json();
    renderKDList(counters);
  } catch { renderKDList([]); }
}

function renderKDList(counters) {
  const el = document.getElementById('kd-list');
  if (!counters.length) {
    el.innerHTML = '<div class="empty-state"><p>Belum ada counter. Buat yang pertama!</p></div>';
    return;
  }
  el.innerHTML = counters.map(c => {
    const fn_esc = escAttr(c.filename);
    return `<div class="kd-item">
      <div class="kd-dot"></div>
      <div class="flex-1">
        <div class="kd-name">${escHtml(c.name)}</div>
        <div class="kd-path">assets/text/${escHtml(c.filename)}</div>
      </div>
      <div class="kd-actions">
        <button class="kd-action kd-copy" data-fn="${fn_esc}" title="Copy path" aria-label="Copy path">${icon('copy')}</button>
        <button class="kd-action kd-open" data-fn="${fn_esc}" title="Open folder" aria-label="Open folder">${icon('folder-open')}</button>
        <button class="kd-action danger kd-del" data-fn="${fn_esc}" title="Delete" aria-label="Delete">${icon('trash-2')}</button>
      </div>
    </div>`;
  }).join('');
}

async function saveKDCounter() {
  const inp = document.getElementById('kd-name-inp');
  const name = inp.value.trim();
  const errEl = document.getElementById('kd-error');
  errEl.classList.remove('visible');
  if (!name) { errEl.textContent = 'Nama tidak boleh kosong!'; errEl.classList.add('visible'); return; }
  try {
    const r = await fetch('/api/counters', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const res = await r.json();
    if (!res.ok) { errEl.textContent = res.error || 'Gagal menyimpan.'; errEl.classList.add('visible'); return; }
    inp.value = '';
    loadKDCounters();
    toast('Counter "' + name + '" berhasil dibuat!');
  } catch (e) { errEl.textContent = 'Error: ' + e.message; errEl.classList.add('visible'); }
}

async function deleteKDCounter(filename) {
  if (!confirm('Hapus counter ini?')) return;
  try {
    await fetch('/api/counters/' + encodeURIComponent(filename), { method: 'DELETE' });
    loadKDCounters();
    toast('Counter dihapus.');
  } catch { toast('Gagal hapus counter'); }
}

async function copyCounterPath(filename) {
  try {
    const r = await fetch('/api/config');
    const cfg = await r.json();
    const base = cfg.assetsDir || 'AppData/Roaming/Stream Kit AIO/assets';
    const fullPath = base + '/text/' + filename;
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(fullPath);
      toast('Path copied!');
    } else { throw new Error(); }
  } catch {
    const relPath = 'assets/text/' + filename;
    cp(relPath);
    toast('Relative path copied!');
  }
}

function openCounterFolder(filename) {
  if (window.kskElectron) {
    window.kskElectron.openTextFolder();
  } else {
    toast('Folder: AppData/Roaming/Stream Kit AIO/assets/text/');
  }
}

function openKDSetup() {
  openModal('kd-modal');
  const errEl = document.getElementById('kd-error');
  if (errEl) errEl.classList.remove('visible');
  loadKDCounters();
}
function closeKDSetup() { closeModal('kd-modal'); }

loadKDCounters();
document.getElementById('kd-list').addEventListener('click', function (e) {
  const btn = e.target.closest('[data-fn]');
  if (!btn) return;
  const fn = btn.dataset.fn;
  if (btn.classList.contains('kd-copy')) copyCounterPath(fn);
  else if (btn.classList.contains('kd-open')) openCounterFolder(fn);
  else if (btn.classList.contains('kd-del')) deleteKDCounter(fn);
});

/* ── SETTINGS MODAL ───────────────────────────────────── */
function openSettings() { openModal('settings-modal'); loadSettingsState(); }
function closeSettings() { closeModal('settings-modal'); }

async function loadSettingsState() {
  try {
    let cfg;
    if (window.kskElectron) {
      cfg = await window.kskElectron.getConfig();
    } else {
      const r = await fetch('/api/config');
      cfg = await r.json();
    }
    const el = document.getElementById('assets-dir-disp');
    if (el) el.textContent = cfg.assetsDir || '(default: AppData)';
  } catch {}
  loadLanState();
}

async function loadLanState() {
  try {
    const r = await fetch('/api/lan-token');
    const d = await r.json();
    const toggle = document.getElementById('lan-toggle');
    const details = document.getElementById('lan-details');
    if (!toggle || !details) return;
    toggle.checked = !!d.enabled;
    if (d.enabled && d.token) {
      const ipR = await fetch('/api/local-ip');
      const ipD = await ipR.json();
      const base = `http://${ipD.ip}:${ipD.port}`;
      const authDeck = `${base}/api/lan-auth?token=${d.token}&redirect=/deck.html`;
      const authObs = `${base}/api/lan-auth?token=${d.token}&redirect=/obs.html`;
      const authObsLikes = `${base}/api/lan-auth?token=${d.token}&redirect=/obs-likes`;
      document.getElementById('lan-url-deck').textContent = authDeck;
      document.getElementById('lan-url-obs').textContent = authObs;
      const likesBox = document.getElementById('lan-url-obs-likes');
      if (likesBox) likesBox.textContent = authObsLikes;
      document.querySelectorAll('.lan-port').forEach(el => el.textContent = ipD.port);
      details.style.display = 'block';
    } else {
      details.style.display = 'none';
    }
  } catch {}
}

async function toggleLanAccess(enabled) {
  try {
    const r = await fetch('/api/lan-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled })
    });
    const resData = await r.json().catch(() => ({}));
    if (!r.ok || resData.ok === false) {
      throw new Error(resData.error || 'HTTP ' + r.status);
    }
    await waitForServerReady(async () => {
      const lr = await fetch('/api/lan-token');
      if (!lr.ok) return null;
      const d = await lr.json();
      return !!d.enabled === !!enabled ? d : null;
    });
    await loadLanState();
    if (typeof KSK !== 'undefined' && KSK.isConnectOpen && KSK.isConnectOpen()) {
      await KSK.refreshConnectModal();
    }
  } catch (e) {
    const toggle = document.getElementById('lan-toggle');
    if (toggle) toggle.checked = !enabled;
    toast('Gagal mengubah akses LAN: ' + (e.message || e));
  }
}

function copyLanUrl(type) {
  const id = type === 'obs'
    ? 'lan-url-obs'
    : type === 'obs-likes'
      ? 'lan-url-obs-likes'
      : 'lan-url-deck';
  const el = document.getElementById(id);
  if (!el) return;
  navigator.clipboard.writeText(el.textContent).then(() => toast('URL disalin!')).catch(() => {});
}

document.getElementById('lan-url-obs-likes')?.addEventListener('click', () => copyLanUrl('obs-likes'));

async function revokeLanAccess() {
  try {
    const r = await fetch('/api/lan-revoke', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
    toast('Akses dicabut. Perangkat yang terhubung perlu scan ulang.');
    loadLanState();
  } catch (e) { toast('Gagal mencabut akses: ' + (e.message || e)); }
}

async function chooseAssetsFolder() {
  if (!window.kskElectron) {
    toast('Fitur ini hanya tersedia di app Electron (bukan browser).');
    return;
  }
  try {
    const folderPath = await window.kskElectron.chooseFolder();
    if (!folderPath) return;
    const cfg = await window.kskElectron.getConfig() || {};
    cfg.assetsDir = folderPath;
    await window.kskElectron.saveConfig(cfg);
    document.getElementById('assets-dir-disp').textContent = folderPath;
    toast('Folder dipilih! Restart app untuk menggunakan folder baru.');
  } catch (e) {
    toast('Gagal pilih folder: ' + (e.message || e));
  }
}

/* ── BACKUP & RESTORE ─────────────────────────────────── */
function backupStatus(msg, color) {
  const el = document.getElementById('backup-status');
  el.classList.add('visible');
  el.style.color = color || '';
  el.textContent = msg;
}

async function doBackup() {
  const btn = document.getElementById('backup-btn');
  btn.disabled = true;
  btn.classList.add('btn-loading');
  backupStatus('Membuat backup, mohon tunggu...', 'var(--accent-text)');
  try {
    const r = await fetch('/api/backup');
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      throw new Error(err.error || 'Backup gagal');
    }
    const blob = await r.blob();
    const cd = r.headers.get('content-disposition') || '';
    const match = cd.match(/filename="?([^"]+)"?/);
    const filename = match ? match[1] : 'KSK-Backup.zip';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    const sizeMB = (blob.size / 1024 / 1024).toFixed(1);
    backupStatus('Backup berhasil! (' + sizeMB + ' MB)', 'var(--success)');
    toast('Backup berhasil!');
  } catch (e) {
    backupStatus(e.message, 'var(--danger)');
    toast('Backup gagal: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-loading');
  }
}

async function doRestore(file) {
  if (!file) return;
  if (!file.name.endsWith('.zip')) { toast('File harus .zip'); return; }
  if (!confirm('Restore akan menimpa data yang sudah ada.\n\nLanjutkan?')) {
    document.getElementById('restore-input').value = '';
    return;
  }
  const btn = document.getElementById('restore-btn');
  btn.disabled = true;
  btn.classList.add('btn-loading');
  backupStatus('Restoring data, mohon tunggu...', 'var(--warning)');
  try {
    const form = new FormData();
    form.append('backup', file);
    const r = await fetch('/api/restore', { method: 'POST', body: form });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Restore gagal');
    backupStatus('Restore berhasil! ' + d.restoredFiles + ' file + ' + d.restoredConfigs + ' config dipulihkan. Reload...', 'var(--success)');
    toast('Restore berhasil!');
    setTimeout(() => location.reload(), 2000);
  } catch (e) {
    backupStatus(e.message, 'var(--danger)');
    toast('Restore gagal: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-loading');
    document.getElementById('restore-input').value = '';
  }
}

/* ── ONBOARDING ───────────────────────────────────────── */
function openOnboarding() { openModal('ob-modal'); }
function closeOnboarding() { closeModal('ob-modal'); }

/* ── SHORTCUT SETUP ───────────────────────────────────── */
function openShortcutSetup() {
  if (document.getElementById('sc-tutor-overlay')) return;
  const html = `<div id="sc-tutor-overlay" class="sc-tutorial">
    <div class="sc-box">
      <div class="sc-header">
        <span class="sc-header-title">SHORTCUT TUTORIAL</span>
        <div class="flex-row gap-sm">
          <button id="sc-toggle-wrap" class="btn btn-compact btn-secondary" onclick="toggleShortcutEnabled()" aria-label="Toggle shortcuts">
            <span id="sc-toggle-label">OFF</span>
          </button>
          <button class="modal-close" onclick="document.getElementById('sc-tutor-overlay').remove()" aria-label="Close">${icon('x')}</button>
        </div>
      </div>
      <div class="sc-body">
        <div class="sc-step"><span class="sc-num">1</span><span>Aktifkan <b>Shortcut Mode</b> di bar pencarian Deck View.</span></div>
        <div class="sc-step"><span class="sc-num">2</span><span>Klik ikon ${icon('keyboard')} pada kartu meme untuk set tombol.</span></div>
        <div class="guide-tip" style="background:color-mix(in srgb, var(--primary) 5%, transparent);">
          <b>Tips:</b> Kamu juga bisa atur Shortcut untuk Counter dan Custom Tab lewat ikon ${icon('settings')} saat Shortcut Mode aktif.
        </div>
      </div>
      <div class="sc-footer">
        <a href="/deck.html" class="btn btn-primary w-full" style="text-decoration:none;text-align:center;">Buka Deck View</a>
      </div>
    </div>
  </div>`;
  document.body.insertAdjacentHTML('beforeend', html);
  initScToggle();
}

function toggleShortcutEnabled() {
  const cur = localStorage.getItem('shortcuts_enabled') !== 'false';
  const newVal = !cur;
  localStorage.setItem('shortcuts_enabled', String(newVal));
  updateScToggleUI(newVal);
  try { new BroadcastChannel('ksk').postMessage({ type: 'shortcuts_toggle', enabled: newVal }); } catch {}
  try { if (window.kskElectron && window.kskElectron.setShortcutEnabled) window.kskElectron.setShortcutEnabled(newVal); } catch {}
  toast(newVal ? 'Shortcut aktif' : 'Shortcut dimatikan');
}

function updateScToggleUI(enabled) {
  const label = document.getElementById('sc-toggle-label');
  const wrap = document.getElementById('sc-toggle-wrap');
  if (!label) return;
  if (enabled) {
    label.textContent = 'ON';
    if (wrap) { wrap.classList.remove('btn-secondary'); wrap.classList.add('btn-primary'); }
  } else {
    label.textContent = 'OFF';
    if (wrap) { wrap.classList.remove('btn-primary'); wrap.classList.add('btn-secondary'); }
  }
}

function initScToggle() {
  if (localStorage.getItem('shortcuts_enabled') === null) {
    localStorage.setItem('shortcuts_enabled', 'false');
  }
  updateScToggleUI(localStorage.getItem('shortcuts_enabled') !== 'false');
}

function openBestPlugins() { toast('Coming soon'); }

/* ── SETUP GUIDE ──────────────────────────────────────── */
function openSetupGuide() { openModal('guide-modal'); }
function closeGuide() { closeModal('guide-modal'); }

function toggleGuideSection(header) {
  const body = header.nextElementSibling;
  const arrow = header.querySelector('.guide-arrow');
  body.classList.toggle('open');
  if (arrow) arrow.classList.toggle('open');
}

/* ── IN-GAME OVERLAY ──────────────────────────────────── */
function openOverlayChat() {
  if (window.kskElectron && window.kskElectron.toggleOverlay) {
    window.kskElectron.toggleOverlay();
    toast('Chat Overlay toggled! (Ctrl+Shift+O)');
  } else {
    toast('In-Game Overlay hanya tersedia di mode Electron.');
  }
}

const PERF_DEFAULTS = { tiktok: true, overlay: true, shortcuts: true, thumbs: true };

/* ── TIKTOK QUICK STATUS ──────────────────────────────── */
function setTTQuickStatusBadge(statusEl, stateClass, label) {
  statusEl.className = 'status ' + stateClass;
  const dot = document.createElement('span');
  dot.className = 'status-dot';
  statusEl.replaceChildren(dot, document.createTextNode(label));
}

async function loadTTQuickStatus() {
  const panel = document.getElementById('tt-quick-panel');
  const statusEl = document.getElementById('tt-quick-status');
  const accountEl = document.getElementById('tt-quick-account');
  const viewersEl = document.getElementById('tt-quick-viewers');
  const panelLink = document.getElementById('tt-quick-panel-link');
  const connectBtn = document.getElementById('tt-quick-connect');
  const disconnectBtn = document.getElementById('tt-quick-disconnect');
  if (!panel || !statusEl || !connectBtn || !disconnectBtn) return;

  if (getPerfSettings().tiktok === false) {
    panel.classList.remove('visible');
    return;
  }

  panel.classList.add('visible');
  try {
    const [statusRes, settingsRes] = await Promise.all([
      fetch('/api/tiktok/status'),
      fetch('/api/tiktok/settings')
    ]);
    if (!statusRes.ok) throw new Error('Status HTTP ' + statusRes.status);
    const d = await statusRes.json();
    const settings = settingsRes.ok ? await settingsRes.json() : {};
    const savedUsername = String(settings.username || '').trim().replace(/^@+/, '');

    if (d.connected) {
      setTTQuickStatusBadge(statusEl, 'status-live', 'Live');
      if (accountEl) accountEl.textContent = 'Tersambung ke @' + (d.username || savedUsername);
      if (viewersEl) {
        viewersEl.classList.add('visible');
        const v = Number(d.viewers ?? d.count);
        viewersEl.querySelector('span').textContent = Number.isFinite(v) ? v : 0;
      }
      if (panelLink) panelLink.className = 'btn btn-compact btn-secondary';
      connectBtn.classList.add('hidden');
      connectBtn.disabled = false;
      connectBtn.removeAttribute('title');
      disconnectBtn.classList.remove('hidden');
      panel.classList.add('live');
    } else if (savedUsername) {
      setTTQuickStatusBadge(statusEl, 'status-offline', 'Offline');
      if (accountEl) {
        accountEl.textContent = 'Akun tersimpan: @' + savedUsername + '. Klik Quick Connect untuk langsung tersambung.';
      }
      if (viewersEl) viewersEl.classList.remove('visible');
      if (panelLink) panelLink.className = 'btn btn-compact btn-secondary';
      connectBtn.classList.remove('hidden');
      connectBtn.disabled = false;
      connectBtn.className = 'btn btn-compact btn-primary';
      connectBtn.removeAttribute('title');
      disconnectBtn.classList.add('hidden');
      panel.classList.remove('live');
    } else {
      setTTQuickStatusBadge(statusEl, 'status-offline', 'Offline');
      if (accountEl) {
        accountEl.textContent = 'Username belum diatur. Buka Control Panel untuk isi username dan atur trigger.';
      }
      if (viewersEl) viewersEl.classList.remove('visible');
      if (panelLink) panelLink.className = 'btn btn-compact btn-primary';
      connectBtn.classList.remove('hidden');
      connectBtn.disabled = true;
      connectBtn.className = 'btn btn-compact btn-secondary';
      connectBtn.title = 'Atur username TikTok dulu di Control Panel';
      disconnectBtn.classList.add('hidden');
      panel.classList.remove('live');
    }
  } catch {
    setTTQuickStatusBadge(statusEl, 'status-error', 'Gagal');
    if (accountEl) {
      accountEl.textContent = 'Gagal memuat status TikTok Live. Muat ulang halaman atau buka Control Panel.';
    }
    if (viewersEl) viewersEl.classList.remove('visible');
    if (panelLink) panelLink.className = 'btn btn-compact btn-primary';
    connectBtn.classList.remove('hidden');
    connectBtn.disabled = true;
    connectBtn.className = 'btn btn-compact btn-secondary';
    connectBtn.title = 'Status TikTok Live tidak dapat dimuat';
    disconnectBtn.classList.add('hidden');
    panel.classList.remove('live');
  }
}

async function quickTTConnect() {
  const btn = document.getElementById('tt-quick-connect');
  if (!btn || btn.disabled) return;
  try {
    const sr = await fetch('/api/tiktok/settings');
    const settings = await sr.json();
    const username = String(settings.username || '').trim().replace(/^@+/, '');
    if (!username) {
      toast('Atur username TikTok dulu di Control Panel');
      await loadTTQuickStatus();
      return;
    }
    btn.disabled = true;
    btn.classList.add('btn-loading');
    const r = await fetch('/api/tiktok/connect', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username })
    });
    const d = await r.json();
    if (d.ok) {
      toast('TikTok Connected!');
    } else {
      toast('Gagal: ' + (d.error || 'Unknown error'));
    }
  } catch (e) {
    toast('Error: ' + e.message);
  } finally {
    btn.classList.remove('btn-loading');
    await loadTTQuickStatus();
  }
}

async function quickTTDisconnect() {
  try {
    await fetch('/api/tiktok/disconnect', { method: 'POST' });
    toast('TikTok Disconnected');
    loadTTQuickStatus();
  } catch (e) { toast('Error: ' + e.message); }
}

loadTTQuickStatus();

/* ── PERFORMANCE SETTINGS ─────────────────────────────── */

function getPerfSettings() {
  try { return JSON.parse(localStorage.getItem('perf_settings')) || PERF_DEFAULTS; }
  catch { return PERF_DEFAULTS; }
}

function savePerfSettings() {
  const s = {
    tiktok: document.getElementById('perf-tiktok').checked,
    overlay: document.getElementById('perf-overlay').checked,
    shortcuts: document.getElementById('perf-shortcuts').checked,
    thumbs: document.getElementById('perf-thumbs').checked,
  };
  localStorage.setItem('perf_settings', JSON.stringify(s));
  fetch('/api/perf-settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(s)
  }).catch(() => {});
  updatePerfEstimate(s);
  updateUIForPerf(s);
}

function applyPerfToUI(s) {
  const el = id => document.getElementById(id);
  if (el('perf-tiktok')) el('perf-tiktok').checked = s.tiktok !== false;
  if (el('perf-overlay')) el('perf-overlay').checked = s.overlay !== false;
  if (el('perf-shortcuts')) el('perf-shortcuts').checked = s.shortcuts !== false;
  if (el('perf-thumbs')) el('perf-thumbs').checked = s.thumbs !== false;
  updatePerfEstimate(s);
  updateUIForPerf(s);
}

async function loadPerfUI() {
  applyPerfToUI(getPerfSettings());
  try {
    const r = await fetch('/api/perf-settings');
    if (!r.ok) return;
    const serverPerf = await r.json();
    if (serverPerf && typeof serverPerf === 'object') {
      const merged = { ...PERF_DEFAULTS, ...serverPerf };
      localStorage.setItem('perf_settings', JSON.stringify(merged));
      applyPerfToUI(merged);
      loadTTQuickStatus();
    }
  } catch {}
}

function updatePerfEstimate(s) {
  let ram = 150;
  if (s.tiktok !== false) ram += 30;
  if (s.overlay !== false) ram += 100;
  if (s.shortcuts !== false) ram += 8;
  if (s.thumbs !== false) ram += 15;
  const el = document.getElementById('perf-ram');
  if (el) el.textContent = '~' + ram + 'MB';
}

function updateUIForPerf(s) {
  const tiktokCards = document.querySelectorAll('a[href="/tiktok.html"]');
  const overlayCard = document.querySelector('[data-action="overlay-chat"]');
  const ttPanel = document.getElementById('tt-quick-panel');

  tiktokCards.forEach(c => {
    if (s.tiktok === false) { c.style.opacity = '.4'; c.style.pointerEvents = 'none'; }
    else { c.style.opacity = ''; c.style.pointerEvents = ''; }
  });
  if (overlayCard) {
    if (s.overlay === false) { overlayCard.style.opacity = '.4'; overlayCard.style.pointerEvents = 'none'; }
    else { overlayCard.style.opacity = ''; overlayCard.style.pointerEvents = ''; }
  }
  if (ttPanel && s.tiktok === false) ttPanel.classList.remove('visible');
}

loadPerfUI();

/* ── ABOUT MODAL ──────────────────────────────────────── */
function openAbout() { openModal('about-modal'); }
function closeAbout() { closeModal('about-modal'); }

/* ── FEEDBACK ─────────────────────────────────────────── */
const FEEDBACK_URL = 'https://tally.so/r/Z9lNKa';
function openFeedback() { window.open(FEEDBACK_URL, '_blank', 'noopener,noreferrer'); }
function closeFeedback() {}

/* ── INIT ─────────────────────────────────────────────── */
KSK.init('dashboard');
const _dashParams = new URLSearchParams(location.search);
if (_dashParams.get('settings') === '1') {
  openSettings();
  history.replaceState(null, '', '/');
} else if (_dashParams.get('kd') === '1') {
  openKDSetup();
  history.replaceState(null, '', '/');
} else if (_dashParams.get('about') === '1') {
  openAbout();
  history.replaceState(null, '', '/');
}
