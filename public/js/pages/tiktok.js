/* tiktok.js — tiktok.html page logic */

const socket = io();
window.socket = socket;

let S = {};
let media = [];
let cmdsRendered = false;
let selectedTheme = 'bersih';
let ttState = { connected: false, username: '', roomId: null, viewers: 0 };

let logCount = 0;
let logFilter = 'all';
let logCleared = false;
let isUserScrolledUp = false;

let likesState = { totalLikes: 0, topLikers: [] };
let likesLastRender = 0;
let likesRenderTimer = null;

const MAX_LOG_ROWS = 100;
const LIKES_THROTTLE_MS = 1000;

const memberBarCtrl = (typeof window !== 'undefined' && window.KSKChatMember && typeof window.KSKChatMember.createMemberBarController === 'function')
  ? window.KSKChatMember.createMemberBarController({
      barEl: document.getElementById('member-join-bar'),
      textEl: document.getElementById('member-join-text'),
      formatJoined: user => tr('tt_member_joined', { user }),
      formatIdle: () => tr('tt_member_waiting'),
      autoHideMs: 0,
      intervalMs: 1000
    })
  : { handleMember() {}, handleStatus() {}, reset() {}, refreshLabels() {}, syncEnabled() {} };

/* ── HELPERS ──────────────────────────────────────────── */

function tr(key, vars) {
  let out = (typeof KSK !== 'undefined' && typeof KSK.t === 'function') ? KSK.t(key) : key;
  if (vars && typeof vars === 'object') {
    Object.keys(vars).forEach(k => {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(vars[k]));
    });
  }
  return out;
}

function createIcon(name, cls) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', cls ? `icon ${cls}` : 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/icons/sprite.svg#${name}`);
  svg.appendChild(use);
  return svg;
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

function formatNum(n) {
  const v = Number(n) || 0;
  return v.toLocaleString('id-ID');
}

function formatOpacityPct(v) {
  const n = Number(v);
  return `${Math.round((Number.isFinite(n) ? n : 0) * 100)}%`;
}

function setTgl(id, v) {
  const el = document.getElementById(id);
  if (el) el.checked = !!v;
}

function isTgl(id) {
  const el = document.getElementById(id);
  return !!(el && el.checked);
}

function showErr(m) {
  const e = document.getElementById('tt-err');
  const info = document.getElementById('tt-info');
  if (e) { e.textContent = m; e.classList.add('visible'); }
  if (info) info.classList.remove('visible');
}

function hideErr() {
  const e = document.getElementById('tt-err');
  if (e) e.classList.remove('visible');
}

/* ── TAB NAVIGATION ───────────────────────────────────── */

function activateTab(groupSelector, panelSelector, activeBtn, panelAttr) {
  const buttons = Array.from(document.querySelectorAll(groupSelector));
  const targetId = activeBtn.getAttribute('aria-controls');

  buttons.forEach(btn => {
    const isActive = btn === activeBtn;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    btn.setAttribute('tabindex', isActive ? '0' : '-1');
  });

  document.querySelectorAll(panelSelector).forEach(panel => {
    panel.hidden = panel.id !== targetId;
  });

  if (panelAttr === 'likes') {
    renderLikesUI();
  }
}

function switchLeftTab(tabKey) {
  const btn = document.querySelector(`.tt-tab[data-tab="${tabKey}"]`);
  if (!btn) return;
  activateTab('.tt-tab', '.tt-panel', btn, tabKey);
}

function switchRightPanel(panelKey) {
  const btn = document.querySelector(`.rp-tab[data-rpanel="${panelKey}"]`);
  if (!btn) return;
  activateTab('.rp-tab', '.rp-body', btn, panelKey);
}

function bindTablistKeyboard(tablistEl, btnSelector, onActivate) {
  if (!tablistEl) return;
  tablistEl.addEventListener('keydown', e => {
    const tabs = Array.from(tablistEl.querySelectorAll(btnSelector));
    const activeTab = (document.activeElement && document.activeElement.closest ? document.activeElement.closest(btnSelector) : document.activeElement)
      || (e.target && e.target.closest ? e.target.closest(btnSelector) : null);
    const idx = tabs.indexOf(activeTab);
    if (idx < 0) return;

    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;

    e.preventDefault();
    const target = tabs[nextIdx];
    target.focus();
    onActivate(target);
  });
}

/* ── SOCKET EVENTS ────────────────────────────────────── */

socket.on('tiktok-status', d => applyTTStatus(d));
socket.on('tiktok-chat', d => addLog('chat', d.user, d.comment, { profilePic: d.profilePic, test: !!d.test }));
socket.on('tiktok-gift', d => {
  const base = tr('tt_log_sent_gift', { gift: d.giftName || '', count: d.repeatCount || 1 });
  const end = d.repeatCount > 1 && !d.repeatEnd ? tr('tt_log_streak') : '';
  addLog('gift', d.user, base + end);
});
socket.on('tiktok-follow', d => addLog('follow', d.user, tr('tt_log_followed')));
socket.on('tiktok-follow-alert', d => {
  if (d && d.message) addLog('follow', d.user || 'TikTok', d.message);
});
socket.on('tiktok-likes', d => applyLikesData(d, false));
socket.on('tiktok-member', d => memberBarCtrl.handleMember(d));
socket.on('tiktok-viewers', d => applyTTViewers(d));
socket.on('tiktok-error', d => addLog('error', 'Error', d.message));
socket.on('tiktok-cmd-triggered', d => addLog('cmd', d.user, `${d.command} \u2192 ${d.target}`));
socket.on('tiktok-spam-blocked', d => addLog('system', d.user, tr('tt_log_blocked_spam')));

/* ── DATA LOADING ─────────────────────────────────────── */

async function loadMedia() {
  try {
    const r = await fetch('/api/media');
    const data = await r.json();
    media = Array.isArray(data) ? data : [];
  } catch { media = []; }
}

async function loadSettings() {
  try { S = await (await fetch('/api/tiktok/settings')).json(); } catch { S = {}; }
}

async function loadStatus() {
  try {
    const r = await fetch('/api/tiktok/status');
    const d = await r.json();
    applyTTStatus(d);
    if (d.username) {
      const inp = document.getElementById('tt-user');
      if (inp) inp.value = d.username;
    }
    if (d.likes) {
      applyLikesData(d.likes, true);
    } else {
      const lr = await fetch('/api/tiktok/likes');
      const ld = await lr.json();
      applyLikesData(ld, true);
    }
  } catch {}
}

/* ── MEDIA SELECT BUILDER ─────────────────────────────── */

function fillMediaSelect(sel, selected, emptyLabel) {
  sel.replaceChildren();
  const optEmpty = document.createElement('option');
  optEmpty.value = '';
  optEmpty.textContent = emptyLabel;
  sel.appendChild(optEmpty);

  const targetVal = selected || '';
  if (targetVal && !media.some(f => f.name === targetVal)) {
    const optMissing = document.createElement('option');
    optMissing.value = targetVal;
    optMissing.textContent = targetVal;
    sel.appendChild(optMissing);
  }
  media.forEach(f => {
    const opt = document.createElement('option');
    opt.value = f.name;
    opt.textContent = f.name;
    sel.appendChild(opt);
  });
  sel.value = targetVal;
}

function populateFollowSound() {
  const sel = document.getElementById('follow-snd');
  if (!sel) return;
  const cur = sel.value || S.followAlert?.sound || '';
  fillMediaSelect(sel, cur, tr('tt_none_opt'));
}

async function testMediaTrigger(filename) {
  if (!filename) {
    toast(tr('tt_test_need_target'));
    return;
  }
  try {
    await fetch('/trigger', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename })
    });
    toast(tr('tt_test_played', { target: filename }));
  } catch (e) {
    toast('Error: ' + e.message);
  }
}

/* ── EMPTY STATES ─────────────────────────────────────── */

function syncEmptyStates() {
  const cmdRows = document.getElementById('cmd-rows');
  const cmdEmpty = document.getElementById('cmd-empty');
  if (cmdRows && cmdEmpty) {
    cmdEmpty.classList.toggle('hidden', cmdRows.children.length > 0);
  }
  const giftRows = document.getElementById('gift-rows');
  const giftEmpty = document.getElementById('gift-empty');
  if (giftRows && giftEmpty) {
    giftEmpty.classList.toggle('hidden', giftRows.children.length > 0);
  }
}

/* ── APPLY SETTINGS TO UI ─────────────────────────────── */

function applyUI() {
  document.title = tr('tt_page_title');
  const userInp = document.getElementById('tt-user');
  if (userInp) userInp.value = S.username || '';

  setTgl('tgl-follow', S.followAlert?.enabled);
  const followMsg = document.getElementById('follow-msg');
  if (followMsg) followMsg.value = S.followAlert?.message || tr('tt_follow_msg_default');
  populateFollowSound();

  setTgl('tgl-chat', S.chatOverlay?.enabled !== false);
  setTgl('tgl-chat-member', !!S.chatOverlay?.showMemberJoin);
  setTgl('tgl-chat-avatar', !!S.chatOverlay?.showAvatar);
  const chMax = document.getElementById('ch-max');
  const chFs = document.getElementById('ch-fs');
  const chOp = document.getElementById('ch-op');
  const chOpVal = document.getElementById('ch-op-val');
  if (chMax) chMax.value = S.chatOverlay?.maxMessages || 15;
  if (chFs) chFs.value = S.chatOverlay?.fontSize || 14;
  const ovOp = S.chatOverlay?.opacity ?? 0.85;
  if (chOp) chOp.value = ovOp;
  if (chOpVal) chOpVal.textContent = formatOpacityPct(ovOp);
  pickTheme(S.chatOverlay?.theme || 'bersih');

  setTgl('tgl-spam', S.spamGuard?.enabled !== false);
  const spCd = document.getElementById('sp-cd');
  const spMx = document.getElementById('sp-mx');
  if (spCd) spCd.value = Math.round((S.spamGuard?.cooldownMs || 5000) / 1000);
  if (spMx) spMx.value = S.spamGuard?.maxPerMinute || 10;

  const igOp = document.getElementById('ig-op');
  const igOpVal = document.getElementById('ig-op-val');
  const igFs = document.getElementById('ig-fs');
  const igOpNum = S.inGameOverlay?.opacity ?? 0.7;
  if (igOp) igOp.value = igOpNum;
  if (igOpVal) igOpVal.textContent = formatOpacityPct(igOpNum);
  if (igFs) igFs.value = S.inGameOverlay?.fontSize || 14;
  setTgl('tgl-ig-member', S.inGameOverlay?.showMemberJoin !== undefined ? !!S.inGameOverlay.showMemberJoin : !!S.chatOverlay?.showMemberJoin);
  setTgl('tgl-ig-avatar', !!S.inGameOverlay?.showAvatar);
  setTgl('tgl-log-avatar', !!S.activityLog?.showAvatar);

  setTgl('tgl-likes-ov', S.likesOverlay?.enabled !== false);
  const likesMinEl = document.getElementById('likes-ov-min');
  if (likesMinEl) likesMinEl.value = Math.max(1, Number(S.likesOverlay?.minLikes) || 1);

  renderCmds();
  renderGifts();
  syncEmptyStates();
  syncLogEmptyText();
  renderLikesUI();
  memberBarCtrl.refreshLabels();
}

/* ── CHAT COMMANDS ────────────────────────────────────── */

function buildCmdRow(cmdKey, mapping) {
  const m = mapping && typeof mapping === 'object' ? mapping : {};
  const isRandom = m.action === 'random_meme';

  const row = document.createElement('div');
  row.className = 'trigger-row map-row';

  const whenLbl = document.createElement('span');
  whenLbl.className = 'trigger-phrase';
  whenLbl.textContent = tr('tt_cmd_when');

  const keyInput = document.createElement('input');
  keyInput.type = 'text';
  keyInput.className = 'input trigger-cmd ck';
  keyInput.value = cmdKey || '';
  keyInput.placeholder = tr('tt_cmd_placeholder');

  const actionSel = document.createElement('select');
  actionSel.className = 'input trigger-action ca';
  const optTrigger = document.createElement('option');
  optTrigger.value = 'trigger';
  optTrigger.textContent = tr('tt_cmd_action_trigger');
  const optRandom = document.createElement('option');
  optRandom.value = 'random_meme';
  optRandom.textContent = tr('tt_cmd_action_random');
  actionSel.append(optTrigger, optRandom);
  actionSel.value = isRandom ? 'random_meme' : 'trigger';

  const targetSel = document.createElement('select');
  targetSel.className = 'input trigger-target ct';
  fillMediaSelect(targetSel, m.target || '', tr('tt_pick_media_opt'));
  targetSel.disabled = isRandom;

  actionSel.addEventListener('change', () => {
    targetSel.disabled = actionSel.value === 'random_meme';
  });

  const actions = document.createElement('div');
  actions.className = 'trigger-row-actions';

  const testBtn = document.createElement('button');
  testBtn.type = 'button';
  testBtn.className = 'btn btn-compact btn-ghost';
  testBtn.append(createIcon('play', 'icon-sm'));
  const testLbl = document.createElement('span');
  testLbl.textContent = tr('tt_test_row_btn');
  testBtn.appendChild(testLbl);
  testBtn.addEventListener('click', () => {
    if (actionSel.value === 'random_meme') {
      if (!media.length) {
        toast(tr('tt_cmd_no_media'));
        return;
      }
      const pick = media[Math.floor(Math.random() * media.length)];
      testMediaTrigger(pick.name);
      return;
    }
    testMediaTrigger(targetSel.value);
  });

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-compact btn-danger';
  removeBtn.setAttribute('aria-label', tr('tt_remove_label'));
  removeBtn.appendChild(createIcon('trash-2', 'icon-sm'));
  removeBtn.addEventListener('click', () => {
    row.remove();
    syncEmptyStates();
  });

  actions.append(testBtn, removeBtn);
  row.append(whenLbl, keyInput, actionSel, targetSel, actions);
  return row;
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
  syncEmptyStates();
}

function addCmd() {
  const rows = document.getElementById('cmd-rows');
  if (!rows) return;
  const row = buildCmdRow(tr('tt_cmd_placeholder'), { action: 'trigger', target: '' });
  rows.appendChild(row);
  syncEmptyStates();
  const inp = row.querySelector('.ck');
  if (inp) { inp.focus(); inp.select(); }
}

/* ── GIFT TRIGGERS ────────────────────────────────────── */

function buildGiftRow(giftKey, mapping) {
  const m = mapping && typeof mapping === 'object' ? mapping : {};

  const row = document.createElement('div');
  row.className = 'trigger-row map-row';

  const whenLbl = document.createElement('span');
  whenLbl.className = 'trigger-phrase';
  whenLbl.textContent = tr('tt_gift_when');

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.className = 'input trigger-key gn';
  nameInput.value = giftKey || '';
  nameInput.placeholder = tr('tt_gift_placeholder');

  const playLbl = document.createElement('span');
  playLbl.className = 'trigger-phrase';
  playLbl.textContent = tr('tt_gift_received_play');

  const targetSel = document.createElement('select');
  targetSel.className = 'input trigger-target gt';
  fillMediaSelect(targetSel, m.target || '', tr('tt_pick_media_opt'));

  const actions = document.createElement('div');
  actions.className = 'trigger-row-actions';

  const testBtn = document.createElement('button');
  testBtn.type = 'button';
  testBtn.className = 'btn btn-compact btn-ghost';
  testBtn.append(createIcon('play', 'icon-sm'));
  const testLbl = document.createElement('span');
  testLbl.textContent = tr('tt_test_row_btn');
  testBtn.appendChild(testLbl);
  testBtn.addEventListener('click', () => testMediaTrigger(targetSel.value));

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-compact btn-danger';
  removeBtn.setAttribute('aria-label', tr('tt_remove_label'));
  removeBtn.appendChild(createIcon('trash-2', 'icon-sm'));
  removeBtn.addEventListener('click', () => {
    row.remove();
    syncEmptyStates();
  });

  actions.append(testBtn, removeBtn);
  row.append(whenLbl, nameInput, playLbl, targetSel, actions);
  return row;
}

function renderGifts() {
  const rows = document.getElementById('gift-rows');
  if (!rows) return;
  rows.replaceChildren();
  const gifts = S.gifts || {};
  Object.entries(gifts).forEach(([k, v]) => {
    rows.appendChild(buildGiftRow(k, v));
  });
  syncEmptyStates();
}

function addGift() {
  const rows = document.getElementById('gift-rows');
  if (!rows) return;
  const row = buildGiftRow('', { action: 'trigger', target: '' });
  rows.appendChild(row);
  syncEmptyStates();
  const inp = row.querySelector('.gn');
  if (inp) inp.focus();
}

function refreshRowLabelsForLang() {
  document.querySelectorAll('#cmd-rows .trigger-row').forEach(row => {
    const phrase = row.querySelector('.trigger-phrase');
    if (phrase) phrase.textContent = tr('tt_cmd_when');
    const actionSel = row.querySelector('.ca');
    if (actionSel) {
      const optT = actionSel.querySelector('option[value="trigger"]');
      const optR = actionSel.querySelector('option[value="random_meme"]');
      if (optT) optT.textContent = tr('tt_cmd_action_trigger');
      if (optR) optR.textContent = tr('tt_cmd_action_random');
    }
    const targetSel = row.querySelector('.ct');
    if (targetSel && targetSel.options[0] && targetSel.options[0].value === '') {
      targetSel.options[0].textContent = tr('tt_pick_media_opt');
    }
    const testLbl = row.querySelector('.trigger-row-actions .btn-ghost span');
    if (testLbl) testLbl.textContent = tr('tt_test_row_btn');
    const rmBtn = row.querySelector('.trigger-row-actions .btn-danger');
    if (rmBtn) rmBtn.setAttribute('aria-label', tr('tt_remove_label'));
  });

  document.querySelectorAll('#gift-rows .trigger-row').forEach(row => {
    const phrases = row.querySelectorAll('.trigger-phrase');
    if (phrases[0]) phrases[0].textContent = tr('tt_gift_when');
    if (phrases[1]) phrases[1].textContent = tr('tt_gift_received_play');
    const targetSel = row.querySelector('.gt');
    if (targetSel && targetSel.options[0] && targetSel.options[0].value === '') {
      targetSel.options[0].textContent = tr('tt_pick_media_opt');
    }
    const testLbl = row.querySelector('.trigger-row-actions .btn-ghost span');
    if (testLbl) testLbl.textContent = tr('tt_test_row_btn');
    const rmBtn = row.querySelector('.trigger-row-actions .btn-danger');
    if (rmBtn) rmBtn.setAttribute('aria-label', tr('tt_remove_label'));
  });

  const followSel = document.getElementById('follow-snd');
  if (followSel && followSel.options[0] && followSel.options[0].value === '') {
    followSel.options[0].textContent = tr('tt_none_opt');
  }

  document.title = tr('tt_page_title');
  syncTTStatusUI();
  syncLogEmptyText();
  renderLikesUI();
  memberBarCtrl.refreshLabels();
}

/* ── COLLECT & SAVE ───────────────────────────────────── */

function collectAll() {
  const commands = cmdsRendered ? {} : { ...(S.commands || {}) };
  if (cmdsRendered) {
    document.querySelectorAll('#cmd-rows .map-row').forEach(row => {
      const keyEl = row.querySelector('.ck');
      const rawKey = keyEl ? keyEl.value.trim() : '';
      const k = rawKey.toLowerCase();
      if (!k) return;
      const prev = (S.commands && (S.commands[k] || S.commands[rawKey])) || {};
      commands[k] = {
        ...prev,
        action: row.querySelector('.ca').value,
        target: row.querySelector('.ct').value
      };
    });
  }
  const gifts = {};
  document.querySelectorAll('#gift-rows .map-row').forEach(row => {
    const nameEl = row.querySelector('.gn');
    const n = nameEl ? nameEl.value.trim() : '';
    if (n) gifts[n] = { action: 'trigger', target: row.querySelector('.gt').value };
  });
  return {
    username: document.getElementById('tt-user').value.trim(),
    autoConnect: false,
    commands,
    gifts,
    followAlert: {
      enabled: isTgl('tgl-follow'),
      sound: document.getElementById('follow-snd').value,
      message: document.getElementById('follow-msg').value,
      animation: 'pop'
    },
    chatOverlay: {
      enabled: isTgl('tgl-chat'),
      showMemberJoin: document.getElementById('tgl-chat-member') ? isTgl('tgl-chat-member') : !!S.chatOverlay?.showMemberJoin,
      showAvatar: document.getElementById('tgl-chat-avatar') ? isTgl('tgl-chat-avatar') : !!S.chatOverlay?.showAvatar,
      theme: selectedTheme,
      maxMessages: +document.getElementById('ch-max').value || 15,
      fontSize: +document.getElementById('ch-fs').value || 14,
      opacity: +document.getElementById('ch-op').value || 0.85
    },
    likesOverlay: {
      enabled: document.getElementById('tgl-likes-ov') ? isTgl('tgl-likes-ov') : (S.likesOverlay?.enabled !== false),
      minLikes: Math.max(1, Math.floor(Number(document.getElementById('likes-ov-min')?.value) || S.likesOverlay?.minLikes || 1))
    },
    spamGuard: {
      enabled: isTgl('tgl-spam'),
      cooldownMs: (+document.getElementById('sp-cd').value || 5) * 1000,
      maxPerMinute: +document.getElementById('sp-mx').value || 10
    },
    inGameOverlay: {
      enabled: S.inGameOverlay?.enabled || false,
      showMemberJoin: document.getElementById('tgl-ig-member') ? isTgl('tgl-ig-member') : !!S.inGameOverlay?.showMemberJoin,
      showAvatar: document.getElementById('tgl-ig-avatar') ? isTgl('tgl-ig-avatar') : !!S.inGameOverlay?.showAvatar,
      opacity: +document.getElementById('ig-op').value || 0.7,
      fontSize: +document.getElementById('ig-fs').value || 14
    },
    activityLog: {
      showAvatar: document.getElementById('tgl-log-avatar') ? isTgl('tgl-log-avatar') : !!S.activityLog?.showAvatar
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
    if (d.ok) {
      toast(tr('tt_saved_toast'));
      S = data;
    } else {
      toast(tr('tt_save_failed_toast'));
    }
  } catch (e) {
    toast('Error: ' + e.message);
  }
}

/* ── CONNECT / DISCONNECT ─────────────────────────────── */

async function doConnect() {
  const user = document.getElementById('tt-user').value.trim();
  if (!user) { showErr(tr('tt_err_empty_user')); return; }
  memberBarCtrl.reset();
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
      applyTTStatus({ connected: true, username: user, roomId: d.roomId, viewers: d.viewers });
      addLog('system', 'System', tr('tt_log_connected_to', { user }));
    } else {
      showErr(d.error || tr('tt_err_connect_failed'));
    }
  } catch (e) {
    showErr(e.message);
  }
  btn.disabled = false;
  btn.classList.remove('btn-loading');
}

async function doDisconnect() {
  memberBarCtrl.reset();
  try { await fetch('/api/tiktok/disconnect', { method: 'POST' }); } catch {}
  addLog('system', 'System', tr('tt_log_disconnected'));
}

function syncTTStatusUI() {
  const bc = document.getElementById('btn-con');
  const bd = document.getElementById('btn-dis');
  const cc = document.getElementById('cc');
  const info = document.getElementById('tt-info');
  const dot = document.getElementById('log-sdot');
  const logVc = document.getElementById('log-vc');

  if (ttState.connected) {
    if (bc) bc.classList.add('hidden');
    if (bd) bd.classList.remove('hidden');
    if (cc) cc.classList.add('connected');
    if (info) {
      info.textContent = tr('tt_status_connected', {
        user: ttState.username || '',
        viewers: ttState.viewers
      });
      info.classList.add('visible');
      hideErr();
    }
    if (dot) dot.style.background = 'var(--success)';
  } else {
    if (bc) bc.classList.remove('hidden');
    if (bd) bd.classList.add('hidden');
    if (cc) cc.classList.remove('connected');
    if (info) {
      info.textContent = tr('tt_status_offline');
      info.classList.remove('visible');
    }
    if (dot) dot.style.background = 'var(--danger)';
  }
  if (logVc) {
    logVc.textContent = `${ttState.viewers} ${tr('shell_viewers')}`;
  }
}

function applyTTStatus(d) {
  if (!d) return;
  if (d.connected) {
    const v = Number(d.viewers ?? d.count);
    ttState = {
      connected: true,
      username: d.username || ttState.username || '',
      roomId: d.roomId ?? ttState.roomId ?? null,
      viewers: Number.isFinite(v) ? v : 0
    };
  } else {
    ttState = {
      connected: false,
      username: d.username || ttState.username || '',
      roomId: null,
      viewers: 0
    };
    if (d.reason === 'stream_ended') {
      addLog('system', 'System', tr('tt_log_stream_ended'));
    }
  }
  if (d.likes) applyLikesData(d.likes, false);
  memberBarCtrl.handleStatus(d);
  syncTTStatusUI();
}

function applyTTViewers(d) {
  const count = Number(d && (d.count ?? d.viewers ?? d.viewerCount));
  if (!Number.isFinite(count)) return;
  ttState.viewers = count;
  syncTTStatusUI();
}

/* ── EVENT LOG ────────────────────────────────────────── */

function hashColor(s) {
  const str = String(s || '');
  let h = 0;
  for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
  return `hsl(${((h % 360) + 360) % 360},55%,42%)`;
}

function syncLogEmptyText() {
  const emptyText = document.getElementById('log-empty-text');
  if (emptyText) {
    emptyText.textContent = logCleared ? tr('tt_log_cleared') : tr('tt_log_empty');
  }
}

function addLog(type, user, text, extra) {
  const list = document.getElementById('log-list');
  const empty = document.getElementById('log-empty');
  if (!list) return;

  const safeUser = String(user || '');
  const safeText = String(text || '');
  logCount++;
  logCleared = false;
  if (empty) empty.classList.add('hidden');

  const time = new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  const item = document.createElement('div');
  item.className = 'log-item';
  item.setAttribute('data-type', type);
  if (logFilter !== 'all' && type !== logFilter) item.classList.add('hidden');

  const timeEl = document.createElement('span');
  timeEl.className = 'log-time';
  timeEl.textContent = time;

  const avatar = document.createElement('div');
  avatar.className = 'log-avatar';
  avatar.style.background = hashColor(safeUser);
  const initial = safeUser.charAt(0).toUpperCase() || '?';
  if (type === 'chat' && typeof window !== 'undefined' && window.KSKChatAvatar && typeof window.KSKChatAvatar.mountChatAvatar === 'function') {
    window.KSKChatAvatar.mountChatAvatar({
      containerEl: avatar,
      initial,
      url: (extra && extra.profilePic) || '',
      enabled: isTgl('tgl-log-avatar'),
      isTest: !!(extra && extra.test)
    });
  } else {
    avatar.textContent = initial;
  }

  const content = document.createElement('div');
  content.className = 'log-content';

  const userEl = document.createElement('b');
  userEl.className = 'log-user';
  userEl.textContent = safeUser;

  const sep = document.createTextNode(' ');

  const msgEl = document.createElement('span');
  msgEl.className = 'log-msg';
  msgEl.textContent = safeText;

  content.append(userEl, sep, msgEl);
  item.append(timeEl, avatar, content);
  list.appendChild(item);

  while (list.children.length > MAX_LOG_ROWS) {
    const oldItem = list.firstChild;
    if (typeof window !== 'undefined' && window.KSKChatAvatar && typeof window.KSKChatAvatar.releaseRowAvatars === 'function') {
      window.KSKChatAvatar.releaseRowAvatars(oldItem);
    }
    list.removeChild(oldItem);
  }

  if (isUserScrolledUp) {
    const resumeBtn = document.getElementById('log-resume');
    if (resumeBtn) resumeBtn.classList.remove('hidden');
  } else {
    list.scrollTop = list.scrollHeight;
  }
}

function clearLog() {
  const list = document.getElementById('log-list');
  const empty = document.getElementById('log-empty');
  const resumeBtn = document.getElementById('log-resume');
  if (list) {
    if (typeof window !== 'undefined' && window.KSKChatAvatar && typeof window.KSKChatAvatar.releaseRowAvatars === 'function') {
      Array.from(list.children).forEach(child => window.KSKChatAvatar.releaseRowAvatars(child));
    }
    list.replaceChildren();
  }
  logCount = 0;
  logCleared = true;
  isUserScrolledUp = false;
  syncLogEmptyText();
  if (empty) empty.classList.remove('hidden');
  if (resumeBtn) resumeBtn.classList.add('hidden');
}

function filterLog(filter, btn) {
  logFilter = filter;
  document.querySelectorAll('.log-tab').forEach(tab => tab.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.querySelectorAll('#log-list .log-item').forEach(el => {
    if (filter === 'all') el.classList.remove('hidden');
    else el.classList.toggle('hidden', el.getAttribute('data-type') !== filter);
  });
}

/* ── LIKES PANEL ──────────────────────────────────────── */

function renderLikesUI() {
  const totalEl = document.getElementById('likes-total');
  const badgeEl = document.getElementById('likes-tab-badge');
  const listEl = document.getElementById('likes-list');
  const emptyEl = document.getElementById('likes-empty');

  const total = Math.max(0, Number(likesState.totalLikes) || 0);
  const top = Array.isArray(likesState.topLikers) ? likesState.topLikers : [];

  if (totalEl) totalEl.textContent = formatNum(total);
  if (badgeEl) {
    badgeEl.textContent = total > 999999 ? `${(total / 1000000).toFixed(1)}M`
      : total > 9999 ? `${(total / 1000).toFixed(1)}K`
      : formatNum(total);
    badgeEl.classList.toggle('hidden', total <= 0);
  }

  if (listEl) {
    listEl.replaceChildren();
    top.forEach((entry, idx) => {
      const rank = entry.rank || (idx + 1);
      const li = document.createElement('li');
      li.className = 'liker-row';
      li.setAttribute('data-rank', String(rank));

      const rankEl = document.createElement('span');
      rankEl.className = 'liker-rank';
      rankEl.textContent = `#${rank}`;

      const info = document.createElement('div');
      info.className = 'liker-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'liker-name';
      nameEl.textContent = String(entry.user || 'Anonymous');
      info.appendChild(nameEl);

      if (entry.uniqueId) {
        const handleEl = document.createElement('span');
        handleEl.className = 'liker-handle';
        handleEl.textContent = `@${String(entry.uniqueId)}`;
        info.appendChild(handleEl);
      }

      const countEl = document.createElement('span');
      countEl.className = 'liker-count tabnum';
      countEl.textContent = `${formatNum(entry.likes)} ${tr('tt_likes_unit')}`;

      li.append(rankEl, info, countEl);
      listEl.appendChild(li);
    });
  }

  if (emptyEl) {
    emptyEl.classList.toggle('hidden', top.length > 0);
  }
}

function applyLikesData(data, immediate) {
  if (!data || typeof data !== 'object') return;
  likesState = {
    totalLikes: Math.max(0, Number(data.totalLikes) || 0),
    topLikers: Array.isArray(data.topLikers) ? data.topLikers : []
  };

  if (immediate) {
    if (likesRenderTimer) { clearTimeout(likesRenderTimer); likesRenderTimer = null; }
    likesLastRender = Date.now();
    renderLikesUI();
    return;
  }

  const now = Date.now();
  const elapsed = now - likesLastRender;
  if (elapsed >= LIKES_THROTTLE_MS) {
    if (likesRenderTimer) { clearTimeout(likesRenderTimer); likesRenderTimer = null; }
    likesLastRender = now;
    renderLikesUI();
    return;
  }
  if (!likesRenderTimer) {
    likesRenderTimer = setTimeout(() => {
      likesRenderTimer = null;
      likesLastRender = Date.now();
      renderLikesUI();
    }, LIKES_THROTTLE_MS - elapsed);
  }
}

/* ── THEME PICKER ─────────────────────────────────────── */

function pickTheme(t) {
  selectedTheme = t;
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-theme') === t);
  });
}

/* ── TEST BUTTONS ─────────────────────────────────────── */

async function testChat() {
  try {
    await fetch('/api/tiktok/test-chat', { method: 'POST' });
    toast(tr('tt_test_chat_sent'));
  } catch (e) { toast('Error: ' + e.message); }
}

async function testMember() {
  try {
    const r = await fetch('/api/tiktok/test-member', { method: 'POST' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const uiState = {
      showMemberJoin: isTgl('tgl-chat-member'),
      chatEnabled: isTgl('tgl-chat'),
      inGameShowMemberJoin: isTgl('tgl-ig-member')
    };
    const key = (typeof window !== 'undefined' && window.KSKChatMember && typeof window.KSKChatMember.getTestMemberToastKey === 'function')
      ? window.KSKChatMember.getTestMemberToastKey(S, uiState)
      : (() => {
          const savedObs = (S?.chatOverlay?.enabled !== false) && !!S?.chatOverlay?.showMemberJoin;
          const uiObs = uiState.chatEnabled && uiState.showMemberJoin;
          const savedIg = !!S?.inGameOverlay?.showMemberJoin;
          const uiIg = uiState.inGameShowMemberJoin;
          if (!savedObs && !savedIg) {
            return (uiObs || uiIg) ? 'tt_test_member_panel_unsaved' : 'tt_test_member_panel_only';
          }
          if ((!savedObs && uiObs) || (!savedIg && uiIg)) return 'tt_test_member_partial_unsaved';
          return 'tt_test_member_sent';
        })();
    toast(tr(key));
  } catch (e) { toast('Error: ' + e.message); }
}

async function testGift() {
  try {
    await fetch('/api/tiktok/test-gift', { method: 'POST' });
    toast(tr('tt_test_gift_sent'));
  } catch (e) { toast('Error: ' + e.message); }
}

async function testFollow() {
  try {
    await fetch('/api/tiktok/test-follow', { method: 'POST' });
    toast(tr('tt_test_follow_sent'));
  } catch (e) { toast('Error: ' + e.message); }
}

async function testLike() {
  try {
    const r = await fetch('/api/tiktok/test-like', { method: 'POST' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    toast(tr('tt_likes_ov_test_sent'));
  } catch (e) { toast('Error: ' + e.message); }
}

function copyObsLikesUrl() {
  const url = `${location.protocol}//${location.host}/obs-likes`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast(tr('tt_likes_ov_copied'))).catch(() => {});
  }
}

/* ── IN-GAME OVERLAY ──────────────────────────────────── */

function toggleIGOverlay() {
  if (window.kskElectron && window.kskElectron.toggleOverlay) {
    window.kskElectron.toggleOverlay();
    toast(tr('tt_ingame_toggled'));
  } else {
    toast(tr('tt_ingame_electron_only'));
  }
}

function toggleIGEditMode() {
  if (window.kskElectron && window.kskElectron.toggleOverlayEdit) {
    window.kskElectron.toggleOverlayEdit();
    toast(tr('tt_ingame_edit_toggled'));
  } else {
    toast(tr('tt_ingame_electron_only'));
  }
}

/* ── EVENT BINDING ────────────────────────────────────── */

function bindEvents() {
  document.querySelectorAll('.tt-tab').forEach(btn => {
    btn.addEventListener('click', () => switchLeftTab(btn.dataset.tab));
  });
  bindTablistKeyboard(document.querySelector('.tt-tabs'), '.tt-tab', btn => switchLeftTab(btn.dataset.tab));

  document.querySelectorAll('.rp-tab').forEach(btn => {
    btn.addEventListener('click', () => switchRightPanel(btn.dataset.rpanel));
  });
  bindTablistKeyboard(document.querySelector('.rp-tabs'), '.rp-tab', btn => switchRightPanel(btn.dataset.rpanel));

  document.getElementById('tt-user')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') doConnect();
  });
  document.getElementById('btn-con')?.addEventListener('click', doConnect);
  document.getElementById('btn-dis')?.addEventListener('click', doDisconnect);

  document.getElementById('btn-add-gift')?.addEventListener('click', addGift);
  document.getElementById('btn-test-gift')?.addEventListener('click', testGift);
  document.getElementById('btn-test-follow')?.addEventListener('click', testFollow);
  document.getElementById('btn-add-cmd')?.addEventListener('click', addCmd);

  document.querySelectorAll('.theme-btn').forEach(btn => {
    btn.addEventListener('click', () => pickTheme(btn.dataset.theme));
  });

  document.getElementById('ch-op')?.addEventListener('input', e => {
    const valEl = document.getElementById('ch-op-val');
    if (valEl) valEl.textContent = formatOpacityPct(e.target.value);
  });
  document.getElementById('ig-op')?.addEventListener('input', e => {
    const valEl = document.getElementById('ig-op-val');
    if (valEl) valEl.textContent = formatOpacityPct(e.target.value);
  });

  document.getElementById('btn-test-chat')?.addEventListener('click', testChat);
  document.getElementById('btn-test-member')?.addEventListener('click', testMember);
  document.getElementById('btn-test-like')?.addEventListener('click', testLike);
  document.getElementById('btn-copy-obs-likes')?.addEventListener('click', copyObsLikesUrl);
  document.getElementById('btn-empty-test-chat')?.addEventListener('click', testChat);
  document.getElementById('btn-ig-toggle')?.addEventListener('click', toggleIGOverlay);
  document.getElementById('btn-ig-edit')?.addEventListener('click', toggleIGEditMode);
  document.getElementById('btn-save-all')?.addEventListener('click', saveAll);

  document.getElementById('btn-log-clear')?.addEventListener('click', clearLog);
  document.getElementById('tgl-log-avatar')?.addEventListener('change', async () => {
    const showAvatar = isTgl('tgl-log-avatar');
    S.activityLog = { showAvatar };
    try {
      await fetch('/api/tiktok/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityLog: { showAvatar } })
      });
    } catch {}
  });
  document.querySelectorAll('.log-tab').forEach(btn => {
    btn.addEventListener('click', () => filterLog(btn.dataset.filter, btn));
  });

  const logList = document.getElementById('log-list');
  const resumeBtn = document.getElementById('log-resume');
  if (logList) {
    logList.addEventListener('scroll', () => {
      const nearBottom = logList.scrollHeight - logList.scrollTop - logList.clientHeight < 48;
      if (nearBottom) {
        isUserScrolledUp = false;
        if (resumeBtn) resumeBtn.classList.add('hidden');
      } else {
        isUserScrolledUp = true;
      }
    });
  }
  if (resumeBtn && logList) {
    resumeBtn.addEventListener('click', () => {
      isUserScrolledUp = false;
      logList.scrollTop = logList.scrollHeight;
      resumeBtn.classList.add('hidden');
    });
  }

  window.addEventListener('ksk-lang-changed', () => {
    refreshRowLabelsForLang();
  });
}

/* ── INIT ─────────────────────────────────────────────── */

(async () => {
  bindEvents();
  await KSK.init('tiktok');
  await Promise.all([loadMedia(), loadSettings()]);
  applyUI();
  await loadStatus();
})();
