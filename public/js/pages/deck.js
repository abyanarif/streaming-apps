/* deck.js — Stream Deck controller */

function icon(name, cls) {
  return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="/icons/sprite.svg#${name}"/></svg>`;
}
function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escAttr(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function getType(n) {
  const e = n.split('.').pop().toLowerCase();
  if (['jpg','jpeg','png','gif','webp'].includes(e)) return 'image';
  if (['mp4','webm','mov'].includes(e)) return 'video';
  return 'audio';
}
function getLabel(f) { return (f.settings && f.settings.displayName) || f.name; }
function safeThumbUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!s) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^\/(assets|api\/thumb)\/[^?#\s\\]+$/.test(s) && !s.includes('..')) return s;
  return null;
}
function safeCounterColor(c, fallback = 'var(--primary)') {
  return typeof c === 'string' && /^#[0-9a-fA-F]{3,6}$/.test(c.trim()) ? c.trim() : fallback;
}
function getThumb(f) {
  const t = getType(f.name);
  if (t === 'image') return '/assets/' + encodeURIComponent(f.name);
  if (t === 'video') {
    const td = safeThumbUrl(f.settings && f.settings.thumbnailData);
    return td || '/api/thumb/' + encodeURIComponent(f.name);
  }
  return null;
}

/* Toast */
function toast(msg) {
  let c = document.querySelector('.toast-container');
  if (!c) { c = document.createElement('div'); c.className = 'toast-container'; document.body.appendChild(c); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = icon('info') + ' ' + escHtml(msg);
  c.appendChild(t);
  setTimeout(() => { t.remove(); }, 3000);
}

/* ── LAN & FOCUS STREAM DECK MODE ────────────────────────── */
const _isLan = !['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const _isFocusParam = new URLSearchParams(location.search).get('focus') === '1';
const _isFocusMode = _isLan || _isFocusParam;
if (_isLan) document.body.classList.add('lan-mode');
if (_isFocusMode) document.body.classList.add('focus-deck-mode');

function vibrateTap() {
  try {
    if (_isFocusMode && typeof navigator.vibrate === 'function') navigator.vibrate(20);
  } catch {}
}

let _obsActionPending = false;

/* ── SOCKET ──────────────────────────────────────────────── */
const socket = io();
window.socket = socket;
socket.on('connect', () => { document.querySelectorAll('.status-pill .sdot').forEach(d => d.classList.add('on')); });
socket.on('disconnect', () => { document.querySelectorAll('.status-pill .sdot').forEach(d => d.classList.remove('on')); });

/* BroadcastChannel for shortcut sync */
try {
  const _kskChannel = new BroadcastChannel('ksk');
  _kskChannel.onmessage = (e) => {
    if (e.data && e.data.type === 'shortcuts_toggle') {
      updateGlobalKeyListeners();
      applyShortcutVisibility();
      toast(e.data.enabled ? 'Shortcut aktif' : 'Shortcut dimatikan');
    }
  };
} catch {}

/* OBS URL */
let obsUrl = location.protocol + '//' + location.hostname + ':' + location.port + '/obs.html';
(async () => {
  try { const r = await fetch('/api/local-ip'); const d = await r.json(); obsUrl = 'http://' + d.ip + ':' + d.port + '/obs.html'; } catch {}
})();

/* ── STATE ───────────────────────────────────────────────── */
let files = [], active = null, lastSig = '';
let curTab = 'all';
let editingTabId = null;
let editMode = false;
let scMode = false;

let settings = defSettings();
let settingsSaveTimer = null;
function defSettings() {
  return { cols: 4, rows: 4, hideAll: false, hideMobileUI: false, showShortcuts: false, tabs: [], obsCards: {}, avatarCards: {}, counterColors: {}, shortcuts: {}, counterShortcuts: {}, counterDecShortcuts: {}, counterResShortcuts: {}, tabShortcuts: {} };
}

/* ── AVATAR STUDIO STATE (LAN-safe: /api/avatar/state, /expr, /reset) ── */
let avatarState = { enabled: false, activeExpr: 'neutral', baseExpr: 'neutral', mode: 'base', expressions: [] };
const AV_CARD_ICONS = ['smile', 'laugh', 'flame', 'sparkles', 'heart', 'coins', 'zap', 'moon'];
const AV_DISPLAY_ICONS = [...AV_CARD_ICONS, 'alert-triangle', 'frown', 'star', 'gift', 'users', 'volume-2', 'mic'];
const AV_EXPR_I18N = {
  neutral: 'av_expr_neutral',
  happy: 'av_expr_happy',
  angry: 'av_expr_angry',
  shock: 'av_expr_shock',
  sad: 'av_expr_sad',
  rich: 'av_expr_rich',
  hype: 'av_expr_hype',
  sleepy: 'av_expr_sleepy',
};
let editingAvCardId = null;
let avModalIcon = 'smile';
let _avActionPending = false;

function isAvatarCardId(id) {
  return typeof id === 'string' && id.startsWith('av:');
}
function getAvatarCardMap() {
  return (settings && settings.avatarCards && typeof settings.avatarCards === 'object') ? settings.avatarCards : {};
}
function getAvExprLabel(expr) {
  if (!expr) return '';
  if (!expr.isCustom && AV_EXPR_I18N[expr.id]) {
    return tDeck(AV_EXPR_I18N[expr.id], expr.label || expr.id);
  }
  return expr.label || expr.id;
}
function updateAvatarToolbarUI() {
  const addAvBtn = document.getElementById('add-av-card-btn');
  if (addAvBtn) {
    addAvBtn.classList.toggle('hidden', !(!_isLan && avatarState.enabled === true && editMode));
  }
  if (curTab === '__avatar__' && !avatarState.enabled) {
    const tabs = settings.tabs || [];
    curTab = settings.hideAll ? (tabs[0]?.id || 'all') : 'all';
    renderTabs();
  } else {
    renderBottomTabs();
  }
}
async function loadAvatarState() {
  try {
    const r = await fetch('/api/avatar/state');
    if (!r.ok) return;
    const d = await r.json();
    if (d && typeof d === 'object') {
      avatarState = { ...avatarState, ...d };
      updateAvatarToolbarUI();
      render();
    }
  } catch {}
}
async function triggerAvatarExprDirect(exprId, mode, durationMs) {
  if (!avatarState.enabled) {
    toast(tDeck('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
    return false;
  }
  if (_avActionPending) return false;
  _avActionPending = true;
  setTimeout(() => { _avActionPending = false; }, 120);
  try {
    const isReset = exprId === '__reset__';
    const r = await fetch(isReset ? '/api/avatar/reset' : '/api/avatar/expr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: isReset ? '{}' : JSON.stringify({
        exprId,
        mode: mode || undefined,
        durationMs: mode === 'timed' ? (Number(durationMs) || 3500) : undefined
      })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || tDeck('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return false;
    }
    if (d.state) {
      avatarState = { ...avatarState, ...d.state };
      render();
    }
    return true;
  } catch {
    toast(tDeck('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
    return false;
  }
}
async function resetAvatarExprDirect() {
  return triggerAvatarExprDirect('__reset__');
}
async function triggerAvatarCard(cardId) {
  const card = getAvatarCardMap()[cardId];
  if (!card) {
    toast('Kartu avatar tidak ditemukan.');
    return;
  }
  await triggerAvatarExprDirect(card.exprId, card.mode, card.durationMs);
}

/* ── OBS WEBSOCKET STATE ─────────────────────────────────── */
let obsStatus = { enabled: false, connected: false, connecting: false, reconnecting: false, reason: 'disabled', error: null };
let obsState = { enabled: false, connected: false, connecting: false, currentScene: null, scenes: [], inputs: [], transitions: [] };
const obsSourceState = {};
const OBS_CARD_ICONS = ['layers', 'monitor', 'video', 'mic', 'volume-2', 'eye', 'rotate-ccw', 'zap'];
let editingObsCardId = null;
let obsModalKind = 'obs-scene';
let obsModalIcon = 'layers';

function isObsCardId(id) {
  return typeof id === 'string' && id.startsWith('obs:');
}
function tDeck(key, fallback) {
  if (typeof KSK !== 'undefined' && typeof KSK.t === 'function') {
    const val = KSK.t(key);
    if (val && val !== key) return val;
  }
  return fallback;
}
function getObsCardMap() {
  return (settings && settings.obsCards && typeof settings.obsCards === 'object') ? settings.obsCards : {};
}
function getDeckItemLabel(id) {
  if (isObsCardId(id)) {
    const c = getObsCardMap()[id];
    return (c && (c.label || c.sceneName || c.inputName || c.actionType)) || id;
  }
  if (isAvatarCardId(id)) {
    const c = getAvatarCardMap()[id];
    return (c && (c.label || c.exprId)) || id;
  }
  const f = files.find(x => x.name === id);
  return f ? getLabel(f) : id;
}
function updateObsToolbarUI() {
  const pill = document.getElementById('dk-obs-pill');
  const pillTxt = document.getElementById('dk-obs-pill-text');
  const addBtn = document.getElementById('add-obs-card-btn');
  const showObs = !_isLan && obsState.enabled === true;

  if (pill) {
    pill.classList.toggle('hidden', !showObs);
    let state = 'offline';
    let label = 'OBS Offline';
    if (obsState.connected) {
      state = 'connected';
      label = obsState.currentScene ? `OBS: ${obsState.currentScene}` : 'OBS Connected';
    } else if (obsStatus.connecting || obsStatus.reconnecting || obsState.connecting) {
      state = 'connecting';
      label = 'OBS...';
    }
    pill.setAttribute('data-state', state);
    if (pillTxt) pillTxt.textContent = label;
  }
  if (addBtn) {
    addBtn.classList.toggle('hidden', !(showObs && editMode));
  }
  updateAvatarToolbarUI();
  updateFocusHeaderUI();
  renderFocusObsStrip();
  if (curTab === '__obs__' && !obsState.enabled) {
    const tabs = settings.tabs || [];
    curTab = settings.hideAll ? (tabs[0]?.id || 'all') : 'all';
    renderTabs();
  } else {
    renderBottomTabs();
  }
}

function updateFocusHeaderUI() {
  if (!_isFocusMode) return;
  const tally = document.getElementById('dk-focus-tally');
  const livePill = document.getElementById('dk-focus-live-pill');
  const sceneEl = document.getElementById('dk-focus-scene');
  if (!tally || !sceneEl) return;

  let state = 'offline';
  let text = tDeck('deck_focus_offline', 'OBS Offline');
  let showLive = false;

  if (!obsState.enabled) {
    state = 'disabled';
    text = 'Deck Fokus';
  } else if (obsState.connected) {
    state = 'connected';
    if (obsState.currentScene) {
      showLive = true;
      text = obsState.currentScene;
    } else {
      text = tDeck('obs_ws_status_connected', 'Tersambung');
    }
  } else if (obsStatus.connecting || obsStatus.reconnecting || obsState.connecting) {
    state = 'connecting';
    text = tDeck('obs_ws_status_connecting', 'Menyambungkan…');
  }

  tally.setAttribute('data-state', state);
  if (livePill) livePill.classList.toggle('hidden', !showLive);
  sceneEl.textContent = text;
}

function renderFocusObsStrip() {
  const strip = document.getElementById('dk-obs-strip');
  if (!strip) return;
  const scenes = Array.isArray(obsState.scenes) ? obsState.scenes : [];
  const shouldShow = _isFocusMode && obsState.enabled === true && obsState.connected === true && scenes.length > 0;
  strip.classList.toggle('hidden', !shouldShow);
  if (!shouldShow) {
    strip.innerHTML = '';
    return;
  }
  strip.innerHTML = scenes.map(s => {
    const isLive = obsState.currentScene === s.name;
    const nm = escAttr(s.name);
    return `<button type="button" class="dk-scene-pill${isLive ? ' is-live' : ''}" data-obs-scene="${nm}" aria-pressed="${isLive}">
      <span class="dk-scene-pill-dot" aria-hidden="true"></span>
      <span class="dk-scene-pill-name">${escHtml(s.name)}</span>
    </button>`;
  }).join('');
}

async function executeObsAction(payload, feedbackEl = null, lockDoubleTap = false) {
  if (!obsState.enabled) {
    toast(tDeck('obs_ws_disabled_notice', 'OBS WebSocket dimatikan di Performance Mode.'));
    return false;
  }
  if (!obsState.connected) {
    toast(tDeck('obs_ws_err_not_connected', 'OBS belum tersambung.'));
    return false;
  }
  if (lockDoubleTap && _obsActionPending) return false;
  if (lockDoubleTap) {
    _obsActionPending = true;
    setTimeout(() => { _obsActionPending = false; }, 150);
  }

  try {
    const r = await fetch('/api/obs-ws/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || tDeck('obs_ws_err_not_connected', 'Perintah OBS gagal dijalankan.'));
      return false;
    }
    if (payload.type === 'toggle-source') {
      obsSourceState[`${payload.sceneName}::${payload.sceneItemId}`] = payload.enabled;
      render();
    } else if (payload.type === 'save-replay') {
      toast(tDeck('obs_card_replay_saved', 'Replay berhasil disimpan.'));
      if (feedbackEl) {
        feedbackEl.classList.add('obs-flash-ok');
        setTimeout(() => feedbackEl.classList.remove('obs-flash-ok'), 1200);
      }
    }
    return true;
  } catch {
    toast(tDeck('obs_ws_err_not_connected', 'OBS belum tersambung.'));
    return false;
  }
}

async function loadObsState() {
  try {
    const r = await fetch('/api/obs-ws/state');
    if (!r.ok) return;
    const d = await r.json();
    if (d && typeof d === 'object') {
      obsState = { ...obsState, ...d };
      obsStatus = { ...obsStatus, enabled: d.enabled === true, connected: d.connected === true, connecting: d.connecting === true };
      updateObsToolbarUI();
      render();
    }
  } catch {}
}
async function triggerObsCard(cardId) {
  if (!obsState.enabled) {
    toast('OBS WebSocket dimatikan di Performance Mode.');
    return;
  }
  if (!obsState.connected) {
    toast('OBS belum tersambung.');
    return;
  }
  const card = getObsCardMap()[cardId];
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
      const nextEnabled = obsSourceState[key] === undefined ? false : !obsSourceState[key];
      payload = { type: 'toggle-source', sceneName: card.sceneName, sceneItemId: card.sceneItemId, enabled: nextEnabled };
    } else if (card.actionType === 'save-replay') {
      payload = { type: 'save-replay' };
    }
  }
  if (!payload) return;
  const el = document.querySelector(`.dk-obs-card[data-nm="${CSS.escape(cardId)}"]`);
  await executeObsAction(payload, el, payload.type === 'switch-scene');
}
async function loadSettingsFromServer() {
  try {
    const r = await fetch('/api/deck-settings');
    const data = await r.json();
    if (data && typeof data === 'object') settings = { ...defSettings(), ...data };
  } catch {}
  updateGlobalKeyListeners();
}
function saveSettings() {
  if (_isLan) return;
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    settingsSaveTimer = null;
    fetch('/api/deck-settings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    }).catch(() => {});
  }, 300);
}
function flushSaveSettings(force = false) {
  if (_isLan) return;
  if (!force && !settingsSaveTimer) return;
  if (settingsSaveTimer) {
    clearTimeout(settingsSaveTimer);
    settingsSaveTimer = null;
  }
  fetch('/api/deck-settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings)
  }).catch(() => {});
}

/* ── LOAD FILES ──────────────────────────────────────────── */
async function loadFiles() {
  try { const r = await fetch('/api/media'); files = await r.json(); } catch { files = []; }
  const sig = files.map(f => f.name + (f.settings ? (f.settings.displayName || '') + (f.settings.thumbnailData ? '1' : '0') : '0')).join('|');
  if (sig !== lastSig) { lastSig = sig; renderTabs(); render(); return; }
  document.querySelectorAll('.dk-card').forEach(c => c.classList.toggle('act', c.dataset.nm === active));
}

/* ── TABS ────────────────────────────────────────────────── */
function renderTabs() {
  const bar = document.getElementById('tabbar');
  const tabs = settings.tabs || [];
  const hideAll = settings.hideAll;
  let html = '';
  if (!hideAll) {
    html += `<div class="dk-tab${curTab === 'all' ? ' on' : ''}" data-tid="all">All</div>`;
  } else if (curTab === 'all' && tabs.length) {
    curTab = tabs[0].id;
  }
  tabs.forEach(t => {
    if (editMode || scMode) {
      html += `<div class="dk-tab${curTab === t.id ? ' on' : ''}" data-tid="${escAttr(t.id)}">
        ${escHtml(t.name)}
        <button class="tab-edit-btn" data-edit-tid="${escAttr(t.id)}" title="Edit tab">${icon('settings')}</button>
        ${editMode ? `<button class="tab-del-btn" data-del-tid="${escAttr(t.id)}" title="Hapus tab">${icon('x')}</button>` : ''}
      </div>`;
    } else {
      html += `<div class="dk-tab${curTab === t.id ? ' on' : ''}" data-tid="${escAttr(t.id)}">${escHtml(t.name)}</div>`;
    }
  });
  html += `<div class="dk-tab-add" onclick="openNewTab()" title="New tab">${icon('plus')}</div>`;
  bar.innerHTML = html;
  renderBottomTabs();
}
function renderBottomTabs() {
  const nav = document.getElementById('dk-bottom-tabs');
  if (!nav) return;
  if (!_isFocusMode) {
    nav.innerHTML = '';
    return;
  }
  const tabs = settings.tabs || [];
  let html = '';
  if (!settings.hideAll) {
    const active = curTab === 'all';
    html += `<button type="button" role="tab" aria-selected="${active}" class="dk-bottom-tab${active ? ' is-active' : ''}" data-tid="all">All</button>`;
  }
  tabs.forEach(t => {
    const active = curTab === t.id;
    html += `<button type="button" role="tab" aria-selected="${active}" class="dk-bottom-tab${active ? ' is-active' : ''}" data-tid="${escAttr(t.id)}">${escHtml(t.name)}</button>`;
  });
  if (obsState.enabled === true) {
    const active = curTab === '__obs__';
    html += `<button type="button" role="tab" aria-selected="${active}" class="dk-bottom-tab${active ? ' is-active' : ''}" data-tid="__obs__">${icon('layers')}<span>${escHtml(tDeck('deck_focus_obs_tab', 'OBS'))}</span></button>`;
  }
  if (avatarState.enabled === true) {
    const active = curTab === '__avatar__';
    html += `<button type="button" role="tab" aria-selected="${active}" class="dk-bottom-tab${active ? ' is-active' : ''}" data-tid="__avatar__">${icon('smile')}<span>${escHtml(tDeck('deck_focus_avatar_tab', 'Avatar'))}</span></button>`;
  }
  nav.innerHTML = html;
}
function switchTab(id) { curTab = id; renderTabs(); render(); updateCounterDisplay(); }

/* ── EDIT & SHORTCUT MODE ────────────────────────────────── */
function toggleEditMode() {
  editMode = !editMode;
  if (editMode && scMode) toggleShortcutMode();
  const btn = document.getElementById('edit-mode-btn');
  btn.innerHTML = editMode ? icon('check') : icon('pencil');
  btn.classList.toggle('edit-on', editMode);
  document.getElementById('grid').classList.toggle('edit-mode', editMode);
  document.getElementById('counter-btn-wrap').classList.toggle('edit-mode-counters', editMode);
  const bar = document.getElementById('editor-bar');
  if (bar) bar.classList.toggle('visible', editMode);
  const gwrap = document.querySelector('.dk-gwrap');
  if (gwrap) gwrap.style.paddingBottom = (editMode || scMode) ? '56px' : '';
  updateObsToolbarUI();
  renderTabs(); render();
}
function exitEditorMode() { if (editMode) toggleEditMode(); }

function toggleShortcutMode() {
  scMode = !scMode;
  if (scMode && editMode) toggleEditMode();
  const scBtn = document.getElementById('sc-mode-btn');
  const grid = document.getElementById('grid');
  const scBar = document.getElementById('shortcut-bar');
  const gwrap = document.querySelector('.dk-gwrap');
  if (scBtn) scBtn.classList.toggle('active', scMode);
  if (grid) grid.classList.toggle('sc-mode', scMode);
  if (scBar) scBar.classList.toggle('visible', scMode);
  if (gwrap) gwrap.style.paddingBottom = (editMode || scMode) ? '56px' : '';
  const counterWrap = document.getElementById('counter-btn-wrap');
  if (counterWrap) counterWrap.classList.toggle('sc-mode-counters', scMode);
  renderTabs();
}

/* ── GRID RENDER ─────────────────────────────────────────── */
function renderObsCardHTML(card) {
  const id = escAttr(card.id);
  const label = escHtml(card.label || card.sceneName || card.inputName || card.actionType || 'OBS');
  const sc = (settings.shortcuts || {})[card.id];
  const scText = sc ? escHtml(formatShortcut(sc)) : '';
  const offline = !obsState.enabled || !obsState.connected;

  let cls = 'dk-card dk-obs-card';
  let badge = '';
  let sub = '';
  let iconName = OBS_CARD_ICONS.includes(card.icon) ? card.icon : 'layers';

  if (card.kind === 'obs-scene') {
    const isLive = obsState.connected && obsState.currentScene === card.sceneName;
    if (isLive) {
      cls += ' obs-tally-live';
      badge = 'LIVE';
    }
    sub = card.sceneName || 'Scene';
  } else if (card.kind === 'obs-action') {
    if (card.actionType === 'toggle-mute') {
      const inp = (obsState.inputs || []).find(x => x.name === card.inputName);
      if (inp && inp.muted) {
        cls += ' obs-muted';
        badge = 'MUTED';
        iconName = iconName === 'volume-2' ? 'volume-x' : 'mic-off';
      } else if (inp) {
        cls += ' obs-unmuted';
        badge = 'ON';
      }
      sub = card.inputName || 'Mute';
    } else if (card.actionType === 'toggle-source') {
      const key = `${card.sceneName}::${card.sceneItemId}`;
      if (obsSourceState[key] === false) {
        cls += ' obs-src-hidden';
        badge = 'OFF';
        iconName = 'eye-off';
      }
      sub = `${card.sceneName || ''} #${card.sceneItemId ?? ''}`.trim();
    } else if (card.actionType === 'save-replay') {
      iconName = OBS_CARD_ICONS.includes(card.icon) ? card.icon : 'rotate-ccw';
      sub = 'Replay Buffer';
    }
  }
  if (offline) cls += ' obs-offline';

  return `<div class="${cls}" data-nm="${id}" data-obs-card="1" draggable="${editMode ? 'true' : 'false'}" title="${escAttr(sub || label)}">
    <div class="dk-drag-handle" title="Drag to reorder">${icon('grip-vertical')}</div>
    <button type="button" class="dk-obs-edit-btn" data-edit-obs="${id}" title="Edit kartu OBS" aria-label="Edit kartu OBS">${icon('settings')}</button>
    <div class="dk-sc-handle" title="Set Shortcut">${icon('keyboard')}</div>
    ${badge ? `<div class="dk-obs-tally-badge">${badge}</div>` : ''}
    <div class="dk-obs-card-icon">${icon(iconName)}</div>
    <div class="dk-obs-card-title">${label}</div>
    <div class="dk-obs-card-sub">${escHtml(sub)}</div>
    <div class="dk-sc-badge">${scText}</div>
  </div>`;
}

function renderAvatarCardHTML(card) {
  const id = escAttr(card.id);
  const label = escHtml(card.label || card.exprId || 'Avatar');
  const sc = (settings.shortcuts || {})[card.id];
  const scText = sc ? escHtml(formatShortcut(sc)) : '';
  const offline = !avatarState.enabled;
  const isActive = avatarState.enabled && card.exprId !== '__reset__' && avatarState.activeExpr === card.exprId;
  const exprMeta = (avatarState.expressions || []).find(e => e && e.id === card.exprId);
  const iconName = AV_DISPLAY_ICONS.includes(card.icon) ? card.icon : 'smile';
  const colorTok = ['primary', 'accent', 'success', 'warning', 'danger', 'live'].includes(card.color) ? card.color : 'primary';

  let cls = `dk-card dk-av-card dk-av-c-${colorTok}`;
  if (isActive) cls += ' av-expr-active';
  if (offline) cls += ' av-offline';

  let media = `<div class="dk-obs-card-icon">${icon(iconName)}</div>`;
  if (exprMeta && exprMeta.isCustom && exprMeta.images && exprMeta.images.idle) {
    media = `<img class="dk-av-tile-thumb" src="/avatar-assets/${encodeURIComponent(exprMeta.images.idle)}" alt="" loading="lazy">`;
  }
  const sub = card.exprId === '__reset__'
    ? tDeck('deck_avatar_reset', 'Reset Netral')
    : (exprMeta ? getAvExprLabel(exprMeta) : card.exprId);

  return `<div class="${cls}" data-nm="${id}" data-av-card="1" draggable="${editMode ? 'true' : 'false'}" title="${escAttr(sub || label)}">
    <div class="dk-drag-handle" title="Drag to reorder">${icon('grip-vertical')}</div>
    <button type="button" class="dk-obs-edit-btn" data-edit-av="${id}" title="Edit kartu Avatar" aria-label="Edit kartu Avatar">${icon('settings')}</button>
    <div class="dk-sc-handle" title="Set Shortcut">${icon('keyboard')}</div>
    ${isActive ? `<div class="dk-obs-tally-badge">${escHtml(tDeck('deck_avatar_active_badge', 'AKTIF'))}</div>` : ''}
    ${media}
    <div class="dk-obs-card-title">${label}</div>
    <div class="dk-obs-card-sub">${escHtml(sub)}</div>
    <div class="dk-sc-badge">${scText}</div>
  </div>`;
}

function getAllDeckEntries() {
  const obsMap = getObsCardMap();
  const avMap = getAvatarCardMap();
  const entries = [
    ...files.map(f => ({ id: f.name, kind: 'media', file: f })),
    ...Object.values(obsMap).filter(Boolean).map(c => ({ id: c.id, kind: 'obs', card: c })),
    ...Object.values(avMap).filter(Boolean).map(c => ({ id: c.id, kind: 'avatar', card: c })),
  ];
  return entries;
}

function renderVirtualAvatarTab(g) {
  if (!avatarState.enabled) {
    g.innerHTML = `<div class="dk-empty">${icon('smile')}<br>${escHtml(tDeck('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'))}</div>`;
    return;
  }
  const exprs = Array.isArray(avatarState.expressions) ? avatarState.expressions : [];
  let html = `<div class="dk-obs-sec-hdr">${icon('smile')}<span>${escHtml(tDeck('deck_focus_avatar_tab', 'Avatar'))}</span></div>`;
  html += `<button type="button" class="dk-av-tile dk-av-tile-reset" data-av-reset="1">
    <div class="dk-obs-card-icon">${icon('rotate-ccw')}</div>
    <div class="dk-obs-card-title">${escHtml(tDeck('deck_avatar_reset', 'Reset Netral'))}</div>
    <div class="dk-obs-card-sub">${escHtml(getAvExprLabel({ id: avatarState.baseExpr || 'neutral', isCustom: false }))}</div>
  </button>`;

  html += exprs.map(expr => {
    const active = avatarState.activeExpr === expr.id;
    const lbl = escHtml(getAvExprLabel(expr));
    const safeMode = expr.mode === 'timed' ? 'timed' : 'toggle';
    const dur = Number(expr.durationMs) || 3500;
    const ic = AV_DISPLAY_ICONS.includes(expr.icon) ? expr.icon : 'smile';
    const media = (expr.isCustom && expr.images && expr.images.idle)
      ? `<img class="dk-av-tile-thumb" src="/avatar-assets/${encodeURIComponent(expr.images.idle)}" alt="" loading="lazy">`
      : `<div class="dk-obs-card-icon">${icon(ic)}</div>`;
    return `<button type="button" class="dk-av-tile${active ? ' av-expr-active' : ''}" data-av-expr="${escAttr(expr.id)}" data-av-mode="${safeMode}" data-av-dur="${dur}" aria-pressed="${active}">
      ${active ? `<span class="dk-obs-tally-badge">${escHtml(tDeck('deck_avatar_active_badge', 'AKTIF'))}</span>` : ''}
      ${media}
      <div class="dk-obs-card-title">${lbl}</div>
      <div class="dk-obs-card-sub">${safeMode === 'timed' ? `${dur}ms` : 'Toggle'}</div>
    </button>`;
  }).join('');

  g.innerHTML = html;
}

function renderVirtualObsTab(g) {
  if (!obsState.enabled) {
    g.innerHTML = `<div class="dk-empty">${icon('layers')}<br>OBS WebSocket dimatikan di Performance Mode.</div>`;
    return;
  }
  if (!obsState.connected) {
    g.innerHTML = `<div class="dk-empty">${icon('wifi-off')}<br>OBS belum tersambung.<br>Sambungkan OBS dari aplikasi di PC.</div>`;
    return;
  }
  const scenes = Array.isArray(obsState.scenes) ? obsState.scenes : [];
  const inputs = Array.isArray(obsState.inputs) ? obsState.inputs : [];
  let html = '';

  html += `<div class="dk-obs-sec-hdr">${icon('layers')}<span>${escHtml(tDeck('deck_focus_scenes_title', 'Scenes'))}</span></div>`;
  if (!scenes.length) {
    html += `<div class="dk-empty">Belum ada scene di OBS.</div>`;
  } else {
    html += scenes.map(s => {
      const isLive = obsState.currentScene === s.name;
      return `<button type="button" class="dk-obs-tile${isLive ? ' obs-tally-live' : ''}" data-obs-scene="${escAttr(s.name)}" aria-pressed="${isLive}">
        ${isLive ? `<span class="dk-obs-tally-badge">${escHtml(tDeck('deck_focus_live_badge', 'LIVE'))}</span>` : ''}
        <div class="dk-obs-card-icon">${icon('layers')}</div>
        <div class="dk-obs-card-title">${escHtml(s.name)}</div>
        <div class="dk-obs-card-sub">${isLive ? escHtml(tDeck('deck_focus_live_badge', 'LIVE')) : escHtml(tDeck('obs_card_kind_scene', 'Scene'))}</div>
      </button>`;
    }).join('');
  }

  html += `<div class="dk-obs-sec-hdr">${icon('zap')}<span>${escHtml(tDeck('deck_focus_actions_title', 'Aksi cepat'))}</span></div>`;
  html += inputs.map(inp => {
    const muted = inp.muted === true;
    return `<button type="button" class="dk-obs-tile${muted ? ' obs-muted' : ' obs-unmuted'}" data-obs-mute="${escAttr(inp.name)}" aria-pressed="${muted}">
      <span class="dk-obs-tally-badge">${muted ? 'MUTED' : 'ON'}</span>
      <div class="dk-obs-card-icon">${icon(muted ? 'mic-off' : 'mic')}</div>
      <div class="dk-obs-card-title">${escHtml(inp.name)}</div>
      <div class="dk-obs-card-sub">${muted ? 'Mute' : 'Aktif'}</div>
    </button>`;
  }).join('');
  html += `<button type="button" class="dk-obs-tile" data-obs-replay="1">
    <div class="dk-obs-card-icon">${icon('rotate-ccw')}</div>
    <div class="dk-obs-card-title">Save Replay</div>
    <div class="dk-obs-card-sub">Replay Buffer</div>
  </button>`;

  g.innerHTML = html;
}

function render() {
  applyGridSize();
  const g = document.getElementById('grid');
  if (curTab === '__obs__') {
    g.classList.remove('edit-mode');
    renderVirtualObsTab(g);
    return;
  }
  if (curTab === '__avatar__') {
    g.classList.remove('edit-mode');
    renderVirtualAvatarTab(g);
    return;
  }
  const q = document.getElementById('srch').value.toLowerCase();
  const allEntries = getAllDeckEntries();
  let list = [...allEntries];

  if (curTab === 'all' && settings.globalOrder && settings.globalOrder.length) {
    list.sort((a, b) => {
      const ai = settings.globalOrder.indexOf(a.id);
      const bi = settings.globalOrder.indexOf(b.id);
      if (ai < 0 && bi < 0) return 0;
      if (ai < 0) return 1;
      if (bi < 0) return -1;
      return ai - bi;
    });
  }
  if (curTab !== 'all') {
    const tab = (settings.tabs || []).find(t => t.id === curTab);
    if (tab) {
      list = (tab.items || []).map(id => allEntries.find(e => e.id === id)).filter(Boolean);
    } else { list = []; }
  }
  if (q) {
    list = list.filter(e => {
      const lbl = e.kind === 'obs'
        ? `${e.card.label || ''} ${e.card.sceneName || ''} ${e.card.inputName || ''}`
        : (e.kind === 'avatar'
          ? `${e.card.label || ''} ${e.card.exprId || ''}`
          : `${getLabel(e.file)} ${e.file.name}`);
      return lbl.toLowerCase().includes(q);
    });
  }

  if (!list.length) {
    g.innerHTML = `<div class="dk-empty">${icon('layout-grid')}<br>No memes here.<br>Add some to this tab!</div>`;
    return;
  }

  g.innerHTML = list.map(entry => {
    if (entry.kind === 'obs') return renderObsCardHTML(entry.card);
    if (entry.kind === 'avatar') return renderAvatarCardHTML(entry.card);
    const f = entry.file;
    const nm = escAttr(f.name);
    const label = escHtml(getLabel(f));
    const isAct = f.name === active, hasCfg = !!f.settings;
    const t = getType(f.name);
    const thumb = getThumb(f);

    let media;
    if (t === 'audio') {
      const s = f.settings || {};
      const safeAudioImg = safeThumbUrl(s.audioThumbImg);
      if (s.audioThumbMode === 'image' && safeAudioImg) {
        media = `<img src="${escAttr(safeAudioImg)}" loading="lazy" alt="">`;
      } else if (s.audioThumbMode === 'text' && s.audioThumbText) {
        media = `<div class="dk-vaudio"><div class="dk-vaudio-ic">${escHtml(s.audioThumbText)}</div></div>`;
      } else {
        media = `<div class="dk-vaudio">${icon('music')}<div class="dk-vaudio-nm">${label}</div></div>`;
      }
    } else {
      media = `<img src="${escAttr(thumb)}" loading="lazy" alt="" data-fallback-icon="${t === 'video' ? 'video' : 'image'}">`;
    }

    const sc = (settings.shortcuts || {})[f.name];
    const scText = sc ? escHtml(formatShortcut(sc)) : '';
    return `<div class="dk-card${isAct ? ' act' : ''}${hasCfg ? '' : ' nc'}" data-nm="${nm}"
      draggable="${editMode ? 'true' : 'false'}">
      <div class="dk-drag-handle" title="Drag to reorder">${icon('grip-vertical')}</div>
      <div class="dk-sc-handle" title="Set Shortcut">${icon('keyboard')}</div>
      <div class="dk-clive">LIVE</div>${media}
      <div class="dk-clbl">${label}</div>
      <div class="dk-sc-badge">${scText}</div></div>`;
  }).join('');
  document.getElementById('grid').classList.toggle('edit-mode', editMode);
}

function applyGridSize() {
  const g = document.getElementById('grid');
  if (!g) return;
  if (_isFocusMode) {
    g.style.gridTemplateColumns = '';
    return;
  }
  const cols = settings.cols || 4;
  g.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
}

/* ── DRAG & DROP ─────────────────────────────────────────── */
let dragSrcName = null;
function dragStart(e, name) {
  if (!editMode) { e.preventDefault(); return; }
  dragSrcName = name;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', name);
  setTimeout(() => {
    const el = document.querySelector(`.dk-card[data-nm="${CSS.escape(name)}"]`);
    if (el) el.classList.add('dragging');
  }, 0);
}
function dragEnd() { document.querySelectorAll('.dk-card').forEach(c => c.classList.remove('dragging', 'drag-over')); }
function dragOver(e) {
  if (!editMode) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drag-over');
}
function dragLeave(e) { e.currentTarget.classList.remove('drag-over'); }
function dropOn(e, targetName) {
  e.preventDefault(); e.stopPropagation();
  document.querySelectorAll('.dk-card').forEach(c => c.classList.remove('drag-over', 'dragging'));
  if (!dragSrcName || dragSrcName === targetName) { dragSrcName = null; return; }
  if (curTab !== 'all') {
    const tab = (settings.tabs || []).find(t => t.id === curTab);
    if (!tab) { dragSrcName = null; return; }
    const currentOrder = Array.from(document.querySelectorAll('.dk-card[data-nm]')).map(c => c.dataset.nm);
    const si = currentOrder.indexOf(dragSrcName), ti = currentOrder.indexOf(targetName);
    if (si < 0 || ti < 0) { dragSrcName = null; return; }
    currentOrder.splice(si, 1); currentOrder.splice(ti, 0, dragSrcName);
    const tabSet = new Set(tab.items);
    tab.items = [...currentOrder.filter(n => tabSet.has(n)), ...currentOrder.filter(n => !tabSet.has(n))];
    saveSettings();
  } else {
    const currentOrder = Array.from(document.querySelectorAll('.dk-card[data-nm]')).map(c => c.dataset.nm);
    const si = currentOrder.indexOf(dragSrcName), ti = currentOrder.indexOf(targetName);
    if (si < 0 || ti < 0) { dragSrcName = null; return; }
    currentOrder.splice(si, 1); currentOrder.splice(ti, 0, dragSrcName);
    const rest = getAllDeckEntries().map(e => e.id).filter(id => !currentOrder.includes(id));
    settings.globalOrder = [...currentOrder, ...rest];
    saveSettings();
  }
  dragSrcName = null; lastSig = ''; render();
}

/* ── TRIGGER ─────────────────────────────────────────────── */
async function trigger(name) {
  if (isObsCardId(name)) {
    return triggerObsCard(name);
  }
  if (isAvatarCardId(name)) {
    return triggerAvatarCard(name);
  }
  const f = files.find(x => x.name === name); if (!f) return;
  active = name;
  document.querySelectorAll('.dk-card').forEach(c => c.classList.toggle('act', c.dataset.nm === active));
  await fetch('/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: name, ...(f.settings || {}) }) });
}

/* ── SETTINGS PANEL ──────────────────────────────────────── */
const settingsModal = document.getElementById('settings-modal');
function openSettings() { buildGszGrid(); updateToggle(); applyShortcutVisibility(); settingsModal.showModal(); }
function closeSettings() { flushSaveSettings(); settingsModal.close(); }
settingsModal.addEventListener('click', e => {
  if (e.target === settingsModal) { closeSettings(); return; }
  const row = e.target.closest('.dk-toggle-row[data-toggle-for]');
  if (!row || e.target.closest('label.toggle')) return;
  const input = document.getElementById(row.dataset.toggleFor);
  if (!input || input.disabled) return;
  input.checked = !input.checked;
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

let hoverCols = 4, hoverRows = 4;
let _gszCells = [];
let _lastHoverR = 0, _lastHoverC = 0;
function buildGszGrid() {
  const g = document.getElementById('gsz-grid');
  const cols = settings.cols || 4, rows = settings.rows || 4;
  if (!_gszCells.length) {
    let html = '';
    for (let r = 1; r <= 6; r++) {
      for (let c = 1; c <= 8; c++) {
        html += `<div class="dk-gsz-cell" data-r="${r}" data-c="${c}"></div>`;
      }
    }
    g.innerHTML = html;
    _gszCells = Array.from(g.querySelectorAll('.dk-gsz-cell')).map(el => ({
      el, r: +el.dataset.r, c: +el.dataset.c
    }));
  }
  for (let i = 0; i < _gszCells.length; i++) {
    const item = _gszCells[i];
    item.el.classList.toggle('selected', item.r <= rows && item.c <= cols);
    item.el.classList.remove('hover');
  }
  _lastHoverR = 0; _lastHoverC = 0;
  document.getElementById('gsz-label').textContent = `${cols} \u00d7 ${rows}`;
}
document.getElementById('gsz-grid').addEventListener('mouseover', e => {
  const cell = e.target.closest('.dk-gsz-cell');
  if (!cell) return;
  const r = +cell.dataset.r, c = +cell.dataset.c;
  if (r === _lastHoverR && c === _lastHoverC) return;
  _lastHoverR = r; _lastHoverC = c;
  for (let i = 0; i < _gszCells.length; i++) {
    const item = _gszCells[i];
    item.el.classList.toggle('hover', item.r <= r && item.c <= c);
  }
  document.getElementById('gsz-label').textContent = `${c} \u00d7 ${r}`;
});
document.getElementById('gsz-grid').addEventListener('mouseleave', () => {
  if (_lastHoverR === 0 && _lastHoverC === 0) return;
  _lastHoverR = 0; _lastHoverC = 0;
  const cols = settings.cols || 4, rows = settings.rows || 4;
  for (let i = 0; i < _gszCells.length; i++) {
    _gszCells[i].el.classList.remove('hover');
  }
  document.getElementById('gsz-label').textContent = `${cols} \u00d7 ${rows}`;
});
document.getElementById('gsz-grid').addEventListener('click', e => {
  const cell = e.target.closest('.dk-gsz-cell');
  if (!cell) return;
  settings.cols = +cell.dataset.c; settings.rows = +cell.dataset.r;
  flushSaveSettings(true); buildGszGrid(); applyGridSize(); updateCounterDisplay();
});

function toggleHideAll(forceVal) {
  const prevTab = curTab;
  settings.hideAll = typeof forceVal === 'boolean' ? forceVal : !settings.hideAll;
  if (settings.hideAll && curTab === 'all') {
    const tabs = settings.tabs || [];
    curTab = tabs.length ? tabs[0].id : 'all';
  }
  flushSaveSettings(true); updateToggle(); renderTabs();
  if (curTab !== prevTab) render();
}
function toggleHideMobileUI(forceVal) {
  settings.hideMobileUI = typeof forceVal === 'boolean' ? forceVal : !settings.hideMobileUI;
  flushSaveSettings(true); updateToggle(); applyMobileClean();
}
function applyMobileClean() {
  document.querySelector('.dk-main').classList.toggle('mobile-clean', !!settings.hideMobileUI);
}
function toggleShowShortcuts(forceVal) {
  settings.showShortcuts = typeof forceVal === 'boolean' ? forceVal : !settings.showShortcuts;
  flushSaveSettings(true); updateToggle();
}
function updateToggle() {
  document.getElementById('hide-all-toggle').checked = !!settings.hideAll;
  document.getElementById('hide-mobile-toggle').checked = !!settings.hideMobileUI;
  document.getElementById('show-shortcuts-toggle').checked = !!settings.showShortcuts;
  document.getElementById('deck-sc-toggle').checked = isShortcutEnabled();
  document.getElementById('grid').classList.toggle('show-shortcuts', !!settings.showShortcuts);
}

/* ── SHORTCUT VISIBILITY ─────────────────────────────────── */
function isShortcutEnabled() { return localStorage.getItem('shortcuts_enabled') !== 'false'; }
function applyShortcutVisibility() {
  const enabled = isShortcutEnabled();
  const scBtn = document.getElementById('sc-mode-btn');
  if (scBtn) scBtn.style.display = enabled ? '' : 'none';
  const csc = document.getElementById('counter-sc-section');
  if (csc) csc.style.display = enabled ? '' : 'none';
  const tsc = document.getElementById('tab-sc-section');
  if (tsc) tsc.style.display = enabled ? '' : 'none';
  const dsc = document.getElementById('shortcut-display-section');
  if (dsc) dsc.style.display = enabled ? '' : 'none';
  const deckToggle = document.getElementById('deck-sc-toggle');
  if (deckToggle) deckToggle.checked = enabled;
}
function toggleShortcutFromDeck(forceVal) {
  const newVal = typeof forceVal === 'boolean' ? forceVal : !isShortcutEnabled();
  localStorage.setItem('shortcuts_enabled', String(newVal));
  applyShortcutVisibility(); updateGlobalKeyListeners();
  try { new BroadcastChannel('ksk').postMessage({ type: 'shortcuts_toggle', enabled: newVal }); } catch {}
  try { if (window.kskElectron && window.kskElectron.setShortcutEnabled) window.kskElectron.setShortcutEnabled(newVal); } catch {}
  toast(newVal ? 'Shortcut aktif' : 'Shortcut dimatikan');
}
document.getElementById('hide-all-toggle')?.addEventListener('change', e => toggleHideAll(e.target.checked));
document.getElementById('hide-mobile-toggle')?.addEventListener('change', e => toggleHideMobileUI(e.target.checked));
document.getElementById('show-shortcuts-toggle')?.addEventListener('change', e => toggleShowShortcuts(e.target.checked));
document.getElementById('deck-sc-toggle')?.addEventListener('change', e => toggleShortcutFromDeck(e.target.checked));

/* ── TAB PANEL ───────────────────────────────────────────── */
const tabModal = document.getElementById('tab-modal');
let selectedCounters = [];
function populateTabCounterSel(selectedVals) {
  selectedCounters = Array.isArray(selectedVals) ? [...selectedVals] : (selectedVals ? [selectedVals] : []);
  const picker = document.getElementById('tab-counter-picker');
  if (!picker) return;
  let html = counters.map(c => {
    const isSel = selectedCounters.includes(c.filename);
    const color = safeCounterColor(settings.counterColors && settings.counterColors[c.filename]);
    return `<div class="dk-cpick-card${isSel ? ' on' : ''}" data-fn="${escAttr(c.filename)}" style="${isSel ? `border-color:${escAttr(color)};background:color-mix(in srgb,${escAttr(color)} 15%,transparent);` : ''}">
      <div style="${isSel ? `color:${escAttr(color)}` : ''}">${icon('zap')}</div>
      <div class="dk-cpick-card-name">${escHtml(c.name)}</div>
    </div>`;
  }).join('');
  if (!html) html = '<div style="font-size:12px;color:var(--text-muted);padding:var(--s-2);text-align:center;">Belum ada counter. Buat dulu di Dashboard.</div>';
  picker.innerHTML = html;
}
function toggleCounterSel(filename) {
  const idx = selectedCounters.indexOf(filename);
  if (idx >= 0) selectedCounters.splice(idx, 1);
  else selectedCounters.push(filename);
  populateTabCounterSel(selectedCounters);
}
function openNewTab() {
  editingTabId = null;
  document.getElementById('tab-panel-title').textContent = 'New Tab';
  document.getElementById('tab-name-inp').value = '';
  document.getElementById('char-count').textContent = '0/6';
  populateTabCounterSel([]);
  renderMemeSel([]);
  document.getElementById('tab-footer').innerHTML =
    `<button class="btn btn-secondary btn-compact" onclick="closeTabPanel()">Cancel</button>
     <button class="btn btn-primary btn-compact" onclick="saveTab()">Save Tab</button>`;
  _editingTabShortcut = null;
  updateTabScPreview();
  tabModal.showModal();
}
function openEditTab(id) {
  const tab = (settings.tabs || []).find(t => t.id === id);
  if (!tab) return;
  editingTabId = id;
  document.getElementById('tab-panel-title').textContent = 'Edit Tab';
  document.getElementById('tab-name-inp').value = tab.name;
  onTabNameInput();
  populateTabCounterSel(tab.counters || (tab.counter ? [tab.counter] : []));
  renderMemeSel(tab.items || []);
  document.getElementById('tab-footer').innerHTML =
    `<button class="btn btn-danger btn-compact" data-del-tid="${escAttr(id)}">Delete</button>
     <div style="flex:1"></div>
     <button class="btn btn-secondary btn-compact" onclick="closeTabPanel()">Cancel</button>
     <button class="btn btn-primary btn-compact" onclick="saveTab()">Save</button>`;
  _editingTabShortcut = (settings.tabShortcuts || {})[id] || null;
  updateTabScPreview();
  tabModal.showModal();
}
function closeTabPanel() { tabModal.close(); editingTabId = null; }
tabModal.addEventListener('click', e => { if (e.target === tabModal) closeTabPanel(); });

function onTabNameInput() {
  const inp = document.getElementById('tab-name-inp');
  const visual = [...inp.value];
  const count = visual.length;
  if (count > 6) inp.value = visual.slice(0, 6).join('');
  document.getElementById('char-count').textContent = Math.min(count, 6) + '/6';
}
function renderMemeSel(selected) {
  const g = document.getElementById('meme-sel-grid');
  const mediaHtml = files.map(f => {
    const nm = f.name;
    const label = escHtml(getLabel(f));
    const t = getType(nm);
    const thumb = getThumb(f);
    const isSel = selected.includes(nm);
    let media;
    if (t === 'audio') {
      media = `<div class="dk-saudio">${icon('music')}<small>${label}</small></div>`;
    } else {
      media = `<img src="${escAttr(thumb)}" loading="lazy" alt="" onerror="this.style.display='none'">`;
    }
    return `<div class="dk-sel-card${isSel ? ' on' : ''}" data-nm="${escAttr(nm)}">
      ${media}
      <div class="dk-sel-check">${icon('check')}</div>
      <div class="dk-sel-card-lbl">${label}</div>
    </div>`;
  }).join('');
  const obsHtml = Object.values(getObsCardMap()).filter(Boolean).map(c => {
    const isSel = selected.includes(c.id);
    const lbl = escHtml(c.label || c.sceneName || c.inputName || c.actionType || 'OBS');
    const ic = OBS_CARD_ICONS.includes(c.icon) ? c.icon : 'layers';
    return `<div class="dk-sel-card${isSel ? ' on' : ''}" data-nm="${escAttr(c.id)}">
      <div class="dk-saudio">${icon(ic)}<small>${lbl}</small></div>
      <div class="dk-sel-check">${icon('check')}</div>
      <div class="dk-sel-card-lbl">${lbl}</div>
    </div>`;
  }).join('');
  const avHtml = Object.values(getAvatarCardMap()).filter(Boolean).map(c => {
    const isSel = selected.includes(c.id);
    const lbl = escHtml(c.label || c.exprId || 'Avatar');
    const ic = AV_CARD_ICONS.includes(c.icon) ? c.icon : 'smile';
    return `<div class="dk-sel-card${isSel ? ' on' : ''}" data-nm="${escAttr(c.id)}">
      <div class="dk-saudio">${icon(ic)}<small>${lbl}</small></div>
      <div class="dk-sel-check">${icon('check')}</div>
      <div class="dk-sel-card-lbl">${lbl}</div>
    </div>`;
  }).join('');
  g.innerHTML = obsHtml + avHtml + mediaHtml;
}
function toggleSel(el) { el.classList.toggle('on'); }
function saveTab() {
  const name = document.getElementById('tab-name-inp').value.trim();
  if (!name) { document.getElementById('tab-name-inp').focus(); return; }
  const selected = Array.from(document.querySelectorAll('.dk-sel-card.on')).map(el => el.dataset.nm).filter(Boolean);
  const countersArr = [...selectedCounters];
  if (!settings.tabs) settings.tabs = [];
  let tabId = editingTabId;
  if (editingTabId) {
    const idx = settings.tabs.findIndex(t => t.id === editingTabId);
    if (idx >= 0) settings.tabs[idx] = { id: editingTabId, name, items: selected, counters: countersArr, counter: countersArr[0] || null };
  } else {
    tabId = 'tab_' + Date.now();
    settings.tabs.push({ id: tabId, name, items: selected, counters: countersArr, counter: countersArr[0] || null });
    curTab = tabId;
  }
  if (!settings.tabShortcuts) settings.tabShortcuts = {};
  if (_editingTabShortcut) settings.tabShortcuts[tabId] = _editingTabShortcut;
  else delete settings.tabShortcuts[tabId];
  saveSettings(); closeTabPanel(); renderTabs(); render(); updateCounterDisplay();
  updateGlobalKeyListeners();
}
function deleteTab(id) {
  if (!confirm('Delete this tab?')) return;
  settings.tabs = (settings.tabs || []).filter(t => t.id !== id);
  if (curTab === id) curTab = settings.hideAll ? (settings.tabs[0]?.id || 'all') : 'all';
  saveSettings(); closeTabPanel(); renderTabs(); render();
}

/* ── COUNTERS ────────────────────────────────────────────── */
let counters = [];
let counterPollTimer = null, counterHoldTimer = null;
let counterHoldStart_t = null, counterHoldAnimFrame = null, counterHoldActive = false;

async function loadCounters() {
  try { const r = await fetch('/api/counters'); counters = await r.json(); } catch { counters = []; }
}
function getTabCounters(tabId) {
  if (tabId === 'all' || tabId === '__obs__' || tabId === '__avatar__') return [];
  const tab = (settings.tabs || []).find(t => t.id === tabId);
  if (!tab) return [];
  const list = tab.counters || (tab.counter ? [tab.counter] : []);
  return list.map(fn => counters.find(c => c.filename === fn)).filter(Boolean);
}
function getTabCounter(tabId) { return getTabCounters(tabId)[0] || null; }

function getFocusCols() {
  const isLandscape = window.innerWidth > window.innerHeight;
  if (isLandscape && window.innerWidth >= 780) return 6;
  if (isLandscape && window.innerWidth >= 560) return 5;
  return 3;
}

function updateCounterDisplay() {
  const counterList = getTabCounters(curTab);
  const wrap = document.getElementById('counter-btn-wrap');
  clearInterval(counterPollTimer); counterPollTimer = null;
  if (!counterList.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  wrap.style.display = 'flex';

  const cols = _isFocusMode ? getFocusCols() : (settings.cols || 4);
  const gwrap = document.querySelector('.dk-gwrap');
  const gwrapW = gwrap ? gwrap.clientWidth : 0;
  const gapPx = 7;
  const cardSize = Math.max(70, Math.floor(((gwrapW || 320) - 20 - gapPx * (cols - 1)) / cols));
  const valFontSize = Math.round(cardSize * 0.32);
  const nameFontSize = Math.max(9, Math.round(cardSize * 0.1));

  wrap.innerHTML = counterList.map((counter, i) => {
    const color = safeCounterColor(settings.counterColors && settings.counterColors[counter.filename]);
    return `<div class="dk-counter-btn" id="counter-btn-${i}"
      style="--counter-color:${escAttr(color)};width:${cardSize}px;height:${cardSize}px;"
      data-filename="${escAttr(counter.filename)}" data-idx="${i}">
      <div class="dk-counter-gear" title="Edit">${icon('settings')}</div>
      <div class="dk-counter-btn-val" id="counter-btn-val-${i}" style="font-size:${valFontSize}px">0</div>
      <div class="dk-counter-btn-name" id="counter-btn-name-${i}" style="font-size:${nameFontSize}px">${escHtml(counter.name)}</div>
      <div class="dk-counter-progress" id="counter-progress-${i}"></div>
    </div>`;
  }).join('');

  counterList.forEach((counter, i) => fetchAndShowCounterVal(counter.filename, i));
  counterPollTimer = setInterval(() => {
    getTabCounters(curTab).forEach((c, i) => fetchAndShowCounterVal(c.filename, i));
  }, 2000);
}

async function fetchAndShowCounterVal(filename, idx) {
  try {
    const r = await fetch('/api/counters/' + encodeURIComponent(filename) + '/value');
    const d = await r.json();
    const el = document.getElementById('counter-btn-val-' + idx);
    if (el) el.textContent = d.value ?? '0';
  } catch {}
}
async function incrementCounter(idx) {
  const counterList = getTabCounters(curTab);
  const counter = counterList[idx]; if (!counter) return;
  try {
    const r = await fetch('/api/counters/' + encodeURIComponent(counter.filename) + '/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'inc' })
    });
    const d = await r.json();
    if (d.ok) { const el = document.getElementById('counter-btn-val-' + idx); if (el) el.textContent = String(d.value); }
  } catch {}
}

socket.on('counter-updated', (data) => {
  if (!data || !data.filename) return;
  const counterList = getTabCounters(curTab);
  for (let i = 0; i < counterList.length; i++) {
    if (counterList[i].filename === data.filename) {
      const el = document.getElementById('counter-btn-val-' + i);
      if (el) el.textContent = String(data.value);
    }
  }
});

function counterHoldStart(e, idx) {
  e.preventDefault(); counterHoldActive = true; counterHoldStart_t = Date.now();
  const progress = document.getElementById('counter-progress-' + idx);
  const btn = document.getElementById('counter-btn-' + idx);
  if (!progress || !btn) return;
  progress.style.transition = 'none'; progress.style.width = '0%';
  progress.className = 'dk-counter-progress';
  function animate() {
    if (!counterHoldActive) return;
    const elapsed = Date.now() - counterHoldStart_t;
    if (elapsed < 3000) {
      progress.style.width = (elapsed / 3000) * 100 + '%';
      if (elapsed > 500) { progress.className = 'dk-counter-progress minus'; btn.classList.add('holding-minus'); btn.classList.remove('holding-reset'); }
    } else if (elapsed < 5000) {
      progress.style.width = Math.min(33.3 + ((elapsed - 3000) / 2000) * 66.7, 100) + '%';
      progress.className = 'dk-counter-progress reset'; btn.classList.remove('holding-minus'); btn.classList.add('holding-reset');
    } else { progress.style.width = '100%'; }
    counterHoldAnimFrame = requestAnimationFrame(animate);
  }
  counterHoldAnimFrame = requestAnimationFrame(animate);
}
async function counterHoldEnd(e, idx) {
  if (!counterHoldActive) return;
  counterHoldActive = false; cancelAnimationFrame(counterHoldAnimFrame);
  const elapsed = Date.now() - (counterHoldStart_t || Date.now());
  const btn = document.getElementById('counter-btn-' + idx);
  const progress = document.getElementById('counter-progress-' + idx);
  if (btn) btn.classList.remove('holding-minus', 'holding-reset');
  if (progress) { progress.style.width = '0%'; progress.className = 'dk-counter-progress'; }
  const counterList = getTabCounters(curTab);
  const counter = counterList[idx]; if (!counter) return;
  const op = elapsed >= 5000 ? 'reset' : elapsed >= 3000 ? 'dec' : null;
  if (op) {
    const r = await fetch('/api/counters/' + encodeURIComponent(counter.filename) + '/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op })
    });
    const d = await r.json();
    if (d.ok) { const el = document.getElementById('counter-btn-val-' + idx); if (el) el.textContent = String(d.value); }
  } else { await incrementCounter(idx); }
}
function counterHoldCancel(idx) {
  if (!counterHoldActive) return;
  counterHoldActive = false; cancelAnimationFrame(counterHoldAnimFrame);
  const btn = document.getElementById('counter-btn-' + idx);
  const progress = document.getElementById('counter-progress-' + idx);
  if (btn) btn.classList.remove('holding-minus', 'holding-reset');
  if (progress) { progress.style.width = '0%'; progress.className = 'dk-counter-progress'; }
}

/* ── COUNTER EDIT ────────────────────────────────────────── */
const COLOR_PRESETS = [
  { color: '#7C3AED', name: 'Violet' }, { color: '#3DD6A0', name: 'Green' },
  { color: '#FF8A65', name: 'Coral' }, { color: '#FFC457', name: 'Amber' },
  { color: '#f97316', name: 'Orange' }, { color: '#a855f7', name: 'Purple' },
  { color: '#ec4899', name: 'Pink' }, { color: '#14b8a6', name: 'Teal' },
  { color: '#e2e8f0', name: 'White' }, { color: '#fbbf24', name: 'Gold' },
  { color: '#34d399', name: 'Emerald' }, { color: '#fb7185', name: 'Rose' },
];

let editingCounterFilename = null, currentPickerColor = '#7C3AED';
const counterEditModal = document.getElementById('counter-edit-modal');

function openCounterEdit(filename) {
  editingCounterFilename = filename;
  currentPickerColor = safeCounterColor(settings.counterColors && settings.counterColors[filename], '#7C3AED');
  document.getElementById('color-custom-inp').value = currentPickerColor;
  document.getElementById('color-hex-display').textContent = currentPickerColor;
  renderColorPresets();
  const scInc = (settings.counterShortcuts || {})[filename];
  const scDec = (settings.counterDecShortcuts || {})[filename];
  const scRes = (settings.counterResShortcuts || {})[filename];
  document.getElementById('counter-sc-inc-preview').textContent = scInc ? formatShortcut(scInc) : 'Belum diatur';
  document.getElementById('counter-sc-dec-preview').textContent = scDec ? formatShortcut(scDec) : 'Belum diatur';
  document.getElementById('counter-sc-res-preview').textContent = scRes ? formatShortcut(scRes) : 'Belum diatur';
  counterEditModal.showModal();
}
function closeCounterEdit() { counterEditModal.close(); editingCounterFilename = null; }
counterEditModal.addEventListener('click', e => { if (e.target === counterEditModal) closeCounterEdit(); });

function renderColorPresets() {
  document.getElementById('color-presets').innerHTML = COLOR_PRESETS.map(p =>
    `<div class="dk-color-swatch${p.color.toLowerCase() === currentPickerColor.toLowerCase() ? ' on' : ''}"
      style="background:${p.color}" title="${p.name}" data-color="${p.color}"></div>`
  ).join('');
}
document.getElementById('color-presets').addEventListener('click', e => {
  const swatch = e.target.closest('[data-color]');
  if (!swatch) return;
  currentPickerColor = swatch.dataset.color;
  document.getElementById('color-custom-inp').value = currentPickerColor;
  document.getElementById('color-hex-display').textContent = currentPickerColor;
  renderColorPresets();
});
function pickCustomColor(color) {
  currentPickerColor = safeCounterColor(color, '#7C3AED');
  document.getElementById('color-hex-display').textContent = currentPickerColor;
  renderColorPresets();
}
function saveCounterEdit() {
  if (!editingCounterFilename) return;
  if (!settings.counterColors) settings.counterColors = {};
  settings.counterColors[editingCounterFilename] = safeCounterColor(currentPickerColor, '#7C3AED');
  saveSettings(); closeCounterEdit(); updateCounterDisplay();
}

/* ── SHORTCUT SYSTEM ─────────────────────────────────────── */
let _scContext = null, _scTarget = null;
let _scMods = { Ctrl: false, Alt: false, Shift: false };
let _scKey = null, _scKeyType = 'alpha';
let _editingTabShortcut = null;

function formatShortcut(sc) {
  if (!sc || !sc.key) return '';
  return [sc.ctrl ? 'Ctrl' : '', sc.alt ? 'Alt' : '', sc.shift ? 'Shift' : ''].filter(Boolean).concat(sc.key).join('+');
}

const scModal = document.getElementById('sc-modal');
function openShortcutModal(context, target) {
  _scContext = context; _scTarget = target;
  _scMods = { Ctrl: false, Alt: false, Shift: false }; _scKey = null;
  let existing = null;
  if (context === 'card') existing = (settings.shortcuts || {})[target];
  if (context === 'counter_inc') existing = (settings.counterShortcuts || {})[target];
  if (context === 'counter_dec') existing = (settings.counterDecShortcuts || {})[target];
  if (context === 'counter_res') existing = (settings.counterResShortcuts || {})[target];
  if (context === 'tab') existing = _editingTabShortcut;
  if (existing) {
    _scMods.Ctrl = !!existing.ctrl; _scMods.Alt = !!existing.alt; _scMods.Shift = !!existing.shift;
    _scKey = existing.key || null;
    if (_scKey && _scKey.startsWith('F')) _scKeyType = 'fn';
    else if (_scKey && /^\d$/.test(_scKey)) _scKeyType = 'num';
    else _scKeyType = 'alpha';
  }
  let label = target || context;
  if (context === 'card') label = getDeckItemLabel(target);
  if (context.startsWith('counter')) {
    const act = context.split('_')[1];
    const cName = target ? target.replace(/\.[^/.]+$/, '') : 'Counter';
    label = `${cName} (${act === 'inc' ? '+1' : act === 'dec' ? '-1' : 'Reset'})`;
  }
  if (context === 'tab') label = (settings.tabs || []).find(t => t.id === target)?.name || 'Tab';
  document.getElementById('sc-for-name').textContent = label;
  _scKeyType = _scKeyType || 'alpha';
  document.querySelectorAll('.dk-key-tab').forEach(t => t.classList.remove('on'));
  document.querySelectorAll('.dk-key-tab').forEach(t => {
    if (t.textContent.includes(_scKeyType === 'alpha' ? 'A' : _scKeyType === 'num' ? '0' : 'F')) t.classList.add('on');
  });
  updateScModUI(); renderScKeyGrid(_scKeyType); updateScPreview();
  scModal.showModal();
}
function closeShortcutModal() { scModal.close(); }
scModal.addEventListener('click', e => { if (e.target === scModal) closeShortcutModal(); });

function toggleMod(mod) { _scMods[mod] = !_scMods[mod]; updateScModUI(); updateScPreview(); }
function updateScModUI() {
  document.getElementById('mod-ctrl').classList.toggle('on', !!_scMods.Ctrl);
  document.getElementById('mod-alt').classList.toggle('on', !!_scMods.Alt);
  document.getElementById('mod-shift').classList.toggle('on', !!_scMods.Shift);
}
function switchKeyTab(type, el) {
  _scKeyType = type; _scKey = null;
  document.querySelectorAll('.dk-key-tab').forEach(t => t.classList.remove('on'));
  el.classList.add('on');
  renderScKeyGrid(type); updateScPreview();
}
function renderScKeyGrid(type) {
  const grid = document.getElementById('sc-key-grid');
  let keys = [];
  if (type === 'alpha') { keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''); grid.className = 'dk-key-grid alpha'; }
  else if (type === 'num') { keys = ['0','1','2','3','4','5','6','7','8','9','NumPad0','NumPad1','NumPad2','NumPad3','NumPad4','NumPad5','NumPad6','NumPad7','NumPad8','NumPad9']; grid.className = 'dk-key-grid num'; }
  else { keys = Array.from({ length: 24 }, (_, i) => 'F' + (i + 1)); grid.className = 'dk-key-grid fn'; }
  grid.innerHTML = keys.map(k => {
    const isUsed = checkShortcutInUse(k);
    return `<button class="dk-key-btn${isUsed ? ' used' : ''}${_scKey === k ? ' on' : ''}" data-key="${k}">${k}</button>`;
  }).join('');
}
document.getElementById('sc-key-grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-key]');
  if (!btn) return;
  const k = btn.dataset.key;
  _scKey = _scKey === k ? null : k;
  renderScKeyGrid(_scKeyType); updateScPreview();
});

function checkShortcutInUse(k) {
  const combo = (_scMods.Ctrl ? 'Ctrl+' : '') + (_scMods.Alt ? 'Alt+' : '') + (_scMods.Shift ? 'Shift+' : '') + k;
  const fmt = (sc) => (sc.ctrl ? 'Ctrl+' : '') + (sc.alt ? 'Alt+' : '') + (sc.shift ? 'Shift+' : '') + sc.key;
  for (const [fn, sc] of Object.entries(settings.shortcuts || {})) {
    if (fn !== _scTarget && fmt(sc) === combo) return getDeckItemLabel(fn);
  }
  const cGroups = { inc: settings.counterShortcuts, dec: settings.counterDecShortcuts, res: settings.counterResShortcuts };
  for (const [type, group] of Object.entries(cGroups)) {
    for (const [fn, sc] of Object.entries(group || {})) {
      if (fmt(sc) === combo) return `${fn.replace('.txt', '')} (${type === 'inc' ? '+1' : type === 'dec' ? '-1' : 'Reset'})`;
    }
  }
  for (const [tabId, sc] of Object.entries(settings.tabShortcuts || {})) {
    if (tabId !== editingTabId && fmt(sc) === combo) {
      const tab = settings.tabs.find(t => t.id === tabId);
      return `Tab: ${tab ? tab.name : tabId}`;
    }
  }
  return null;
}
function updateScPreview() {
  const el = document.getElementById('sc-preview');
  const mods = [_scMods.Ctrl ? 'Ctrl' : '', _scMods.Alt ? 'Alt' : '', _scMods.Shift ? 'Shift' : ''].filter(Boolean);
  if (!_scKey && !mods.length) { el.innerHTML = '<span style="color:var(--text-muted)">Pilih modifier + key</span>'; return; }
  const comboStr = [...mods, _scKey || '?'].join('+');
  let html = `<b>${comboStr}</b>`;
  if (_scKey) {
    const owner = checkShortcutInUse(_scKey);
    if (owner) html += `<div class="dk-sc-prev-warn">${icon('alert-triangle')} Terhubung ke: ${escHtml(owner)}</div>`;
  }
  el.innerHTML = html;
}
function clearShortcutModal() {
  _scMods = { Ctrl: false, Alt: false, Shift: false }; _scKey = null;
  updateScModUI(); renderScKeyGrid(_scKeyType); updateScPreview();
}
function saveShortcutModal() {
  if (!_scKey) { toast('Pilih key terlebih dahulu'); return; }
  const sc = { key: _scKey, ctrl: _scMods.Ctrl, alt: _scMods.Alt, shift: _scMods.Shift };
  if (_scContext === 'card') {
    if (!settings.shortcuts) settings.shortcuts = {};
    settings.shortcuts[_scTarget] = sc; saveSettings(); render();
  } else if (_scContext.startsWith('counter_')) {
    const act = _scContext.split('_')[1];
    if (act === 'inc') { if (!settings.counterShortcuts) settings.counterShortcuts = {}; settings.counterShortcuts[_scTarget] = sc; document.getElementById('counter-sc-inc-preview').textContent = formatShortcut(sc); }
    else if (act === 'dec') { if (!settings.counterDecShortcuts) settings.counterDecShortcuts = {}; settings.counterDecShortcuts[_scTarget] = sc; document.getElementById('counter-sc-dec-preview').textContent = formatShortcut(sc); }
    else if (act === 'res') { if (!settings.counterResShortcuts) settings.counterResShortcuts = {}; settings.counterResShortcuts[_scTarget] = sc; document.getElementById('counter-sc-res-preview').textContent = formatShortcut(sc); }
    saveSettings();
  } else if (_scContext === 'tab') { _editingTabShortcut = sc; updateTabScPreview(); }
  closeShortcutModal(); updateGlobalKeyListeners();
  toast('Shortcut disimpan: ' + formatShortcut(sc));
}
function updateTabScPreview() {
  const el = document.getElementById('tab-sc-preview');
  if (el) el.textContent = _editingTabShortcut ? formatShortcut(_editingTabShortcut) : 'Belum diatur';
}
function clearTabShortcut() { _editingTabShortcut = null; updateTabScPreview(); }
function clearCounterShortcut(type) {
  if (!editingCounterFilename) return;
  if (type === 'inc' && settings.counterShortcuts) { delete settings.counterShortcuts[editingCounterFilename]; document.getElementById('counter-sc-inc-preview').textContent = 'Belum diatur'; }
  if (type === 'dec' && settings.counterDecShortcuts) { delete settings.counterDecShortcuts[editingCounterFilename]; document.getElementById('counter-sc-dec-preview').textContent = 'Belum diatur'; }
  if (type === 'res' && settings.counterResShortcuts) { delete settings.counterResShortcuts[editingCounterFilename]; document.getElementById('counter-sc-res-preview').textContent = 'Belum diatur'; }
  saveSettings(); updateGlobalKeyListeners();
}

/* ── GLOBAL KEYBOARD LISTENERS ───────────────────────────── */
function updateGlobalKeyListeners() {
  if (window._scKeyHandler) document.removeEventListener('keydown', window._scKeyHandler);
  window._scKeyHandler = function (e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (localStorage.getItem('shortcuts_enabled') === 'false') return;
    const pressed = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + e.key.toUpperCase();
    const fmt = (sc) => (sc.ctrl ? 'Ctrl+' : '') + (sc.alt ? 'Alt+' : '') + (sc.shift ? 'Shift+' : '') + sc.key;
    for (const [fn, sc] of Object.entries(settings.shortcuts || {})) { if (pressed === fmt(sc)) { e.preventDefault(); trigger(fn); return; } }
    for (const [fn, sc] of Object.entries(settings.counterShortcuts || {})) { if (pressed === fmt(sc)) { e.preventDefault(); triggerCounterAction(fn, 'inc'); return; } }
    for (const [fn, sc] of Object.entries(settings.counterDecShortcuts || {})) { if (pressed === fmt(sc)) { e.preventDefault(); triggerCounterAction(fn, 'dec'); return; } }
    for (const [fn, sc] of Object.entries(settings.counterResShortcuts || {})) { if (pressed === fmt(sc)) { e.preventDefault(); triggerCounterAction(fn, 'res'); return; } }
    for (const [tabId, sc] of Object.entries(settings.tabShortcuts || {})) { if (pressed === fmt(sc)) { e.preventDefault(); switchTab(tabId); return; } }
  };
  document.addEventListener('keydown', window._scKeyHandler);
  if (window.kskElectron && window.kskElectron.registerShortcuts) {
    const scEnabled = localStorage.getItem('shortcuts_enabled') !== 'false';
    if (!scEnabled) { window.kskElectron.registerShortcuts([]); } else {
      let globalSc = [];
      const mapSc = (sc) => (sc.ctrl ? 'CommandOrControl+' : '') + (sc.alt ? 'Alt+' : '') + (sc.shift ? 'Shift+' : '') + sc.key;
      for (const [fn, sc] of Object.entries(settings.shortcuts || {})) globalSc.push({ combo: mapSc(sc), action: { type: 'card', target: fn } });
      for (const [fn, sc] of Object.entries(settings.counterShortcuts || {})) globalSc.push({ combo: mapSc(sc), action: { type: 'counter_inc', target: fn } });
      for (const [fn, sc] of Object.entries(settings.counterDecShortcuts || {})) globalSc.push({ combo: mapSc(sc), action: { type: 'counter_dec', target: fn } });
      for (const [fn, sc] of Object.entries(settings.counterResShortcuts || {})) globalSc.push({ combo: mapSc(sc), action: { type: 'counter_res', target: fn } });
      for (const [tabId, sc] of Object.entries(settings.tabShortcuts || {})) globalSc.push({ combo: mapSc(sc), action: { type: 'tab', target: tabId } });
      window.kskElectron.registerShortcuts(globalSc);
    }
  }
}

async function triggerCounterAction(filename, action) {
  try {
    const opMap = { inc: 'inc', dec: 'dec', res: 'reset' };
    const r = await fetch('/api/counters/' + encodeURIComponent(filename) + '/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: opMap[action] || action })
    });
    const d = await r.json(); if (!d.ok) return;
    const counterList = getTabCounters(curTab);
    const idx = counterList.findIndex(c => c.filename === filename);
    if (idx >= 0) {
      const el = document.getElementById('counter-btn-val-' + idx);
      if (el) el.textContent = String(d.value);
      const btn = document.getElementById('counter-btn-' + idx);
      if (btn) { btn.style.transform = 'scale(0.9)'; setTimeout(() => btn.style.transform = '', 100); }
    }
  } catch (e) { console.error('triggerCounterAction:', e); }
}

/* ── THUMB CACHE ─────────────────────────────────────────── */
function clearThumbCache() {
  try {
    document.querySelectorAll('.dk-card img, .dk-sel-card img').forEach(img => {
      const src = img.src.split('?')[0];
      img.src = src + '?t=' + Date.now();
    });
    KSK.closeSidebar();
    toast('Thumbnail cache cleared!');
  } catch { toast('Gagal clear cache'); }
}

/* ── MOBILE / WAKE LOCK / FULLSCREEN ─────────────────────── */
function applyMobileMode() {
  const mob = window.innerWidth <= 640;
  document.querySelectorAll('.desk-only').forEach(el => el.style.display = mob ? 'none' : '');
}
applyMobileMode();
window.addEventListener('resize', applyMobileMode);

function isWakeLockSupported() {
  return Boolean(typeof navigator !== 'undefined' && 'wakeLock' in navigator && navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
}
let wakeLock = null;
let wakeLockDesired = _isFocusMode;
let wakeLockUnsupported = !isWakeLockSupported();

function updateWakeLockBtnUI() {
  const btn = document.getElementById('dk-wakelock-btn');
  if (!btn) return;
  const activeLock = Boolean(wakeLock);
  let state = 'off';
  let label = tDeck('deck_focus_wake_off', 'Wake Lock mati');
  if (wakeLockUnsupported) {
    state = 'unsupported';
    label = tDeck('deck_focus_wake_unsupported', 'Wake Lock tidak didukung browser ini');
  } else if (activeLock) {
    state = 'on';
    label = tDeck('deck_focus_wake_on', 'Layar tetap nyala');
  }
  btn.classList.toggle('is-active', activeLock);
  btn.setAttribute('data-state', state);
  btn.setAttribute('aria-pressed', String(activeLock));
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

async function acquireWakeLock(userInitiated = false) {
  if (!isWakeLockSupported()) {
    wakeLockUnsupported = true;
    updateWakeLockBtnUI();
    if (userInitiated) toast('Wake Lock tidak didukung di browser atau koneksi HTTP ini.');
    return;
  }
  if (wakeLock) {
    updateWakeLockBtnUI();
    return;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    wakeLock = sentinel;
    wakeLockUnsupported = false;
    sentinel.addEventListener('release', () => {
      if (wakeLock === sentinel) wakeLock = null;
      updateWakeLockBtnUI();
    });
  } catch (err) {
    wakeLock = null;
    if (err && err.name === 'SecurityError') {
      wakeLockUnsupported = true;
      if (userInitiated) toast('Wake Lock butuh koneksi HTTPS atau localhost.');
    } else if (userInitiated) {
      toast('Tidak bisa mengaktifkan Wake Lock di perangkat ini.');
    }
  }
  updateWakeLockBtnUI();
}

async function releaseWakeLock() {
  const current = wakeLock;
  wakeLock = null;
  if (current) {
    try { await current.release(); } catch {}
  }
  updateWakeLockBtnUI();
}

function toggleWakeLock() {
  vibrateTap();
  if (wakeLock) {
    wakeLockDesired = false;
    releaseWakeLock();
  } else {
    wakeLockDesired = true;
    acquireWakeLock(true);
  }
}

updateWakeLockBtnUI();
if (wakeLockDesired) acquireWakeLock(false);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeLockDesired) acquireWakeLock(false);
});
document.getElementById('dk-wakelock-btn')?.addEventListener('click', toggleWakeLock);

function isFullscreenSupported() {
  return Boolean(document.fullscreenEnabled && document.documentElement && typeof document.documentElement.requestFullscreen === 'function');
}
function updateFullscreenBtnUI() {
  const btn = document.getElementById('dk-fullscreen-btn');
  if (!btn) return;
  if (!isFullscreenSupported()) {
    btn.classList.add('hidden');
    return;
  }
  const isFs = Boolean(document.fullscreenElement);
  btn.classList.remove('hidden');
  btn.classList.toggle('is-active', isFs);
  btn.setAttribute('aria-pressed', String(isFs));
  const label = isFs ? tDeck('deck_focus_exit_fullscreen', 'Keluar layar penuh') : tDeck('deck_focus_fullscreen', 'Layar penuh');
  btn.setAttribute('aria-label', label);
  btn.title = label;
  btn.innerHTML = icon(isFs ? 'minimize' : 'maximize');
}
async function toggleFullscreen() {
  vibrateTap();
  if (!isFullscreenSupported()) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {}
  updateFullscreenBtnUI();
}
updateFullscreenBtnUI();
document.addEventListener('fullscreenchange', updateFullscreenBtnUI);
document.getElementById('dk-fullscreen-btn')?.addEventListener('click', toggleFullscreen);

/* ── OBS CARD MODAL ──────────────────────────────────────── */
const obsCardModal = document.getElementById('obs-card-modal');

function setObsCardError(msg) {
  const el = document.getElementById('obs-card-error');
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function renderObsIconPicker() {
  const grid = document.getElementById('obs-card-icon-grid');
  if (!grid) return;
  grid.innerHTML = OBS_CARD_ICONS.map(name =>
    `<button type="button" class="dk-icon-opt${obsModalIcon === name ? ' is-active' : ''}" data-obs-icon="${name}" aria-label="${name}" aria-pressed="${obsModalIcon === name}">${icon(name)}</button>`
  ).join('');
}

function populateObsModalOptions(selectedCard) {
  const scenes = Array.isArray(obsState.scenes) ? obsState.scenes : [];
  const transitions = Array.isArray(obsState.transitions) ? obsState.transitions : [];
  const inputs = Array.isArray(obsState.inputs) ? obsState.inputs : [];

  const sceneSel = document.getElementById('obs-card-scene-sel');
  const sceneMan = document.getElementById('obs-card-scene-manual');
  if (sceneSel && sceneMan) {
    if (scenes.length) {
      sceneSel.classList.remove('hidden');
      sceneMan.classList.add('hidden');
      sceneSel.replaceChildren();
      scenes.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.name;
        opt.textContent = s.name;
        if (selectedCard && selectedCard.sceneName === s.name) opt.selected = true;
        sceneSel.appendChild(opt);
      });
    } else {
      sceneSel.classList.add('hidden');
      sceneMan.classList.remove('hidden');
      sceneMan.value = (selectedCard && selectedCard.sceneName) || '';
    }
  }

  const transSel = document.getElementById('obs-card-transition-sel');
  if (transSel) {
    transSel.replaceChildren();
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = tDeck('obs_card_default_transition', 'Pakai transisi aktif OBS');
    transSel.appendChild(defOpt);
    transitions.forEach(name => {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      if (selectedCard && selectedCard.transitionName === name) opt.selected = true;
      transSel.appendChild(opt);
    });
  }

  const inpSel = document.getElementById('obs-card-input-sel');
  const inpMan = document.getElementById('obs-card-input-manual');
  if (inpSel && inpMan) {
    if (inputs.length) {
      inpSel.classList.remove('hidden');
      inpMan.classList.add('hidden');
      inpSel.replaceChildren();
      inputs.forEach(inp => {
        const opt = document.createElement('option');
        opt.value = inp.name;
        opt.textContent = inp.name;
        if (selectedCard && selectedCard.inputName === inp.name) opt.selected = true;
        inpSel.appendChild(opt);
      });
    } else {
      inpSel.classList.add('hidden');
      inpMan.classList.remove('hidden');
      inpMan.value = (selectedCard && selectedCard.inputName) || '';
    }
  }

  const srcSceneSel = document.getElementById('obs-card-src-scene-sel');
  if (srcSceneSel) {
    srcSceneSel.replaceChildren();
    if (!scenes.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = obsState.connected ? 'Belum ada scene' : 'OBS belum tersambung';
      srcSceneSel.appendChild(opt);
    } else {
      scenes.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.name;
        opt.textContent = s.name;
        if (selectedCard && selectedCard.sceneName === s.name) opt.selected = true;
        srcSceneSel.appendChild(opt);
      });
    }
  }
}

async function loadObsSceneItemsForModal(sceneName, selectedItemId) {
  const itemSel = document.getElementById('obs-card-src-item-sel');
  const hint = document.getElementById('obs-card-src-hint');
  if (!itemSel || !hint) return;
  itemSel.replaceChildren();
  if (!sceneName || !obsState.connected) {
    hint.textContent = obsState.connected ? 'Pilih scene untuk memuat daftar source.' : 'Hubungkan OBS terlebih dahulu untuk memuat daftar source.';
    return;
  }
  hint.textContent = 'Memuat source...';
  try {
    const r = await fetch('/api/obs-ws/scene-items?sceneName=' + encodeURIComponent(sceneName));
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      hint.textContent = d.error || 'Gagal memuat daftar source.';
      return;
    }
    const items = Array.isArray(d.items) ? d.items : [];
    if (!items.length) {
      hint.textContent = 'Tidak ada source di scene ini.';
      return;
    }
    items.forEach(it => {
      const opt = document.createElement('option');
      opt.value = String(it.sceneItemId);
      opt.textContent = `${it.sourceName} (#${it.sceneItemId})`;
      if (selectedItemId !== undefined && Number(selectedItemId) === Number(it.sceneItemId)) opt.selected = true;
      itemSel.appendChild(opt);
      obsSourceState[`${sceneName}::${it.sceneItemId}`] = Boolean(it.enabled);
    });
    hint.textContent = `${items.length} source ditemukan.`;
  } catch {
    hint.textContent = 'Gagal memuat daftar source.';
  }
}

function updateObsModalVisibility() {
  const sceneFields = document.getElementById('obs-card-scene-fields');
  const actionFields = document.getElementById('obs-card-action-fields');
  const actionType = document.getElementById('obs-card-action-type')?.value || 'toggle-mute';
  const muteFields = document.getElementById('obs-card-mute-fields');
  const srcFields = document.getElementById('obs-card-source-fields');

  document.querySelectorAll('#obs-card-modal [data-obs-kind]').forEach(btn => {
    const active = btn.dataset.obsKind === obsModalKind;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  if (sceneFields) sceneFields.classList.toggle('hidden', obsModalKind !== 'obs-scene');
  if (actionFields) actionFields.classList.toggle('hidden', obsModalKind !== 'obs-action');
  if (muteFields) muteFields.classList.toggle('hidden', actionType !== 'toggle-mute');
  if (srcFields) srcFields.classList.toggle('hidden', actionType !== 'toggle-source');
}

function openObsCardModal(cardId = null) {
  if (!obsCardModal) return;
  editingObsCardId = cardId;
  const existing = cardId ? getObsCardMap()[cardId] : null;
  obsModalKind = existing ? existing.kind : 'obs-scene';
  obsModalIcon = (existing && OBS_CARD_ICONS.includes(existing.icon)) ? existing.icon : (obsModalKind === 'obs-scene' ? 'layers' : 'mic');

  const titleEl = document.getElementById('obs-card-modal-title');
  if (titleEl) titleEl.textContent = existing ? tDeck('obs_card_modal_title_edit', 'Edit Kartu OBS') : tDeck('obs_card_modal_title_new', 'Tambah Kartu OBS');
  const delBtn = document.getElementById('obs-card-delete-btn');
  if (delBtn) delBtn.classList.toggle('hidden', !existing);

  const labelEl = document.getElementById('obs-card-label');
  if (labelEl) labelEl.value = existing ? (existing.label || '') : '';
  const durEl = document.getElementById('obs-card-duration-inp');
  if (durEl) durEl.value = existing && existing.transitionDuration ? String(existing.transitionDuration) : '';
  const actEl = document.getElementById('obs-card-action-type');
  if (actEl) actEl.value = (existing && existing.actionType) || 'toggle-mute';

  setObsCardError('');
  populateObsModalOptions(existing);
  renderObsIconPicker();
  updateObsModalVisibility();
  obsCardModal.showModal();

  if (obsModalKind === 'obs-action' && actEl && actEl.value === 'toggle-source') {
    const srcScene = document.getElementById('obs-card-src-scene-sel')?.value || '';
    loadObsSceneItemsForModal(srcScene, existing ? existing.sceneItemId : undefined);
  }
}

function closeObsCardModal() {
  if (obsCardModal && obsCardModal.open) obsCardModal.close();
  editingObsCardId = null;
}

function saveObsCardFromModal() {
  const labelRaw = (document.getElementById('obs-card-label')?.value || '').trim();
  const id = editingObsCardId || `obs:${obsModalKind === 'obs-scene' ? 'scene' : 'act'}_${Date.now()}`;
  let card = null;

  if (obsModalKind === 'obs-scene') {
    const sceneSel = document.getElementById('obs-card-scene-sel');
    const sceneMan = document.getElementById('obs-card-scene-manual');
    const sceneName = (sceneSel && !sceneSel.classList.contains('hidden') ? sceneSel.value : sceneMan?.value || '').trim();
    if (!sceneName) {
      setObsCardError('Pilih atau ketik nama scene OBS.');
      return;
    }
    card = {
      id,
      kind: 'obs-scene',
      label: (labelRaw || sceneName).slice(0, 60),
      sceneName,
      icon: obsModalIcon,
    };
    const tr = (document.getElementById('obs-card-transition-sel')?.value || '').trim();
    if (tr) card.transitionName = tr;
    const durRaw = (document.getElementById('obs-card-duration-inp')?.value || '').trim();
    if (durRaw !== '') {
      const dur = Number(durRaw);
      if (!Number.isInteger(dur) || dur < 50 || dur > 20000) {
        setObsCardError('Durasi transisi harus antara 50 dan 20000 ms.');
        return;
      }
      card.transitionDuration = dur;
    }
  } else {
    const actionType = document.getElementById('obs-card-action-type')?.value || 'toggle-mute';
    card = {
      id,
      kind: 'obs-action',
      label: (labelRaw || (actionType === 'save-replay' ? 'Save Replay' : actionType)).slice(0, 60),
      actionType,
      icon: obsModalIcon,
    };
    if (actionType === 'toggle-mute') {
      const inpSel = document.getElementById('obs-card-input-sel');
      const inpMan = document.getElementById('obs-card-input-manual');
      const inputName = (inpSel && !inpSel.classList.contains('hidden') ? inpSel.value : inpMan?.value || '').trim();
      if (!inputName) {
        setObsCardError('Pilih atau ketik nama input audio OBS.');
        return;
      }
      card.inputName = inputName;
      if (!labelRaw) card.label = `Mute ${inputName}`.slice(0, 60);
    } else if (actionType === 'toggle-source') {
      const sceneName = (document.getElementById('obs-card-src-scene-sel')?.value || '').trim();
      const rawItemId = document.getElementById('obs-card-src-item-sel')?.value;
      const sceneItemId = rawItemId !== undefined && rawItemId !== '' ? Number(rawItemId) : NaN;
      if (!sceneName || !Number.isInteger(sceneItemId) || sceneItemId < 0) {
        setObsCardError('Pilih scene dan source terlebih dahulu.');
        return;
      }
      card.sceneName = sceneName;
      card.sceneItemId = sceneItemId;
    }
  }

  if (!settings.obsCards || typeof settings.obsCards !== 'object') settings.obsCards = {};
  settings.obsCards[id] = card;

  if (!editingObsCardId) {
    if (curTab !== 'all') {
      const tab = (settings.tabs || []).find(t => t.id === curTab);
      if (tab && !tab.items.includes(id)) tab.items.push(id);
    }
    if (Array.isArray(settings.globalOrder) && !settings.globalOrder.includes(id)) {
      settings.globalOrder.unshift(id);
    }
  }

  saveSettings();
  closeObsCardModal();
  render();
  toast(editingObsCardId ? 'Kartu OBS diperbarui.' : 'Kartu OBS ditambahkan.');
}

function deleteObsCardFromModal() {
  if (!editingObsCardId) return;
  const card = getObsCardMap()[editingObsCardId];
  const name = (card && card.label) || editingObsCardId;
  if (!confirm(`Hapus kartu OBS "${name}"?`)) return;
  const id = editingObsCardId;
  if (settings.obsCards) delete settings.obsCards[id];
  if (settings.shortcuts) delete settings.shortcuts[id];
  if (Array.isArray(settings.globalOrder)) settings.globalOrder = settings.globalOrder.filter(x => x !== id);
  (settings.tabs || []).forEach(t => {
    if (Array.isArray(t.items)) t.items = t.items.filter(x => x !== id);
  });
  saveSettings();
  closeObsCardModal();
  render();
  toast('Kartu OBS dihapus.');
}

document.getElementById('add-obs-card-btn')?.addEventListener('click', () => openObsCardModal(null));
document.getElementById('obs-card-close-btn')?.addEventListener('click', closeObsCardModal);
document.getElementById('obs-card-cancel-btn')?.addEventListener('click', closeObsCardModal);
document.getElementById('obs-card-save-btn')?.addEventListener('click', saveObsCardFromModal);
document.getElementById('obs-card-delete-btn')?.addEventListener('click', deleteObsCardFromModal);
obsCardModal?.addEventListener('click', e => { if (e.target === obsCardModal) closeObsCardModal(); });
document.querySelectorAll('#obs-card-modal [data-obs-kind]').forEach(btn => {
  btn.addEventListener('click', () => {
    obsModalKind = btn.dataset.obsKind;
    obsModalIcon = obsModalKind === 'obs-scene' ? 'layers' : 'mic';
    renderObsIconPicker();
    updateObsModalVisibility();
    if (obsModalKind === 'obs-action' && document.getElementById('obs-card-action-type')?.value === 'toggle-source') {
      loadObsSceneItemsForModal(document.getElementById('obs-card-src-scene-sel')?.value || '');
    }
  });
});
document.getElementById('obs-card-action-type')?.addEventListener('change', (e) => {
  updateObsModalVisibility();
  if (e.target.value === 'toggle-source') {
    loadObsSceneItemsForModal(document.getElementById('obs-card-src-scene-sel')?.value || '');
  }
});
document.getElementById('obs-card-src-scene-sel')?.addEventListener('change', (e) => {
  loadObsSceneItemsForModal(e.target.value);
});
document.getElementById('obs-card-icon-grid')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-obs-icon]');
  if (!btn) return;
  obsModalIcon = btn.dataset.obsIcon;
  renderObsIconPicker();
});

/* ── AVATAR CARD MODAL ───────────────────────────────────── */
const avCardModal = document.getElementById('av-card-modal');

function setAvCardError(msg) {
  const el = document.getElementById('av-card-error');
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function renderAvIconPicker() {
  const grid = document.getElementById('av-card-icon-grid');
  if (!grid) return;
  grid.innerHTML = AV_CARD_ICONS.map(name =>
    `<button type="button" class="dk-icon-opt${avModalIcon === name ? ' is-active' : ''}" data-av-icon="${name}" aria-label="${name}" aria-pressed="${avModalIcon === name}">${icon(name)}</button>`
  ).join('');
}

function populateAvModalExprs(selectedExprId) {
  const sel = document.getElementById('av-card-expr-sel');
  if (!sel) return;
  sel.replaceChildren();
  const resetOpt = document.createElement('option');
  resetOpt.value = '__reset__';
  resetOpt.textContent = tDeck('av_card_expr_reset', 'Reset ke ekspresi dasar');
  if (selectedExprId === '__reset__') resetOpt.selected = true;
  sel.appendChild(resetOpt);

  const list = Array.isArray(avatarState.expressions) ? avatarState.expressions : [];
  for (const expr of list) {
    const opt = document.createElement('option');
    opt.value = expr.id;
    opt.textContent = getAvExprLabel(expr);
    if (selectedExprId === expr.id) opt.selected = true;
    sel.appendChild(opt);
  }
}

function syncAvCardModeUI() {
  const exprId = document.getElementById('av-card-expr-sel')?.value || '';
  const modeRow = document.getElementById('av-card-mode-row');
  const mode = document.getElementById('av-card-mode-sel')?.value || 'toggle';
  const durGroup = document.getElementById('av-card-dur-group');
  if (modeRow) modeRow.classList.toggle('hidden', exprId === '__reset__');
  if (durGroup) durGroup.classList.toggle('hidden', mode !== 'timed');
}

function openAvCardModal(cardId = null) {
  if (!avCardModal) return;
  editingAvCardId = cardId;
  const existing = cardId ? getAvatarCardMap()[cardId] : null;
  avModalIcon = (existing && AV_CARD_ICONS.includes(existing.icon)) ? existing.icon : 'smile';

  const titleEl = document.getElementById('av-card-modal-title');
  if (titleEl) titleEl.textContent = existing
    ? tDeck('av_card_modal_title_edit', 'Edit Kartu Avatar')
    : tDeck('av_card_modal_title_new', 'Tambah Kartu Avatar');
  document.getElementById('av-card-delete-btn')?.classList.toggle('hidden', !existing);
  populateAvModalExprs(existing ? existing.exprId : 'happy');
  const lbl = document.getElementById('av-card-label');
  if (lbl) lbl.value = existing ? (existing.label || '') : '';
  const modeSel = document.getElementById('av-card-mode-sel');
  if (modeSel) modeSel.value = existing ? (existing.mode || 'toggle') : 'toggle';
  const durInp = document.getElementById('av-card-dur-inp');
  if (durInp) durInp.value = String((existing && existing.durationMs) || 3500);
  const colSel = document.getElementById('av-card-color-sel');
  if (colSel) colSel.value = (existing && existing.color) || 'primary';

  setAvCardError('');
  renderAvIconPicker();
  syncAvCardModeUI();
  avCardModal.showModal();
}

function closeAvCardModal() {
  if (avCardModal && avCardModal.open) avCardModal.close();
  editingAvCardId = null;
}

function saveAvCardFromModal() {
  const exprId = (document.getElementById('av-card-expr-sel')?.value || '').trim();
  if (!exprId) {
    setAvCardError('Pilih ekspresi target.');
    return;
  }
  const labelRaw = (document.getElementById('av-card-label')?.value || '').trim();
  const mode = exprId === '__reset__' ? 'toggle' : (document.getElementById('av-card-mode-sel')?.value === 'timed' ? 'timed' : 'toggle');
  const durationMs = mode === 'timed' ? Math.max(500, Math.min(60000, Number(document.getElementById('av-card-dur-inp')?.value) || 3500)) : 0;
  const color = document.getElementById('av-card-color-sel')?.value || 'primary';
  const id = editingAvCardId || `av:expr_${Date.now()}`;
  const exprMeta = (avatarState.expressions || []).find(e => e && e.id === exprId);
  const defaultLbl = exprId === '__reset__' ? tDeck('deck_avatar_reset', 'Reset Netral') : (exprMeta ? getAvExprLabel(exprMeta) : exprId);

  if (!settings.avatarCards || typeof settings.avatarCards !== 'object') settings.avatarCards = {};
  settings.avatarCards[id] = {
    id,
    kind: 'avatar-expr',
    label: (labelRaw || defaultLbl).slice(0, 60),
    exprId,
    mode,
    durationMs,
    icon: avModalIcon,
    color,
  };

  if (!editingAvCardId) {
    if (curTab !== 'all' && curTab !== '__obs__' && curTab !== '__avatar__') {
      const tab = (settings.tabs || []).find(t => t.id === curTab);
      if (tab && !tab.items.includes(id)) tab.items.push(id);
    }
    if (Array.isArray(settings.globalOrder) && !settings.globalOrder.includes(id)) {
      settings.globalOrder.unshift(id);
    }
  }
  saveSettings();
  closeAvCardModal();
  render();
  toast(editingAvCardId ? 'Kartu Avatar diperbarui.' : 'Kartu Avatar ditambahkan.');
}

function deleteAvCardFromModal() {
  if (!editingAvCardId) return;
  const card = getAvatarCardMap()[editingAvCardId];
  const name = (card && card.label) || editingAvCardId;
  if (!confirm(`Hapus kartu Avatar "${name}"?`)) return;
  const id = editingAvCardId;
  if (settings.avatarCards) delete settings.avatarCards[id];
  if (settings.shortcuts) delete settings.shortcuts[id];
  if (Array.isArray(settings.globalOrder)) settings.globalOrder = settings.globalOrder.filter(x => x !== id);
  (settings.tabs || []).forEach(t => {
    if (Array.isArray(t.items)) t.items = t.items.filter(x => x !== id);
  });
  saveSettings();
  closeAvCardModal();
  render();
  toast('Kartu Avatar dihapus.');
}

document.getElementById('add-av-card-btn')?.addEventListener('click', () => openAvCardModal(null));
document.getElementById('av-card-close-btn')?.addEventListener('click', closeAvCardModal);
document.getElementById('av-card-cancel-btn')?.addEventListener('click', closeAvCardModal);
document.getElementById('av-card-save-btn')?.addEventListener('click', saveAvCardFromModal);
document.getElementById('av-card-delete-btn')?.addEventListener('click', deleteAvCardFromModal);
avCardModal?.addEventListener('click', e => { if (e.target === avCardModal) closeAvCardModal(); });
document.getElementById('av-card-expr-sel')?.addEventListener('change', syncAvCardModeUI);
document.getElementById('av-card-mode-sel')?.addEventListener('change', syncAvCardModeUI);
document.getElementById('av-card-icon-grid')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-av-icon]');
  if (!btn) return;
  avModalIcon = btn.dataset.avIcon;
  renderAvIconPicker();
});

/* ── EVENT DELEGATION ────────────────────────────────────── */
document.getElementById('dk-obs-strip')?.addEventListener('click', function (e) {
  const btn = e.target.closest('[data-obs-scene]');
  if (!btn) return;
  vibrateTap();
  executeObsAction({ type: 'switch-scene', sceneName: btn.dataset.obsScene }, btn, true);
});
document.getElementById('dk-bottom-tabs')?.addEventListener('click', function (e) {
  const tab = e.target.closest('[data-tid]');
  if (!tab) return;
  vibrateTap();
  switchTab(tab.dataset.tid);
});
document.getElementById('grid').addEventListener('click', function (e) {
  const sceneBtn = e.target.closest('[data-obs-scene]');
  if (sceneBtn) {
    vibrateTap();
    executeObsAction({ type: 'switch-scene', sceneName: sceneBtn.dataset.obsScene }, sceneBtn, true);
    return;
  }
  const muteBtn = e.target.closest('[data-obs-mute]');
  if (muteBtn) {
    vibrateTap();
    executeObsAction({ type: 'toggle-mute', inputName: muteBtn.dataset.obsMute }, muteBtn, false);
    return;
  }
  const replayBtn = e.target.closest('[data-obs-replay]');
  if (replayBtn) {
    vibrateTap();
    executeObsAction({ type: 'save-replay' }, replayBtn, false);
    return;
  }
  const avResetBtn = e.target.closest('[data-av-reset]');
  if (avResetBtn) {
    vibrateTap();
    resetAvatarExprDirect();
    return;
  }
  const avExprBtn = e.target.closest('[data-av-expr]');
  if (avExprBtn) {
    vibrateTap();
    triggerAvatarExprDirect(avExprBtn.dataset.avExpr, avExprBtn.dataset.avMode, avExprBtn.dataset.avDur);
    return;
  }
  const editObs = e.target.closest('[data-edit-obs]');
  if (editObs) {
    e.stopPropagation();
    openObsCardModal(editObs.dataset.editObs);
    return;
  }
  const editAv = e.target.closest('[data-edit-av]');
  if (editAv) {
    e.stopPropagation();
    openAvCardModal(editAv.dataset.editAv);
    return;
  }
  const card = e.target.closest('.dk-card[data-nm]'); if (!card) return;
  if (editMode) return;
  if (scMode) { openShortcutModal('card', card.dataset.nm); return; }
  vibrateTap();
  trigger(card.dataset.nm);
});
document.getElementById('grid').addEventListener('dragstart', e => { const c = e.target.closest('[data-nm]'); if (c) dragStart(e, c.dataset.nm); });
document.getElementById('grid').addEventListener('dragover', e => { dragOver(e); });
document.getElementById('grid').addEventListener('dragleave', e => { dragLeave(e); });
document.getElementById('grid').addEventListener('drop', e => { const c = e.target.closest('[data-nm]'); if (c) dropOn(e, c.dataset.nm); });
document.getElementById('grid').addEventListener('dragend', () => { dragEnd(); });
document.getElementById('grid').addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.dataset.fallbackIcon) return;
  const div = document.createElement('div');
  div.className = 'dk-vaudio';
  const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ic.setAttribute('class', 'icon');
  ic.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '/icons/sprite.svg#' + img.dataset.fallbackIcon);
  ic.appendChild(use);
  div.appendChild(ic);
  img.replaceWith(div);
}, true);
document.getElementById('tabbar').addEventListener('click', function (e) {
  const del = e.target.closest('[data-del-tid]');
  if (del) { e.stopPropagation(); deleteTab(del.dataset.delTid); return; }
  const edit = e.target.closest('[data-edit-tid]');
  if (edit) { e.stopPropagation(); openEditTab(edit.dataset.editTid); return; }
  const tab = e.target.closest('[data-tid]');
  if (tab) switchTab(tab.dataset.tid);
});
document.getElementById('tab-counter-picker').addEventListener('click', e => {
  const card = e.target.closest('[data-fn]'); if (card) toggleCounterSel(card.dataset.fn);
});
document.getElementById('meme-sel-grid').addEventListener('click', e => {
  const card = e.target.closest('.dk-sel-card[data-nm]'); if (card) toggleSel(card);
});
document.getElementById('tab-footer').addEventListener('click', e => {
  const del = e.target.closest('[data-del-tid]'); if (del) deleteTab(del.dataset.delTid);
});
document.getElementById('counter-btn-wrap').addEventListener('click', e => {
  const gear = e.target.closest('.dk-counter-gear');
  if (gear) { e.stopPropagation(); const btn = gear.closest('[data-filename]'); if (btn) openCounterEdit(btn.dataset.filename); }
});
document.getElementById('counter-btn-wrap').addEventListener('mousedown', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn && !e.target.closest('.dk-counter-gear')) counterHoldStart(e, parseInt(btn.dataset.idx));
});
document.getElementById('counter-btn-wrap').addEventListener('mouseup', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn) counterHoldEnd(e, parseInt(btn.dataset.idx));
});
document.getElementById('counter-btn-wrap').addEventListener('mouseleave', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn) counterHoldCancel(parseInt(btn.dataset.idx));
}, true);
document.getElementById('counter-btn-wrap').addEventListener('touchstart', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn && !e.target.closest('.dk-counter-gear')) counterHoldStart(e, parseInt(btn.dataset.idx));
}, { passive: true });
document.getElementById('counter-btn-wrap').addEventListener('touchend', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn) counterHoldEnd(e, parseInt(btn.dataset.idx));
});
document.getElementById('counter-btn-wrap').addEventListener('touchcancel', e => {
  const btn = e.target.closest('.dk-counter-btn[data-idx]');
  if (btn) counterHoldCancel(parseInt(btn.dataset.idx));
});

/* Long-press to open settings (mobile clean mode, disabled in Focus Mode) */
let _lpTimer = null;
document.querySelector('.dk-gwrap').addEventListener('touchstart', (e) => {
  if (_isFocusMode || !settings.hideMobileUI) return;
  if (e.target.closest('.dk-card') || e.target.closest('.dk-counter-btn')) return;
  _lpTimer = setTimeout(() => { openSettings(); }, 3000);
}, { passive: true });
document.querySelector('.dk-gwrap').addEventListener('touchend', () => { clearTimeout(_lpTimer); });
document.querySelector('.dk-gwrap').addEventListener('touchmove', () => { clearTimeout(_lpTimer); });

/* ── INIT ────────────────────────────────────────────────── */
(async () => {
  await loadSettingsFromServer();
  applyGridSize(); applyMobileClean(); updateToggle(); applyShortcutVisibility();
  await loadCounters();
  await loadObsState();
  await loadAvatarState();
  loadFiles();
  requestAnimationFrame(() => { requestAnimationFrame(() => updateCounterDisplay()); });
  setInterval(loadFiles, 4000);
  window.addEventListener('resize', () => updateCounterDisplay());

  if (window.kskElectron && window.kskElectron.onShortcutStateChanged) {
    window.kskElectron.onShortcutStateChanged((enabled) => {
      localStorage.setItem('shortcuts_enabled', String(enabled));
      applyShortcutVisibility(); updateGlobalKeyListeners();
      toast(enabled ? 'Shortcut aktif' : 'Shortcut dimatikan');
    });
  }

  socket.on('deck-settings-updated', (data) => {
    const prev = settings;
    const next = { ...defSettings(), ...data };
    if (JSON.stringify(next) === JSON.stringify(prev)) return;
    const structureChanged =
      prev.hideAll !== next.hideAll ||
      JSON.stringify(prev.tabs) !== JSON.stringify(next.tabs) ||
      JSON.stringify(prev.globalOrder) !== JSON.stringify(next.globalOrder) ||
      JSON.stringify(prev.obsCards) !== JSON.stringify(next.obsCards) ||
      JSON.stringify(prev.avatarCards) !== JSON.stringify(next.avatarCards) ||
      JSON.stringify(prev.shortcuts) !== JSON.stringify(next.shortcuts) ||
      JSON.stringify(prev.counterColors) !== JSON.stringify(next.counterColors);
    const wasTab = curTab;
    settings = next;
    const keepVirtualObs = wasTab === '__obs__' && obsState.enabled === true;
    const keepVirtualAv = wasTab === '__avatar__' && avatarState.enabled === true;
    if (!keepVirtualObs && !keepVirtualAv && !settings.tabs.find(t => t.id === wasTab)) {
      curTab = settings.hideAll ? (settings.tabs[0]?.id || 'all') : 'all';
    }
    if (structureChanged || curTab !== wasTab) {
      renderTabs(); render();
    } else {
      applyGridSize();
    }
    applyMobileClean(); updateToggle(); updateCounterDisplay();
    if (settingsModal && settingsModal.open) buildGszGrid();
  });

  socket.on('obs-ws-status', (data) => {
    if (data && typeof data === 'object') {
      obsStatus = { ...obsStatus, ...data };
      obsState.enabled = data.enabled === true;
      obsState.connected = data.connected === true;
      obsState.connecting = data.connecting === true;
      updateObsToolbarUI();
      render();
    }
  });

  socket.on('obs-ws-state', (data) => {
    if (data && typeof data === 'object') {
      obsState = { ...obsState, ...data };
      obsStatus.enabled = data.enabled === true;
      obsStatus.connected = data.connected === true;
      obsStatus.connecting = data.connecting === true;
      updateObsToolbarUI();
      render();
    }
  });

  socket.on('avatar-state', (data) => {
    if (data && typeof data === 'object') {
      avatarState = { ...avatarState, ...data };
      updateAvatarToolbarUI();
      render();
    }
  });

  socket.on('perf-settings-updated', (s) => {
    if (s && typeof s === 'object') {
      obsState.enabled = s.obsWebsocket === true;
      obsStatus.enabled = s.obsWebsocket === true;
      if (!obsState.enabled) {
        obsState.connected = false;
        obsState.currentScene = null;
        obsState.scenes = [];
        obsState.inputs = [];
      }
      avatarState.enabled = s.avatar === true;
      updateObsToolbarUI();
      render();
    }
  });
})();

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(updateGlobalKeyListeners, 1000);
  if (window.kskElectron && window.kskElectron.onShortcutTriggered && !window._globalScInit) {
    window._globalScInit = true;
    window.kskElectron.onShortcutTriggered((action) => {
      if (localStorage.getItem('shortcuts_enabled') === 'false') return;
      if (action.type === 'card') trigger(action.target);
      else if (action.type && action.type.startsWith('counter_')) triggerCounterAction(action.target, action.type.split('_')[1]);
      else if (action.type === 'tab') switchTab(action.target);
    });
  }
});

window.addEventListener('ksk-lang-changed', () => {
  updateObsToolbarUI();
  updateWakeLockBtnUI();
  updateFullscreenBtnUI();
  renderTabs();
  render();
});

KSK.init('deck');
