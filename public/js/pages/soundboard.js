/* soundboard.js — soundboard page logic */

const _isLan = !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if (_isLan) document.body.classList.add('lan-mode');

const socket = io();
window.socket = socket;

KSK.init('soundboard');

function icon(name, cls) {
  return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="/icons/sprite.svg#${name}"/></svg>`;
}

function escAttr(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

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
  setTimeout(() => t.remove(), 2000);
}

const COLOR_PRESETS = ['#ef4444','#f97316','#eab308','#22c55e','#06b6d4','#3b82f6','#8b5cf6','#ec4899','#6b7280','#1e1e28'];
const localAudio = document.getElementById('local-audio');
let _audioOutputId = '';

async function applyLocalAudioOutput() {
  if (window.KSKAudioDevices && localAudio) {
    await window.KSKAudioDevices.applySinkId(localAudio, _audioOutputId);
  }
}

if (window.KSKAudioDevices) {
  _audioOutputId = window.KSKAudioDevices.getCachedSettings().outputDeviceId || '';
  window.KSKAudioDevices.bindSocketSync(socket, (cfg) => {
    _audioOutputId = (cfg && cfg.outputDeviceId) || '';
    applyLocalAudioOutput();
  });
}

let allFiles = [];
let audioFiles = [];
let settings = defSettings();
let curGroup = 'all';
let editMode = false;
let editingFile = null;
let editingGroupId = null;
let editColor = '#1e1e28';
let playingFile = null;
let playTimeout = null;
let saveTimer = null;
let dragSrc = null;

function defSettings() {
  return { cols: 5, globalVolume: 80, localMonitor: true, buttons: {}, groups: [], order: [] };
}

/* ── API ───────────────────────────────────────────────── */
async function loadFiles() {
  try {
    const r = await fetch('/api/media');
    allFiles = await r.json();
  } catch { allFiles = []; }
  audioFiles = allFiles.filter(f => {
    const ext = f.name.split('.').pop().toLowerCase();
    return ['mp3','wav','ogg'].includes(ext);
  });
}

async function loadSettings() {
  try {
    const r = await fetch('/api/soundboard-settings');
    const data = await r.json();
    if (data && typeof data === 'object' && Object.keys(data).length) {
      settings = { ...defSettings(), ...data };
    }
  } catch {}
  document.getElementById('global-vol').value = settings.globalVolume;
  document.getElementById('vol-disp').textContent = settings.globalVolume + '%';
  const mb = document.getElementById('monitor-btn');
  if (settings.localMonitor === false) mb.classList.remove('on');
  else mb.classList.add('on');
}

function saveSettings() {
  if (_isLan) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fetch('/api/soundboard-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    }).catch(() => {});
  }, 300);
}

/* ── HELPERS ───────────────────────────────────────────── */
function getLabel(f) {
  const btn = settings.buttons[f.name];
  if (btn && btn.label) return btn.label;
  if (f.settings && f.settings.displayName) return f.settings.displayName;
  return f.name.replace(/\.[^.]+$/, '');
}

function getEmoji(f) {
  const btn = settings.buttons[f.name];
  if (btn && btn.emoji) return btn.emoji;
  if (f.settings && f.settings.audioThumbMode === 'text' && f.settings.audioThumbText) return f.settings.audioThumbText;
  return '\u{1F3B5}';
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
function safeHexColor(c, fallback = '#1e1e28') {
  return typeof c === 'string' && HEX_COLOR_RE.test(c.trim()) ? c.trim() : fallback;
}

function getBtnColor(f) {
  const btn = settings.buttons[f.name];
  return safeHexColor(btn && btn.color);
}

function getBtnVolume(f) {
  const btn = settings.buttons[f.name];
  if (btn && btn.volume != null) return btn.volume;
  if (f.settings && f.settings.volume != null) return f.settings.volume;
  return 100;
}

/* ── RENDER ────────────────────────────────────────────── */
function render() {
  applyGridSize();
  const q = document.getElementById('srch').value.toLowerCase();
  let fs = [...audioFiles];

  if (settings.order && settings.order.length) {
    fs.sort((a, b) => {
      const ai = settings.order.indexOf(a.name);
      const bi = settings.order.indexOf(b.name);
      if (ai < 0 && bi < 0) return 0;
      if (ai < 0) return 1;
      if (bi < 0) return -1;
      return ai - bi;
    });
  }

  if (curGroup !== 'all') {
    const grp = (settings.groups || []).find(g => g.id === curGroup);
    if (grp) {
      fs = grp.items.map(name => fs.find(f => f.name === name)).filter(Boolean);
    } else { fs = []; }
  }

  if (q) fs = fs.filter(f => getLabel(f).toLowerCase().includes(q) || f.name.toLowerCase().includes(q));

  const g = document.getElementById('grid');
  g.classList.toggle('edit-mode', editMode);

  if (!fs.length) {
    if (!audioFiles.length) {
      g.innerHTML = `<div class="empty-state">${icon('volume-x')}<p>Belum ada file audio</p><p>Upload file audio (MP3, WAV, OGG) di <a href="/customdeck.html">Custom Deck</a> terlebih dahulu.</p></div>`;
    } else {
      g.innerHTML = `<div class="empty-state">${icon('search')}<p>Tidak ditemukan</p><p>Coba kata kunci lain atau cek group yang dipilih.</p></div>`;
    }
    return;
  }

  g.innerHTML = fs.map(f => {
    const nm = escAttr(f.name);
    const label = escHtml(getLabel(f));
    const emoji = escHtml(getEmoji(f));
    const color = getBtnColor(f);
    const vol = getBtnVolume(f);
    const isPlaying = f.name === playingFile;
    const isDark = color === '#1e1e28' || color === '#6b7280';
    const bgStyle = isDark
      ? `background:${color};`
      : `background:linear-gradient(135deg, ${color}dd, ${color}88);`;

    return `<div class="sb-btn${isPlaying ? ' playing' : ''}" style="${escAttr(bgStyle)}"
      data-nm="${nm}" tabindex="0"
      draggable="${editMode ? 'true' : 'false'}">
      <div class="sb-drag" title="Drag to reorder">${icon('grip-vertical')}</div>
      <div class="sb-gear" title="Edit">${icon('settings')}</div>
      <div class="sb-emoji">${emoji}</div>
      <div class="sb-name">${label}</div>
      ${vol < 100 ? `<div class="sb-vol-badge">${vol}%</div>` : ''}
    </div>`;
  }).join('');
}

function applyGridSize() {
  document.getElementById('grid').style.gridTemplateColumns = `repeat(${settings.cols || 5}, 1fr)`;
}

/* ── TABS ──────────────────────────────────────────────── */
function renderTabs() {
  const bar = document.getElementById('tabbar');
  const groups = settings.groups || [];
  let html = `<div class="tab${curGroup === 'all' ? ' on' : ''}" onclick="switchGroup('all')">All</div>`;
  groups.forEach(g => {
    if (editMode) {
      html += `<div class="tab${curGroup === g.id ? ' on' : ''}" data-gid="${escAttr(g.id)}">
        ${escHtml(g.name)}
        <button class="tab-edit-btn" data-edit-gid="${escAttr(g.id)}" title="Edit">${icon('pencil')}</button>
        <button class="tab-del-btn" data-del-gid="${escAttr(g.id)}" title="Delete">${icon('x')}</button>
      </div>`;
    } else {
      html += `<div class="tab${curGroup === g.id ? ' on' : ''}" data-gid="${escAttr(g.id)}">${escHtml(g.name)}</div>`;
    }
  });
  html += `<div class="tab-add" onclick="openNewGroup()" title="New group">${icon('plus')}</div>`;
  bar.innerHTML = html;
}

function switchGroup(id) {
  curGroup = id;
  renderTabs();
  render();
}

/* ── TRIGGER ───────────────────────────────────────────── */
async function triggerSound(name) {
  const f = audioFiles.find(x => x.name === name);
  if (!f) return;
  const btnVol = getBtnVolume(f);
  const globalVol = settings.globalVolume;
  const finalVol = Math.round(btnVol * globalVol / 100);

  playingFile = name;
  render();
  clearTimeout(playTimeout);
  playTimeout = setTimeout(() => { playingFile = null; render(); }, 2000);

  if (settings.localMonitor !== false) {
    await applyLocalAudioOutput();
    localAudio.src = '/assets/' + encodeURIComponent(name);
    localAudio.volume = Math.max(0, Math.min(1, finalVol / 100));
    localAudio.play().catch(() => {});
  }

  try {
    await fetch('/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: name, volume: finalVol })
    });
  } catch (e) { console.error(e); }
}

async function stopAll() {
  localAudio.pause();
  localAudio.currentTime = 0;
  playingFile = null;
  render();
  try { await fetch('/stop-audio', { method: 'POST' }); } catch {}
  toast('Audio stopped');
}

/* ── VOLUME ────────────────────────────────────────────── */
function onGlobalVol(val) {
  settings.globalVolume = parseInt(val);
  document.getElementById('vol-disp').textContent = val + '%';
  saveSettings();
}

function toggleMonitor() {
  settings.localMonitor = !settings.localMonitor;
  const mb = document.getElementById('monitor-btn');
  mb.classList.toggle('on', settings.localMonitor !== false);
  saveSettings();
  toast(settings.localMonitor !== false ? 'Monitor ON' : 'Monitor OFF');
}

/* ── EDIT MODE ─────────────────────────────────────────── */
function toggleEditMode() {
  editMode = !editMode;
  const btn = document.getElementById('edit-btn');
  btn.classList.toggle('active', editMode);
  btn.innerHTML = editMode ? icon('check') : icon('pencil');
  renderTabs();
  render();
}

/* ── EDIT SOUND MODAL ──────────────────────────────────── */
function openEdit(name) {
  const f = audioFiles.find(x => x.name === name);
  if (!f) return;
  editingFile = name;
  const btn = settings.buttons[name] || {};

  document.getElementById('edit-title').textContent = 'Edit: ' + getLabel(f);
  document.getElementById('edit-filename').textContent = name;
  document.getElementById('edit-emoji').value = btn.emoji || getEmoji(f);
  document.getElementById('edit-emoji-preview').textContent = btn.emoji || getEmoji(f);
  document.getElementById('edit-label').value = btn.label || '';
  document.getElementById('edit-vol').value = btn.volume != null ? btn.volume : 100;
  document.getElementById('edit-vol-disp').textContent = (btn.volume != null ? btn.volume : 100) + '%';

  editColor = safeHexColor(btn.color);
  buildColorGrid();
  document.getElementById('edit-color-custom').value = editColor;
  document.getElementById('edit-color-hex').textContent = editColor;

  document.getElementById('edit-emoji').oninput = function () {
    document.getElementById('edit-emoji-preview').textContent = this.value || '\u{1F3B5}';
  };

  document.getElementById('edit-overlay').showModal();
}

function closeEdit() {
  document.getElementById('edit-overlay').close();
  editingFile = null;
}

function buildColorGrid() {
  const grid = document.getElementById('color-grid');
  grid.innerHTML = COLOR_PRESETS.map(c =>
    `<div class="color-swatch${editColor === c ? ' on' : ''}" style="background:${c};" onclick="pickColor('${c}')"></div>`
  ).join('');
}

function pickColor(c) {
  editColor = safeHexColor(c);
  document.getElementById('edit-color-custom').value = editColor;
  document.getElementById('edit-color-hex').textContent = editColor;
  buildColorGrid();
}

function pickCustomColor(c) {
  editColor = safeHexColor(c);
  document.getElementById('edit-color-hex').textContent = editColor;
  document.querySelectorAll('#color-grid .color-swatch').forEach(s => s.classList.remove('on'));
}

function saveEdit() {
  if (!editingFile) return;
  if (!settings.buttons) settings.buttons = {};
  settings.buttons[editingFile] = {
    emoji: document.getElementById('edit-emoji').value.trim() || null,
    label: document.getElementById('edit-label').value.trim() || null,
    volume: parseInt(document.getElementById('edit-vol').value),
    color: safeHexColor(editColor)
  };
  saveSettings();
  closeEdit();
  render();
  toast('Saved!');
}

/* ── GROUP MODAL ───────────────────────────────────────── */
function openNewGroup() {
  editingGroupId = null;
  document.getElementById('group-title').textContent = 'New Group';
  document.getElementById('group-name').value = '';
  renderGroupSel([]);
  document.getElementById('group-footer').innerHTML =
    '<button class="btn btn-secondary" onclick="closeGroupPanel()">Cancel</button><button class="btn btn-primary" onclick="saveGroup()">Save Group</button>';
  document.getElementById('group-overlay').showModal();
}

function openEditGroup(id) {
  const grp = (settings.groups || []).find(g => g.id === id);
  if (!grp) return;
  editingGroupId = id;
  document.getElementById('group-title').textContent = 'Edit Group';
  document.getElementById('group-name').value = grp.name;
  renderGroupSel(grp.items || []);
  document.getElementById('group-footer').innerHTML =
    `<button class="btn btn-danger" data-del-gid="${escAttr(id)}">Delete</button><div style="flex:1"></div><button class="btn btn-secondary" onclick="closeGroupPanel()">Cancel</button><button class="btn btn-primary" onclick="saveGroup()">Save</button>`;
  document.getElementById('group-overlay').showModal();
}

function closeGroupPanel() {
  document.getElementById('group-overlay').close();
  editingGroupId = null;
}

function renderGroupSel(selected) {
  const grid = document.getElementById('group-sel-grid');
  grid.innerHTML = audioFiles.map(f => {
    const nm = escAttr(f.name);
    const label = escHtml(getLabel(f));
    const emoji = escHtml(getEmoji(f));
    const isSel = selected.includes(f.name);
    return `<div class="sel-card${isSel ? ' on' : ''}" onclick="this.classList.toggle('on');" data-name="${nm}">
      <div style="font-size:1.3rem;">${emoji}</div>
      <div class="sel-check">${icon('check')}</div>
      <div class="sel-card-lbl">${label}</div>
    </div>`;
  }).join('');
  if (!audioFiles.length) {
    grid.innerHTML = '<div class="empty-state"><p>No audio files yet.</p></div>';
  }
}

function saveGroup() {
  const name = document.getElementById('group-name').value.trim();
  if (!name) { document.getElementById('group-name').focus(); return; }
  const selected = Array.from(document.querySelectorAll('#group-sel-grid .sel-card.on'))
    .map(el => el.dataset.name).filter(Boolean);

  if (!settings.groups) settings.groups = [];
  if (editingGroupId) {
    const idx = settings.groups.findIndex(g => g.id === editingGroupId);
    if (idx >= 0) settings.groups[idx] = { id: editingGroupId, name, items: selected };
  } else {
    const id = 'grp_' + Date.now();
    settings.groups.push({ id, name, items: selected });
    curGroup = id;
  }
  saveSettings();
  closeGroupPanel();
  renderTabs();
  render();
  toast('Group saved!');
}

function deleteGroup(id) {
  if (!confirm('Delete this group?')) return;
  settings.groups = (settings.groups || []).filter(g => g.id !== id);
  if (curGroup === id) curGroup = 'all';
  saveSettings();
  closeGroupPanel();
  renderTabs();
  render();
  toast('Group deleted');
}

/* ── SETTINGS MODAL ────────────────────────────────────── */
function openSettings() {
  buildGszGrid();
  document.getElementById('settings-overlay').showModal();
}
function closeSettings() { document.getElementById('settings-overlay').close(); }

function buildGszGrid() {
  const g = document.getElementById('gsz-grid');
  let html = '';
  for (let r = 1; r <= 6; r++) {
    for (let c = 1; c <= 8; c++) {
      html += `<div class="gsz-cell${(r <= (settings.rows || 4) && c <= (settings.cols || 5)) ? ' hover' : ''}"
        data-r="${r}" data-c="${c}"
        onmouseover="hoverGsz(${r},${c})"
        onmouseleave="leaveGsz()"
        onclick="pickGsz(${r},${c})"></div>`;
    }
  }
  g.innerHTML = html;
  document.getElementById('gsz-label').textContent = `${settings.cols || 5} \u00d7 ${settings.rows || 4}`;
}

function hoverGsz(r, c) {
  document.querySelectorAll('.gsz-cell').forEach(el => {
    el.classList.toggle('hover', +el.dataset.r <= r && +el.dataset.c <= c);
  });
  document.getElementById('gsz-label').textContent = `${c} \u00d7 ${r}`;
}

function leaveGsz() {
  document.querySelectorAll('.gsz-cell').forEach(el => {
    el.classList.toggle('hover', +el.dataset.r <= (settings.rows || 4) && +el.dataset.c <= (settings.cols || 5));
  });
  document.getElementById('gsz-label').textContent = `${settings.cols || 5} \u00d7 ${settings.rows || 4}`;
}

function pickGsz(r, c) {
  settings.cols = c;
  settings.rows = r;
  saveSettings();
  buildGszGrid();
  applyGridSize();
}

/* ── DRAG & DROP ───────────────────────────────────────── */
function dragStart(e, name) {
  if (!editMode) { e.preventDefault(); return; }
  dragSrc = name;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', name);
  setTimeout(() => {
    const el = document.querySelector(`.sb-btn[data-nm="${CSS.escape(name)}"]`);
    if (el) el.classList.add('dragging');
  }, 0);
}

function dragEnd() {
  document.querySelectorAll('.sb-btn').forEach(c => c.classList.remove('dragging', 'drag-over'));
}

function dragOver(e) {
  if (!editMode) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drag-over');
}

function dragLeave(e) { e.currentTarget.classList.remove('drag-over'); }

function dropOn(e, targetName) {
  e.preventDefault();
  e.stopPropagation();
  document.querySelectorAll('.sb-btn').forEach(c => c.classList.remove('drag-over', 'dragging'));
  if (!dragSrc || dragSrc === targetName) { dragSrc = null; return; }

  if (curGroup !== 'all') {
    const grp = (settings.groups || []).find(g => g.id === curGroup);
    if (!grp) { dragSrc = null; return; }
    const items = [...grp.items];
    const si = items.indexOf(dragSrc);
    const ti = items.indexOf(targetName);
    if (si < 0 || ti < 0) { dragSrc = null; return; }
    items.splice(si, 1);
    items.splice(ti, 0, dragSrc);
    grp.items = items;
  } else {
    if (!settings.order || !settings.order.length) {
      settings.order = audioFiles.map(f => f.name);
    }
    const si = settings.order.indexOf(dragSrc);
    const ti = settings.order.indexOf(targetName);
    if (si >= 0) settings.order.splice(si, 1);
    const newTi = settings.order.indexOf(targetName);
    settings.order.splice(newTi >= 0 ? newTi : settings.order.length, 0, dragSrc);
  }

  dragSrc = null;
  saveSettings();
  render();
}

/* ── INIT ──────────────────────────────────────────────── */
async function init() {
  if (window.KSKAudioDevices) {
    const devCfg = await window.KSKAudioDevices.loadSettings();
    _audioOutputId = (devCfg && devCfg.outputDeviceId) || '';
    applyLocalAudioOutput();
  }
  await loadSettings();
  await loadFiles();
  renderTabs();
  render();
}
init();

/* ── EVENT DELEGATION ──────────────────────────────────── */
document.getElementById('grid').addEventListener('click', function(e) {
  const gear = e.target.closest('.sb-gear');
  if (gear) { e.stopPropagation(); const card = gear.closest('[data-nm]'); if (card) openEdit(card.dataset.nm); return; }
  const card = e.target.closest('.sb-btn[data-nm]');
  if (card && !editMode) triggerSound(card.dataset.nm);
});
document.getElementById('grid').addEventListener('keydown', function(e) {
  if (e.key === 'Enter' || e.key === ' ') {
    const card = e.target.closest('.sb-btn[data-nm]');
    if (card && !editMode) { e.preventDefault(); triggerSound(card.dataset.nm); }
  }
});
document.getElementById('grid').addEventListener('dragstart', function(e) {
  const card = e.target.closest('[data-nm]'); if (card) dragStart(e, card.dataset.nm);
});
document.getElementById('grid').addEventListener('dragover', function(e) { dragOver(e); });
document.getElementById('grid').addEventListener('dragleave', function(e) { dragLeave(e); });
document.getElementById('grid').addEventListener('drop', function(e) {
  const card = e.target.closest('[data-nm]'); if (card) dropOn(e, card.dataset.nm);
});
document.getElementById('grid').addEventListener('dragend', function(e) { dragEnd(); });
document.getElementById('tabbar').addEventListener('click', function(e) {
  const del = e.target.closest('[data-del-gid]');
  if (del) { e.stopPropagation(); deleteGroup(del.dataset.delGid); return; }
  const edit = e.target.closest('[data-edit-gid]');
  if (edit) { e.stopPropagation(); openEditGroup(edit.dataset.editGid); return; }
  const tab = e.target.closest('[data-gid]');
  if (tab) switchGroup(tab.dataset.gid);
});
document.getElementById('group-footer').addEventListener('click', function(e) {
  const del = e.target.closest('[data-del-gid]');
  if (del) deleteGroup(del.dataset.delGid);
});

document.addEventListener('click', (e) => {
  if (e.target.tagName === 'DIALOG' && e.target.classList.contains('modal')) {
    e.target.close();
  }
});

setInterval(async () => {
  const prevCount = audioFiles.length;
  await loadFiles();
  if (audioFiles.length !== prevCount) { renderTabs(); render(); }
}, 5000);
