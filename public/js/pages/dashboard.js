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
  if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
    KSK.copyText(url).then((ok) => toast(ok ? 'Copied!' : 'Gagal menyalin.'));
    return;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast('Copied!')).catch(() => {
      const t = document.createElement('textarea');
      t.value = url;
      t.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      document.body.removeChild(t);
      toast('Copied!');
    });
  } else {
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
      if (typeof target === 'string' && target.startsWith('obs:')) {
        triggerObsShortcutCard(target);
        return;
      }
      if (typeof target === 'string' && target.startsWith('av:')) {
        triggerAvatarShortcutCard(target);
        return;
      }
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
socket.on('youtube-status', () => loadTTQuickStatus());
socket.on('youtube-settings-updated', () => loadTTQuickStatus());
socket.on('live-viewers', d => {
  const panel = document.getElementById('tt-quick-panel');
  const el = document.getElementById('tt-quick-viewers');
  if (!el || !panel || !panel.classList.contains('live')) return;
  const total = Number(d && d.total);
  if (!Number.isFinite(total)) return;
  el.classList.add('visible');
  el.querySelector('span').textContent = Math.max(0, Math.floor(total));
});
socket.on('deck-settings-updated', (data) => {
  if (data && typeof data === 'object' && data.obsCards && typeof data.obsCards === 'object') {
    _obsCardsCache = data.obsCards;
  }
  if (data && typeof data === 'object' && data.avatarCards && typeof data.avatarCards === 'object') {
    _avatarCardsCache = data.avatarCards;
  }
});
socket.on('obs-ws-status', (st) => {
  if (st && typeof st === 'object') {
    _obsWsStatus = st;
    renderObsWsStatus();
  }
});
socket.on('obs-ws-state', (state) => {
  if (state && typeof state === 'object') {
    _obsWsState = state;
    renderObsWsStatus();
  }
});
socket.on('perf-settings-updated', (s) => {
  if (s && typeof s === 'object') {
    const merged = { ...PERF_DEFAULTS, ...s };
    localStorage.setItem('perf_settings', JSON.stringify(merged));
    applyPerfToUI(merged);
    loadTTQuickStatus();
    renderObsWsStatus();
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
function openSettings() {
  openModal('settings-modal');
  loadSettingsState();
  loadObsWsSettingsUI();
  loadAudioDevicesSettingsUI(false);
}
function closeSettings() {
  stopSettingsMicTest();
  closeModal('settings-modal');
}

/* ── AUDIO DEVICES SETTINGS ───────────────────────────── */
let _setMicStream = null;
let _setMicCtx = null;
let _setMicSource = null;
let _setMicAnalyser = null;
let _setMicRaf = null;

function setSettingsMicStatus(state, text) {
  const btn = document.getElementById('audio-mic-test-btn');
  const st = document.getElementById('audio-mic-status');
  if (st) {
    st.setAttribute('data-state', state);
    st.textContent = text;
  }
  if (btn) {
    btn.textContent = state === 'active'
      ? tDash('audio_dev_mic_test_stop', 'Hentikan')
      : tDash('audio_dev_mic_test_start', 'Tes mic');
  }
}

function stopSettingsMicTest() {
  if (_setMicRaf) {
    try { cancelAnimationFrame(_setMicRaf); } catch {}
    _setMicRaf = null;
  }
  if (_setMicSource) {
    try { _setMicSource.disconnect(); } catch {}
    _setMicSource = null;
  }
  if (_setMicAnalyser) {
    try { _setMicAnalyser.disconnect(); } catch {}
    _setMicAnalyser = null;
  }
  if (_setMicStream) {
    try { _setMicStream.getTracks().forEach(t => { try { t.stop(); } catch {} }); } catch {}
    _setMicStream = null;
  }
  if (_setMicCtx) {
    try { _setMicCtx.close().catch(() => {}); } catch {}
    _setMicCtx = null;
  }
  const fill = document.getElementById('audio-mic-meter-fill');
  if (fill) fill.style.width = '0%';
  setSettingsMicStatus('idle', tDash('audio_dev_mic_idle', 'Belum diuji'));
}

async function startSettingsMicTest() {
  stopSettingsMicTest();
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
  if (!md || typeof md.getUserMedia !== 'function') {
    setSettingsMicStatus('error', tDash('audio_dev_mic_err', 'Gagal mengakses mikrofon.'));
    return;
  }
  const devId = document.getElementById('audio-input-select')?.value || '';
  try {
    _setMicStream = await md.getUserMedia({
      audio: {
        deviceId: devId ? { exact: devId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    _setMicCtx = new AudioCtx();
    _setMicSource = _setMicCtx.createMediaStreamSource(_setMicStream);
    _setMicAnalyser = _setMicCtx.createAnalyser();
    _setMicAnalyser.fftSize = 256;
    _setMicSource.connect(_setMicAnalyser);
    const buf = new Float32Array(_setMicAnalyser.fftSize);
    setSettingsMicStatus('active', tDash('audio_dev_mic_testing', 'Mic aktif'));
    loadAudioDevicesSettingsUI(false);

    const fill = document.getElementById('audio-mic-meter-fill');
    const tick = () => {
      if (!_setMicAnalyser) return;
      _setMicAnalyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const db = rms > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      if (fill) fill.style.width = pct.toFixed(1) + '%';
      _setMicRaf = requestAnimationFrame(tick);
    };
    _setMicRaf = requestAnimationFrame(tick);
  } catch {
    stopSettingsMicTest();
    setSettingsMicStatus('error', tDash('audio_dev_mic_err', 'Gagal mengakses mikrofon. Pastikan izin mikrofon aktif.'));
  }
}

function populateAudioSelect(sel, list, selectedId, defaultLabel, prefixLabel) {
  if (!sel) return;
  sel.replaceChildren();
  const defOpt = document.createElement('option');
  defOpt.value = '';
  defOpt.textContent = defaultLabel;
  sel.appendChild(defOpt);
  list.forEach((d, idx) => {
    if (!d.deviceId || d.deviceId === 'default' || d.deviceId === 'communications') return;
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `${prefixLabel} ${idx + 1}`;
    if (d.deviceId === selectedId) opt.selected = true;
    sel.appendChild(opt);
  });
  if (selectedId && !list.some(d => d.deviceId === selectedId)) {
    const missOpt = document.createElement('option');
    missOpt.value = selectedId;
    missOpt.textContent = `${prefixLabel} (offline)`;
    missOpt.selected = true;
    sel.appendChild(missOpt);
  }
}

async function loadAudioDevicesSettingsUI(requestPermission) {
  const api = window.KSKAudioDevices;
  if (!api) return;
  const inSel = document.getElementById('audio-input-select');
  const outSel = document.getElementById('audio-output-select');
  const unsup = document.getElementById('audio-output-unsupported');
  const lblHint = document.getElementById('audio-labels-hint');
  if (!inSel && !outSel) return;

  const [saved, dev] = await Promise.all([
    api.loadSettings(),
    api.enumerateDevices({ requestPermission: Boolean(requestPermission) }),
  ]);
  populateAudioSelect(inSel, dev.inputs || [], saved.inputDeviceId || '', tDash('audio_dev_input_default', 'Default sistem'), 'Microphone');
  populateAudioSelect(outSel, dev.outputs || [], saved.outputDeviceId || '', tDash('audio_dev_output_default', 'Default sistem'), 'Speaker');
  if (outSel) outSel.disabled = !dev.sinkIdSupported;
  if (unsup) unsup.classList.toggle('hidden', Boolean(dev.sinkIdSupported));
  if (lblHint) lblHint.classList.toggle('hidden', dev.hasLabels || ((dev.inputs || []).length === 0 && (dev.outputs || []).length === 0));
}

if (typeof window !== 'undefined' && window.KSKAudioDevices) {
  window.KSKAudioDevices.bindSocketSync(socket, () => loadAudioDevicesSettingsUI(false));
  window.KSKAudioDevices.onDeviceChange(() => loadAudioDevicesSettingsUI(false));
}
document.getElementById('settings-modal')?.addEventListener?.('close', stopSettingsMicTest);
window.addEventListener?.('pagehide', stopSettingsMicTest);
window.addEventListener?.('beforeunload', stopSettingsMicTest);
document.getElementById('audio-refresh-btn')?.addEventListener?.('click', async () => {
  await loadAudioDevicesSettingsUI(true);
  toast(tDash('audio_dev_refreshed_toast', 'Daftar perangkat audio diperbarui.'));
});
document.getElementById('audio-input-select')?.addEventListener?.('change', async (e) => {
  if (!window.KSKAudioDevices) return;
  const res = await window.KSKAudioDevices.saveSettings({ inputDeviceId: e.target.value || '' });
  if (res.ok) toast(tDash('audio_dev_saved_toast', 'Perangkat audio disimpan.'));
  if (_setMicStream) startSettingsMicTest();
});
document.getElementById('audio-output-select')?.addEventListener?.('change', async (e) => {
  if (!window.KSKAudioDevices) return;
  const res = await window.KSKAudioDevices.saveSettings({ outputDeviceId: e.target.value || '' });
  if (res.ok) toast(tDash('audio_dev_saved_toast', 'Perangkat audio disimpan.'));
});
document.getElementById('audio-mic-test-btn')?.addEventListener?.('click', () => {
  if (_setMicStream) stopSettingsMicTest();
  else startSettingsMicTest();
});
document.getElementById('audio-output-test-btn')?.addEventListener?.('click', async () => {
  if (!window.KSKAudioDevices) return;
  const btn = document.getElementById('audio-output-test-btn');
  const outId = document.getElementById('audio-output-select')?.value || '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = tDash('audio_dev_output_testing', 'Memutar...');
  }
  await window.KSKAudioDevices.playTestTone(outId);
  if (btn) {
    btn.disabled = false;
    btn.textContent = tDash('audio_dev_output_test_btn', 'Tes suara');
  }
});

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
      const authObsLb = `${base}/api/lan-auth?token=${d.token}&redirect=/obs-leaderboard`;
      const authObsTopLike = `${base}/api/lan-auth?token=${d.token}&redirect=/obs-top-like`;
      const authObsTopGift = `${base}/api/lan-auth?token=${d.token}&redirect=/obs-top-gift`;
      const authObsSub = `${base}/api/lan-auth?token=${d.token}&redirect=/obs-subathon`;
      document.getElementById('lan-url-deck').textContent = authDeck;
      document.getElementById('lan-url-obs').textContent = authObs;
      const likesBox = document.getElementById('lan-url-obs-likes');
      if (likesBox) likesBox.textContent = authObsLikes;
      const lbBox = document.getElementById('lan-url-obs-leaderboard');
      if (lbBox) lbBox.textContent = authObsLb;
      const topLikeBox = document.getElementById('lan-url-obs-top-like');
      if (topLikeBox) topLikeBox.textContent = authObsTopLike;
      const topGiftBox = document.getElementById('lan-url-obs-top-gift');
      if (topGiftBox) topGiftBox.textContent = authObsTopGift;
      const subBox = document.getElementById('lan-url-obs-subathon');
      if (subBox) subBox.textContent = authObsSub;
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
      : type === 'obs-leaderboard'
        ? 'lan-url-obs-leaderboard'
        : type === 'obs-top-like'
          ? 'lan-url-obs-top-like'
          : type === 'obs-top-gift'
            ? 'lan-url-obs-top-gift'
            : type === 'obs-subathon'
              ? 'lan-url-obs-subathon'
              : 'lan-url-deck';
  const el = document.getElementById(id);
  if (!el) return;
  if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
    KSK.copyText(el.textContent).then((ok) => toast(ok ? 'URL disalin!' : 'Gagal menyalin URL.'));
  } else {
    cp(el.textContent);
  }
}

document.getElementById('lan-url-obs-likes')?.addEventListener('click', () => copyLanUrl('obs-likes'));
document.getElementById('lan-url-obs-leaderboard')?.addEventListener('click', () => copyLanUrl('obs-leaderboard'));
document.getElementById('lan-url-obs-top-like')?.addEventListener('click', () => copyLanUrl('obs-top-like'));
document.getElementById('lan-url-obs-top-gift')?.addEventListener('click', () => copyLanUrl('obs-top-gift'));
document.getElementById('lan-url-obs-subathon')?.addEventListener('click', () => copyLanUrl('obs-subathon'));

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

const PERF_DEFAULTS = { tiktok: true, overlay: true, shortcuts: true, thumbs: true, obsWebsocket: false, youtube: false, donations: false, avatar: false, disableGpu: false, unloadWindowOnTray: true };
let _donationRamEst = { min: 0, max: 0, display: 0, activeWindows: 0 };
let _avatarCardsCache = {};
let _avatarVoiceSource = 'obs-ws';

function tDash(key, fallback) {
  if (typeof KSK !== 'undefined' && typeof KSK.t === 'function') {
    const val = KSK.t(key);
    if (val && val !== key) return val;
  }
  return fallback;
}

/* ── OBS WEBSOCKET SETTINGS & SHORTCUT BRIDGE ─────────── */
let _obsCardsCache = {};
let _obsSourceStateCache = {};
let _obsWsStatus = { enabled: false, connected: false, connecting: false, reconnecting: false, reason: 'disabled', error: null };
let _obsWsState = { enabled: false, connected: false, currentScene: null, scenes: [], inputs: [], transitions: [] };
let _obsWsHasSavedPassword = false;
let _obsWsClearPassword = false;

async function loadObsCardsCache() {
  try {
    const r = await fetch('/api/deck-settings');
    if (!r.ok) return;
    const d = await r.json();
    if (d && d.obsCards && typeof d.obsCards === 'object') {
      _obsCardsCache = d.obsCards;
    }
    if (d && d.avatarCards && typeof d.avatarCards === 'object') {
      _avatarCardsCache = d.avatarCards;
    }
  } catch {}
}

async function triggerAvatarShortcutCard(cardId) {
  if (getPerfSettings().avatar !== true) {
    toast(tDash('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
    return;
  }
  if (!_avatarCardsCache || !_avatarCardsCache[cardId]) {
    await loadObsCardsCache();
  }
  const card = _avatarCardsCache && _avatarCardsCache[cardId];
  if (!card) {
    toast('Kartu avatar tidak ditemukan.');
    return;
  }
  try {
    const isReset = card.exprId === '__reset__';
    const r = await fetch(isReset ? '/api/avatar/reset' : '/api/avatar/expr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: isReset ? '{}' : JSON.stringify({
        exprId: card.exprId,
        mode: card.mode,
        durationMs: card.durationMs
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || tDash('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return;
    }
    toast('Avatar: ' + (card.label || card.exprId));
  } catch {
    toast('Gagal menjalankan kartu avatar.');
  }
}

async function triggerObsShortcutCard(cardId) {
  if (getPerfSettings().obsWebsocket !== true) {
    toast(tDash('obs_ws_disabled_notice', 'OBS WebSocket dimatikan di Performance Mode.'));
    return;
  }
  if (!_obsCardsCache || !_obsCardsCache[cardId]) {
    await loadObsCardsCache();
  }
  const card = _obsCardsCache && _obsCardsCache[cardId];
  if (!card) {
    toast('Kartu OBS tidak ditemukan.');
    return;
  }
  let payload = null;
  if (card.kind === 'obs-scene') {
    payload = { type: 'switch-scene', sceneName: card.sceneName };
    if (card.transitionName) payload.transitionName = card.transitionName;
    if (Number.isInteger(card.transitionDuration)) payload.transitionDuration = card.transitionDuration;
  } else if (card.kind === 'obs-action') {
    if (card.actionType === 'toggle-mute') {
      payload = { type: 'toggle-mute', inputName: card.inputName };
    } else if (card.actionType === 'toggle-source') {
      const key = `${card.sceneName}::${card.sceneItemId}`;
      const nextEnabled = _obsSourceStateCache[key] === undefined ? false : !_obsSourceStateCache[key];
      payload = { type: 'toggle-source', sceneName: card.sceneName, sceneItemId: card.sceneItemId, enabled: nextEnabled };
    } else if (card.actionType === 'save-replay') {
      payload = { type: 'save-replay' };
    }
  }
  if (!payload) return;

  try {
    const r = await fetch('/api/obs-ws/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || tDash('obs_ws_err_not_connected', 'OBS belum tersambung.'));
      return;
    }
    if (payload.type === 'toggle-source') {
      _obsSourceStateCache[`${payload.sceneName}::${payload.sceneItemId}`] = payload.enabled;
    }
    if (payload.type === 'save-replay') {
      toast(tDash('obs_card_replay_saved', 'Replay berhasil disimpan.'));
    } else {
      toast('OBS: ' + (card.label || payload.type));
    }
  } catch {
    toast(tDash('obs_ws_err_not_connected', 'OBS belum tersambung.'));
  }
}

function setObsWsError(msg) {
  const errEl = document.getElementById('obs-ws-error');
  if (!errEl) return;
  if (msg) {
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
  } else {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

function renderObsWsStatus() {
  const perfOn = getPerfSettings().obsWebsocket === true;
  const badge = document.getElementById('obs-ws-status-badge');
  const txt = document.getElementById('obs-ws-status-text');
  const notice = document.getElementById('obs-ws-disabled-notice');
  const form = document.getElementById('obs-ws-form');
  const connectBtn = document.getElementById('obs-ws-connect-btn');
  const disconnectBtn = document.getElementById('obs-ws-disconnect-btn');

  let state = 'offline';
  let label = tDash('obs_ws_status_offline', 'Belum tersambung');
  if (!perfOn) {
    state = 'disabled';
    label = tDash('obs_ws_status_disabled', 'Dimatikan');
  } else if (_obsWsStatus.connected) {
    state = 'connected';
    const sc = _obsWsState && _obsWsState.currentScene ? ` · ${_obsWsState.currentScene}` : '';
    label = tDash('obs_ws_status_connected', 'Tersambung') + sc;
  } else if (_obsWsStatus.connecting) {
    state = 'connecting';
    label = tDash('obs_ws_status_connecting', 'Menyambungkan...');
  } else if (_obsWsStatus.reconnecting) {
    state = 'reconnecting';
    label = tDash('obs_ws_status_reconnecting', 'Menyambungkan ulang...');
  } else if (_obsWsStatus.reason === 'error' && _obsWsStatus.error) {
    state = 'error';
    label = tDash('shell_failed', 'Gagal');
  }

  if (badge && typeof badge.setAttribute === 'function') badge.setAttribute('data-state', state);
  if (txt) txt.textContent = label;
  if (notice) notice.classList.toggle('hidden', perfOn);
  if (form) form.classList.toggle('is-disabled', !perfOn);
  if (connectBtn) {
    connectBtn.classList.toggle('hidden', perfOn && _obsWsStatus.connected);
    connectBtn.disabled = !perfOn || _obsWsStatus.connecting;
  }
  if (disconnectBtn) {
    disconnectBtn.classList.toggle('hidden', !(perfOn && (_obsWsStatus.connected || _obsWsStatus.reconnecting)));
  }
  if (perfOn && _obsWsStatus.reason === 'error' && _obsWsStatus.error) {
    setObsWsError(_obsWsStatus.error);
  } else if (!perfOn || _obsWsStatus.connected) {
    setObsWsError('');
  }
}

function resetObsWsPasswordVisibility() {
  const pwEl = document.getElementById('obs-ws-password');
  const btn = document.getElementById('obs-ws-pw-toggle');
  if (pwEl) pwEl.type = 'password';
  if (btn) {
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Tampilkan password');
    }
    btn.innerHTML = icon('eye');
  }
}

function syncObsWsPasswordUI() {
  const pwEl = document.getElementById('obs-ws-password');
  const savedHint = document.getElementById('obs-ws-pw-saved');
  const clearBtn = document.getElementById('obs-ws-pw-clear-btn');
  const hasActiveSaved = _obsWsHasSavedPassword && !_obsWsClearPassword;
  if (pwEl) {
    pwEl.placeholder = hasActiveSaved
      ? tDash('obs_ws_password_saved_ph', 'Password tersimpan (ketik untuk mengganti)')
      : tDash('obs_ws_password_empty_ph', 'Masukkan password WebSocket OBS');
  }
  if (savedHint) savedHint.classList.toggle('hidden', !hasActiveSaved);
  if (clearBtn) clearBtn.classList.toggle('hidden', !hasActiveSaved);
}

async function loadObsWsSettingsUI() {
  try {
    const [cfgRes, stateRes] = await Promise.all([
      fetch('/api/obs-ws/settings'),
      fetch('/api/obs-ws/state')
    ]);
    if (cfgRes.ok) {
      const d = await cfgRes.json();
      const hostEl = document.getElementById('obs-ws-host');
      const portEl = document.getElementById('obs-ws-port');
      const pwEl = document.getElementById('obs-ws-password');
      const autoEl = document.getElementById('obs-ws-autoconnect');
      if (hostEl && typeof d.host === 'string') hostEl.value = d.host;
      if (portEl && d.port) portEl.value = String(d.port);
      _obsWsHasSavedPassword = Boolean(d.hasPassword);
      _obsWsClearPassword = false;
      if (pwEl) pwEl.value = '';
      if (autoEl) autoEl.checked = d.autoConnect === true;
      resetObsWsPasswordVisibility();
      syncObsWsPasswordUI();
    }
    if (stateRes.ok) {
      const st = await stateRes.json();
      if (st && typeof st === 'object') {
        _obsWsState = st;
        _obsWsStatus = {
          ..._obsWsStatus,
          enabled: st.enabled === true,
          connected: st.connected === true,
          connecting: st.connecting === true,
        };
      }
    }
  } catch {}
  renderObsWsStatus();
}

async function saveObsWsForm(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  const hostEl = document.getElementById('obs-ws-host');
  const portEl = document.getElementById('obs-ws-port');
  const pwEl = document.getElementById('obs-ws-password');
  const autoEl = document.getElementById('obs-ws-autoconnect');
  const saveBtn = document.getElementById('obs-ws-save-btn');
  if (!hostEl || !portEl) return false;

  const host = String(hostEl.value || '').trim();
  const port = Number(portEl.value);
  const typedPw = pwEl ? String(pwEl.value) : '';
  const autoConnect = Boolean(autoEl && autoEl.checked);

  if (!host) {
    setObsWsError('Host tidak boleh kosong.');
    return false;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    setObsWsError('Port harus antara 1 dan 65535.');
    return false;
  }

  const reqPayload = { enabled: true, host, port, autoConnect };
  if (typedPw !== '') {
    reqPayload.password = typedPw;
  } else if (_obsWsClearPassword) {
    reqPayload.password = '';
    reqPayload.clearPassword = true;
  } else if (_obsWsHasSavedPassword) {
    reqPayload.password = '********';
  } else {
    reqPayload.password = '';
  }

  setObsWsError('');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.classList.add('btn-loading'); }
  try {
    const r = await fetch('/api/obs-ws/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqPayload)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      setObsWsError(d.error || 'Gagal menyimpan pengaturan OBS WebSocket.');
      return false;
    }
    _obsWsHasSavedPassword = Boolean(d.hasPassword);
    _obsWsClearPassword = false;
    if (pwEl) pwEl.value = '';
    resetObsWsPasswordVisibility();
    syncObsWsPasswordUI();
    toast(tDash('obs_ws_saved_toast', 'Pengaturan OBS WebSocket tersimpan.'));
    return true;
  } catch (err) {
    setObsWsError(err?.message || 'Gagal menyimpan pengaturan OBS WebSocket.');
    return false;
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.classList.remove('btn-loading'); }
  }
}

async function connectObsWsFromUI() {
  const btn = document.getElementById('obs-ws-connect-btn');
  if (!btn || btn.disabled) return;
  const savedOk = await saveObsWsForm();
  if (!savedOk) return;
  btn.disabled = true;
  btn.classList.add('btn-loading');
  setObsWsError('');
  try {
    const r = await fetch('/api/obs-ws/connect', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      setObsWsError(d.error || tDash('obs_ws_err_connect', 'Gagal terhubung ke OBS. Pastikan WebSocket Server aktif dan password benar.'));
      return;
    }
    if (d.status) _obsWsStatus = d.status;
    if (d.state) _obsWsState = d.state;
    renderObsWsStatus();
    toast(tDash('obs_ws_connected_toast', 'Tersambung ke OBS Studio.'));
  } catch (err) {
    setObsWsError(err?.message || tDash('obs_ws_err_connect', 'Gagal terhubung ke OBS. Pastikan WebSocket Server aktif dan password benar.'));
  } finally {
    btn.disabled = getPerfSettings().obsWebsocket !== true;
    btn.classList.remove('btn-loading');
    renderObsWsStatus();
  }
}

async function disconnectObsWsFromUI() {
  const btn = document.getElementById('obs-ws-disconnect-btn');
  if (btn) { btn.disabled = true; btn.classList.add('btn-loading'); }
  try {
    const r = await fetch('/api/obs-ws/disconnect', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (d.status) _obsWsStatus = d.status;
    toast(tDash('obs_ws_disconnected_toast', 'Koneksi OBS diputus.'));
  } catch {}
  finally {
    if (btn) { btn.disabled = false; btn.classList.remove('btn-loading'); }
    renderObsWsStatus();
  }
}

function toggleObsWsPasswordVisibility() {
  const pwEl = document.getElementById('obs-ws-password');
  const btn = document.getElementById('obs-ws-pw-toggle');
  if (!pwEl || !btn) return;
  const show = pwEl.type === 'password';
  pwEl.type = show ? 'text' : 'password';
  if (typeof btn.setAttribute === 'function') {
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
  }
  btn.innerHTML = icon(show ? 'eye-off' : 'eye');
}

function clearObsWsPasswordField() {
  _obsWsHasSavedPassword = false;
  _obsWsClearPassword = true;
  const pwEl = document.getElementById('obs-ws-password');
  if (pwEl) pwEl.value = '';
  resetObsWsPasswordVisibility();
  syncObsWsPasswordUI();
  if (pwEl && typeof pwEl.focus === 'function') pwEl.focus();
}

document.getElementById('perf-obs-ws')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('perf-youtube')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('perf-donations')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('perf-avatar')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('perf-unload-tray')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('perf-disable-gpu')?.addEventListener?.('change', () => savePerfSettings());
document.getElementById('obs-ws-form')?.addEventListener?.('submit', saveObsWsForm);
document.getElementById('obs-ws-connect-btn')?.addEventListener?.('click', connectObsWsFromUI);
document.getElementById('obs-ws-disconnect-btn')?.addEventListener?.('click', disconnectObsWsFromUI);
document.getElementById('obs-ws-pw-toggle')?.addEventListener?.('click', toggleObsWsPasswordVisibility);
document.getElementById('obs-ws-pw-clear-btn')?.addEventListener?.('click', clearObsWsPasswordField);
document.getElementById('obs-ws-password')?.addEventListener?.('input', () => {
  const pwEl = document.getElementById('obs-ws-password');
  if (pwEl && pwEl.value !== '') _obsWsClearPassword = false;
});
window.addEventListener('ksk-lang-changed', () => {
  syncObsWsPasswordUI();
});

loadObsCardsCache();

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

  const perf = getPerfSettings();
  if (perf.tiktok === false && perf.youtube !== true) {
    panel.classList.remove('visible');
    return;
  }

  panel.classList.add('visible');
  try {
    const [statusRes, settingsRes, liveRes] = await Promise.all([
      fetch('/api/tiktok/status'),
      fetch('/api/tiktok/settings'),
      fetch('/api/live/status').catch(() => null),
    ]);
    if (!statusRes.ok) throw new Error('Status HTTP ' + statusRes.status);
    const d = await statusRes.json();
    const settings = settingsRes.ok ? await settingsRes.json() : {};
    const liveData = liveRes && liveRes.ok ? await liveRes.json().catch(() => null) : null;
    const savedUsername = String(settings.username || '').trim().replace(/^@+/, '');
    const ytSt = (liveData && liveData.youtube) || null;
    const ytConnected = !!(ytSt && ytSt.connected);
    const ytTarget = String((ytSt && ytSt.target) || '').trim();
    const ttConnected = !!d.connected;
    const totalViewers = (liveData && liveData.viewers && Number.isFinite(Number(liveData.viewers.total)))
      ? Number(liveData.viewers.total)
      : (Number(d.viewers ?? d.count) || 0);

    if (ttConnected || ytConnected) {
      setTTQuickStatusBadge(statusEl, 'status-live', 'Live');
      if (accountEl) {
        const parts = [];
        if (ttConnected) parts.push('TikTok @' + (d.username || savedUsername));
        if (ytConnected) parts.push('YouTube ' + (ytSt.channelTitle || ytTarget || 'Live'));
        accountEl.textContent = 'Tersambung ke ' + parts.join(' & ');
      }
      if (viewersEl) {
        viewersEl.classList.add('visible');
        viewersEl.querySelector('span').textContent = Math.max(0, Math.floor(totalViewers));
      }
      if (panelLink) panelLink.className = 'btn btn-compact btn-secondary';
      connectBtn.classList.add('hidden');
      connectBtn.disabled = false;
      connectBtn.removeAttribute('title');
      disconnectBtn.classList.remove('hidden');
      panel.classList.add('live');
    } else if (ytTarget && perf.youtube === true) {
      setTTQuickStatusBadge(statusEl, 'status-offline', 'Offline');
      if (accountEl) {
        accountEl.textContent = savedUsername
          ? 'Tersimpan: @' + savedUsername + ' & YouTube ' + ytTarget
          : 'YouTube tersimpan: ' + ytTarget + '. Klik Quick Connect untuk mulai.';
      }
      if (viewersEl) viewersEl.classList.remove('visible');
      if (panelLink) panelLink.className = 'btn btn-compact btn-secondary';
      connectBtn.classList.remove('hidden');
      connectBtn.disabled = false;
      connectBtn.className = 'btn btn-compact btn-primary';
      connectBtn.removeAttribute('title');
      disconnectBtn.classList.add('hidden');
      panel.classList.remove('live');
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
        accountEl.textContent = 'Akun belum diatur. Buka Control Panel untuk isi akun dan atur trigger.';
      }
      if (viewersEl) viewersEl.classList.remove('visible');
      if (panelLink) panelLink.className = 'btn btn-compact btn-primary';
      connectBtn.classList.remove('hidden');
      connectBtn.disabled = true;
      connectBtn.className = 'btn btn-compact btn-secondary';
      connectBtn.title = 'Atur akun live dulu di Control Panel';
      disconnectBtn.classList.add('hidden');
      panel.classList.remove('live');
    }
  } catch {
    setTTQuickStatusBadge(statusEl, 'status-error', 'Gagal');
    if (accountEl) {
      accountEl.textContent = 'Gagal memuat status Live Stream. Muat ulang halaman atau buka Control Panel.';
    }
    if (viewersEl) viewersEl.classList.remove('visible');
    if (panelLink) panelLink.className = 'btn btn-compact btn-primary';
    connectBtn.classList.remove('hidden');
    connectBtn.disabled = true;
    connectBtn.className = 'btn btn-compact btn-secondary';
    connectBtn.title = 'Status Live Stream tidak dapat dimuat';
    disconnectBtn.classList.add('hidden');
    panel.classList.remove('live');
  }
}

async function quickTTConnect() {
  const btn = document.getElementById('tt-quick-connect');
  if (!btn || btn.disabled) return;
  try {
    const perf = getPerfSettings();
    const liveRes = await fetch('/api/live/status').catch(() => null);
    const liveData = liveRes && liveRes.ok ? await liveRes.json().catch(() => null) : null;
    const ytTarget = String(liveData?.youtube?.target || '').trim();

    btn.disabled = true;
    btn.classList.add('btn-loading');

    if (perf.youtube === true && ytTarget) {
      const r = await fetch('/api/live/connect-all', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      const ttRes = d?.results?.tiktok;
      const ytRes = d?.results?.youtube;
      if ((ttRes && ttRes.ok) || (ytRes && ytRes.ok)) {
        toast('Live Stream tersambung!');
      } else {
        toast('Gagal: ' + ((ytRes && ytRes.error) || (ttRes && ttRes.error) || 'Periksa akun di Control Panel'));
      }
      return;
    }

    const sr = await fetch('/api/tiktok/settings');
    const settings = await sr.json();
    const username = String(settings.username || '').trim().replace(/^@+/, '');
    if (!username) {
      toast('Atur username TikTok dulu di Control Panel');
      await loadTTQuickStatus();
      return;
    }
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
    await fetch('/api/live/disconnect-all', { method: 'POST' });
    toast('Live Stream Disconnected');
    loadTTQuickStatus();
  } catch (e) { toast('Error: ' + e.message); }
}

loadTTQuickStatus();

/* ── PERFORMANCE SETTINGS ─────────────────────────────── */

function getPerfSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem('perf_settings'));
    if (!parsed || typeof parsed !== 'object') return { ...PERF_DEFAULTS };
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

function savePerfSettings() {
  const obsEl = document.getElementById('perf-obs-ws');
  const ytEl = document.getElementById('perf-youtube');
  const donEl = document.getElementById('perf-donations');
  const avEl = document.getElementById('perf-avatar');
  const trayEl = document.getElementById('perf-unload-tray');
  const gpuEl = document.getElementById('perf-disable-gpu');
  const s = {
    tiktok: document.getElementById('perf-tiktok').checked,
    overlay: document.getElementById('perf-overlay').checked,
    shortcuts: document.getElementById('perf-shortcuts').checked,
    thumbs: document.getElementById('perf-thumbs').checked,
    obsWebsocket: Boolean(obsEl && obsEl.checked),
    youtube: Boolean(ytEl && ytEl.checked),
    donations: Boolean(donEl && donEl.checked),
    avatar: Boolean(avEl && avEl.checked),
    unloadWindowOnTray: trayEl ? Boolean(trayEl.checked) : true,
    disableGpu: Boolean(gpuEl && gpuEl.checked),
  };
  localStorage.setItem('perf_settings', JSON.stringify(s));
  fetch('/api/perf-settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(s)
  }).catch(() => {});
  updatePerfEstimate(s);
  updateUIForPerf(s);
  renderObsWsStatus();
}

function applyPerfToUI(s) {
  const el = id => document.getElementById(id);
  if (el('perf-tiktok')) el('perf-tiktok').checked = s.tiktok !== false;
  if (el('perf-overlay')) el('perf-overlay').checked = s.overlay !== false;
  if (el('perf-shortcuts')) el('perf-shortcuts').checked = s.shortcuts !== false;
  if (el('perf-thumbs')) el('perf-thumbs').checked = s.thumbs !== false;
  if (el('perf-obs-ws')) el('perf-obs-ws').checked = s.obsWebsocket === true;
  if (el('perf-youtube')) el('perf-youtube').checked = s.youtube === true;
  if (el('perf-donations')) el('perf-donations').checked = s.donations === true;
  if (el('perf-avatar')) el('perf-avatar').checked = s.avatar === true;
  if (el('perf-unload-tray')) el('perf-unload-tray').checked = s.unloadWindowOnTray !== false;
  if (el('perf-disable-gpu')) el('perf-disable-gpu').checked = s.disableGpu === true;
  updatePerfEstimate(s);
  updateUIForPerf(s);
  renderObsWsStatus();
}

async function loadDonationPerfSummary() {
  try {
    const r = await fetch('/api/donations/status');
    if (!r.ok) return;
    const d = await r.json();
    if (d && d.estimatedRamMb && typeof d.estimatedRamMb === 'object') {
      _donationRamEst = {
        min: Number(d.estimatedRamMb.min) || 0,
        max: Number(d.estimatedRamMb.max) || 0,
        display: Number(d.estimatedRamMb.display) || 0,
        activeWindows: Number(d.estimatedRamMb.activeWindows) || 0,
      };
      updatePerfEstimate(getPerfSettings());
    }
  } catch {}
}

async function loadAvatarPerfSummary() {
  try {
    const r = await fetch('/api/avatar/state');
    if (!r.ok) return;
    const d = await r.json();
    if (d && (d.voiceSource === 'local-mic' || d.voiceSource === 'obs-ws')) {
      _avatarVoiceSource = d.voiceSource;
      updatePerfEstimate(getPerfSettings());
    }
  } catch {}
}

if (typeof socket !== 'undefined' && socket && typeof socket.on === 'function') {
  socket.on('avatar-state', (d) => {
    if (d && (d.voiceSource === 'local-mic' || d.voiceSource === 'obs-ws')) {
      _avatarVoiceSource = d.voiceSource;
      updatePerfEstimate(getPerfSettings());
    }
  });
  socket.on('avatar-settings-updated', (d) => {
    if (d && (d.voiceSource === 'local-mic' || d.voiceSource === 'obs-ws')) {
      _avatarVoiceSource = d.voiceSource;
      updatePerfEstimate(getPerfSettings());
    }
  });
  socket.on('donation-status', (d) => {
    if (d && d.estimatedRamMb && typeof d.estimatedRamMb === 'object') {
      _donationRamEst = {
        min: Number(d.estimatedRamMb.min) || 0,
        max: Number(d.estimatedRamMb.max) || 0,
        display: Number(d.estimatedRamMb.display) || 0,
        activeWindows: Number(d.estimatedRamMb.activeWindows) || 0,
      };
      updatePerfEstimate(getPerfSettings());
    }
  });
  socket.on('donation-settings-updated', (d) => {
    if (d && d.estimatedRamMb && typeof d.estimatedRamMb === 'object') {
      _donationRamEst = {
        min: Number(d.estimatedRamMb.min) || 0,
        max: Number(d.estimatedRamMb.max) || 0,
        display: Number(d.estimatedRamMb.display) || 0,
        activeWindows: Number(d.estimatedRamMb.activeWindows) || 0,
      };
      updatePerfEstimate(getPerfSettings());
    }
  });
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
  loadDonationPerfSummary();
  loadAvatarPerfSummary();
}

function updatePerfEstimate(s) {
  const baseRam = s.disableGpu === true ? 130 : 250;
  let ram = baseRam;
  if (s.tiktok !== false) ram += 30;
  if (s.overlay !== false) ram += 100;
  if (s.shortcuts !== false) ram += 8;
  if (s.thumbs !== false) ram += 15;
  if (s.obsWebsocket === true) ram += 15;
  if (s.youtube === true) ram += 10;
  const donRam = (s.donations === true && Number(_donationRamEst.display) > 0)
    ? Number(_donationRamEst.display)
    : 0;
  const avRam = s.avatar === true ? (_avatarVoiceSource === 'local-mic' ? 15 : 5) : 0;
  ram += donRam + avRam;
  const el = document.getElementById('perf-ram');
  if (el) el.textContent = '~' + ram + 'MB';
  const hintEl = document.getElementById('perf-ram-hint');
  if (hintEl) {
    const parts = [s.disableGpu === true ? 'Base ~130MB (GPU mati)' : 'Base ~250MB (Electron + GPU)'];
    if (donRam > 0) parts.push(`+~${donRam}MB Donasi`);
    if (avRam > 0) parts.push(`+~${avRam}MB Avatar`);
    if (s.unloadWindowOnTray !== false) parts.push('−~40MB saat di tray');
    hintEl.textContent = parts.join(' · ');
  }
}

function updateUIForPerf(s) {
  const liveCards = document.querySelectorAll('a[href="/live"], a[href="/tiktok.html"]');
  const overlayCard = document.querySelector('[data-action="overlay-chat"]');
  const ttPanel = document.getElementById('tt-quick-panel');
  const liveDisabled = s.tiktok === false && s.youtube !== true;

  liveCards.forEach(c => {
    if (liveDisabled) { c.style.opacity = '.4'; c.style.pointerEvents = 'none'; }
    else { c.style.opacity = ''; c.style.pointerEvents = ''; }
  });
  if (overlayCard) {
    if (s.overlay === false) { overlayCard.style.opacity = '.4'; overlayCard.style.pointerEvents = 'none'; }
    else { overlayCard.style.opacity = ''; overlayCard.style.pointerEvents = ''; }
  }
  if (ttPanel && liveDisabled) ttPanel.classList.remove('visible');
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
  if ((location.hash || '') === '#obs-ws') {
    setTimeout(() => {
      document.getElementById('obs-ws-settings-section')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }, 80);
  }
  history.replaceState(null, '', '/');
} else if (_dashParams.get('kd') === '1') {
  openKDSetup();
  history.replaceState(null, '', '/');
} else if (_dashParams.get('about') === '1') {
  openAbout();
  history.replaceState(null, '', '/');
}
