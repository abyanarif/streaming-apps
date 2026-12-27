/* tiktok.js — tiktok.html page logic */

const socket = io();
window.socket = socket;
let S = {};
let media = [];
let cmdsRendered = false;

/* ── HELPERS ──────────────────────────────────────────── */

function icon(name, cls) {
  return `<img src="/icons/${name}.svg" class="icon${cls ? ' ' + cls : ''}" alt="" aria-hidden="true">`;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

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

/* ── SOCKET EVENTS ────────────────────────────────────── */

socket.on('tiktok-status', d => { updateStatus(d); updateLogStatus(d); });
socket.on('tiktok-chat', d => addLog('chat', d.user, d.comment));
socket.on('tiktok-gift', d => {
  const end = d.repeatCount > 1 && !d.repeatEnd ? ' (streak...)' : '';
  addLog('gift', d.user, `sent ${d.giftName} x${d.repeatCount}${end}`);
});
socket.on('tiktok-follow', d => addLog('follow', d.user, 'followed!'));
socket.on('tiktok-like', d => addLog('like', d.user, `liked (${d.likeCount})`));
socket.on('tiktok-viewers', d => {
  const vc = document.getElementById('tt-vc');
  if (vc) vc.textContent = d.count;
  document.getElementById('log-vc').textContent = d.count + ' viewers';
});
socket.on('tiktok-error', d => addLog('error', 'Error', d.message));
socket.on('tiktok-cmd-triggered', d => addLog('cmd', d.user, `${d.command} \u2192 ${d.target}`));
socket.on('tiktok-spam-blocked', d => addLog('system', d.user, 'blocked (spam)'));

/* ── DATA LOADING ─────────────────────────────────────── */

async function loadMedia() {
  try { const r = await fetch('/api/media'); media = await r.json(); } catch {}
}

async function loadSettings() {
  try { const r = await fetch('/api/tiktok/settings'); S = await r.json(); } catch {}
}

async function loadStatus() {
  try {
    const r = await fetch('/api/tiktok/status');
    const d = await r.json();
    updateStatus(d);
    if (d.username) document.getElementById('tt-user').value = d.username;
  } catch {}
}

/* ── APPLY SETTINGS TO UI ─────────────────────────────── */

function applyUI() {
  document.getElementById('tt-user').value = S.username || '';
  // Follow
  setTgl('tgl-follow', S.followAlert?.enabled);
  document.getElementById('follow-msg').value = S.followAlert?.message || 'Terima kasih {user}!';
  populateFollowSound();
  // Chat overlay
  setTgl('tgl-chat', S.chatOverlay?.enabled !== false);
  document.getElementById('ch-max').value = S.chatOverlay?.maxMessages || 15;
  document.getElementById('ch-fs').value = S.chatOverlay?.fontSize || 14;
  document.getElementById('ch-op').value = S.chatOverlay?.opacity || 0.85;
  document.getElementById('ch-op-val').textContent = S.chatOverlay?.opacity || 0.85;
  pickTheme(S.chatOverlay?.theme || 'bersih');
  // Spam
  setTgl('tgl-spam', S.spamGuard?.enabled !== false);
  document.getElementById('sp-cd').value = Math.round((S.spamGuard?.cooldownMs || 5000) / 1000);
  document.getElementById('sp-mx').value = S.spamGuard?.maxPerMinute || 10;
  // In-game
  document.getElementById('ig-op').value = S.inGameOverlay?.opacity || 0.7;
  document.getElementById('ig-op-val').textContent = S.inGameOverlay?.opacity || 0.7;
  document.getElementById('ig-fs').value = S.inGameOverlay?.fontSize || 14;
  // Mappings
  renderCmds();
  renderGifts();
}

function populateFollowSound() {
  const sel = document.getElementById('follow-snd');
  const cur = S.followAlert?.sound || '';
  sel.innerHTML = '<option value="">-- Tidak ada --</option>' +
    media.map(f => `<option value="${esc(f.name)}"${f.name === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
}

function mOpts(selected) {
  const hasSelected = !!selected && media.some(f => f.name === selected);
  const extra = selected && !hasSelected
    ? `<option value="${esc(selected)}" selected>${esc(selected)}</option>`
    : '';
  return '<option value="">-- Pilih --</option>' +
    extra +
    media.map(f => `<option value="${esc(f.name)}"${f.name === selected ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
}

/* ── CHAT COMMANDS ────────────────────────────────────── */

function buildCmdRow(cmdKey, mapping) {
  const m = mapping && typeof mapping === 'object' ? mapping : {};
  const isRandom = m.action === 'random_meme';
  const tr = document.createElement('tr');
  tr.className = 'map-row';

  const tdKey = document.createElement('td');
  const keyInput = document.createElement('input');
  keyInput.className = 'input ck';
  keyInput.value = cmdKey || '';
  keyInput.placeholder = '!wkwk';
  keyInput.style.width = '90px';
  tdKey.appendChild(keyInput);

  const tdAction = document.createElement('td');
  const actionSel = document.createElement('select');
  actionSel.className = 'input ca';
  const optTrigger = document.createElement('option');
  optTrigger.value = 'trigger';
  optTrigger.textContent = 'Trigger';
  const optRandom = document.createElement('option');
  optRandom.value = 'random_meme';
  optRandom.textContent = 'Random';
  actionSel.append(optTrigger, optRandom);
  actionSel.value = isRandom ? 'random_meme' : 'trigger';
  tdAction.appendChild(actionSel);

  const tdTarget = document.createElement('td');
  const targetSel = document.createElement('select');
  targetSel.className = 'input ct';
  const optEmpty = document.createElement('option');
  optEmpty.value = '';
  optEmpty.textContent = '-- Pilih --';
  targetSel.appendChild(optEmpty);
  const targetVal = m.target || '';
  if (targetVal && !media.some(f => f.name === targetVal)) {
    const optMissing = document.createElement('option');
    optMissing.value = targetVal;
    optMissing.textContent = targetVal;
    targetSel.appendChild(optMissing);
  }
  media.forEach(f => {
    const opt = document.createElement('option');
    opt.value = f.name;
    opt.textContent = f.name;
    targetSel.appendChild(opt);
  });
  targetSel.value = targetVal;
  targetSel.disabled = isRandom;
  tdTarget.appendChild(targetSel);

  actionSel.addEventListener('change', () => {
    targetSel.disabled = actionSel.value === 'random_meme';
  });

  const tdRemove = document.createElement('td');
  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-compact btn-danger';
  removeBtn.setAttribute('aria-label', 'Remove');
  const removeIcon = document.createElement('img');
  removeIcon.src = '/icons/trash-2.svg';
  removeIcon.className = 'icon';
  removeIcon.alt = '';
  removeIcon.setAttribute('aria-hidden', 'true');
  removeBtn.appendChild(removeIcon);
  removeBtn.addEventListener('click', () => tr.remove());
  tdRemove.appendChild(removeBtn);

  tr.append(tdKey, tdAction, tdTarget, tdRemove);
  return tr;
}

function renderCmds() {
  const rows = document.getElementById('cmd-rows');
  if (!rows) return;
  rows.replaceChildren();
  const cmds = S.commands || {};
  Object.entries(cmds).forEach(([k, v]) => {
    rows.appendChild(buildCmdRow(k, v));
  });
  cmdsRendered = true;
}

function addCmd() {
  const rows = document.getElementById('cmd-rows');
  if (!rows) return;
  const tr = buildCmdRow('!new', { action: 'trigger', target: '' });
  rows.appendChild(tr);
  const inp = tr.querySelector('.ck');
  if (inp) { inp.focus(); inp.select(); }
}

/* ── GIFT MAPPING ─────────────────────────────────────── */

function renderGifts() {
  const gifts = S.gifts || {};
  const rows = document.getElementById('gift-rows');
  if (!Object.keys(gifts).length) {
    rows.innerHTML = '';
    return;
  }
  rows.innerHTML = Object.entries(gifts).map(([k, v]) =>
    `<tr class="map-row"><td><input class="input gn" value="${esc(k)}" style="width:100px;"></td><td><select class="input gt">${mOpts(v.target)}</select></td><td><button class="btn btn-compact btn-danger" onclick="this.closest('tr').remove()" aria-label="Remove">${icon('trash-2')}</button></td></tr>`
  ).join('');
}

function addGift() {
  const tr = document.createElement('tr');
  tr.className = 'map-row';
  tr.innerHTML = `<td><input class="input gn" value="" placeholder="Rose" style="width:100px;"></td><td><select class="input gt">${mOpts('')}</select></td><td><button class="btn btn-compact btn-danger" onclick="this.closest('tr').remove()" aria-label="Remove">${icon('trash-2')}</button></td>`;
  document.getElementById('gift-rows').appendChild(tr);
}

/* ── COLLECT & SAVE ───────────────────────────────────── */

function collectAll() {
  const commands = cmdsRendered ? {} : { ...(S.commands || {}) };
  if (cmdsRendered) {
    document.querySelectorAll('#cmd-rows .map-row').forEach(tr => {
      const rawKey = tr.querySelector('.ck').value.trim();
      const k = rawKey.toLowerCase();
      if (!k) return;
      const prev = (S.commands && (S.commands[k] || S.commands[rawKey])) || {};
      commands[k] = {
        ...prev,
        action: tr.querySelector('.ca').value,
        target: tr.querySelector('.ct').value
      };
    });
  }
  const gifts = {};
  document.querySelectorAll('#gift-rows .map-row').forEach(tr => {
    const n = tr.querySelector('.gn').value.trim();
    if (n) gifts[n] = { action: 'trigger', target: tr.querySelector('.gt').value };
  });
  return {
    username: document.getElementById('tt-user').value.trim(),
    autoConnect: false,
    commands: commands,
    gifts: gifts,
    followAlert: {
      enabled: isTgl('tgl-follow'),
      sound: document.getElementById('follow-snd').value,
      message: document.getElementById('follow-msg').value,
      animation: 'pop'
    },
    chatOverlay: {
      enabled: isTgl('tgl-chat'),
      theme: selectedTheme,
      maxMessages: +document.getElementById('ch-max').value || 15,
      fontSize: +document.getElementById('ch-fs').value || 14,
      opacity: +document.getElementById('ch-op').value || 0.85
    },
    spamGuard: {
      enabled: isTgl('tgl-spam'),
      cooldownMs: (+document.getElementById('sp-cd').value || 5) * 1000,
      maxPerMinute: +document.getElementById('sp-mx').value || 10
    },
    inGameOverlay: {
      ...S.inGameOverlay,
      enabled: S.inGameOverlay?.enabled || false,
      opacity: +document.getElementById('ig-op').value || 0.7,
      fontSize: +document.getElementById('ig-fs').value || 14
    }
  };
}

async function saveAll() {
  const data = collectAll();
  try {
    const r = await fetch('/api/tiktok/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const d = await r.json();
    if (d.ok) { toast('Settings tersimpan!'); S = data; }
    else toast('Gagal menyimpan!');
  } catch (e) { toast('Error: ' + e.message); }
}

/* ── CONNECT / DISCONNECT ─────────────────────────────── */

async function doConnect() {
  const user = document.getElementById('tt-user').value.trim();
  if (!user) { showErr('Username tidak boleh kosong!'); return; }
  const btn = document.getElementById('btn-con');
  btn.disabled = true;
  btn.classList.add('btn-loading');
  hideErr();
  try {
    const r = await fetch('/api/tiktok/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user })
    });
    const d = await r.json();
    if (d.ok) {
      showInfo(`Connected! Room: ${d.roomId} \u00b7 Viewers: ${d.viewers}`);
      addLog('system', 'System', `Connected to @${user}`);
    } else {
      showErr(d.error || 'Gagal connect. Pastikan user sedang LIVE.');
    }
  } catch (e) { showErr(e.message); }
  btn.disabled = false;
  btn.classList.remove('btn-loading');
}

async function doDisconnect() {
  try { await fetch('/api/tiktok/disconnect', { method: 'POST' }); } catch {}
  addLog('system', 'System', 'Disconnected');
}

function updateStatus(d) {
  const bc = document.getElementById('btn-con');
  const bd = document.getElementById('btn-dis');
  const cc = document.getElementById('cc');
  if (d.connected) {
    bc.classList.add('hidden');
    bd.classList.remove('hidden');
    cc.classList.add('connected');
  } else {
    bc.classList.remove('hidden');
    bd.classList.add('hidden');
    cc.classList.remove('connected');
    if (d.reason === 'stream_ended') addLog('system', 'System', 'Stream ended');
  }
  const vc = document.getElementById('tt-vc');
  if (vc && d.viewers !== undefined) vc.textContent = d.viewers;
}

/* ── UI HELPERS ───────────────────────────────────────── */

function togSec(hd) {
  const b = hd.nextElementSibling;
  b.classList.toggle('collapsed');
  const arrow = hd.querySelector('.tt-card-arrow');
  if (arrow) arrow.classList.toggle('collapsed', b.classList.contains('collapsed'));
}

function setTgl(id, v) {
  const el = document.getElementById(id);
  if (el) el.checked = !!v;
}

function isTgl(id) {
  return document.getElementById(id).checked;
}

function showErr(m) {
  const e = document.getElementById('tt-err');
  e.textContent = m;
  e.classList.add('visible');
  document.getElementById('tt-info').classList.remove('visible');
}
function hideErr() {
  document.getElementById('tt-err').classList.remove('visible');
}
function showInfo(m) {
  const e = document.getElementById('tt-info');
  e.textContent = m;
  e.classList.add('visible');
  document.getElementById('tt-err').classList.remove('visible');
}

/* ── EVENT LOG ────────────────────────────────────────── */

let logN = 0;
let logFilter = 'all';

function hashColor(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
  return `hsl(${((h % 360) + 360) % 360},55%,50%)`;
}

function addLog(type, user, text) {
  const list = document.getElementById('log-list');
  const empty = document.getElementById('log-empty');
  if (empty) empty.remove();
  logN++;
  const t = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const col = hashColor(user);
  const initial = user.charAt(0).toUpperCase();
  const d = document.createElement('div');
  d.className = 'log-item';
  d.setAttribute('data-type', type);
  if (logFilter !== 'all' && type !== logFilter) d.classList.add('hidden');
  d.innerHTML =
    `<span class="log-time">${t}</span>` +
    `<div class="log-avatar" style="background:${col}">${esc(initial)}</div>` +
    `<div class="log-content"><b class="log-user">${esc(user)}</b> <span class="log-msg">${esc(text)}</span></div>`;
  list.appendChild(d);
  while (list.children.length > 200) list.removeChild(list.firstChild);
  list.scrollTop = list.scrollHeight;
}

function clearLog() {
  document.getElementById('log-list').innerHTML = '<div id="log-empty" class="log-empty">Log cleared.</div>';
  logN = 0;
}

function filterLog(filter, btn) {
  logFilter = filter;
  document.querySelectorAll('.log-tab').forEach(t => t.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.log-item').forEach(el => {
    if (filter === 'all') el.classList.remove('hidden');
    else el.classList.toggle('hidden', el.getAttribute('data-type') !== filter);
  });
}

function updateLogStatus(d) {
  const dot = document.getElementById('log-sdot');
  if (d.connected) dot.style.background = 'var(--success)';
  else dot.style.background = 'var(--danger)';
  if (d.viewers !== undefined) document.getElementById('log-vc').textContent = d.viewers + ' viewers';
}

/* ── THEME PICKER ─────────────────────────────────────── */

let selectedTheme = 'bersih';
function pickTheme(t) {
  selectedTheme = t;
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-theme') === t);
  });
}

/* ── TEST BUTTONS ─────────────────────────────────────── */

async function testChat() {
  try { await fetch('/api/tiktok/test-chat', { method: 'POST' }); toast('Test chat sent!'); }
  catch (e) { toast('Error: ' + e.message); }
}
async function testGift() {
  try { await fetch('/api/tiktok/test-gift', { method: 'POST' }); toast('Test gift sent!'); }
  catch (e) { toast('Error: ' + e.message); }
}
async function testFollow() {
  try { await fetch('/api/tiktok/test-follow', { method: 'POST' }); toast('Test follow sent!'); }
  catch (e) { toast('Error: ' + e.message); }
}

/* ── IN-GAME OVERLAY ──────────────────────────────────── */

function toggleIGOverlay() {
  if (window.kskElectron && window.kskElectron.toggleOverlay) {
    window.kskElectron.toggleOverlay();
    toast('Overlay toggled!');
  } else {
    toast('Hanya tersedia di mode Electron. Gunakan Ctrl+Shift+O.');
  }
}

function toggleIGEditMode() {
  if (window.kskElectron && window.kskElectron.toggleOverlayEdit) {
    window.kskElectron.toggleOverlayEdit();
    toast('Edit mode toggled! Drag & resize overlay di layar.');
  } else {
    toast('Hanya tersedia di mode Electron. Gunakan Ctrl+Shift+P.');
  }
}

/* ── INIT ─────────────────────────────────────────────── */

(async () => {
  KSK.init('tiktok');
  await Promise.all([loadMedia(), loadSettings()]);
  applyUI();
  loadStatus();
})();
