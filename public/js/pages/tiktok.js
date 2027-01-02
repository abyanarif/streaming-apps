/* tiktok.js — tiktok.html page logic */

const socket = io();
window.socket = socket;

let S = {};
let YT = {
  mode: 'tiktok',
  target: '',
  autoConnect: false,
  showPlatformBadge: false,
  showAvatar: false,
  superChatAlert: { enabled: true, sound: '', volume: 80, animation: 'pop', message: 'Super Chat {amount} dari {user}!' },
  membershipAlert: { enabled: true, sound: '', volume: 80, animation: 'pop', message: 'Selamat bergabung jadi member, {user}!' }
};
let perfState = { tiktok: true, youtube: false, donations: false };
let DON = {
  saweria: { mode: 'off', overlayUrl: '', hasUrl: false, autoFallbackToEmbed: true, bounds: { x: 40, y: 40, width: 460, height: 260 } },
  sociabuzz: { mode: 'off', overlayUrl: '', hasUrl: false, autoFallbackToEmbed: true, bounds: { x: 40, y: 320, width: 460, height: 260 } },
  inGameDisplay: 'piggyback_chat',
  popupBounds: { x: 420, y: 32, width: 440, height: 180 },
  alertStyle: { durationMs: 5500, sound: '', volume: 80, animation: 'pop' },
  triggers: []
};
let donStatus = {
  enabled: false,
  electronRuntime: false,
  inGameDisplay: 'piggyback_chat',
  estimatedRamMb: { min: 0, max: 0, display: 0, activeWindows: 0 },
  platforms: {
    saweria: { mode: 'off', effectiveMode: 'off', hasUrl: false, state: 'disabled', health: 'ok', fallbackRecommended: false, fallbackActive: false, errorCode: null },
    sociabuzz: { mode: 'off', effectiveMode: 'off', hasUrl: false, state: 'disabled', health: 'ok', fallbackRecommended: false, fallbackActive: false, errorCode: null }
  }
};
let donTriggersRendered = false;
const donUrlDirty = { saweria: false, sociabuzz: false };
let obsStateCache = { scenes: [], inputs: [] };
let media = [];
let cmdsRendered = false;
let selectedTheme = 'bersih';
let activeLbScope = 'likes';
let lbDraft = createDefaultLbDraft();
let selectedSubTheme = 'bersih';
let subathonState = null;
let subathonPreview = null;
let subathonClockTimer = null;
let selectedObsSize = { w: 400, h: 500 };

function createDefaultLbDraft() {
  return {
    enabled: true,
    displayMode: 'both',
    rotateSeconds: 8,
    likes: {
      enabled: true,
      theme: 'bersih',
      topCount: 5,
      showTotal: true,
      showAvatar: false,
      hideEmpty: false,
      opacity: 0.88,
      fontSize: 14,
      title: 'Top Like'
    },
    gifts: {
      enabled: true,
      theme: 'bersih',
      topCount: 5,
      showTotal: true,
      showAvatar: false,
      hideEmpty: false,
      opacity: 0.88,
      fontSize: 14,
      title: 'Top Gift'
    }
  };
}
let ttState = { connected: false, username: '', roomId: null, viewers: 0 };
let ytState = { enabled: false, connected: false, connecting: false, target: '', videoId: null, channelTitle: '', viewers: 0, reason: 'disabled', error: null };
let liveViewers = { total: 0, tiktok: 0, youtube: 0 };

let logCount = 0;
let logFilter = 'all';
let logCleared = false;
let isUserScrolledUp = false;

const ALERT_LOG_TYPES = new Set(['gift', 'follow', 'superchat', 'membership', 'donation']);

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

function trFallback(key, fallback, vars) {
  const raw = (typeof KSK !== 'undefined' && typeof KSK.t === 'function') ? KSK.t(key) : key;
  let out = (raw && raw !== key) ? raw : fallback;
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
socket.on('live-chat', d => {
  if (!d || typeof d !== 'object') return;
  const platform = d.platform === 'youtube' ? 'youtube' : 'tiktok';
  const rowType = d.isSuperChat ? 'superchat' : (d.isMembership ? 'membership' : 'chat');
  let msg = String(d.comment || '');
  let parts = Array.isArray(d.messageParts) && d.messageParts.length ? d.messageParts : null;
  if (d.isSuperChat && d.amount) {
    msg = `[${d.amount}] ${msg}`.trim();
    if (parts) parts = [{ t: 'text', v: `[${d.amount}] ` }, ...parts];
  } else if (d.isMembership && !msg) {
    msg = 'Bergabung menjadi member!';
    parts = null;
  }
  addLog(rowType, d.user, msg, {
    platform,
    profilePic: d.avatarUrl || '',
    messageParts: parts,
    test: !!d.test
  });
});
socket.on('tiktok-gift', d => {
  const base = tr('tt_log_sent_gift', { gift: d.giftName || '', count: d.repeatCount || 1 });
  const end = d.repeatCount > 1 && !d.repeatEnd ? tr('tt_log_streak') : '';
  addLog('gift', d.user, base + end, { platform: 'tiktok' });
});
socket.on('tiktok-follow', d => addLog('follow', d.user, tr('tt_log_followed'), { platform: 'tiktok' }));
socket.on('tiktok-follow-alert', d => {
  if (d && d.message) addLog('follow', d.user || 'TikTok', d.message, { platform: 'tiktok' });
});
socket.on('tiktok-likes', d => applyLikesData(d, false));
socket.on('tiktok-member', d => memberBarCtrl.handleMember(d));
socket.on('tiktok-viewers', d => applyTTViewers(d));
socket.on('tiktok-error', d => addLog('error', 'Error', d.message, { platform: 'tiktok' }));
socket.on('tiktok-cmd-triggered', d => addLog('cmd', d.user, `${d.command} \u2192 ${d.target}`, { platform: d.platform || 'tiktok' }));
socket.on('tiktok-spam-blocked', d => addLog('system', d.user, tr('tt_log_blocked_spam'), { platform: d.platform || 'tiktok' }));
socket.on('youtube-status', d => applyYTStatus(d));
socket.on('youtube-settings-updated', d => {
  if (d && typeof d.mode === 'string') {
    YT = { ...YT, ...d };
    applyYouTubeUI();
  }
});
socket.on('live-viewers', d => applyLiveViewers(d));
socket.on('perf-settings-updated', s => {
  if (s && typeof s === 'object') {
    perfState = { ...perfState, ...s };
    ytState.enabled = perfState.youtube === true;
    applyLiveModeUI();
    syncYTStatusUI();
    applyDonationUI();
  }
});
socket.on('donation-status', d => {
  if (d && typeof d === 'object') {
    donStatus = { ...donStatus, ...d };
    syncDonationStatusUI();
  }
});
socket.on('donation-settings-updated', d => {
  if (d && typeof d === 'object' && d.saweria && d.sociabuzz) {
    DON = { ...DON, ...d };
    applyDonationUI();
  }
});
socket.on('live-alert', d => {
  if (!d || d.type !== 'donation') return;
  if (d.platform !== 'saweria' && d.platform !== 'sociabuzz') return;
  const amt = d.amountFormatted ? `[${d.amountFormatted}] ` : '';
  addLog('donation', d.user || 'Anonim', `${amt}${d.message || ''}`.trim(), {
    platform: d.platform,
    test: !!d.test
  });
});
socket.on('show-media', d => {
  if (!d || d._isAlertSound !== true || !d.filename) return;
  if (!isTgl('tgl-alert-monitor')) return;
  const vol = Math.max(0, Math.min(1, (Number(d.volume) || 0) / 100));
  if (vol <= 0) return;
  const audioEl = document.getElementById('live-alert-audio');
  if (!audioEl) return;
  const playNow = () => {
    audioEl.pause();
    audioEl.src = '/assets/' + encodeURIComponent(d.filename);
    audioEl.volume = vol;
    audioEl.play().catch(() => {});
  };
  if (window.KSKAudioDevices) {
    const outId = window.KSKAudioDevices.getCachedSettings().outputDeviceId || '';
    window.KSKAudioDevices.applySinkId(audioEl, outId).finally(playNow);
  } else {
    playNow();
  }
});
socket.on('stop-audio', () => stopLocalAlertAudio());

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

async function loadYouTubeData() {
  try {
    const [ytSetRes, ytStRes, perfRes] = await Promise.all([
      fetch('/api/youtube/settings').catch(() => null),
      fetch('/api/youtube/status').catch(() => null),
      fetch('/api/perf-settings').catch(() => null),
    ]);
    if (perfRes && perfRes.ok !== false) {
      const p = await perfRes.json().catch(() => null);
      if (p && typeof p === 'object' && typeof p.youtube === 'boolean') {
        perfState = { ...perfState, ...p };
        ytState.enabled = perfState.youtube === true;
      }
    }
    if (ytSetRes && ytSetRes.ok !== false) {
      const ys = await ytSetRes.json().catch(() => null);
      if (ys && typeof ys === 'object' && typeof ys.mode === 'string') {
        YT = { ...YT, ...ys };
      }
    }
    if (ytStRes && ytStRes.ok !== false) {
      const st = await ytStRes.json().catch(() => null);
      if (st && typeof st === 'object' && typeof st.connected === 'boolean') {
        applyYTStatus(st);
      }
    }
  } catch {}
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
  if (sel) {
    const cur = sel.value || S.followAlert?.sound || '';
    fillMediaSelect(sel, cur, tr('tt_none_opt'));
  }
  const scSel = document.getElementById('yt-sc-snd');
  if (scSel) {
    fillMediaSelect(scSel, scSel.value || YT.superChatAlert?.sound || '', tr('tt_none_opt'));
  }
  const memSel = document.getElementById('yt-mem-snd');
  if (memSel) {
    fillMediaSelect(memSel, memSel.value || YT.membershipAlert?.sound || '', tr('tt_none_opt'));
  }
  const donSel = document.getElementById('don-alert-sound');
  if (donSel) {
    fillMediaSelect(donSel, donSel.value || DON.alertStyle?.sound || '', tr('tt_none_opt'));
  }
}

/* ── LOCAL DONATIONS UI (SAWERIA & SOCIABUZZ) ─────────── */

async function loadDonationData() {
  try {
    const [setRes, stRes, obsRes] = await Promise.all([
      fetch('/api/donations/settings').catch(() => null),
      fetch('/api/donations/status').catch(() => null),
      fetch('/api/obs-ws/state').catch(() => null),
    ]);
    if (setRes && setRes.ok) {
      const ds = await setRes.json().catch(() => null);
      if (ds && typeof ds === 'object' && ds.saweria && ds.sociabuzz) {
        DON = { ...DON, ...ds };
        if (typeof ds.perfEnabled === 'boolean') perfState.donations = ds.perfEnabled;
      }
    }
    if (stRes && stRes.ok) {
      const dst = await stRes.json().catch(() => null);
      if (dst && typeof dst === 'object') {
        donStatus = { ...donStatus, ...dst };
      }
    }
    if (obsRes && obsRes.ok) {
      const os = await obsRes.json().catch(() => null);
      if (os && typeof os === 'object') {
        obsStateCache = {
          scenes: Array.isArray(os.scenes) ? os.scenes : [],
          inputs: Array.isArray(os.inputs) ? os.inputs : [],
        };
      }
    }
  } catch {}
}

function getDonationStatusLabel(state) {
  if (state === 'ready') return tr('don_status_ready');
  if (state === 'connecting') return tr('don_status_connecting');
  if (state === 'degraded') return tr('don_status_degraded');
  if (state === 'failed') return tr('don_status_failed');
  if (state === 'idle') return tr('don_status_idle');
  return tr('don_status_disabled');
}

function syncDonationStatusUI() {
  const perfOn = perfState.donations === true;
  for (const p of ['saweria', 'sociabuzz']) {
    const badge = document.getElementById(`don-status-${p}`);
    const fbBox = document.getElementById(`don-fallback-${p}`);
    const pst = (donStatus && donStatus.platforms && donStatus.platforms[p]) || {};
    const state = perfOn ? (pst.state || 'idle') : 'disabled';
    if (badge) {
      badge.setAttribute('data-state', state);
      badge.textContent = getDonationStatusLabel(state);
    }
    if (fbBox) {
      fbBox.classList.toggle('hidden', !(perfOn && pst.fallbackRecommended === true));
    }
  }
}

function hasAnyDonationBridge() {
  return (DON.saweria && DON.saweria.mode === 'local_bridge') ||
    (DON.sociabuzz && DON.sociabuzz.mode === 'local_bridge');
}

function syncDonationModeVisibility() {
  for (const p of ['saweria', 'sociabuzz']) {
    const mode = (DON[p] && DON[p].mode) || 'off';
    document.querySelectorAll(`.don-mode-btn[data-don-platform="${p}"]`).forEach(btn => {
      const active = btn.dataset.donMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    const autofbWrap = document.getElementById(`don-autofb-wrap-${p}`);
    if (autofbWrap) autofbWrap.classList.toggle('hidden', mode !== 'local_bridge');
    const embedCtrl = document.getElementById(`don-embed-ctrl-${p}`);
    if (embedCtrl) embedCtrl.classList.toggle('hidden', mode !== 'official_embed');
  }
  const bridgeOn = hasAnyDonationBridge();
  document.getElementById('don-ingame-card')?.classList.toggle('hidden', !bridgeOn);
  document.getElementById('don-triggers-card')?.classList.toggle('hidden', !bridgeOn);
  document.getElementById('don-popup-controls')?.classList.toggle('hidden', !(bridgeOn && DON.inGameDisplay === 'separate_window'));
}

function formatVolPct(v) {
  const n = Number(v);
  const clamped = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
  return `${clamped}%`;
}

function setVolControl(inputId, valId, value) {
  const n = Number(value);
  const clamped = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 80;
  const inp = document.getElementById(inputId);
  const lbl = document.getElementById(valId);
  if (inp) inp.value = String(clamped);
  if (lbl) lbl.textContent = formatVolPct(clamped);
}

function collectAlertAudio() {
  const masterEl = document.getElementById('alert-master-vol');
  const raw = masterEl ? Number(masterEl.value) : 100;
  return {
    masterVolume: Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 100,
    muted: isTgl('tgl-alert-mute'),
    localMonitor: isTgl('tgl-alert-monitor')
  };
}

function stopLocalAlertAudio() {
  const audioEl = document.getElementById('live-alert-audio');
  if (audioEl) {
    audioEl.pause();
    audioEl.currentTime = 0;
    audioEl.src = '';
  }
  document.querySelectorAll('.alert-preview-btn.is-playing').forEach(b => b.classList.remove('is-playing'));
}

function previewAlertSound(selectId, volInputId, btnId) {
  const btn = document.getElementById(btnId);
  if (btn && btn.classList.contains('is-playing')) {
    stopLocalAlertAudio();
    return;
  }
  const sel = document.getElementById(selectId);
  const filename = sel ? sel.value : '';
  if (!filename) {
    toast(tr('alert_sound_none_toast'));
    return;
  }
  if (isTgl('tgl-alert-mute')) {
    toast(tr('alert_audio_muted_toast'));
    return;
  }
  const masterRaw = Number(document.getElementById('alert-master-vol')?.value);
  const master = Number.isFinite(masterRaw) ? Math.max(0, Math.min(100, Math.round(masterRaw))) : 100;
  const itemRaw = Number(document.getElementById(volInputId)?.value);
  const itemVol = Number.isFinite(itemRaw) ? Math.max(0, Math.min(100, Math.round(itemRaw))) : 80;
  const eff = Math.max(0, Math.min(1, (itemVol * master) / 10000));
  const audioEl = document.getElementById('live-alert-audio');
  if (!audioEl) return;
  stopLocalAlertAudio();
  if (btn) btn.classList.add('is-playing');
  const startPreview = () => {
    audioEl.src = '/assets/' + encodeURIComponent(filename);
    audioEl.volume = eff;
    audioEl.onended = () => { if (btn) btn.classList.remove('is-playing'); };
    audioEl.onerror = () => { if (btn) btn.classList.remove('is-playing'); };
    audioEl.play().catch(() => { if (btn) btn.classList.remove('is-playing'); });
  };
  if (window.KSKAudioDevices) {
    const outId = window.KSKAudioDevices.getCachedSettings().outputDeviceId || '';
    window.KSKAudioDevices.applySinkId(audioEl, outId).finally(startPreview);
  } else {
    startPreview();
  }
}

function stopAllAlertAudio() {
  stopLocalAlertAudio();
  fetch('/stop-audio', { method: 'POST' }).catch(() => {});
  toast(tr('alert_audio_stopped_toast'));
}

function persistAlertAudioImmediate() {
  const alertAudio = collectAlertAudio();
  S.alertAudio = alertAudio;
  fetch('/api/tiktok/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ alertAudio })
  }).catch(() => {});
}

function applyDonationUI(opts = {}) {
  const forceUrls = opts && opts.forceUrls === true;
  const perfOn = perfState.donations === true;
  document.getElementById('don-perf-inline')?.classList.toggle('hidden', perfOn);

  for (const p of ['saweria', 'sociabuzz']) {
    const cfg = DON[p] || {};
    const urlEl = document.getElementById(`don-url-${p}`);
    if (urlEl && (forceUrls || (!donUrlDirty[p] && document.activeElement !== urlEl))) {
      urlEl.value = cfg.overlayUrl || '';
      if (forceUrls) donUrlDirty[p] = false;
    }
    const autoEl = document.getElementById(`tgl-don-autofb-${p}`);
    if (autoEl) autoEl.checked = cfg.autoFallbackToEmbed !== false;
    const wEl = document.getElementById(`don-w-${p}`);
    const hEl = document.getElementById(`don-h-${p}`);
    if (wEl) wEl.value = String((cfg.bounds && Number(cfg.bounds.width)) || 640);
    if (hEl) hEl.value = String((cfg.bounds && Number(cfg.bounds.height)) || 500);
  }

  document.querySelectorAll('input[name="don-ingame-display"]').forEach(r => {
    r.checked = r.value === (DON.inGameDisplay || 'piggyback_chat');
  });

  const durEl = document.getElementById('don-alert-dur');
  const animEl = document.getElementById('don-alert-anim');
  if (durEl) durEl.value = DON.alertStyle?.durationMs || 5500;
  if (animEl) animEl.value = DON.alertStyle?.animation || 'pop';
  setVolControl('don-alert-vol', 'don-alert-vol-val', DON.alertStyle?.volume ?? 80);
  populateFollowSound();

  syncDonationModeVisibility();
  renderDonationTriggers();
  syncDonationStatusUI();
  syncSubathonBridgeWarning();
}

function syncDonationTriggerEmpty() {
  const rows = document.getElementById('don-trigger-rows');
  const empty = document.getElementById('don-trigger-empty');
  if (rows && empty) empty.classList.toggle('hidden', rows.children.length > 0);
}

function buildDonationTriggerRow(rule) {
  const r = rule && typeof rule === 'object' ? rule : {};
  const row = document.createElement('div');
  row.className = 'trigger-row don-trigger-row';
  row.dataset.id = r.id || `trg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const platSel = document.createElement('select');
  platSel.className = 'input don-trigger-plat dt-plat';
  platSel.name = 'don-platform';
  [['any', 'Semua'], ['saweria', 'Saweria'], ['sociabuzz', 'SociaBuzz']].forEach(([val, lbl]) => {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = lbl;
    platSel.appendChild(o);
  });
  platSel.value = r.platform || 'any';

  const minWrap = document.createElement('label');
  minWrap.className = 'don-trigger-field';
  const minLbl = document.createElement('span');
  minLbl.className = 'don-trigger-lbl';
  minLbl.textContent = tr('don_trigger_min_lbl');
  const minInp = document.createElement('input');
  minInp.type = 'number';
  minInp.name = 'don-min';
  minInp.className = 'input don-trigger-min dt-min';
  minInp.min = '0';
  minInp.step = '1000';
  minInp.value = String(Number.isFinite(Number(r.minAmount)) ? Number(r.minAmount) : 10000);
  minInp.placeholder = '10000';
  minWrap.append(minLbl, minInp);

  const actionSel = document.createElement('select');
  actionSel.className = 'input trigger-action dt-action';
  actionSel.name = 'don-action';
  [['media', 'Media/SFX'], ['obs-scene', 'OBS Scene'], ['obs-action', 'OBS Aksi']].forEach(([val, lbl]) => {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = lbl;
    actionSel.appendChild(o);
  });
  actionSel.value = r.actionType || 'media';

  const targetMedia = document.createElement('select');
  targetMedia.className = 'input trigger-target dt-media';
  targetMedia.name = 'don-media';
  fillMediaSelect(targetMedia, r.target || '', tr('tt_pick_media_opt'));

  const targetObs = document.createElement('input');
  targetObs.type = 'text';
  targetObs.name = 'don-obs-target';
  targetObs.className = 'input trigger-target dt-obs';
  targetObs.placeholder = 'Nama scene / input OBS';
  if (r.obsPayload && r.obsPayload.sceneName) targetObs.value = r.obsPayload.sceneName;
  else if (r.obsPayload && r.obsPayload.inputName) targetObs.value = r.obsPayload.inputName;

  const obsActSel = document.createElement('select');
  obsActSel.className = 'input trigger-action dt-obs-act';
  obsActSel.name = 'don-obs-act';
  [['toggle-mute', 'Toggle Mute'], ['save-replay', 'Save Replay']].forEach(([val, lbl]) => {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = lbl;
    obsActSel.appendChild(o);
  });
  obsActSel.value = (r.obsPayload && r.obsPayload.type === 'save-replay') ? 'save-replay' : 'toggle-mute';

  function syncRowInputs() {
    const act = actionSel.value;
    targetMedia.classList.toggle('hidden', act !== 'media');
    targetObs.classList.toggle('hidden', act === 'media' || (act === 'obs-action' && obsActSel.value === 'save-replay'));
    obsActSel.classList.toggle('hidden', act !== 'obs-action');
  }
  actionSel.addEventListener('change', syncRowInputs);
  obsActSel.addEventListener('change', syncRowInputs);
  syncRowInputs();

  const cdWrap = document.createElement('label');
  cdWrap.className = 'don-trigger-field';
  const cdLbl = document.createElement('span');
  cdLbl.className = 'don-trigger-lbl';
  cdLbl.textContent = tr('don_trigger_cd_lbl');
  const cdInp = document.createElement('input');
  cdInp.type = 'number';
  cdInp.name = 'don-cd';
  cdInp.className = 'input don-trigger-cd dt-cd';
  cdInp.min = '0';
  cdInp.max = '60';
  cdInp.title = tr('don_trigger_cd_lbl');
  cdInp.value = String(Math.round((Number(r.cooldownMs) || 3000) / 1000));
  cdWrap.append(cdLbl, cdInp);

  const rmBtn = document.createElement('button');
  rmBtn.type = 'button';
  rmBtn.className = 'btn btn-compact btn-danger';
  rmBtn.setAttribute('aria-label', tr('tt_remove_label'));
  rmBtn.appendChild(createIcon('trash-2', 'icon-sm'));
  rmBtn.addEventListener('click', () => {
    row.remove();
    syncDonationTriggerEmpty();
  });

  row.append(platSel, minWrap, actionSel, obsActSel, targetMedia, targetObs, cdWrap, rmBtn);
  return row;
}

function renderDonationTriggers() {
  const rows = document.getElementById('don-trigger-rows');
  if (!rows) return;
  rows.replaceChildren();
  const list = Array.isArray(DON.triggers) ? DON.triggers : [];
  list.forEach(item => rows.appendChild(buildDonationTriggerRow(item)));
  donTriggersRendered = true;
  syncDonationTriggerEmpty();
}

function addDonationTrigger() {
  const rows = document.getElementById('don-trigger-rows');
  if (!rows) return;
  rows.appendChild(buildDonationTriggerRow({
    platform: 'any',
    minAmount: 10000,
    actionType: 'media',
    target: '',
    cooldownMs: 3000
  }));
  syncDonationTriggerEmpty();
}

function collectDonationSettings() {
  const triggers = donTriggersRendered ? [] : (Array.isArray(DON.triggers) ? DON.triggers : []);
  if (donTriggersRendered) {
    document.querySelectorAll('#don-trigger-rows .don-trigger-row').forEach(row => {
      const actionType = row.querySelector('.dt-action')?.value || 'media';
      const obsAct = row.querySelector('.dt-obs-act')?.value || 'toggle-mute';
      const obsVal = (row.querySelector('.dt-obs')?.value || '').trim();
      let obsPayload = null;
      if (actionType === 'obs-scene' && obsVal) {
        obsPayload = { type: 'switch-scene', sceneName: obsVal };
      } else if (actionType === 'obs-action') {
        obsPayload = obsAct === 'save-replay'
          ? { type: 'save-replay' }
          : (obsVal ? { type: 'toggle-mute', inputName: obsVal } : null);
      }
      triggers.push({
        id: row.dataset.id || undefined,
        enabled: true,
        platform: row.querySelector('.dt-plat')?.value || 'any',
        minAmount: Math.max(0, Math.floor(Number(row.querySelector('.dt-min')?.value) || 0)),
        actionType,
        target: row.querySelector('.dt-media')?.value || '',
        obsPayload,
        cooldownMs: Math.max(0, Math.min(60, Math.floor(Number(row.querySelector('.dt-cd')?.value) || 0))) * 1000
      });
    });
  }
  const checkedDisplay = document.querySelector('input[name="don-ingame-display"]:checked');
  const readEmbedBounds = (p) => {
    const prev = (DON[p] && DON[p].bounds) || { x: 40, y: p === 'saweria' ? 40 : 120, width: 640, height: 500 };
    const wVal = Math.round(Number(document.getElementById(`don-w-${p}`)?.value) || prev.width || 640);
    const hVal = Math.round(Number(document.getElementById(`don-h-${p}`)?.value) || prev.height || 500);
    return {
      x: Number.isFinite(Number(prev.x)) ? Math.round(Number(prev.x)) : 40,
      y: Number.isFinite(Number(prev.y)) ? Math.round(Number(prev.y)) : (p === 'saweria' ? 40 : 120),
      width: Math.max(300, Math.min(1920, wVal)),
      height: Math.max(200, Math.min(1200, hVal)),
    };
  };
  return {
    saweria: {
      mode: DON.saweria?.mode || 'off',
      overlayUrl: (document.getElementById('don-url-saweria')?.value || '').trim(),
      autoFallbackToEmbed: isTgl('tgl-don-autofb-saweria'),
      bounds: readEmbedBounds('saweria')
    },
    sociabuzz: {
      mode: DON.sociabuzz?.mode || 'off',
      overlayUrl: (document.getElementById('don-url-sociabuzz')?.value || '').trim(),
      autoFallbackToEmbed: isTgl('tgl-don-autofb-sociabuzz'),
      bounds: readEmbedBounds('sociabuzz')
    },
    inGameDisplay: checkedDisplay ? checkedDisplay.value : (DON.inGameDisplay || 'piggyback_chat'),
    alertStyle: {
      sound: document.getElementById('don-alert-sound')?.value || '',
      volume: Math.max(0, Math.min(100, Math.round(Number(document.getElementById('don-alert-vol')?.value ?? 80)))),
      animation: document.getElementById('don-alert-anim')?.value || 'pop',
      durationMs: Math.max(2000, Math.min(15000, Math.round(Number(document.getElementById('don-alert-dur')?.value) || 5500)))
    },
    triggers
  };
}

async function enableDonationPerf() {
  const btn = document.getElementById('btn-enable-don-perf');
  if (btn) btn.disabled = true;
  try {
    const r = await fetch('/api/perf-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ donations: true })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.settings) {
      perfState = { ...perfState, ...d.settings };
      applyDonationUI();
      toast('Engine Donasi aktif.');
    }
  } catch (e) {
    toast('Error: ' + e.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function testDonationLocal(platform) {
  try {
    const r = await fetch('/api/donations/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform, user: 'DonaturTes', amount: 25000, message: 'Semangat live-nya!' })
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 503) {
      perfState.donations = false;
      applyDonationUI();
      toast(d.error || 'Aktifkan Engine Donasi terlebih dahulu.');
      return;
    }
    if (!r.ok || d.ok === false) {
      toast(d.error || 'Gagal mengirim tes donasi.');
      return;
    }
    toast(tr('don_test_sent'));
  } catch (e) {
    toast('Error: ' + e.message);
  }
}

async function reconnectDonation(platform) {
  try {
    const r = await fetch('/api/donations/reconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || 'Gagal memuat ulang bridge donasi.');
      return;
    }
    toast('Bridge donasi dimuat ulang.');
  } catch (e) {
    toast('Error: ' + e.message);
  }
}

async function fallbackDonation(platform) {
  try {
    const r = await fetch('/api/donations/fallback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) {
      toast(d.error || 'Gagal beralih ke Overlay Resmi.');
      return;
    }
    if (d.settings) DON = { ...DON, ...d.settings };
    if (d.status) donStatus = { ...donStatus, ...d.status };
    applyDonationUI();
    toast('Beralih ke Overlay Resmi.');
  } catch (e) {
    toast('Error: ' + e.message);
  }
}

/* ── YOUTUBE & MULTISTREAM UI ─────────────────────────── */

function showYTErr(m) {
  const e = document.getElementById('yt-err');
  const info = document.getElementById('yt-info');
  if (e) { e.textContent = m; e.classList.add('visible'); }
  if (info) info.classList.remove('visible');
}

function hideYTErr() {
  const e = document.getElementById('yt-err');
  if (e) e.classList.remove('visible');
}

function applyLiveModeUI() {
  const ytEnabled = perfState.youtube === true;
  const inlineBanner = document.getElementById('yt-perf-inline');
  if (inlineBanner) inlineBanner.classList.toggle('hidden', ytEnabled);

  const ytTargetEl = document.getElementById('yt-target');
  const ytConBtn = document.getElementById('btn-yt-con');
  if (ytTargetEl) ytTargetEl.disabled = !ytEnabled;
  if (ytConBtn) ytConBtn.disabled = !ytEnabled || ytState.connecting;

  const badgeEl = document.getElementById('tgl-platform-badge');
  const badgeHint = document.getElementById('platform-badge-hint');
  if (badgeEl) {
    badgeEl.disabled = false;
    badgeEl.checked = (ttState.connected && ytState.connected) ? true : !!YT.showPlatformBadge;
  }
  if (badgeHint) {
    badgeHint.textContent = (ttState.connected && ytState.connected)
      ? trFallback('live_badge_auto_double', 'Otomatis aktif saat keduanya terhubung')
      : trFallback('live_badge_hint', 'Tampilkan ikon TikTok atau YouTube di samping nama penonton. Otomatis aktif saat keduanya terhubung.');
  }

  syncCombinedStatusFooter();
}

function applyYouTubeUI() {
  const ytInp = document.getElementById('yt-target');
  if (ytInp && YT.target !== undefined) ytInp.value = YT.target || '';
  setTgl('tgl-yt-avatar', !!YT.showAvatar);
  setTgl('tgl-yt-sc', YT.superChatAlert?.enabled !== false);
  const scMsg = document.getElementById('yt-sc-msg');
  if (scMsg) scMsg.value = YT.superChatAlert?.message || 'Super Chat {amount} dari {user}!';
  const scAnim = document.getElementById('yt-sc-anim');
  if (scAnim) scAnim.value = YT.superChatAlert?.animation || 'pop';
  setVolControl('yt-sc-vol', 'yt-sc-vol-val', YT.superChatAlert?.volume ?? 80);

  setTgl('tgl-yt-mem', YT.membershipAlert?.enabled !== false);
  const memMsg = document.getElementById('yt-mem-msg');
  if (memMsg) memMsg.value = YT.membershipAlert?.message || 'Selamat bergabung jadi member, {user}!';
  const memAnim = document.getElementById('yt-mem-anim');
  if (memAnim) memAnim.value = YT.membershipAlert?.animation || 'pop';
  setVolControl('yt-mem-vol', 'yt-mem-vol-val', YT.membershipAlert?.volume ?? 80);

  populateFollowSound();
  applyLiveModeUI();
  syncYTStatusUI();
}

async function setLiveMode(mode) {
  if (!['tiktok', 'youtube', 'double'].includes(mode)) return;
  YT.mode = mode;
  applyLiveModeUI();
  try {
    const r = await fetch('/api/youtube/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode })
    });
    const d = await r.json().catch(() => ({}));
    if (d && d.settings) YT = { ...YT, ...d.settings };
  } catch {}
  applyLiveModeUI();
}

async function enableYouTubePerf() {
  const btn = document.getElementById('btn-enable-yt-perf');
  if (btn) { btn.disabled = true; btn.classList.add('btn-loading'); }
  try {
    const r = await fetch('/api/perf-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ youtube: true })
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok !== false) {
      perfState.youtube = true;
      ytState.enabled = true;
      applyLiveModeUI();
      syncYTStatusUI();
      toast('YouTube Live engine aktif!');
    } else {
      toast(d.error || 'Gagal mengaktifkan engine YouTube.');
    }
  } catch (e) {
    toast('Error: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.classList.remove('btn-loading'); }
  }
}

function collectYouTubeSettings() {
  const badgeEl = document.getElementById('tgl-platform-badge');
  return {
    mode: YT.mode || 'double',
    target: (document.getElementById('yt-target')?.value || '').trim(),
    autoConnect: !!YT.autoConnect,
    showPlatformBadge: badgeEl ? !!badgeEl.checked : !!YT.showPlatformBadge,
    showAvatar: isTgl('tgl-yt-avatar'),
    superChatAlert: {
      enabled: document.getElementById('tgl-yt-sc') ? isTgl('tgl-yt-sc') : (YT.superChatAlert?.enabled !== false),
      sound: document.getElementById('yt-sc-snd')?.value || '',
      volume: Math.max(0, Math.min(100, Math.round(Number(document.getElementById('yt-sc-vol')?.value ?? 80)))),
      animation: document.getElementById('yt-sc-anim')?.value || 'pop',
      message: document.getElementById('yt-sc-msg')?.value || 'Super Chat {amount} dari {user}!'
    },
    membershipAlert: {
      enabled: document.getElementById('tgl-yt-mem') ? isTgl('tgl-yt-mem') : (YT.membershipAlert?.enabled !== false),
      sound: document.getElementById('yt-mem-snd')?.value || '',
      volume: Math.max(0, Math.min(100, Math.round(Number(document.getElementById('yt-mem-vol')?.value ?? 80)))),
      animation: document.getElementById('yt-mem-anim')?.value || 'pop',
      message: document.getElementById('yt-mem-msg')?.value || 'Selamat bergabung jadi member, {user}!'
    }
  };
}

function applyYTStatus(d) {
  if (!d || typeof d !== 'object') return;
  ytState = {
    ...ytState,
    enabled: d.enabled !== undefined ? d.enabled === true : perfState.youtube === true,
    connected: d.connected === true,
    connecting: d.connecting === true,
    target: typeof d.target === 'string' ? d.target : ytState.target,
    videoId: d.videoId || null,
    channelTitle: typeof d.channelTitle === 'string' ? d.channelTitle : '',
    viewers: Number.isFinite(Number(d.viewers)) ? Math.max(0, Number(d.viewers)) : 0,
    reason: d.reason || ytState.reason,
    error: d.error || null
  };
  if (typeof d.enabled === 'boolean') perfState.youtube = d.enabled;
  syncYTStatusUI();
  applyLiveModeUI();
}

function applyLiveViewers(d) {
  if (!d || typeof d !== 'object') return;
  const tt = Number(d.tiktok);
  const yt = Number(d.youtube);
  const total = Number(d.total);
  liveViewers = {
    tiktok: Number.isFinite(tt) && tt >= 0 ? Math.floor(tt) : liveViewers.tiktok,
    youtube: Number.isFinite(yt) && yt >= 0 ? Math.floor(yt) : liveViewers.youtube,
    total: Number.isFinite(total) && total >= 0 ? Math.floor(total) : (liveViewers.tiktok + liveViewers.youtube)
  };
  syncCombinedStatusFooter();
}

function syncYTStatusUI() {
  const bc = document.getElementById('btn-yt-con');
  const bd = document.getElementById('btn-yt-dis');
  const cc = document.getElementById('yt-cc');
  const info = document.getElementById('yt-info');

  if (ytState.connected) {
    if (bc) bc.classList.add('hidden');
    if (bd) bd.classList.remove('hidden');
    if (cc) cc.classList.add('connected');
    if (info) {
      const name = ytState.channelTitle || ytState.target || 'YouTube Live';
      info.textContent = `${trFallback('live_yt_connected', 'Terhubung ke YouTube Live')}: ${name} (${ytState.viewers})`;
      info.classList.add('visible');
    }
    hideYTErr();
  } else {
    if (bc) {
      bc.classList.remove('hidden');
      bc.disabled = perfState.youtube !== true || ytState.connecting;
    }
    if (bd) bd.classList.add('hidden');
    if (cc) cc.classList.remove('connected');
    if (info) info.classList.remove('visible');
    if (perfState.youtube === true && ytState.error) {
      showYTErr(ytState.error);
    }
  }
  syncCombinedStatusFooter();
}

async function doYouTubeConnect() {
  const inp = document.getElementById('yt-target');
  const target = (inp ? inp.value : '').trim();
  if (!target) {
    showYTErr('Masukkan @handle atau URL Live YouTube terlebih dahulu.');
    return;
  }
  const btn = document.getElementById('btn-yt-con');
  if (btn) { btn.disabled = true; btn.classList.add('btn-loading'); }
  hideYTErr();
  try {
    const r = await fetch('/api/youtube/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target })
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 503) {
      perfState.youtube = false;
      applyLiveModeUI();
      showYTErr(d.error || 'Engine YouTube dimatikan di Performance Mode.');
      return;
    }
    if (r.ok && d.ok) {
      applyYTStatus(d);
      addLog('system', 'System', `Terhubung ke YouTube Live: ${d.channelTitle || target}`, { platform: 'youtube' });
    } else {
      showYTErr(d.error || 'Gagal terhubung ke YouTube Live.');
    }
  } catch (e) {
    showYTErr(e.message);
  } finally {
    if (btn) { btn.disabled = perfState.youtube !== true; btn.classList.remove('btn-loading'); }
  }
}

async function doYouTubeDisconnect() {
  try {
    const r = await fetch('/api/youtube/disconnect', { method: 'POST' });
    if (r.status === 503) {
      perfState.youtube = false;
      applyLiveModeUI();
      return;
    }
    addLog('system', 'System', 'Koneksi YouTube Live diputus.', { platform: 'youtube' });
  } catch {}
}

async function doConnectAll() {
  const btn = document.getElementById('btn-connect-all');
  if (btn) { btn.disabled = true; btn.classList.add('btn-loading'); }
  try {
    const r = await fetch('/api/live/connect-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tiktokUsername: (document.getElementById('tt-user')?.value || '').trim(),
        youtubeTarget: (document.getElementById('yt-target')?.value || '').trim()
      })
    });
    const d = await r.json().catch(() => ({}));
    const ttRes = d?.results?.tiktok;
    const ytRes = d?.results?.youtube;
    if (ttRes && ttRes.ok === false && ttRes.error) showErr(ttRes.error);
    if (ytRes && ytRes.ok === false && ytRes.error) showYTErr(ytRes.error);
    if ((ttRes && ttRes.ok) || (ytRes && ytRes.ok)) toast('Sambungan live diperbarui.');
  } catch (e) {
    toast('Error: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.classList.remove('btn-loading'); }
  }
}

async function doDisconnectAll() {
  try {
    await fetch('/api/live/disconnect-all', { method: 'POST' });
    addLog('system', 'System', 'Semua koneksi live diputus.');
  } catch {}
}

async function testYouTubeAction(endpoint, okMsg) {
  try {
    const r = await fetch(endpoint, { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (r.status === 503) {
      perfState.youtube = false;
      applyLiveModeUI();
      toast(d.error || 'Aktifkan YouTube Engine terlebih dahulu.');
      return;
    }
    if (!r.ok || d.ok === false) {
      toast(d.error || 'Gagal mengirim tes YouTube.');
      return;
    }
    toast(okMsg);
  } catch (e) {
    toast('Error: ' + e.message);
  }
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

function syncChatFadeInputs() {
  const chOn = isTgl('tgl-chat-autohide');
  const chStay = document.getElementById('ch-stay');
  const chFade = document.getElementById('ch-fade');
  if (chStay) chStay.disabled = !chOn;
  if (chFade) chFade.disabled = !chOn;

  const igOn = isTgl('tgl-ig-autohide');
  const igStay = document.getElementById('ig-stay');
  const igFade = document.getElementById('ig-fade');
  if (igStay) igStay.disabled = !igOn;
  if (igFade) igFade.disabled = !igOn;
}

/* ── APPLY SETTINGS TO UI ─────────────────────────────── */

function applyUI() {
  document.title = tr('tt_page_title');
  const userInp = document.getElementById('tt-user');
  if (userInp) userInp.value = S.username || '';

  setTgl('tgl-follow', S.followAlert?.enabled);
  const followMsg = document.getElementById('follow-msg');
  if (followMsg) followMsg.value = S.followAlert?.message || tr('tt_follow_msg_default');
  setVolControl('follow-vol', 'follow-vol-val', S.followAlert?.volume ?? 80);
  setVolControl('alert-master-vol', 'alert-master-vol-val', S.alertAudio?.masterVolume ?? 100);
  setTgl('tgl-alert-mute', !!S.alertAudio?.muted);
  setTgl('tgl-alert-monitor', !!S.alertAudio?.localMonitor);
  populateFollowSound();

  setTgl('tgl-chat', S.chatOverlay?.enabled !== false);
  setTgl('tgl-chat-member', !!S.chatOverlay?.showMemberJoin);
  setTgl('tgl-chat-avatar', !!S.chatOverlay?.showAvatar);
  setTgl('tgl-chat-autohide', !!S.chatOverlay?.autoHide);
  const chStay = document.getElementById('ch-stay');
  const chFade = document.getElementById('ch-fade');
  if (chStay) chStay.value = S.chatOverlay?.staySeconds ?? 15;
  if (chFade) chFade.value = ((Number(S.chatOverlay?.fadeDurationMs) || 500) / 1000).toFixed(1).replace(/\.0$/, '');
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
  pickObsSize(Number(S.chatOverlay?.w) || 400, Number(S.chatOverlay?.h) || 500);
  const obsUrlDisp = document.getElementById('obs-chat-url-disp');
  if (obsUrlDisp) obsUrlDisp.textContent = location.origin + '/obs-chat.html';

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
  setTgl('tgl-ig-autohide', !!S.inGameOverlay?.autoHide);
  const igStay = document.getElementById('ig-stay');
  const igFade = document.getElementById('ig-fade');
  if (igStay) igStay.value = S.inGameOverlay?.staySeconds ?? 15;
  if (igFade) igFade.value = ((Number(S.inGameOverlay?.fadeDurationMs) || 500) / 1000).toFixed(1).replace(/\.0$/, '');
  syncChatFadeInputs();
  setTgl('tgl-log-avatar', !!S.activityLog?.showAvatar);

  setTgl('tgl-likes-ov', S.likesOverlay?.enabled !== false);
  const likesMinEl = document.getElementById('likes-ov-min');
  if (likesMinEl) likesMinEl.value = Math.max(1, Number(S.likesOverlay?.minLikes) || 1);

  const lbCfg = S.leaderboardOverlay && typeof S.leaderboardOverlay === 'object' ? S.leaderboardOverlay : {};
  const defDraft = createDefaultLbDraft();
  const hydrateBoard = (sub, legacyTitleKey, defTitle) => {
    const src = sub && typeof sub === 'object' ? sub : {};
    return {
      enabled: src.enabled !== undefined ? !!src.enabled : true,
      theme: src.theme || lbCfg.theme || 'bersih',
      topCount: Number.isFinite(Number(src.topCount)) ? Number(src.topCount) : (Number(lbCfg.topCount) || 5),
      showTotal: src.showTotal !== undefined ? !!src.showTotal : (lbCfg.showTotal !== false),
      showAvatar: src.showAvatar !== undefined ? !!src.showAvatar : !!lbCfg.showAvatar,
      hideEmpty: src.hideEmpty !== undefined ? !!src.hideEmpty : !!lbCfg.hideEmpty,
      opacity: Number.isFinite(Number(src.opacity)) ? Number(src.opacity) : (Number.isFinite(Number(lbCfg.opacity)) ? Number(lbCfg.opacity) : 0.88),
      fontSize: Number.isFinite(Number(src.fontSize)) ? Number(src.fontSize) : (Number(lbCfg.fontSize) || 14),
      title: src.title || lbCfg[legacyTitleKey] || defTitle
    };
  };
  lbDraft = {
    enabled: lbCfg.enabled !== undefined ? !!lbCfg.enabled : defDraft.enabled,
    displayMode: lbCfg.displayMode === 'rotate' ? 'rotate' : 'both',
    rotateSeconds: Number.isFinite(Number(lbCfg.rotateSeconds)) ? Number(lbCfg.rotateSeconds) : defDraft.rotateSeconds,
    likes: hydrateBoard(lbCfg.likes, 'titleLikes', 'Top Like'),
    gifts: hydrateBoard(lbCfg.gifts, 'titleGifts', 'Top Gift')
  };
  setLbScope(activeLbScope);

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
      volume: Math.max(0, Math.min(100, Math.round(Number(document.getElementById('follow-vol')?.value ?? 80)))),
      message: document.getElementById('follow-msg').value,
      animation: 'pop'
    },
    alertAudio: collectAlertAudio(),
    chatOverlay: {
      enabled: isTgl('tgl-chat'),
      showMemberJoin: document.getElementById('tgl-chat-member') ? isTgl('tgl-chat-member') : !!S.chatOverlay?.showMemberJoin,
      showAvatar: document.getElementById('tgl-chat-avatar') ? isTgl('tgl-chat-avatar') : !!S.chatOverlay?.showAvatar,
      autoHide: isTgl('tgl-chat-autohide'),
      staySeconds: Math.max(1, Math.min(300, Math.round(Number(document.getElementById('ch-stay')?.value) || 15))),
      fadeDurationMs: Math.max(100, Math.min(5000, Math.round((Number(document.getElementById('ch-fade')?.value) || 0.5) * 1000))),
      theme: selectedTheme,
      w: selectedObsSize.w,
      h: selectedObsSize.h,
      maxMessages: +document.getElementById('ch-max').value || 15,
      fontSize: +document.getElementById('ch-fs').value || 14,
      opacity: +document.getElementById('ch-op').value || 0.85
    },
    likesOverlay: {
      enabled: document.getElementById('tgl-likes-ov') ? isTgl('tgl-likes-ov') : (S.likesOverlay?.enabled !== false),
      minLikes: Math.max(1, Math.floor(Number(document.getElementById('likes-ov-min')?.value) || S.likesOverlay?.minLikes || 1))
    },
    leaderboardOverlay: collectLeaderboardOverlay(),
    spamGuard: {
      enabled: isTgl('tgl-spam'),
      cooldownMs: (+document.getElementById('sp-cd').value || 5) * 1000,
      maxPerMinute: +document.getElementById('sp-mx').value || 10
    },
    inGameOverlay: {
      enabled: S.inGameOverlay?.enabled || false,
      showMemberJoin: document.getElementById('tgl-ig-member') ? isTgl('tgl-ig-member') : !!S.inGameOverlay?.showMemberJoin,
      showAvatar: document.getElementById('tgl-ig-avatar') ? isTgl('tgl-ig-avatar') : !!S.inGameOverlay?.showAvatar,
      autoHide: isTgl('tgl-ig-autohide'),
      staySeconds: Math.max(1, Math.min(300, Math.round(Number(document.getElementById('ig-stay')?.value) || 15))),
      fadeDurationMs: Math.max(100, Math.min(5000, Math.round((Number(document.getElementById('ig-fade')?.value) || 0.5) * 1000))),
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
  const ytData = collectYouTubeSettings();
  const donData = collectDonationSettings();
  const subData = collectSubathonSettings();
  try {
    const [r, yr, dr, sr] = await Promise.all([
      fetch('/api/tiktok/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      }),
      fetch('/api/youtube/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ytData)
      }).catch(() => null),
      fetch('/api/donations/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(donData)
      }).catch(() => null),
      fetch('/api/subathon/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subData)
      }).catch(() => null)
    ]);
    const d = await r.json();
    if (yr && yr.ok !== false) {
      const yd = await yr.json().catch(() => null);
      if (yd && yd.settings) YT = { ...YT, ...yd.settings };
      else YT = { ...YT, ...ytData };
    }
    if (dr) {
      const dd = await dr.json().catch(() => null);
      if (dr.ok && dd && dd.settings) {
        DON = { ...DON, ...dd.settings };
        donUrlDirty.saweria = false;
        donUrlDirty.sociabuzz = false;
        applyDonationUI({ forceUrls: true });
      } else if (!dr.ok && dd && dd.error) {
        toast(dd.error);
        return;
      }
    }
    if (sr && sr.ok) {
      const sd = await sr.json().catch(() => null);
      if (sd && sd.state) applySubathonState(sd.state, false);
    }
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

function syncCombinedStatusFooter() {
  const dot = document.getElementById('log-sdot');
  const lbl = document.getElementById('log-platform-lbl');
  const logVc = document.getElementById('log-vc');

  const ttOn = !!ttState.connected;
  const ytOn = !!ytState.connected;
  const anyOn = ttOn || ytOn;

  if (dot) dot.style.background = anyOn ? 'var(--success)' : 'var(--danger)';
  if (lbl) {
    if (ttOn && ytOn) lbl.textContent = 'TikTok + YouTube';
    else if (ytOn) lbl.textContent = 'YouTube';
    else if (ttOn) lbl.textContent = 'TikTok';
    else lbl.textContent = 'Live Stream';
  }
  const totalViewers = (ttOn ? (Number(ttState.viewers) || 0) : 0) + (ytOn ? (Number(ytState.viewers) || 0) : 0);
  if (logVc) {
    logVc.textContent = `${totalViewers} ${tr('shell_viewers')}`;
  }
}

function syncTTStatusUI() {
  const bc = document.getElementById('btn-con');
  const bd = document.getElementById('btn-dis');
  const cc = document.getElementById('cc');
  const info = document.getElementById('tt-info');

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
  } else {
    if (bc) bc.classList.remove('hidden');
    if (bd) bd.classList.add('hidden');
    if (cc) cc.classList.remove('connected');
    if (info) {
      info.textContent = tr('tt_status_offline');
      info.classList.remove('visible');
    }
  }
  syncCombinedStatusFooter();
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

function matchesLogFilter(type, platform, filter) {
  if (filter === 'all') return true;
  if (filter === 'tiktok') return platform === 'tiktok';
  if (filter === 'youtube') return platform === 'youtube';
  if (filter === 'alert') return ALERT_LOG_TYPES.has(type);
  return type === filter;
}

function addLog(type, user, text, extra) {
  const list = document.getElementById('log-list');
  const empty = document.getElementById('log-empty');
  if (!list) return;

  const platform = (extra && (extra.platform === 'youtube' || extra.platform === 'tiktok' || extra.platform === 'saweria' || extra.platform === 'sociabuzz'))
    ? extra.platform
    : 'system';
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
  item.setAttribute('data-platform', platform);
  if (!matchesLogFilter(type, platform, logFilter)) item.classList.add('hidden');

  const timeEl = document.createElement('span');
  timeEl.className = 'log-time';
  timeEl.textContent = time;

  const avatar = document.createElement('div');
  avatar.className = 'log-avatar';
  avatar.style.background = hashColor(safeUser);
  const initial = safeUser.charAt(0).toUpperCase() || '?';
  const isChatRow = type === 'chat' || type === 'superchat' || type === 'membership';
  if (isChatRow && typeof window !== 'undefined' && window.KSKChatAvatar && typeof window.KSKChatAvatar.mountChatAvatar === 'function') {
    const canShowAvatar = platform === 'youtube'
      ? (isTgl('tgl-log-avatar') && isTgl('tgl-yt-avatar'))
      : isTgl('tgl-log-avatar');
    window.KSKChatAvatar.mountChatAvatar({
      containerEl: avatar,
      initial,
      url: (extra && extra.profilePic) || '',
      enabled: canShowAvatar,
      isTest: !!(extra && extra.test)
    });
  } else {
    avatar.textContent = initial;
  }

  const content = document.createElement('div');
  content.className = 'log-content';

  if (platform === 'tiktok' || platform === 'youtube') {
    const platBadge = document.createElement('span');
    platBadge.className = `log-plat-badge is-${platform}`;
    platBadge.setAttribute('title', platform === 'youtube' ? 'YouTube' : 'TikTok');
    platBadge.appendChild(createIcon(platform === 'youtube' ? 'platform-youtube' : 'platform-tiktok', 'icon-sm'));
    content.appendChild(platBadge);
  } else if (platform === 'saweria' || platform === 'sociabuzz') {
    const platBadge = document.createElement('span');
    platBadge.className = `log-plat-badge is-${platform}`;
    platBadge.setAttribute('title', platform === 'sociabuzz' ? 'SociaBuzz' : 'Saweria');
    platBadge.appendChild(createIcon('coins', 'icon-sm'));
    content.appendChild(platBadge);
  }

  const userEl = document.createElement('b');
  userEl.className = 'log-user';
  userEl.textContent = safeUser;

  const sep = document.createTextNode(' ');

  const msgEl = document.createElement('span');
  msgEl.className = 'log-msg';
  if (extra && Array.isArray(extra.messageParts) && extra.messageParts.length && typeof window !== 'undefined' && window.KSKChatAvatar && typeof window.KSKChatAvatar.renderMessageContent === 'function') {
    window.KSKChatAvatar.renderMessageContent(msgEl, safeText, extra.messageParts);
  } else {
    msgEl.textContent = safeText;
  }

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
    const t = el.getAttribute('data-type') || '';
    const p = el.getAttribute('data-platform') || 'system';
    el.classList.toggle('hidden', !matchesLogFilter(t, p, filter));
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

function syncThemePreviewStyle() {
  const prev = document.getElementById('theme-live-preview');
  if (!prev) return;
  const op = Math.max(0.3, Math.min(1, Number(document.getElementById('ch-op')?.value) || 0.85));
  const fs = Math.max(10, Math.min(28, Number(document.getElementById('ch-fs')?.value) || 14));
  prev.style.setProperty('--ov-alpha', String(op));
  prev.style.fontSize = Math.min(16, fs) + 'px';
  prev.classList.toggle('show-platform-badge', isTgl('tgl-platform-badge'));
}

function filterThemeCategory(cat) {
  document.querySelectorAll('.theme-cat-btn[data-theme-cat]').forEach(b => {
    b.classList.toggle('active', b.dataset.themeCat === cat);
  });
  document.querySelectorAll('#theme-grid .theme-btn').forEach(b => {
    b.classList.toggle('hidden', cat !== 'all' && b.dataset.cat !== cat);
  });
}

function pickObsSize(w, h) {
  const safeW = Math.max(280, Math.min(800, Math.round(Number(w) || 400)));
  const safeH = Math.max(300, Math.min(1200, Math.round(Number(h) || 500)));
  selectedObsSize = { w: safeW, h: safeH };
  document.querySelectorAll('.obs-size-btn').forEach(b => {
    const match = Number(b.dataset.w) === safeW && Number(b.dataset.h) === safeH;
    b.classList.toggle('active', match);
  });
  const disp = document.getElementById('obs-size-disp');
  if (disp) disp.textContent = `${safeW} × ${safeH} px`;
  const stage = document.getElementById('theme-preview-stage');
  if (stage) stage.style.setProperty('--preview-w', safeW + 'px');
}

function pickTheme(t) {
  selectedTheme = t;
  document.querySelectorAll('.theme-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-theme') === t);
  });
  const prev = document.getElementById('theme-live-preview');
  if (prev) prev.setAttribute('data-theme', t);
  syncThemePreviewStyle();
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
  if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
    KSK.copyText(url).then((ok) => {
      toast(ok ? tr('tt_likes_ov_copied') : 'Gagal menyalin URL.');
    });
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast(tr('tt_likes_ov_copied'))).catch(() => toast('Gagal menyalin URL.'));
  }
}

/* ── LEADERBOARD OVERLAY SETTINGS & PREVIEW ───────────── */

function collectLeaderboardOverlay() {
  const likes = { ...lbDraft.likes };
  const gifts = { ...lbDraft.gifts };
  return {
    enabled: !!lbDraft.enabled,
    theme: likes.theme,
    displayMode: lbDraft.displayMode === 'rotate' ? 'rotate' : 'both',
    topCount: likes.topCount,
    rotateSeconds: Math.max(3, Math.min(60, Math.round(Number(lbDraft.rotateSeconds) || 8))),
    showTotal: !!likes.showTotal,
    showAvatar: !!likes.showAvatar,
    hideEmpty: !!likes.hideEmpty,
    opacity: likes.opacity,
    fontSize: likes.fontSize,
    titleLikes: likes.title,
    titleGifts: gifts.title,
    likes,
    gifts
  };
}

function getLbScopeRoute(scope) {
  if (scope === 'likes') return '/obs-top-like';
  if (scope === 'gifts') return '/obs-top-gift';
  return '/obs-leaderboard';
}

function setLbScope(scope) {
  activeLbScope = (scope === 'gifts' || scope === 'combined') ? scope : 'likes';
  document.querySelectorAll('.lb-scope-btn').forEach(btn => {
    const active = btn.dataset.lbScope === activeLbScope;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const boardFields = document.getElementById('lb-board-fields');
  const combinedFields = document.getElementById('lb-combined-fields');
  const isCombined = activeLbScope === 'combined';
  if (boardFields) boardFields.classList.toggle('hidden', isCombined);
  if (combinedFields) combinedFields.classList.toggle('hidden', !isCombined);

  if (!isCombined) {
    const b = lbDraft[activeLbScope];
    const lbl = document.getElementById('lb-board-enabled-lbl');
    if (lbl) lbl.textContent = tr(activeLbScope === 'likes' ? 'tt_lb_enable_likes' : 'tt_lb_enable_gifts');
    setTgl('tgl-lb-board-enabled', !!b.enabled);
    document.querySelectorAll('.lb-theme-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lbTheme === b.theme);
    });
    const topEl = document.getElementById('lb-board-top');
    if (topEl) topEl.value = String(b.topCount || 5);
    const fsEl = document.getElementById('lb-board-fs');
    if (fsEl) fsEl.value = String(b.fontSize || 14);
    const opEl = document.getElementById('lb-board-op');
    if (opEl) opEl.value = String(b.opacity);
    const opVal = document.getElementById('lb-board-op-val');
    if (opVal) opVal.textContent = formatOpacityPct(b.opacity);
    const titleEl = document.getElementById('lb-board-title');
    if (titleEl) titleEl.value = b.title || (activeLbScope === 'likes' ? 'Top Like' : 'Top Gift');
    setTgl('tgl-lb-board-total', !!b.showTotal);
    setTgl('tgl-lb-board-avatar', !!b.showAvatar);
    setTgl('tgl-lb-board-hide-empty', !!b.hideEmpty);
  } else {
    setTgl('tgl-lb-ov', !!lbDraft.enabled);
    const modeEl = document.getElementById('lb-mode');
    if (modeEl) modeEl.value = lbDraft.displayMode === 'rotate' ? 'rotate' : 'both';
    const rotEl = document.getElementById('lb-rotate-sec');
    if (rotEl) {
      rotEl.value = String(lbDraft.rotateSeconds || 8);
      rotEl.disabled = lbDraft.displayMode !== 'rotate';
    }
  }

  const testLbl = document.getElementById('btn-test-lb-lbl');
  if (testLbl) {
    testLbl.textContent = tr(
      activeLbScope === 'likes' ? 'tt_lb_test_likes'
        : activeLbScope === 'gifts' ? 'tt_lb_test_gifts'
          : 'tt_lb_test'
    );
  }
  const resetLbl = document.getElementById('btn-reset-lb-lbl');
  if (resetLbl) {
    resetLbl.textContent = tr(
      activeLbScope === 'likes' ? 'tt_lb_reset_likes'
        : activeLbScope === 'gifts' ? 'tt_lb_reset_gifts'
          : 'tt_lb_reset'
    );
  }

  syncLeaderboardPreview();
}

function readBoardControlsIntoDraft() {
  if (activeLbScope !== 'likes' && activeLbScope !== 'gifts') return;
  const b = lbDraft[activeLbScope];
  const topRaw = Number(document.getElementById('lb-board-top')?.value);
  const fsRaw = Number(document.getElementById('lb-board-fs')?.value);
  const opRaw = Number(document.getElementById('lb-board-op')?.value);
  b.enabled = isTgl('tgl-lb-board-enabled');
  b.topCount = Number.isFinite(topRaw) ? Math.max(1, Math.min(10, Math.round(topRaw))) : 5;
  b.fontSize = Number.isFinite(fsRaw) ? Math.max(11, Math.min(22, Math.round(fsRaw))) : 14;
  b.opacity = Number.isFinite(opRaw) ? Math.round(Math.max(0.3, Math.min(1, opRaw)) * 100) / 100 : 0.88;
  b.title = (document.getElementById('lb-board-title')?.value || '').trim().slice(0, 40) ||
    (activeLbScope === 'likes' ? 'Top Like' : 'Top Gift');
  b.showTotal = isTgl('tgl-lb-board-total');
  b.showAvatar = isTgl('tgl-lb-board-avatar');
  b.hideEmpty = isTgl('tgl-lb-board-hide-empty');
  const opVal = document.getElementById('lb-board-op-val');
  if (opVal) opVal.textContent = formatOpacityPct(b.opacity);
  syncLeaderboardPreview();
}

function readCombinedControlsIntoDraft() {
  lbDraft.enabled = isTgl('tgl-lb-ov');
  lbDraft.displayMode = document.getElementById('lb-mode')?.value === 'rotate' ? 'rotate' : 'both';
  const rotRaw = Number(document.getElementById('lb-rotate-sec')?.value);
  lbDraft.rotateSeconds = Number.isFinite(rotRaw) ? Math.max(3, Math.min(60, Math.round(rotRaw))) : 8;
  const rotEl = document.getElementById('lb-rotate-sec');
  if (rotEl) rotEl.disabled = lbDraft.displayMode !== 'rotate';
  syncLeaderboardPreview();
}

function pickLbTheme(theme) {
  if (activeLbScope !== 'likes' && activeLbScope !== 'gifts') return;
  lbDraft[activeLbScope].theme = theme || 'bersih';
  document.querySelectorAll('.lb-theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.lbTheme === lbDraft[activeLbScope].theme);
  });
  syncLeaderboardPreview();
}

function syncStyleLikesToGifts() {
  lbDraft.gifts.theme = lbDraft.likes.theme;
  lbDraft.gifts.opacity = lbDraft.likes.opacity;
  lbDraft.gifts.fontSize = lbDraft.likes.fontSize;
  lbDraft.gifts.topCount = lbDraft.likes.topCount;
  lbDraft.gifts.showTotal = lbDraft.likes.showTotal;
  lbDraft.gifts.showAvatar = lbDraft.likes.showAvatar;
  lbDraft.gifts.hideEmpty = lbDraft.likes.hideEmpty;
  syncLeaderboardPreview();
  toast(tr('tt_lb_sync_style_done'));
}

function syncLeaderboardPreview() {
  const urlDisp = document.getElementById('obs-lb-url-disp');
  if (urlDisp) urlDisp.textContent = location.origin + getLbScopeRoute(activeLbScope);

  const sizeBadge = document.getElementById('obs-lb-size-disp');
  const displayMode = activeLbScope === 'combined' ? lbDraft.displayMode : activeLbScope;
  if (sizeBadge) {
    sizeBadge.textContent = displayMode === 'both' ? '640 × 340 px' : '340 × 340 px';
  }

  const previewEl = document.getElementById('lb-live-preview');
  const renderer = typeof window !== 'undefined' ? window.KSKLeaderboardRenderer : null;
  if (!previewEl || !renderer || typeof renderer.renderLeaderboardDom !== 'function') return;

  const sampleLikes = [
    { rank: 1, id: 'p-l1', user: 'NadiaLive', avatarUrl: '/icons/logo.png', scoreText: '4.820', bumped: false },
    { rank: 2, id: 'p-l2', user: 'BudiGaming', avatarUrl: '/icons/logo.png', scoreText: '3.650', bumped: false },
    { rank: 3, id: 'p-l3', user: 'SariStream', avatarUrl: '/icons/logo.png', scoreText: '2.940', bumped: false },
    { rank: 4, id: 'p-l4', user: 'RakaGG', avatarUrl: '/icons/logo.png', scoreText: '2.110', bumped: false },
    { rank: 5, id: 'p-l5', user: 'DimasClutch', avatarUrl: '/icons/logo.png', scoreText: '1.680', bumped: false }
  ];
  const sampleGifts = [
    { rank: 1, id: 'p-g1', user: 'Rizky07', avatarUrl: '/icons/logo.png', scoreText: '1.050 koin', bumped: false },
    { rank: 2, id: 'p-g2', user: 'SarahM', avatarUrl: '/icons/logo.png', scoreText: '720 koin', bumped: false },
    { rank: 3, id: 'p-g3', user: 'FajarPlay', avatarUrl: '/icons/logo.png', scoreText: '450 koin', bumped: false },
    { rank: 4, id: 'p-g4', user: 'TioSantuy', avatarUrl: '/icons/logo.png', scoreText: '280 koin', bumped: false },
    { rank: 5, id: 'p-g5', user: 'AlyaKawaii', avatarUrl: '/icons/logo.png', scoreText: '150 koin', bumped: false }
  ];

  const panels = [];
  if (displayMode === 'both' || displayMode === 'likes' || displayMode === 'rotate') {
    const lc = lbDraft.likes;
    panels.push({
      kind: 'likes',
      theme: lc.theme,
      opacity: lc.opacity,
      fontSize: lc.fontSize,
      showAvatar: !!lc.showAvatar,
      isTest: true,
      title: lc.title,
      totalText: lc.showTotal ? '18,4K' : '',
      totalSuffix: 'like',
      rows: sampleLikes.slice(0, Math.min(5, lc.topCount)),
      emptyText: ''
    });
  }
  if (displayMode === 'both') {
    const gc = lbDraft.gifts;
    panels.push({
      kind: 'gifts',
      theme: gc.theme,
      opacity: gc.opacity,
      fontSize: gc.fontSize,
      showAvatar: !!gc.showAvatar,
      isTest: true,
      title: gc.title,
      totalText: gc.showTotal ? '2.650' : '',
      totalSuffix: 'koin',
      rows: sampleGifts.slice(0, Math.min(5, gc.topCount)),
      emptyText: ''
    });
  } else if (displayMode === 'gifts') {
    const gc = lbDraft.gifts;
    panels.push({
      kind: 'gifts',
      theme: gc.theme,
      opacity: gc.opacity,
      fontSize: gc.fontSize,
      showAvatar: !!gc.showAvatar,
      isTest: true,
      title: gc.title,
      totalText: gc.showTotal ? '2.650' : '',
      totalSuffix: 'koin',
      rows: sampleGifts.slice(0, Math.min(5, gc.topCount)),
      emptyText: ''
    });
  }

  renderer.renderLeaderboardDom(previewEl, {
    hidden: false,
    theme: panels[0] ? panels[0].theme : 'bersih',
    displayMode,
    activeTab: 'likes',
    isTest: true,
    entering: false,
    showDots: displayMode === 'rotate',
    settings: collectLeaderboardOverlay(),
    panels
  }, { avatarHelper: window.KSKChatAvatar });
}

function copyObsLeaderboardUrl(scope) {
  const url = `${location.protocol}//${location.host}${getLbScopeRoute(scope)}`;
  const okMsg = tr('tt_lb_copied');
  if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
    KSK.copyText(url).then((ok) => {
      toast(ok ? okMsg : 'Gagal menyalin URL.');
    });
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast(okMsg)).catch(() => toast('Gagal menyalin URL.'));
  }
}

async function testLeaderboard() {
  const scope = activeLbScope === 'combined' ? 'all' : activeLbScope;
  try {
    const r = await fetch('/api/tiktok/test-leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope })
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    toast(tr(scope === 'likes' ? 'tt_lb_test_likes_sent' : scope === 'gifts' ? 'tt_lb_test_gifts_sent' : 'tt_lb_test_sent'));
  } catch (e) { toast('Error: ' + e.message); }
}

async function resetLeaderboard() {
  const scope = activeLbScope === 'combined' ? 'all' : activeLbScope;
  const confirmKey = scope === 'likes' ? 'tt_lb_reset_likes_confirm' : scope === 'gifts' ? 'tt_lb_reset_gifts_confirm' : 'tt_lb_reset_confirm';
  if (!confirm(tr(confirmKey))) return;
  try {
    const r = await fetch('/api/tiktok/leaderboard/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope })
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    toast(tr(scope === 'likes' ? 'tt_lb_reset_likes_done' : scope === 'gifts' ? 'tt_lb_reset_gifts_done' : 'tt_lb_reset_done'));
  } catch (e) { toast('Error: ' + e.message); }
}

/* ── SUBATHON TIMER SETTINGS & LIVE PREVIEW ───────────── */

function fmtSubSec(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtSubHms(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function collectSubathonSettings() {
  const initH = Math.max(0, Math.min(720, Math.floor(Number(document.getElementById('sub-init-h')?.value) || 0)));
  const initM = Math.max(0, Math.min(59, Math.floor(Number(document.getElementById('sub-init-m')?.value) || 0)));
  const initS = Math.max(0, Math.min(59, Math.floor(Number(document.getElementById('sub-init-s')?.value) || 0)));
  const initialSeconds = Math.max(10, initH * 3600 + initM * 60 + initS);
  const capH = Math.max(0, Math.min(720, Math.floor(Number(document.getElementById('sub-cap-h')?.value) || 0)));
  const donMin = Math.max(0, Math.floor(Number(document.getElementById('sub-don-min')?.value) || 0));
  const donSec = Math.max(0, Math.min(59, Math.floor(Number(document.getElementById('sub-don-sec')?.value) || 0)));
  const giftMin = Math.max(0, Math.floor(Number(document.getElementById('sub-gift-min')?.value) || 0));
  const giftSec = Math.max(0, Math.min(59, Math.floor(Number(document.getElementById('sub-gift-sec')?.value) || 0)));
  const opRaw = Number(document.getElementById('sub-ov-op')?.value);
  const fsRaw = Number(document.getElementById('sub-ov-fs')?.value);
  return {
    enabled: document.getElementById('tgl-sub-enabled') ? isTgl('tgl-sub-enabled') : false,
    initialSeconds,
    maxCapSeconds: capH * 3600,
    roundingMode: document.getElementById('sub-rounding')?.value || 'floor',
    multiplier: Number(document.getElementById('sub-multiplier')?.value) || 1,
    addWhilePaused: isTgl('tgl-sub-while-paused'),
    autoPauseOnRestart: isTgl('tgl-sub-auto-pause-restart'),
    allowReviveAfterEnd: isTgl('tgl-sub-revive'),
    sources: {
      saweria: isTgl('tgl-sub-src-saweria'),
      sociabuzz: isTgl('tgl-sub-src-sociabuzz'),
      tiktokGift: isTgl('tgl-sub-src-tiktok')
    },
    donationRule: {
      unitAmountIdr: Math.max(1000, Math.floor(Number(document.getElementById('sub-don-unit')?.value) || 10000)),
      secondsPerUnit: Math.max(1, donMin * 60 + donSec)
    },
    giftRule: {
      unitCoins: Math.max(1, Math.floor(Number(document.getElementById('sub-gift-unit')?.value) || 100)),
      secondsPerUnit: Math.max(1, giftMin * 60 + giftSec)
    },
    overlay: {
      theme: selectedSubTheme || 'bersih',
      title: (document.getElementById('sub-ov-title')?.value || '').trim().slice(0, 40) || 'SUBATHON',
      opacity: Number.isFinite(opRaw) ? Math.round(Math.max(0.3, Math.min(1, opRaw)) * 100) / 100 : 0.9,
      fontSize: Number.isFinite(fsRaw) ? Math.max(24, Math.min(96, Math.round(fsRaw))) : 48,
      showDonor: isTgl('tgl-sub-show-donor'),
      showStatus: isTgl('tgl-sub-show-status'),
      lowTimeWarnSec: 300
    }
  };
}

function syncSubathonBridgeWarning() {
  const warn = document.getElementById('sub-bridge-warn');
  if (!warn) return;
  const needSaweria = isTgl('tgl-sub-src-saweria');
  const needSb = isTgl('tgl-sub-src-sociabuzz');
  if (!needSaweria && !needSb) {
    warn.classList.add('hidden');
    return;
  }
  const sMode = DON?.platforms?.saweria?.effectiveMode || DON?.saweria?.mode || 'off';
  const sbMode = DON?.platforms?.sociabuzz?.effectiveMode || DON?.sociabuzz?.mode || 'off';
  const hasBridge = DON?.perfEnabled === true && ((needSaweria && sMode === 'local_bridge') || (needSb && sbMode === 'local_bridge'));
  warn.classList.toggle('hidden', hasBridge);
}

function calcPreviewSec(amount, unit, secPerUnit, mode, mult) {
  let units = 0;
  if (mode === 'exact') units = amount / unit;
  else units = Math.floor(amount / unit);
  return Math.max(0, Math.round(units * secPerUnit * mult));
}

function syncSubathonCalculatorsAndPreview() {
  const cfg = collectSubathonSettings();
  const body = document.getElementById('sub-body');
  if (body) body.classList.toggle('hidden', !cfg.enabled);

  const opVal = document.getElementById('sub-ov-op-val');
  if (opVal) opVal.textContent = formatOpacityPct(cfg.overlay.opacity);

  const donPrev = document.getElementById('sub-don-calc-preview');
  if (donPrev) {
    const u = cfg.donationRule.unitAmountIdr;
    const s = cfg.donationRule.secondsPerUnit;
    const sample1 = calcPreviewSec(u, u, s, cfg.roundingMode, cfg.multiplier);
    const sample2 = calcPreviewSec(Math.round(u * 2.5), u, s, cfg.roundingMode, cfg.multiplier);
    const sample3 = calcPreviewSec(u * 10, u, s, cfg.roundingMode, cfg.multiplier);
    donPrev.textContent = `Rp${u.toLocaleString('id-ID')} → +${fmtSubSec(sample1)}  ·  Rp${Math.round(u * 2.5).toLocaleString('id-ID')} → +${fmtSubSec(sample2)}  ·  Rp${(u * 10).toLocaleString('id-ID')} → +${fmtSubSec(sample3)}`;
  }

  const giftPrev = document.getElementById('sub-gift-calc-preview');
  if (giftPrev) {
    const u = cfg.giftRule.unitCoins;
    const s = cfg.giftRule.secondsPerUnit;
    const sample1 = calcPreviewSec(u, u, s, cfg.roundingMode, cfg.multiplier);
    const sample2 = calcPreviewSec(Math.round(u * 2.5), u, s, cfg.roundingMode, cfg.multiplier);
    const sample3 = calcPreviewSec(u * 10, u, s, cfg.roundingMode, cfg.multiplier);
    giftPrev.textContent = `${u.toLocaleString('id-ID')} koin → +${fmtSubSec(sample1)}  ·  ${Math.round(u * 2.5).toLocaleString('id-ID')} koin → +${fmtSubSec(sample2)}  ·  ${(u * 10).toLocaleString('id-ID')} koin → +${fmtSubSec(sample3)}`;
  }

  const urlDisp = document.getElementById('obs-sub-url-disp');
  if (urlDisp) urlDisp.textContent = `${location.origin}/obs-subathon`;

  syncSubathonBridgeWarning();

  if (subathonPreview && subathonState) {
    const previewState = subathonState.status === 'idle'
      ? { ...subathonState, remainingMs: cfg.initialSeconds * 1000, settings: cfg }
      : { ...subathonState, settings: cfg };
    subathonPreview.syncState(previewState);
  }
  if (subathonState && subathonState.status === 'idle') {
    const clockEl = document.getElementById('sub-live-clock');
    if (clockEl) clockEl.textContent = fmtSubHms(cfg.initialSeconds * 1000);
  }
}

function renderSubathonLiveReadout() {
  if (!subathonState) return;
  const clockEl = document.getElementById('sub-live-clock');
  const badgeEl = document.getElementById('sub-status-badge');
  const startLbl = document.getElementById('btn-sub-start-lbl');
  const pauseBtn = document.getElementById('btn-sub-pause');
  const totalEl = document.getElementById('sub-total-added');
  const carryEl = document.getElementById('sub-carryover-info');

  const now = Date.now();
  const offset = Number.isFinite(Number(subathonState.serverNowMs)) ? (subathonState._offsetMs || 0) : 0;
  const rem = subathonState.status === 'running' && subathonState.endAtMs
    ? Math.max(0, subathonState.endAtMs - (now + offset))
    : Math.max(0, Number(subathonState.remainingMs) || 0);
  const st = subathonState.status === 'running' && rem <= 0 ? 'ended' : subathonState.status;

  if (clockEl) clockEl.textContent = fmtSubHms(rem);
  if (badgeEl) {
    badgeEl.setAttribute('data-state', st);
    badgeEl.textContent = tr(
      st === 'running' ? 'sub_status_running'
        : st === 'paused' ? 'sub_status_paused'
          : st === 'ended' ? 'sub_status_ended'
            : 'sub_status_idle'
    );
  }
  if (startLbl) {
    startLbl.textContent = tr(st === 'paused' ? 'sub_resume_btn' : 'sub_start_btn');
  }
  if (pauseBtn) {
    pauseBtn.disabled = st !== 'running';
  }
  if (totalEl) {
    const added = Math.max(0, Number(subathonState.totalAddedSeconds) || 0);
    totalEl.textContent = added > 0 ? `+${fmtSubSec(added)} (${subathonState.totalEvents || 0} event)` : '';
  }
  if (carryEl) {
    const cIdr = Math.max(0, Number(subathonState.carryoverIdr) || 0);
    const cCoin = Math.max(0, Number(subathonState.carryoverCoins) || 0);
    const parts = [];
    if (cIdr > 0) parts.push(`Rp${cIdr.toLocaleString('id-ID')}`);
    if (cCoin > 0) parts.push(`${cCoin.toLocaleString('id-ID')} koin`);
    carryEl.textContent = parts.length ? `${tr('sub_carryover_label')}: ${parts.join(' · ')}` : '';
  }
}

function applySubathonState(state, populateForm = true) {
  if (!state || typeof state !== 'object') return;
  subathonState = {
    ...state,
    _offsetMs: Number.isFinite(Number(state.serverNowMs)) ? (Number(state.serverNowMs) - Date.now()) : 0
  };
  if (populateForm && state.settings) {
    const cfg = state.settings;
    setTgl('tgl-sub-enabled', !!cfg.enabled);
    const initSec = Math.max(10, Number(cfg.initialSeconds) || 3600);
    const hEl = document.getElementById('sub-init-h');
    const mEl = document.getElementById('sub-init-m');
    const sEl = document.getElementById('sub-init-s');
    if (hEl) hEl.value = String(Math.floor(initSec / 3600));
    if (mEl) mEl.value = String(Math.floor((initSec % 3600) / 60));
    if (sEl) sEl.value = String(initSec % 60);
    const capEl = document.getElementById('sub-cap-h');
    if (capEl) capEl.value = String(Math.floor((Number(cfg.maxCapSeconds) || 0) / 3600));
    const roundEl = document.getElementById('sub-rounding');
    if (roundEl) roundEl.value = cfg.roundingMode || 'floor';
    const multEl = document.getElementById('sub-multiplier');
    if (multEl) multEl.value = String(cfg.multiplier || 1);
    setTgl('tgl-sub-while-paused', !!cfg.addWhilePaused);
    setTgl('tgl-sub-auto-pause-restart', cfg.autoPauseOnRestart !== false);
    setTgl('tgl-sub-revive', !!cfg.allowReviveAfterEnd);
    setTgl('tgl-sub-src-saweria', cfg.sources?.saweria !== false);
    setTgl('tgl-sub-src-sociabuzz', cfg.sources?.sociabuzz !== false);
    setTgl('tgl-sub-src-tiktok', cfg.sources?.tiktokGift !== false);

    const donUnit = document.getElementById('sub-don-unit');
    const donMin = document.getElementById('sub-don-min');
    const donSec = document.getElementById('sub-don-sec');
    const dSecTotal = Math.max(1, Number(cfg.donationRule?.secondsPerUnit) || 60);
    if (donUnit) donUnit.value = String(cfg.donationRule?.unitAmountIdr || 10000);
    if (donMin) donMin.value = String(Math.floor(dSecTotal / 60));
    if (donSec) donSec.value = String(dSecTotal % 60);

    const giftUnit = document.getElementById('sub-gift-unit');
    const giftMin = document.getElementById('sub-gift-min');
    const giftSec = document.getElementById('sub-gift-sec');
    const gSecTotal = Math.max(1, Number(cfg.giftRule?.secondsPerUnit) || 60);
    if (giftUnit) giftUnit.value = String(cfg.giftRule?.unitCoins || 100);
    if (giftMin) giftMin.value = String(Math.floor(gSecTotal / 60));
    if (giftSec) giftSec.value = String(gSecTotal % 60);

    selectedSubTheme = cfg.overlay?.theme || 'bersih';
    document.querySelectorAll('.sub-theme-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.subTheme === selectedSubTheme);
    });
    const ovTitle = document.getElementById('sub-ov-title');
    if (ovTitle) ovTitle.value = cfg.overlay?.title || 'SUBATHON';
    const ovFs = document.getElementById('sub-ov-fs');
    if (ovFs) ovFs.value = String(cfg.overlay?.fontSize || 48);
    const ovOp = document.getElementById('sub-ov-op');
    if (ovOp) ovOp.value = String(cfg.overlay?.opacity ?? 0.9);
    setTgl('tgl-sub-show-donor', cfg.overlay?.showDonor !== false);
    setTgl('tgl-sub-show-status', cfg.overlay?.showStatus !== false);
  }
  syncSubathonCalculatorsAndPreview();
  renderSubathonLiveReadout();
  if (subathonPreview) subathonPreview.syncState(state);
}

async function loadSubathonData() {
  try {
    const r = await fetch('/api/subathon/state');
    if (r.ok) applySubathonState(await r.json(), true);
  } catch {}
}

async function applySubathonInitialTime() {
  const cfg = collectSubathonSettings();
  try {
    const r = await fetch('/api/subathon/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg)
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
    if (d.state) applySubathonState(d.state, false);
    toast(tr('sub_init_applied_toast', { time: fmtSubHms(cfg.initialSeconds * 1000) }));
  } catch (e) { toast('Error: ' + e.message); }
}

async function controlSubathon(action) {
  try {
    if (action === 'reset' || (action === 'start' && subathonState?.status !== 'paused')) {
      await fetch('/api/subathon/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(collectSubathonSettings())
      });
    }
    const r = await fetch('/api/subathon/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
    if (d.state) applySubathonState(d.state, false);
    if (action === 'reset') toast(tr('sub_reset_done'));
  } catch (e) { toast('Error: ' + e.message); }
}

async function adjustSubathon(deltaSeconds) {
  try {
    const r = await fetch('/api/subathon/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deltaSeconds: Number(deltaSeconds) })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
    if (d.state) applySubathonState(d.state, false);
  } catch (e) { toast('Error: ' + e.message); }
}

async function testSubathon() {
  const source = document.getElementById('sub-test-source')?.value || 'saweria';
  const amount = Math.max(1, Math.floor(Number(document.getElementById('sub-test-amount')?.value) || 25000));
  const applyToTimer = isTgl('tgl-sub-test-apply');
  try {
    // Save latest rule edits first so test always matches what user sees
    await fetch('/api/subathon/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(collectSubathonSettings())
    });
    const r = await fetch('/api/subathon/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, amount, applyToTimer })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
    if (d.state) applySubathonState(d.state, false);
    if (d.addedSeconds <= 0) {
      toast(tr('sub_test_zero_toast'));
    } else if (applyToTimer) {
      toast(tr('sub_test_apply_toast', { delta: fmtSubSec(d.addedSeconds) }));
    } else {
      toast(tr('sub_test_dry_toast', { delta: fmtSubSec(d.addedSeconds) }));
    }
  } catch (e) { toast('Error: ' + e.message); }
}

/* ── IN-GAME OVERLAY ──────────────────────────────────── */

function syncOverlaySwitchUI(state) {
  if (!state || typeof state !== 'object') return;
  const apply = (inputId, badgeId, on) => {
    const active = Boolean(on);
    const input = document.getElementById(inputId);
    if (input) input.checked = active;
    const badge = document.getElementById(badgeId);
    if (badge) {
      badge.textContent = active ? 'ON' : 'OFF';
      badge.setAttribute('data-state', active ? 'on' : 'off');
    }
    const pill = input ? input.closest('.overlay-switch-pill') : null;
    if (pill) pill.setAttribute('data-on', active ? 'true' : 'false');
  };
  if (state.chatOverlay !== undefined) apply('tgl-ig-overlay', 'ig-overlay-state', state.chatOverlay);
  if (state.donationOverlay !== undefined) apply('tgl-don-overlay', 'don-overlay-state', state.donationOverlay);
}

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
  document.getElementById('btn-enable-yt-perf')?.addEventListener('click', enableYouTubePerf);
  document.getElementById('btn-enable-don-perf')?.addEventListener('click', enableDonationPerf);
  document.querySelectorAll('.don-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.donPlatform;
      const m = btn.dataset.donMode;
      if ((p === 'saweria' || p === 'sociabuzz') && m) {
        DON[p] = { ...(DON[p] || {}), mode: m };
        syncDonationModeVisibility();
      }
    });
  });
  document.querySelectorAll('input[name="don-ingame-display"]').forEach(r => {
    r.addEventListener('change', () => {
      DON.inGameDisplay = r.value;
      syncDonationModeVisibility();
      if (perfState.donations === true) {
        fetch('/api/donations/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ inGameDisplay: r.value })
        })
          .then(res => res.ok ? res.json().catch(() => null) : null)
          .then(d => {
            if (d && d.settings && d.settings.inGameDisplay) {
              DON.inGameDisplay = d.settings.inGameDisplay;
              syncDonationModeVisibility();
            }
          })
          .catch(() => {});
      }
    });
  });
  for (const p of ['saweria', 'sociabuzz']) {
    const urlEl = document.getElementById(`don-url-${p}`);
    if (urlEl) {
      urlEl.addEventListener('input', () => {
        donUrlDirty[p] = true;
      });
      urlEl.addEventListener('focus', () => {
        if (urlEl.value.includes('********')) {
          urlEl.select();
        }
      });
    }
    document.getElementById(`don-url-clear-${p}`)?.addEventListener('click', () => {
      if (urlEl) urlEl.value = '';
      donUrlDirty[p] = true;
    });
  }
  document.getElementById('btn-don-test-saweria')?.addEventListener('click', () => testDonationLocal('saweria'));
  document.getElementById('btn-don-test-sociabuzz')?.addEventListener('click', () => testDonationLocal('sociabuzz'));
  document.getElementById('btn-don-reconn-saweria')?.addEventListener('click', () => reconnectDonation('saweria'));
  document.getElementById('btn-don-reconn-sociabuzz')?.addEventListener('click', () => reconnectDonation('sociabuzz'));
  document.getElementById('btn-don-fallback-saweria')?.addEventListener('click', () => fallbackDonation('saweria'));
  document.getElementById('btn-don-fallback-sociabuzz')?.addEventListener('click', () => fallbackDonation('sociabuzz'));
  document.getElementById('btn-add-don-trigger')?.addEventListener('click', addDonationTrigger);
  document.getElementById('tgl-don-overlay')?.addEventListener('change', e => {
    if (window.kskElectron && window.kskElectron.toggleDonationOverlay) {
      window.kskElectron.toggleDonationOverlay();
      syncOverlaySwitchUI({ donationOverlay: e.target.checked });
    } else {
      e.target.checked = false;
      syncOverlaySwitchUI({ donationOverlay: false });
      toast(tr('tt_ingame_electron_only'));
    }
  });
  const openDonEdit = () => {
    if (window.kskElectron && window.kskElectron.toggleDonationOverlayEdit) {
      window.kskElectron.toggleDonationOverlayEdit();
    } else {
      toast(tr('tt_ingame_electron_only'));
    }
  };
  document.getElementById('btn-don-ig-edit')?.addEventListener('click', openDonEdit);
  document.getElementById('btn-don-embed-edit-saweria')?.addEventListener('click', openDonEdit);
  document.getElementById('btn-don-embed-edit-sociabuzz')?.addEventListener('click', openDonEdit);
  document.getElementById('btn-connect-all')?.addEventListener('click', doConnectAll);
  document.getElementById('btn-disconnect-all')?.addEventListener('click', doDisconnectAll);

  document.getElementById('yt-target')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') doYouTubeConnect();
  });
  document.getElementById('btn-yt-con')?.addEventListener('click', doYouTubeConnect);
  document.getElementById('btn-yt-dis')?.addEventListener('click', doYouTubeDisconnect);
  document.getElementById('btn-yt-test-chat')?.addEventListener('click', () => testYouTubeAction('/api/youtube/test-chat', 'Tes chat YouTube terkirim.'));
  document.getElementById('btn-yt-test-sc')?.addEventListener('click', () => testYouTubeAction('/api/youtube/test-superchat', 'Tes Super Chat YouTube terkirim.'));
  document.getElementById('btn-yt-test-mem')?.addEventListener('click', () => testYouTubeAction('/api/youtube/test-membership', 'Tes Membership YouTube terkirim.'));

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
  document.querySelectorAll('.theme-cat-btn[data-theme-cat]').forEach(btn => {
    btn.addEventListener('click', () => filterThemeCategory(btn.dataset.themeCat));
  });
  document.querySelectorAll('.obs-size-btn').forEach(btn => {
    btn.addEventListener('click', () => pickObsSize(Number(btn.dataset.w), Number(btn.dataset.h)));
  });
  document.getElementById('btn-copy-obs-chat')?.addEventListener('click', () => {
    const url = location.origin + '/obs-chat.html';
    if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
      KSK.copyText(url).then((ok) => {
        toast(ok ? tr('tt_obs_chat_copied') : 'Gagal menyalin URL.');
      });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => toast(tr('tt_obs_chat_copied'))).catch(() => toast('Gagal menyalin URL.'));
    }
  });
  document.getElementById('btn-prev-bg-dark')?.addEventListener('click', () => {
    document.getElementById('theme-preview-stage')?.setAttribute('data-bg', 'dark');
    document.getElementById('btn-prev-bg-dark')?.classList.add('active');
    document.getElementById('btn-prev-bg-light')?.classList.remove('active');
  });
  document.getElementById('btn-prev-bg-light')?.addEventListener('click', () => {
    document.getElementById('theme-preview-stage')?.setAttribute('data-bg', 'light');
    document.getElementById('btn-prev-bg-light')?.classList.add('active');
    document.getElementById('btn-prev-bg-dark')?.classList.remove('active');
  });

  document.getElementById('ch-op')?.addEventListener('input', e => {
    const valEl = document.getElementById('ch-op-val');
    if (valEl) valEl.textContent = formatOpacityPct(e.target.value);
    syncThemePreviewStyle();
  });
  document.getElementById('ch-fs')?.addEventListener('input', syncThemePreviewStyle);
  document.getElementById('tgl-platform-badge')?.addEventListener('change', syncThemePreviewStyle);
  document.getElementById('ig-op')?.addEventListener('input', e => {
    const valEl = document.getElementById('ig-op-val');
    if (valEl) valEl.textContent = formatOpacityPct(e.target.value);
  });
  document.getElementById('tgl-chat-autohide')?.addEventListener('change', syncChatFadeInputs);
  document.getElementById('tgl-ig-autohide')?.addEventListener('change', syncChatFadeInputs);

  for (const [inpId, lblId] of [
    ['alert-master-vol', 'alert-master-vol-val'],
    ['follow-vol', 'follow-vol-val'],
    ['yt-sc-vol', 'yt-sc-vol-val'],
    ['yt-mem-vol', 'yt-mem-vol-val'],
    ['don-alert-vol', 'don-alert-vol-val']
  ]) {
    document.getElementById(inpId)?.addEventListener('input', e => {
      const lbl = document.getElementById(lblId);
      if (lbl) lbl.textContent = formatVolPct(e.target.value);
    });
  }
  document.getElementById('alert-master-vol')?.addEventListener('change', persistAlertAudioImmediate);
  document.getElementById('tgl-alert-mute')?.addEventListener('change', persistAlertAudioImmediate);
  document.getElementById('tgl-alert-monitor')?.addEventListener('change', persistAlertAudioImmediate);
  document.getElementById('btn-stop-alert-audio')?.addEventListener('click', stopAllAlertAudio);
  document.getElementById('btn-preview-follow-snd')?.addEventListener('click', () => previewAlertSound('follow-snd', 'follow-vol', 'btn-preview-follow-snd'));
  document.getElementById('btn-preview-yt-sc-snd')?.addEventListener('click', () => previewAlertSound('yt-sc-snd', 'yt-sc-vol', 'btn-preview-yt-sc-snd'));
  document.getElementById('btn-preview-yt-mem-snd')?.addEventListener('click', () => previewAlertSound('yt-mem-snd', 'yt-mem-vol', 'btn-preview-yt-mem-snd'));
  document.getElementById('btn-preview-don-snd')?.addEventListener('click', () => previewAlertSound('don-alert-sound', 'don-alert-vol', 'btn-preview-don-snd'));

  document.getElementById('btn-test-chat')?.addEventListener('click', testChat);
  document.getElementById('btn-test-member')?.addEventListener('click', testMember);
  document.getElementById('btn-test-like')?.addEventListener('click', testLike);
  document.getElementById('btn-copy-obs-likes')?.addEventListener('click', copyObsLikesUrl);

  document.querySelectorAll('.lb-scope-btn').forEach(btn => {
    btn.addEventListener('click', () => setLbScope(btn.dataset.lbScope));
  });
  document.querySelectorAll('.lb-theme-btn').forEach(btn => {
    btn.addEventListener('click', () => pickLbTheme(btn.dataset.lbTheme));
  });
  document.getElementById('btn-lb-prev-dark')?.addEventListener('click', () => {
    document.getElementById('lb-preview-stage')?.setAttribute('data-bg', 'dark');
    document.getElementById('btn-lb-prev-dark')?.classList.add('active');
    document.getElementById('btn-lb-prev-light')?.classList.remove('active');
  });
  document.getElementById('btn-lb-prev-light')?.addEventListener('click', () => {
    document.getElementById('lb-preview-stage')?.setAttribute('data-bg', 'light');
    document.getElementById('btn-lb-prev-light')?.classList.add('active');
    document.getElementById('btn-lb-prev-dark')?.classList.remove('active');
  });
  document.getElementById('lb-board-op')?.addEventListener('input', readBoardControlsIntoDraft);
  ['tgl-lb-board-enabled', 'lb-board-top', 'lb-board-fs', 'lb-board-title',
   'tgl-lb-board-total', 'tgl-lb-board-avatar', 'tgl-lb-board-hide-empty'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', readBoardControlsIntoDraft);
    if (el.tagName === 'INPUT' && (el.type === 'text' || el.type === 'number')) {
      el.addEventListener('input', readBoardControlsIntoDraft);
    }
  });
  ['tgl-lb-ov', 'lb-mode', 'lb-rotate-sec'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', readCombinedControlsIntoDraft);
    if (el.tagName === 'INPUT' && el.type === 'number') {
      el.addEventListener('input', readCombinedControlsIntoDraft);
    }
  });
  document.getElementById('btn-lb-sync-style')?.addEventListener('click', syncStyleLikesToGifts);
  document.getElementById('btn-copy-obs-lb-active')?.addEventListener('click', () => copyObsLeaderboardUrl(activeLbScope));
  document.getElementById('btn-copy-obs-lb')?.addEventListener('click', () => copyObsLeaderboardUrl('combined'));
  document.getElementById('btn-copy-obs-lb-likes')?.addEventListener('click', () => copyObsLeaderboardUrl('likes'));
  document.getElementById('btn-copy-obs-lb-gifts')?.addEventListener('click', () => copyObsLeaderboardUrl('gifts'));
  document.getElementById('btn-test-lb')?.addEventListener('click', testLeaderboard);
  document.getElementById('btn-reset-lb')?.addEventListener('click', resetLeaderboard);

  const subPrevEl = document.getElementById('sub-live-preview');
  if (subPrevEl && window.KSKSubathonRenderer && typeof window.KSKSubathonRenderer.mountSubathonCard === 'function') {
    subathonPreview = window.KSKSubathonRenderer.mountSubathonCard(subPrevEl, { previewMode: true });
  }
  if (!subathonClockTimer && typeof setInterval === 'function') {
    subathonClockTimer = setInterval(renderSubathonLiveReadout, 250);
  }
  document.getElementById('tgl-sub-enabled')?.addEventListener('change', async () => {
    syncSubathonCalculatorsAndPreview();
    const cfg = collectSubathonSettings();
    try {
      const r = await fetch('/api/subathon/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg)
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.state) applySubathonState(d.state, false);
      toast(tr(cfg.enabled ? 'sub_saved_toggle_on' : 'sub_saved_toggle_off'));
    } catch {}
  });
  document.querySelectorAll('.sub-theme-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedSubTheme = btn.dataset.subTheme || 'bersih';
      document.querySelectorAll('.sub-theme-btn').forEach(b => b.classList.toggle('active', b === btn));
      syncSubathonCalculatorsAndPreview();
    });
  });
  document.getElementById('btn-sub-prev-dark')?.addEventListener('click', () => {
    document.getElementById('sub-preview-stage')?.setAttribute('data-bg', 'dark');
    document.getElementById('btn-sub-prev-dark')?.classList.add('active');
    document.getElementById('btn-sub-prev-light')?.classList.remove('active');
  });
  document.getElementById('btn-sub-prev-light')?.addEventListener('click', () => {
    document.getElementById('sub-preview-stage')?.setAttribute('data-bg', 'light');
    document.getElementById('btn-sub-prev-light')?.classList.add('active');
    document.getElementById('btn-sub-prev-dark')?.classList.remove('active');
  });
  document.getElementById('btn-sub-start')?.addEventListener('click', () => controlSubathon(subathonState?.status === 'paused' ? 'resume' : 'start'));
  document.getElementById('btn-sub-pause')?.addEventListener('click', () => controlSubathon('pause'));
  document.querySelectorAll('[data-sub-init-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sec = Math.max(10, Number(btn.dataset.subInitPreset) || 3600);
      const hEl = document.getElementById('sub-init-h');
      const mEl = document.getElementById('sub-init-m');
      const sEl = document.getElementById('sub-init-s');
      if (hEl) hEl.value = String(Math.floor(sec / 3600));
      if (mEl) mEl.value = String(Math.floor((sec % 3600) / 60));
      if (sEl) sEl.value = String(sec % 60);
      syncSubathonCalculatorsAndPreview();
    });
  });
  document.getElementById('btn-sub-apply-init')?.addEventListener('click', applySubathonInitialTime);

  const subResetBtn = document.getElementById('btn-sub-reset');
  const subResetLbl = document.getElementById('btn-sub-reset-lbl');
  const subResetModal = document.getElementById('sub-reset-modal');
  let subHoldTimer = null;
  let subHolding = false;
  let subHoldCompleted = false;

  const stopSubHold = (showHint) => {
    if (subHoldTimer) { clearTimeout(subHoldTimer); subHoldTimer = null; }
    if (subHolding) {
      subHolding = false;
      subResetBtn?.classList.remove('is-holding');
      if (subResetLbl) subResetLbl.textContent = tr('sub_reset_hold_btn');
      if (showHint && !subHoldCompleted) toast(tr('sub_reset_hold_hint'));
    }
    subHoldCompleted = false;
  };
  const startSubHold = () => {
    if (subHolding) return;
    subHolding = true;
    subHoldCompleted = false;
    subResetBtn?.classList.add('is-holding');
    if (subResetLbl) subResetLbl.textContent = tr('sub_reset_holding');
    subHoldTimer = setTimeout(() => {
      subHoldTimer = null;
      subHoldCompleted = true;
      subHolding = false;
      subResetBtn?.classList.remove('is-holding');
      if (subResetLbl) subResetLbl.textContent = tr('sub_reset_hold_btn');
      if (subResetModal && typeof subResetModal.showModal === 'function') {
        subResetModal.showModal();
      }
    }, 1200);
  };
  subResetBtn?.addEventListener('pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    startSubHold();
  });
  subResetBtn?.addEventListener('pointerup', () => stopSubHold(true));
  subResetBtn?.addEventListener('pointerleave', () => stopSubHold(false));
  subResetBtn?.addEventListener('pointercancel', () => stopSubHold(false));
  subResetBtn?.addEventListener('keydown', e => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startSubHold();
    }
  });
  subResetBtn?.addEventListener('keyup', e => {
    if (e.key === ' ' || e.key === 'Enter') stopSubHold(true);
  });
  subResetBtn?.addEventListener('blur', () => stopSubHold(false));

  document.getElementById('btn-sub-reset-cancel')?.addEventListener('click', () => subResetModal?.close());
  subResetModal?.addEventListener('click', e => {
    if (e.target === subResetModal) subResetModal.close();
  });
  document.getElementById('btn-sub-reset-confirm')?.addEventListener('click', async () => {
    subResetModal?.close();
    await controlSubathon('reset');
  });
  document.querySelectorAll('[data-sub-adjust]').forEach(btn => {
    btn.addEventListener('click', () => adjustSubathon(Number(btn.dataset.subAdjust)));
  });
  document.getElementById('btn-copy-obs-sub')?.addEventListener('click', () => {
    const url = `${location.protocol}//${location.host}/obs-subathon`;
    if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
      KSK.copyText(url).then(ok => toast(ok ? tr('sub_copied') : 'Gagal menyalin URL.'));
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => toast(tr('sub_copied'))).catch(() => toast('Gagal menyalin URL.'));
    }
  });
  document.getElementById('sub-test-source')?.addEventListener('change', e => {
    const amt = document.getElementById('sub-test-amount');
    if (!amt) return;
    amt.value = e.target.value === 'tiktok-gift' ? '250' : '25000';
  });
  document.getElementById('btn-sub-test')?.addEventListener('click', testSubathon);
  ['sub-init-h', 'sub-init-m', 'sub-init-s', 'sub-cap-h', 'sub-rounding', 'sub-multiplier',
   'tgl-sub-src-saweria', 'tgl-sub-src-sociabuzz', 'tgl-sub-src-tiktok',
   'sub-don-unit', 'sub-don-min', 'sub-don-sec',
   'sub-gift-unit', 'sub-gift-min', 'sub-gift-sec',
   'tgl-sub-while-paused', 'tgl-sub-auto-pause-restart', 'tgl-sub-revive',
   'sub-ov-title', 'sub-ov-fs', 'sub-ov-op',
   'tgl-sub-show-donor', 'tgl-sub-show-status'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', syncSubathonCalculatorsAndPreview);
    if (el.tagName === 'INPUT' && (el.type === 'number' || el.type === 'text' || el.type === 'range')) {
      el.addEventListener('input', syncSubathonCalculatorsAndPreview);
    }
  });
  socket.on('subathon-state', st => applySubathonState(st, false));
  socket.on('subathon-added', add => {
    if (subathonPreview) subathonPreview.playAdded(add);
  });
  socket.on('subathon-test', add => {
    if (subathonPreview) subathonPreview.playTest(add);
  });
  document.getElementById('btn-empty-test-chat')?.addEventListener('click', testChat);
  document.getElementById('tgl-ig-overlay')?.addEventListener('change', e => {
    if (window.kskElectron && window.kskElectron.toggleOverlay) {
      window.kskElectron.toggleOverlay();
      syncOverlaySwitchUI({ chatOverlay: e.target.checked });
      toast(tr('tt_ingame_toggled'));
    } else {
      e.target.checked = false;
      syncOverlaySwitchUI({ chatOverlay: false });
      toast(tr('tt_ingame_electron_only'));
    }
  });
  if (window.kskElectron && window.kskElectron.getOverlayStates) {
    window.kskElectron.getOverlayStates().then(syncOverlaySwitchUI).catch(() => {});
  }
  if (window.kskElectron && window.kskElectron.onOverlayStateChanged) {
    window.kskElectron.onOverlayStateChanged(syncOverlaySwitchUI);
  }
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
  if (window.KSKAudioDevices) {
    const devCfg = await window.KSKAudioDevices.loadSettings();
    const audioEl = document.getElementById('live-alert-audio');
    if (audioEl) window.KSKAudioDevices.applySinkId(audioEl, devCfg.outputDeviceId || '');
    window.KSKAudioDevices.bindSocketSync(socket, (cfg) => {
      if (audioEl) window.KSKAudioDevices.applySinkId(audioEl, (cfg && cfg.outputDeviceId) || '');
    });
  }
  await Promise.all([loadMedia(), loadSettings(), loadYouTubeData(), loadDonationData(), loadSubathonData()]);
  applyUI();
  applyYouTubeUI();
  applyDonationUI();
  syncSubathonBridgeWarning();
  await loadStatus();
})();
