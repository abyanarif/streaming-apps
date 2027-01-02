/**
 * KSK Shell — sidebar, topbar, i18n, theme, On Air status
 * Include on every page: <script src="/ksk-ui.js"></script>
 * Then call: KSK.init('pagename')
 */

const KSK = (() => {
  // ── Icons (Lucide, stroke 1.75) ───────────────────────────────────
  const I = {
    home:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    pencil:     '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>',
    grid:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>',
    volume:     '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
    tiktok:     '<svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.16 8.16 0 0 0 4.78 1.52V6.76a4.85 4.85 0 0 1-1.01-.07z"/></svg>',
    gamepad:    '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/></svg>',
    globe:      '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
    info:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
    x:          '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    menu:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/></svg>',
    sun:        '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
    moon:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    video:      '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>',
    copy:       '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
    chevDown:   '<svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
    monitor:    '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/></svg>',
    msgCircle:  '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
    bell:       '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    phone:      '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg>',
    settings:   '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>',
    check:      '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
    wifi:       '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/></svg>',
    alertTri:   '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
    heart:      '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/></svg>',
    radio:      '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg>',
    smile:      '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>',
    trophy:     '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
    gift:       '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>',
    timer:      '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/></svg>',
  };

  // ── State ─────────────────────────────────────────────────────────
  let _lang = {};
  let _langCode = 'id';
  let _activePage = 'dashboard';
  let _theme = 'dark';
  let _ttState = 'offline';
  let _ttViewers = 0;
  let _ytState = 'offline';
  let _ytViewers = 0;
  let _liveViewers = null;
  let _ttStatusBound = false;
  let _obsOpen = false;
  let _phoneUrl = '';
  let _shortPairUrl = '';
  let _pairTimer = null;
  let _pairExpiresAt = 0;
  let _qrLoadPromise = null;

  function isLoopbackHost() {
    return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  }

  const LANG_KEY = 'ksk_lang';
  const THEME_KEY = 'ksk_theme';
  const FEEDBACK_URL = 'https://tally.so/r/Z9lNKa';

  // ── Page config ───────────────────────────────────────────────────
  const PAGES = [
    { key: 'dashboard',  href: '/',                i18n: 'nav_dashboard',   icon: I.home },
    { key: 'customdeck', href: '/customdeck.html', i18n: 'nav_custom_deck', icon: I.pencil },
    { key: 'deck',       href: '/deck.html',       i18n: 'nav_deck_view',   icon: I.grid },
    { key: 'soundboard', href: '/soundboard.html', i18n: 'nav_soundboard',  icon: I.volume },
    { key: 'tiktok',     href: '/live',            i18n: 'nav_tiktok_live',   icon: I.radio },
    { key: 'avatar',     href: '/avatar',          i18n: 'nav_avatar_studio', icon: I.smile },
  ];

  const OBS_ITEMS = [
    { path: 'obs.html',       i18nName: 'shell_obs_meme',   i18nDesc: 'shell_obs_meme_desc',   icon: I.monitor },
    { path: 'obs-chat.html',  i18nName: 'shell_obs_chat',   i18nDesc: 'shell_obs_chat_desc',   icon: I.msgCircle },
    { path: 'obs-alerts.html',i18nName: 'shell_obs_alerts', i18nDesc: 'shell_obs_alerts_desc', icon: I.bell },
    { path: 'obs-likes',       i18nName: 'shell_obs_likes',       i18nDesc: 'shell_obs_likes_desc',       icon: I.heart },
    { path: 'obs-top-like',    i18nName: 'shell_obs_top_like',    i18nDesc: 'shell_obs_top_like_desc',    icon: I.heart },
    { path: 'obs-top-gift',    i18nName: 'shell_obs_top_gift',    i18nDesc: 'shell_obs_top_gift_desc',    icon: I.gift },
    { path: 'obs-leaderboard', i18nName: 'shell_obs_leaderboard', i18nDesc: 'shell_obs_leaderboard_desc', icon: I.trophy },
    { path: 'obs-subathon',    i18nName: 'shell_obs_subathon',    i18nDesc: 'shell_obs_subathon_desc',    icon: I.timer },
    { path: 'obs-avatar.html', i18nName: 'shell_obs_avatar',      i18nDesc: 'shell_obs_avatar_desc',      icon: I.smile },
  ];

  // ── i18n ──────────────────────────────────────────────────────────
  async function loadLang(code) {
    try {
      const r = await fetch(`/lang/${code}.json`);
      if (!r.ok) throw 0;
      _lang = await r.json();
      _langCode = code;
      localStorage.setItem(LANG_KEY, code);
    } catch {
      try {
        const r = await fetch('/lang/id.json');
        _lang = await r.json();
        _langCode = 'id';
      } catch {}
    }
  }

  function t(key) { return _lang[key] || key; }

  function applyPageStrings() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const val = t(el.getAttribute('data-i18n'));
      if (el.tagName === 'INPUT' && el.placeholder !== undefined) el.placeholder = val;
      else el.textContent = val;
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
    });
  }

  async function switchLang(code) {
    await loadLang(code);
    injectShell();
    applyPageStrings();
    window.dispatchEvent(new CustomEvent('ksk-lang-changed', { detail: { code: _langCode } }));
  }

  // ── Theme ─────────────────────────────────────────────────────────
  function initTheme() {
    _theme = localStorage.getItem(THEME_KEY) || 'dark';
    applyTheme();
  }

  function applyTheme() {
    if (_theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  function toggleTheme() {
    _theme = _theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, _theme);
    applyTheme();
    updateThemeBtn();
    if (window.kskElectron && window.kskElectron.saveConfig) {
      window.kskElectron.saveConfig({ theme: _theme });
    }
  }

  function updateThemeBtn() {
    const btn = document.getElementById('ksk-theme-btn');
    if (btn) btn.innerHTML = _theme === 'dark' ? I.moon : I.sun;
  }

  // ── Live Stream Status (TikTok + YouTube) ────────────────────────
  function initTikTokStatus() {
    const s = window.socket || (typeof io === 'function' ? (window.socket = io()) : null);
    if (s && !_ttStatusBound) {
      _ttStatusBound = true;
      s.on('tiktok-status', onTikTokStatus);
      s.on('tiktok-viewers', d => {
        const count = Number(d && (d.count ?? d.viewers ?? d.viewerCount));
        if (Number.isFinite(count)) {
          _ttViewers = count;
          _liveViewers = null;
          renderStatus();
        }
      });
      s.on('youtube-status', onYouTubeStatus);
      s.on('live-viewers', d => {
        const total = Number(d && d.total);
        if (Number.isFinite(total) && total >= 0) {
          _liveViewers = Math.floor(total);
          if (Number.isFinite(Number(d.tiktok))) _ttViewers = Math.max(0, Number(d.tiktok));
          if (Number.isFinite(Number(d.youtube))) _ytViewers = Math.max(0, Number(d.youtube));
          renderStatus();
        }
      });
    }
    fetch('/api/tiktok/status').then(r => r.json()).then(d => {
      if (d) onTikTokStatus(d);
    }).catch(() => {});
    if (isLoopbackHost()) {
      fetch('/api/youtube/status').then(r => r.ok ? r.json() : null).then(d => {
        if (d && typeof d.connected === 'boolean') onYouTubeStatus(d);
      }).catch(() => {});
    }
  }

  function onTikTokStatus(d) {
    if (d.connected) {
      _ttState = 'live';
      const v = Number(d.viewers ?? d.count);
      if (Number.isFinite(v)) _ttViewers = v;
    } else if (d.connecting) {
      _ttState = 'connecting';
      _ttViewers = 0;
    } else if (d.reason && d.reason !== 'manual') {
      _ttState = 'failed';
      _ttViewers = 0;
    } else {
      _ttState = 'offline';
      _ttViewers = 0;
    }
    _liveViewers = null;
    renderStatus();
  }

  function onYouTubeStatus(d) {
    if (!d || d.enabled === false) {
      _ytState = 'offline';
      _ytViewers = 0;
    } else if (d.connected) {
      _ytState = 'live';
      const v = Number(d.viewers);
      if (Number.isFinite(v)) _ytViewers = v;
    } else if (d.connecting) {
      _ytState = 'connecting';
      _ytViewers = 0;
    } else if (d.reason && !['manual', 'idle', 'disabled', 'mode_changed', 'perf_disabled'].includes(d.reason)) {
      _ytState = 'failed';
      _ytViewers = 0;
    } else {
      _ytState = 'offline';
      _ytViewers = 0;
    }
    _liveViewers = null;
    renderStatus();
  }

  function combinedLiveState() {
    if (_ttState === 'live' || _ytState === 'live') return 'live';
    if (_ttState === 'connecting' || _ytState === 'connecting') return 'connecting';
    if (_ttState === 'failed' || _ytState === 'failed') return 'failed';
    return 'offline';
  }

  function renderStatus() {
    const pill = document.getElementById('ksk-status');
    if (!pill) return;
    const state = combinedLiveState();
    pill.setAttribute('data-state', state);

    const txt = pill.querySelector('.ksk-status-text');
    if (!txt) return;

    const totalViewers = _liveViewers !== null
      ? _liveViewers
      : ((_ttState === 'live' ? _ttViewers : 0) + (_ytState === 'live' ? _ytViewers : 0));

    switch (state) {
      case 'live':
        txt.textContent = `${t('shell_live')} · ${totalViewers} ${t('shell_viewers')}`;
        break;
      case 'connecting':
        txt.textContent = t('shell_connecting');
        break;
      case 'failed':
        txt.textContent = t('shell_failed');
        break;
      default:
        txt.textContent = t('shell_offline');
    }

    const line = document.getElementById('ksk-onair-line');
    if (line) line.classList.toggle('live', state === 'live');

    const ttNav = document.querySelector('.ksk-nav-item[data-page="tiktok"]');
    if (ttNav) ttNav.classList.toggle('ksk-tt-live', state === 'live');
  }

  // ── OBS Dropdown ──────────────────────────────────────────────────
  function toggleObs() {
    _obsOpen = !_obsOpen;
    const dd = document.getElementById('ksk-obs-dd');
    const btn = document.getElementById('ksk-obs-btn');
    if (dd) dd.classList.toggle('open', _obsOpen);
    if (btn) btn.classList.toggle('open', _obsOpen);
  }

  function closeObs() {
    _obsOpen = false;
    const dd = document.getElementById('ksk-obs-dd');
    const btn = document.getElementById('ksk-obs-btn');
    if (dd) dd.classList.remove('open');
    if (btn) btn.classList.remove('open');
  }

  async function copyText(text) {
    const str = String(text ?? '');
    if (!str) return false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(str);
        return true;
      } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = Boolean(document.execCommand && document.execCommand('copy'));
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function copyObsUrl(path, btnEl) {
    const url = `${location.protocol}//${location.host}/${path}`;
    copyText(url).then((ok) => {
      if (!ok) {
        showToast('Gagal menyalin URL.');
        return;
      }
      if (btnEl) {
        btnEl.innerHTML = I.check;
        btnEl.classList.add('copied');
        setTimeout(() => {
          btnEl.innerHTML = I.copy;
          btnEl.classList.remove('copied');
        }, 1500);
      }
      showToast('URL disalin!');
    });
  }

  // ── Sidebar Open/Close ────────────────────────────────────────────
  function openSidebar() {
    document.getElementById('ksk-sidebar')?.classList.add('open');
    document.getElementById('ksk-mask')?.classList.add('open');
  }

  function closeSidebar() {
    document.getElementById('ksk-sidebar')?.classList.remove('open');
    document.getElementById('ksk-mask')?.classList.remove('open');
  }

  // ── Build Sidebar HTML ────────────────────────────────────────────
  function sidebarHTML() {
    const navItems = PAGES.map(p => {
      const cls = ['ksk-nav-item'];
      if (_activePage === p.key) cls.push('active');
      return `<a href="${p.href}" class="${cls.join(' ')}" data-page="${p.key}" aria-label="${t(p.i18n)}">
        <span class="ksk-nav-icon">${p.icon}</span>
        <span class="ksk-nav-label">${t(p.i18n)}</span>
        <span class="ksk-tooltip">${t(p.i18n)}</span>
      </a>`;
    }).join('');

    const isLocalHost = isLoopbackHost();
    const connectItem = isLocalHost
      ? `<a href="#" class="ksk-nav-item" id="ksk-nav-connect" data-ksk-connect="1" role="button" aria-label="${t('nav_connect_phone')}">
          <span class="ksk-nav-icon">${I.phone}</span>
          <span class="ksk-nav-label">${t('nav_connect_phone')}</span>
          <span class="ksk-tooltip">${t('nav_connect_phone')}</span>
        </a>`
      : '';

    const kdHref = _activePage === 'dashboard' ? '#' : '/?kd=1';
    const kdAction = _activePage === 'dashboard' ? ' data-action="openKDSetup"' : '';
    const kdItem = `<a href="${kdHref}" class="ksk-nav-item"${kdAction} role="button" aria-label="${t('nav_kd_counter')}">
      <span class="ksk-nav-icon">${I.gamepad}</span>
      <span class="ksk-nav-label">${t('nav_kd_counter')}</span>
      <span class="ksk-tooltip">${t('nav_kd_counter')}</span>
    </a>`;

    const feedbackItem = `<a href="${FEEDBACK_URL}" target="_blank" rel="noopener noreferrer" class="ksk-nav-item" id="ksk-nav-feedback" aria-label="${t('shell_feedback')}">
      <span class="ksk-nav-icon">${I.msgCircle}</span>
      <span class="ksk-nav-label">${t('shell_feedback')}</span>
      <span class="ksk-tooltip">${t('shell_feedback')}</span>
    </a>`;

    const aboutHref = _activePage === 'dashboard' ? '#' : '/?about=1';
    const aboutAction = _activePage === 'dashboard' ? ' data-action="openAbout"' : '';
    const aboutItem = `<a href="${aboutHref}" class="ksk-nav-item"${aboutAction} role="button" aria-label="${t('shell_about')}">
      <span class="ksk-nav-icon">${I.info}</span>
      <span class="ksk-nav-label">${t('shell_about')}</span>
      <span class="ksk-tooltip">${t('shell_about')}</span>
    </a>`;

    const langs = [
      { code: 'id', name: 'ID', label: 'Bahasa Indonesia' },
      { code: 'en', name: 'EN', label: 'English' },
    ];
    const langBtns = langs.map(l =>
      `<button type="button" class="ksk-lang-btn${_langCode === l.code ? ' active' : ''}" data-lang="${l.code}" aria-label="${l.label}">${l.name}</button>`
    ).join('');

    return `
      <div class="ksk-sidebar-header">
        <a href="/" class="ksk-logo" aria-label="Stream Kit AIO">
          <img class="ksk-logo-mark" src="/icons/logo.png" alt="" width="30" height="30">
          <span class="ksk-logo-text">Stream Kit <span>AIO</span></span>
        </a>
        <button class="ksk-sidebar-close" id="ksk-sidebar-close" aria-label="Close menu">${I.x}</button>
      </div>
      <nav class="ksk-sidebar-nav">
        ${navItems}
        ${connectItem}
        <div class="ksk-nav-sep"></div>
        <div class="ksk-nav-section">${t('nav_more_tools')}</div>
        ${kdItem}
      </nav>
      <div class="ksk-sidebar-footer">
        ${feedbackItem}
        ${aboutItem}
        <div class="ksk-footer-label">${I.globe} ${t('nav_language')}</div>
        <div class="ksk-lang-switcher">${langBtns}</div>
      </div>`;
  }

  // ── Build Topbar HTML ─────────────────────────────────────────────
  function topbarHTML() {
    const page = PAGES.find(p => p.key === _activePage);
    const title = page ? t(page.i18n) : '';

    const obsItems = OBS_ITEMS.map(o =>
      `<div class="ksk-obs-item" data-obs-path="${o.path}">
        <div class="ksk-obs-icon">${o.icon}</div>
        <div class="ksk-obs-info">
          <div class="ksk-obs-name">${t(o.i18nName)}</div>
          <div class="ksk-obs-desc">${t(o.i18nDesc)}</div>
        </div>
        <button class="ksk-obs-copy-btn" data-obs-copy="${o.path}" aria-label="Copy URL">${I.copy}</button>
      </div>`
    ).join('');

    const isLocalHost = isLoopbackHost();
    const settingsBtn = _activePage === 'dashboard'
      ? `<button class="ksk-topbar-btn" id="ksk-settings-btn" data-action="openSettings" title="${t('shell_settings')}" aria-label="${t('shell_settings')}">${I.settings}</button>`
      : isLocalHost
        ? `<a href="/?settings=1" class="ksk-topbar-btn" id="ksk-settings-btn" title="${t('shell_settings')}" aria-label="${t('shell_settings')}">${I.settings}</a>`
        : '';

    return `
      <button class="ksk-burger" id="ksk-burger" aria-label="Open menu">${I.menu}</button>
      <div class="ksk-topbar-title" data-i18n="${page ? page.i18n : ''}">${title}</div>
      <div class="ksk-topbar-spacer"></div>
      <div class="ksk-status" id="ksk-status" data-state="offline" aria-live="polite">
        <div class="ksk-status-dot"></div>
        <span class="ksk-status-text">${t('shell_offline')}</span>
      </div>
      <div class="ksk-obs-wrap">
        <button class="ksk-obs-btn" id="ksk-obs-btn" aria-label="${t('shell_obs_title')}" aria-expanded="false">
          ${I.video}
          <span class="ksk-obs-label">OBS</span>
          <span class="ksk-chev">${I.chevDown}</span>
        </button>
        <div class="ksk-obs-dd" id="ksk-obs-dd" role="menu">
          ${obsItems}
          <div class="ksk-obs-hint">${t('shell_obs_hint')}</div>
        </div>
      </div>
      ${settingsBtn}
      <button class="ksk-topbar-btn" id="ksk-theme-btn" aria-label="Toggle theme">${_theme === 'dark' ? I.moon : I.sun}</button>`;
  }

  // ── Toast & Connect to Phone Modal ───────────────────────────────
  function showToast(msg) {
    let container = document.getElementById('toast-container') || document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function ensureQrCodeLib() {
    if (typeof window.QRCode !== 'undefined') return Promise.resolve();
    if (_qrLoadPromise) return _qrLoadPromise;
    _qrLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/js/vendor/qrcode.min.js';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('QR library failed to load'));
      document.head.appendChild(s);
    });
    return _qrLoadPromise;
  }

  function connectModalHTML() {
    return `
      <div class="modal-header">
        <h2>${I.wifi} <span data-i18n="connect_title">${t('connect_title')}</span></h2>
        <button type="button" class="modal-close" id="ksk-connect-close" aria-label="Close">${I.x}</button>
      </div>
      <div class="modal-body">
        <div id="ksk-connect-loading" class="ksk-connect-state">
          <p class="ksk-connect-loading" data-i18n="connect_lan_loading">${t('connect_lan_loading')}</p>
        </div>
        <div id="ksk-connect-off" class="ksk-connect-state hidden">
          <div class="ksk-connect-notice">
            <div class="ksk-connect-notice-title" data-i18n="connect_lan_off_title">${t('connect_lan_off_title')}</div>
            <p class="ksk-connect-notice-desc" data-i18n="connect_lan_off_desc">${t('connect_lan_off_desc')}</p>
          </div>
          <button type="button" class="btn btn-primary" id="ksk-connect-enable-btn">
            <span class="btn-label" data-i18n="connect_lan_enable">${t('connect_lan_enable')}</span>
          </button>
          <div class="ksk-lan-warn">
            ${I.alertTri}
            <span data-i18n="connect_lan_warn">${t('connect_lan_warn')}</span>
          </div>
        </div>
        <div id="ksk-connect-on" class="ksk-connect-state hidden">
          <div id="ksk-net-banner" class="ksk-net-banner hidden" role="status">
            <span id="ksk-net-banner-icon">${I.alertTri}</span>
            <div>
              <div class="ksk-net-banner-title" id="ksk-net-banner-title"></div>
              <p class="ksk-net-banner-desc" id="ksk-net-banner-desc"></p>
            </div>
          </div>
          <div id="ksk-adapter-box" class="ksk-adapter-box hidden">
            <label class="ksk-adapter-label" for="ksk-adapter-select" data-i18n="connect_lan_adapter_label">${t('connect_lan_adapter_label')}</label>
            <select id="ksk-adapter-select" class="input hidden"></select>
            <div id="ksk-adapter-single" class="ksk-adapter-single hidden"></div>
          </div>
          <div class="ksk-qr-wrap">
            <div class="ksk-qr-hint" data-i18n="connect_lan_qr_hint">${t('connect_lan_qr_hint')}</div>
            <div class="ksk-qr-box"><div id="ksk-qr-target"></div></div>
            <div class="ksk-qr-url" id="ksk-phone-url-disp">-</div>
          </div>
          <div class="ksk-pair-box" id="ksk-pair-section">
            <div class="ksk-pair-title" data-i18n="connect_lan_pair_title">${t('connect_lan_pair_title')}</div>
            <div class="ksk-pair-short-label" data-i18n="connect_lan_pair_short_label">${t('connect_lan_pair_short_label')}</div>
            <div class="ksk-pair-short-row">
              <div class="ksk-pair-short-url" id="ksk-pair-short-url">-</div>
              <button type="button" class="btn btn-secondary btn-compact" id="ksk-pair-url-copy" data-i18n="connect_lan_pair_copy">${t('connect_lan_pair_copy')}</button>
            </div>
            <button type="button" class="btn btn-secondary btn-compact" id="ksk-pair-gen-btn">
              <span class="btn-label" data-i18n="connect_lan_pair_gen">${t('connect_lan_pair_gen')}</span>
            </button>
            <div id="ksk-pair-code-wrap" class="ksk-pair-code-wrap hidden">
              <div class="ksk-pair-code" id="ksk-pair-code-val">------</div>
              <div class="ksk-pair-timer" id="ksk-pair-timer"></div>
            </div>
            <p class="ksk-pair-note" data-i18n="connect_lan_pair_note">${t('connect_lan_pair_note')}</p>
          </div>
          <div class="ksk-connect-tip" data-i18n="connect_lan_firewall_tip">${t('connect_lan_firewall_tip')}</div>
          <p class="ksk-connect-tip-note" data-i18n="connect_lan_ios_hint">${t('connect_lan_ios_hint')}</p>
          <div class="ksk-diag-box">
            <button type="button" class="btn btn-secondary btn-compact" id="ksk-lan-test-btn">
              <span class="btn-label" data-i18n="connect_lan_test_btn">${t('connect_lan_test_btn')}</span>
            </button>
            <div id="ksk-lan-test-result" class="ksk-diag-list hidden"></div>
            <div class="ksk-logs-title" data-i18n="connect_lan_logs_title">${t('connect_lan_logs_title')}</div>
            <ul id="ksk-lan-log-list" class="ksk-log-list"></ul>
          </div>
          <div class="ksk-connect-actions">
            <button type="button" class="btn btn-primary" id="ksk-connect-copy-btn" data-i18n="connect_copy_url">${t('connect_copy_url')}</button>
            <button type="button" class="btn btn-ghost" id="ksk-connect-settings-btn" data-i18n="connect_lan_manage">${t('connect_lan_manage')}</button>
          </div>
        </div>
        <div id="ksk-connect-error" class="ksk-connect-state hidden">
          <div class="ksk-connect-notice">
            <div class="ksk-connect-notice-title" data-i18n="connect_lan_err_title">${t('connect_lan_err_title')}</div>
            <p class="ksk-connect-notice-desc" id="ksk-connect-error-msg" data-i18n="connect_lan_err_desc">${t('connect_lan_err_desc')}</p>
          </div>
          <button type="button" class="btn btn-primary" id="ksk-connect-retry-btn" data-i18n="connect_lan_retry">${t('connect_lan_retry')}</button>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" id="ksk-connect-close-btn" data-i18n="connect_close">${t('connect_close')}</button>
      </div>`;
  }

  function injectConnectModal() {
    if (!isLoopbackHost()) return;
    if (document.getElementById('ksk-connect-modal')) return;
    const dlg = document.createElement('dialog');
    dlg.id = 'ksk-connect-modal';
    dlg.className = 'modal ksk-connect-modal';
    dlg.innerHTML = connectModalHTML();
    document.body.appendChild(dlg);

    dlg.addEventListener('click', e => {
      if (e.target === dlg) closeConnect();
    });
    document.getElementById('ksk-connect-close')?.addEventListener('click', closeConnect);
    document.getElementById('ksk-connect-close-btn')?.addEventListener('click', closeConnect);
    document.getElementById('ksk-connect-enable-btn')?.addEventListener('click', enableLanFromModal);
    document.getElementById('ksk-connect-copy-btn')?.addEventListener('click', copyPhoneUrl);
    document.getElementById('ksk-adapter-select')?.addEventListener('change', onAdapterSelected);
    document.getElementById('ksk-pair-url-copy')?.addEventListener('click', copyShortPairUrl);
    document.getElementById('ksk-pair-gen-btn')?.addEventListener('click', generatePairCode);
    document.getElementById('ksk-lan-test-btn')?.addEventListener('click', runLanTest);
    document.getElementById('ksk-connect-settings-btn')?.addEventListener('click', () => {
      closeConnect();
      if (_activePage === 'dashboard' && typeof window.openSettings === 'function') {
        window.openSettings();
      } else {
        location.href = '/?settings=1';
      }
    });
    document.getElementById('ksk-connect-retry-btn')?.addEventListener('click', refreshConnectModal);
  }

  function clearPairTimer() {
    if (_pairTimer) {
      clearInterval(_pairTimer);
      _pairTimer = null;
    }
  }

  function updatePairTimerUI() {
    const timerEl = document.getElementById('ksk-pair-timer');
    const codeEl = document.getElementById('ksk-pair-code-val');
    if (!timerEl || !_pairExpiresAt) return;
    const sec = Math.max(0, Math.ceil((_pairExpiresAt - Date.now()) / 1000));
    if (sec <= 0) {
      clearPairTimer();
      timerEl.textContent = t('connect_lan_pair_expired');
      if (codeEl) codeEl.textContent = '------';
      return;
    }
    timerEl.textContent = t('connect_lan_pair_expires').replace('{sec}', String(sec));
  }

  function renderNetBanner(diag) {
    const banner = document.getElementById('ksk-net-banner');
    const titleEl = document.getElementById('ksk-net-banner-title');
    const descEl = document.getElementById('ksk-net-banner-desc');
    if (!banner || !titleEl || !descEl) return;
    if (!diag || diag.platform !== 'win32' || !diag.networkProfile || diag.networkProfile.toLowerCase() === 'unknown') {
      banner.classList.add('hidden');
      return;
    }
    banner.classList.remove('hidden', 'ksk-net-banner-warn', 'ksk-net-banner-ok');
    if (diag.isPublicNetwork) {
      banner.classList.add('ksk-net-banner-warn');
      titleEl.textContent = t('connect_lan_public_title');
      descEl.textContent = t('connect_lan_public_desc');
    } else {
      banner.classList.add('ksk-net-banner-ok');
      titleEl.textContent = `${t('connect_lan_test_profile')}: ${diag.networkProfile}`;
      descEl.textContent = t('connect_lan_private_ok');
    }
  }

  function renderAdaptersUI(adapters, activeIp, selectedIp) {
    const box = document.getElementById('ksk-adapter-box');
    const select = document.getElementById('ksk-adapter-select');
    const single = document.getElementById('ksk-adapter-single');
    if (!box || !select || !single) return;
    const list = Array.isArray(adapters) ? adapters : [];
    if (!list.length) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    if (list.length > 1) {
      select.classList.remove('hidden');
      single.classList.add('hidden');
      select.replaceChildren();
      list.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.address;
        const suffix = a.isVirtual ? ` (${t('connect_lan_adapter_virtual')})` : '';
        opt.textContent = `${a.name} — ${a.address}${suffix}`;
        if ((selectedIp || activeIp) === a.address) opt.selected = true;
        select.appendChild(opt);
      });
    } else {
      select.classList.add('hidden');
      single.classList.remove('hidden');
      const only = list[0];
      const suffix = only.isVirtual ? ` (${t('connect_lan_adapter_virtual')})` : '';
      single.textContent = `${only.name} — ${only.address}${suffix}`;
    }
  }

  function renderLanLogs(logs) {
    const listEl = document.getElementById('ksk-lan-log-list');
    if (!listEl) return;
    listEl.replaceChildren();
    const items = Array.isArray(logs) ? logs : [];
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'ksk-log-item';
      li.textContent = t('connect_lan_logs_empty');
      listEl.appendChild(li);
      return;
    }
    items.slice(0, 8).forEach(entry => {
      const li = document.createElement('li');
      li.className = 'ksk-log-item';
      const left = document.createElement('span');
      const shortTs = entry.ts ? String(entry.ts).slice(11, 19) : '';
      left.textContent = `${shortTs} ${entry.ip || ''} ${entry.path || ''}`.trim();
      const right = document.createElement('span');
      right.className = entry.outcome === 'ok' ? 'ksk-log-item-ok' : 'ksk-log-item-err';
      right.textContent = `${entry.outcome || ''} (${entry.stage || ''})`;
      li.appendChild(left);
      li.appendChild(right);
      listEl.appendChild(li);
    });
  }

  function renderDiagResult(diag) {
    const wrap = document.getElementById('ksk-lan-test-result');
    if (!wrap || !diag) return;
    wrap.replaceChildren();
    wrap.classList.remove('hidden');

    const rows = [
      {
        label: t('connect_lan_test_listen'),
        val: diag.listeningAll ? 'OK' : '127.0.0.1',
        cls: diag.listeningAll ? 'ksk-diag-val-ok' : 'ksk-diag-val-err'
      },
      {
        label: t('connect_lan_test_tcp'),
        val: diag.tcpReachable ? 'OK' : String(diag.tcpReason || 'FAIL'),
        cls: diag.tcpReachable ? 'ksk-diag-val-ok' : 'ksk-diag-val-err'
      },
      {
        label: t('connect_lan_test_profile'),
        val: String(diag.networkProfile || 'Unknown'),
        cls: diag.isPublicNetwork ? 'ksk-diag-val-warn' : 'ksk-diag-val-ok'
      },
      {
        label: t('connect_lan_test_fw'),
        val: diag.firewallPrivateAllowed === true
          ? t('connect_lan_fw_yes')
          : diag.firewallPrivateAllowed === false
            ? t('connect_lan_fw_no')
            : t('connect_lan_fw_unknown'),
        cls: diag.firewallPrivateAllowed === true
          ? 'ksk-diag-val-ok'
          : diag.firewallPrivateAllowed === false
            ? 'ksk-diag-val-warn'
            : ''
      }
    ];

    rows.forEach(r => {
      const row = document.createElement('div');
      row.className = 'ksk-diag-row';
      const lbl = document.createElement('span');
      lbl.textContent = r.label;
      const val = document.createElement('span');
      val.className = `ksk-diag-val ${r.cls}`.trim();
      val.textContent = r.val;
      row.appendChild(lbl);
      row.appendChild(val);
      wrap.appendChild(row);
    });
  }

  async function onAdapterSelected(e) {
    const ip = e.target.value;
    try {
      const r = await fetch('/api/lan-adapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
      await refreshConnectModal();
      window.dispatchEvent(new CustomEvent('ksk-lan-changed'));
      showToast(t('connect_lan_adapter_saved'));
    } catch (err) {
      showToast((err && err.message) ? err.message : t('connect_lan_err_desc'));
    }
  }

  async function generatePairCode() {
    const btn = document.getElementById('ksk-pair-gen-btn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('btn-loading');
    try {
      const r = await fetch('/api/lan-pair-code', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
      const wrap = document.getElementById('ksk-pair-code-wrap');
      const codeEl = document.getElementById('ksk-pair-code-val');
      const raw = String(d.code || '');
      if (codeEl) codeEl.textContent = raw.length === 6 ? `${raw.slice(0, 3)} ${raw.slice(3)}` : raw;
      if (wrap) wrap.classList.remove('hidden');
      _pairExpiresAt = Number(d.expiresAt) || (Date.now() + 120000);
      clearPairTimer();
      updatePairTimerUI();
      _pairTimer = setInterval(updatePairTimerUI, 1000);
    } catch (err) {
      showToast((err && err.message) ? err.message : t('connect_lan_err_desc'));
    } finally {
      btn.disabled = false;
      btn.classList.remove('btn-loading');
    }
  }

  async function runLanTest() {
    const btn = document.getElementById('ksk-lan-test-btn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('btn-loading');
    try {
      const r = await fetch('/api/lan-test', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
      renderNetBanner(d);
      renderDiagResult(d);
      renderLanLogs(d.recentLogs || []);
    } catch (err) {
      showToast((err && err.message) ? err.message : t('connect_lan_err_desc'));
    } finally {
      btn.disabled = false;
      btn.classList.remove('btn-loading');
    }
  }

  function copyShortPairUrl() {
    if (!_shortPairUrl) {
      showToast(t('connect_lan_need_enable'));
      return;
    }
    copyText(_shortPairUrl).then((ok) => {
      showToast(ok ? t('connect_lan_copied') : 'Gagal menyalin URL.');
    });
  }

  function showConnectState(state) {
    const map = {
      loading: 'ksk-connect-loading',
      off: 'ksk-connect-off',
      on: 'ksk-connect-on',
      error: 'ksk-connect-error'
    };
    Object.entries(map).forEach(([key, id]) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('hidden', key !== state);
    });
  }

  async function waitForLanReady(fetcher, retries = 8, delayMs = 250) {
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

  async function renderConnectQR(url) {
    const target = document.getElementById('ksk-qr-target');
    if (!target) return;
    target.replaceChildren();
    try {
      await ensureQrCodeLib();
      if (typeof window.QRCode === 'undefined') throw new Error('QR library unavailable');
      new window.QRCode(target, {
        text: url, width: 180, height: 180,
        colorDark: '#000000', colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.L
      });
    } catch {
      const fallback = document.createElement('div');
      fallback.className = 'ksk-qr-fallback';
      fallback.textContent = t('connect_lan_qr_fallback');
      target.appendChild(fallback);
    }
  }

  async function refreshConnectModal() {
    if (!isLoopbackHost()) return;
    injectConnectModal();
    showConnectState('loading');
    try {
      const [ipRes, lanRes, diagRes] = await Promise.all([
        fetch('/api/local-ip'),
        fetch('/api/lan-token'),
        fetch('/api/lan-diagnostics')
      ]);
      if (!lanRes.ok) throw new Error('HTTP ' + lanRes.status);
      const ipD = ipRes.ok ? await ipRes.json() : { ip: '127.0.0.1', port: 3000, adapters: [] };
      const lanD = await lanRes.json();
      const diagD = diagRes.ok ? await diagRes.json() : null;
      if (!lanD.enabled || !lanD.token) {
        _phoneUrl = '';
        _shortPairUrl = '';
        clearPairTimer();
        showConnectState('off');
        return;
      }
      const base = `http://${ipD.ip}:${ipD.port}`;
      _phoneUrl = `${base}/api/lan-auth?token=${encodeURIComponent(lanD.token)}&redirect=/deck.html`;
      _shortPairUrl = `${base}/pair`;
      const disp = document.getElementById('ksk-phone-url-disp');
      if (disp) disp.textContent = _phoneUrl;
      const shortDisp = document.getElementById('ksk-pair-short-url');
      if (shortDisp) shortDisp.textContent = _shortPairUrl;
      renderAdaptersUI(ipD.adapters || (diagD && diagD.adapters) || [], ipD.ip, ipD.selectedIp || lanD.selectedIp);
      renderNetBanner(diagD);
      renderLanLogs(diagD ? diagD.recentLogs : []);
      await renderConnectQR(_phoneUrl);
      showConnectState('on');
    } catch (e) {
      _phoneUrl = '';
      const errEl = document.getElementById('ksk-connect-error-msg');
      if (errEl) errEl.textContent = e.message || t('connect_lan_err_desc');
      showConnectState('error');
    }
  }

  async function enableLanFromModal() {
    const btn = document.getElementById('ksk-connect-enable-btn');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('btn-loading');
    try {
      const r = await fetch('/api/lan-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true })
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) throw new Error(d.error || 'HTTP ' + r.status);
      await waitForLanReady(async () => {
        const lr = await fetch('/api/lan-token');
        if (!lr.ok) return null;
        const d = await lr.json();
        return d.enabled && d.token ? d : null;
      });
      await refreshConnectModal();
      window.dispatchEvent(new CustomEvent('ksk-lan-changed'));
      showToast(t('connect_lan_enabled_toast'));
    } catch (e) {
      showToast((e && e.message) ? e.message : t('connect_lan_err_desc'));
    } finally {
      btn.disabled = false;
      btn.classList.remove('btn-loading');
    }
  }

  function copyPhoneUrl() {
    if (!_phoneUrl) {
      showToast(t('connect_lan_need_enable'));
      return;
    }
    copyText(_phoneUrl).then((ok) => {
      showToast(ok ? t('connect_lan_copied') : 'Gagal menyalin URL.');
    });
  }

  function openConnect() {
    if (!isLoopbackHost()) return;
    injectConnectModal();
    const dlg = document.getElementById('ksk-connect-modal');
    if (dlg && typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
      refreshConnectModal();
    }
  }

  function closeConnect() {
    clearPairTimer();
    document.getElementById('ksk-connect-modal')?.close();
  }

  function isConnectOpen() {
    return !!document.getElementById('ksk-connect-modal')?.open;
  }

  // ── Inject Shell ──────────────────────────────────────────────────
  function injectShell() {
    const sidebar = document.getElementById('ksk-sidebar');
    if (sidebar) sidebar.innerHTML = sidebarHTML();

    const topbar = document.getElementById('ksk-topbar');
    if (topbar) topbar.innerHTML = topbarHTML();

    if (!document.getElementById('ksk-onair-line')) {
      const line = document.createElement('div');
      line.id = 'ksk-onair-line';
      document.body.prepend(line);
    }

    injectConnectModal();
    bindEvents();
    renderStatus();
  }

  // ── Event Bindings ────────────────────────────────────────────────
  function bindEvents() {
    document.getElementById('ksk-burger')?.addEventListener('click', openSidebar);
    document.getElementById('ksk-sidebar-close')?.addEventListener('click', closeSidebar);
    document.getElementById('ksk-mask')?.addEventListener('click', closeSidebar);
    document.getElementById('ksk-theme-btn')?.addEventListener('click', toggleTheme);
    document.getElementById('ksk-obs-btn')?.addEventListener('click', e => {
      e.stopPropagation();
      toggleObs();
    });

    document.querySelectorAll('.ksk-lang-btn').forEach(btn => {
      btn.addEventListener('click', () => switchLang(btn.dataset.lang));
    });

    document.querySelectorAll('[data-ksk-connect]').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        if (window.innerWidth < 900) closeSidebar();
        openConnect();
      });
    });

    document.querySelectorAll('[data-action]').forEach(el => {
      el.addEventListener('click', e => {
        e.preventDefault();
        const action = el.dataset.action;
        if (window.innerWidth < 900) closeSidebar();
        if (typeof window[action] === 'function') window[action]();
      });
    });

    document.querySelectorAll('[data-obs-copy]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        copyObsUrl(btn.dataset.obsCopy, btn);
      });
    });

    document.querySelectorAll('.ksk-obs-item').forEach(item => {
      item.addEventListener('click', () => {
        const path = item.dataset.obsPath;
        const btn = item.querySelector('.ksk-obs-copy-btn');
        copyObsUrl(path, btn);
      });
    });

    document.addEventListener('click', e => {
      if (_obsOpen && !e.target.closest('.ksk-obs-wrap')) closeObs();
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (_obsOpen) { closeObs(); return; }
        if (document.getElementById('ksk-sidebar')?.classList.contains('open')) {
          closeSidebar();
        }
      }
    });
  }

  // ── Shared Local Mic Engine for Avatar Studio (loopback-only, lazy) ──
  const AV_MIC_ACTIVE_KEY = 'ksk_av_local_mic_active';
  let _avMicStream = null;
  let _avMicCtx = null;
  let _avMicSrc = null;
  let _avMicAnalyser = null;
  let _avMicTimer = null;
  let _avMicState = 'stopped';
  let _avMicDeviceId = '';
  let _avMicSeq = 0;
  let _avMicGuardsBound = false;
  let _avMicResumeBound = false;

  function unbindAvMicGestureResume() {
    if (!_avMicResumeBound || typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
    _avMicResumeBound = false;
    window.removeEventListener('pointerdown', onAvMicGestureResume);
    window.removeEventListener('keydown', onAvMicGestureResume);
  }

  function onAvMicGestureResume() {
    if (_avMicCtx && _avMicCtx.state === 'suspended' && typeof _avMicCtx.resume === 'function') {
      try { _avMicCtx.resume().catch(() => {}); } catch {}
    }
    if (!_avMicCtx || _avMicCtx.state === 'running') {
      unbindAvMicGestureResume();
    }
  }

  function bindAvMicGestureResume() {
    if (_avMicResumeBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    _avMicResumeBound = true;
    window.addEventListener('pointerdown', onAvMicGestureResume);
    window.addEventListener('keydown', onAvMicGestureResume);
  }

  function emitAvMicStatus(state, extra) {
    _avMicState = state;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('ksk-avatar-mic-status', {
        detail: {
          state,
          active: Boolean(_avMicStream && state === 'active'),
          deviceId: _avMicDeviceId,
          ...(extra || {}),
        },
      }));
    }
  }

  function stopAvMic(opts) {
    const userStopped = Boolean(opts && opts.userStopped);
    const keepState = Boolean(opts && opts.keepState);
    if (!keepState || userStopped) {
      _avMicSeq++;
    }
    unbindAvMicGestureResume();
    if (_avMicTimer) {
      clearInterval(_avMicTimer);
      _avMicTimer = null;
    }
    if (_avMicSrc) {
      try { _avMicSrc.disconnect(); } catch {}
      _avMicSrc = null;
    }
    if (_avMicAnalyser) {
      try { _avMicAnalyser.disconnect(); } catch {}
      _avMicAnalyser = null;
    }
    if (_avMicStream) {
      try {
        _avMicStream.getTracks().forEach(track => {
          try { track.stop(); } catch {}
        });
      } catch {}
      _avMicStream = null;
    }
    if (_avMicCtx) {
      try { _avMicCtx.close().catch(() => {}); } catch {}
      _avMicCtx = null;
    }
    if (userStopped && typeof localStorage !== 'undefined') {
      try { localStorage.removeItem(AV_MIC_ACTIVE_KEY); } catch {}
    }
    if (!keepState) {
      emitAvMicStatus('stopped');
    }
  }

  function bindAvMicGuards() {
    if (_avMicGuardsBound) return;
    _avMicGuardsBound = true;
    const s = window.socket || (typeof io === 'function' ? (window.socket = io()) : null);
    if (s && typeof s.on === 'function') {
      s.on('perf-settings-updated', (cfg) => {
        if (cfg && cfg.avatar !== true) stopAvMic({ userStopped: true });
      });
      s.on('avatar-settings-updated', (cfg) => {
        if (!cfg || typeof cfg !== 'object') return;
        if (cfg.perfEnabled !== true || cfg.voiceSource !== 'local-mic') {
          stopAvMic({ userStopped: true });
          return;
        }
        const nextDev = typeof cfg.localMicDeviceId === 'string' ? cfg.localMicDeviceId : '';
        if (_avMicStream && _avMicState === 'active' && nextDev !== _avMicDeviceId) {
          startAvMic(nextDev);
        }
      });
      s.on('avatar-state', (st) => {
        if (!st || typeof st !== 'object') return;
        if (st.enabled !== true || (st.voiceSource && st.voiceSource !== 'local-mic')) {
          stopAvMic({ userStopped: true });
        }
      });
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', () => stopAvMic({ userStopped: false, keepState: true }));
      window.addEventListener('beforeunload', () => stopAvMic({ userStopped: false, keepState: true }));
    }
  }

  async function startAvMic(deviceId) {
    if (!isLoopbackHost()) return { ok: false, reason: 'lan' };
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      emitAvMicStatus('error', { reason: 'unsupported' });
      return { ok: false, reason: 'unsupported' };
    }
    bindAvMicGuards();
    const mySeq = ++_avMicSeq;
    const wantedId = typeof deviceId === 'string' ? deviceId.trim() : '';
    let resolvedId = wantedId;
    stopAvMic({ userStopped: false, keepState: true });
    try {
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: wantedId ? { exact: wantedId } : undefined,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (err) {
        if (mySeq !== _avMicSeq) return { ok: false, reason: 'superseded' };
        if (wantedId && (err && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError'))) {
          resolvedId = '';
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
        } else {
          throw err;
        }
      }
      if (mySeq !== _avMicSeq) {
        try { stream.getTracks().forEach(t => { try { t.stop(); } catch {} }); } catch {}
        return { ok: false, reason: 'superseded' };
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { await ctx.resume(); } catch {}
      }
      if (mySeq !== _avMicSeq) {
        try { stream.getTracks().forEach(t => { try { t.stop(); } catch {} }); } catch {}
        try { ctx.close().catch(() => {}); } catch {}
        return { ok: false, reason: 'superseded' };
      }
      const srcNode = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.45;
      srcNode.connect(analyser);

      _avMicStream = stream;
      _avMicCtx = ctx;
      _avMicSrc = srcNode;
      _avMicAnalyser = analyser;
      _avMicDeviceId = resolvedId;
      if (ctx.state === 'suspended') {
        bindAvMicGestureResume();
      }
      if (typeof localStorage !== 'undefined') {
        try { localStorage.setItem(AV_MIC_ACTIVE_KEY, '1'); } catch {}
      }

      const buf = new Float32Array(analyser.fftSize);
      const sock = window.socket || (typeof io === 'function' ? (window.socket = io()) : null);
      _avMicTimer = setInterval(() => {
        if (!_avMicAnalyser || !_avMicStream) {
          stopAvMic({ userStopped: false });
          return;
        }
        if (_avMicCtx && _avMicCtx.state === 'suspended') {
          if (typeof _avMicCtx.resume === 'function') {
            try { _avMicCtx.resume().catch(() => {}); } catch {}
          }
          bindAvMicGestureResume();
          return;
        }
        _avMicAnalyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);
        const db = rms > 0.0001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        const level = Math.max(0, Math.min(1, (db + 60) / 60));
        if (sock && typeof sock.emit === 'function') {
          sock.emit('avatar-voice-input', { db, level });
        }
      }, 40);

      emitAvMicStatus('active', { fallbackDefault: wantedId !== '' && resolvedId === '' });
      return { ok: true, deviceId: resolvedId };
    } catch {
      if (mySeq !== _avMicSeq) return { ok: false, reason: 'superseded' };
      stopAvMic({ userStopped: true, keepState: true });
      emitAvMicStatus('error', { reason: 'denied' });
      return { ok: false, reason: 'denied' };
    }
  }

  async function autoResumeAvMic() {
    if (!isLoopbackHost()) return;
    if (typeof localStorage === 'undefined') return;
    let shouldResume = false;
    try { shouldResume = localStorage.getItem(AV_MIC_ACTIVE_KEY) === '1'; } catch {}
    if (!shouldResume) return;
    bindAvMicGuards();
    try {
      const r = await fetch('/api/avatar/settings');
      if (!r.ok) return;
      const s = await r.json();
      if (!s || s.perfEnabled !== true || s.voiceSource !== 'local-mic') {
        try { localStorage.removeItem(AV_MIC_ACTIVE_KEY); } catch {}
        return;
      }
      let devId = typeof s.localMicDeviceId === 'string' ? s.localMicDeviceId : '';
      if (!devId) {
        try {
          const ar = await fetch('/api/audio-settings');
          if (ar.ok) {
            const ad = await ar.json();
            if (ad && typeof ad.inputDeviceId === 'string') devId = ad.inputDeviceId;
          }
        } catch {}
      }
      await startAvMic(devId);
    } catch {}
  }

  // ── Public Init ───────────────────────────────────────────────────
  async function init(activePage) {
    _activePage = activePage || 'dashboard';
    document.body.classList.toggle('lan-mode', !isLoopbackHost());
    initTheme();
    const saved = localStorage.getItem(LANG_KEY) || 'id';
    await loadLang(saved);
    injectShell();
    applyPageStrings();
    initTikTokStatus();
    autoResumeAvMic();
  }

  window.openConnect = openConnect;

  return {
    init,
    switchLang,
    t,
    applyPageStrings,
    openSidebar,
    closeSidebar,
    toggleTheme,
    openConnect,
    closeConnect,
    refreshConnectModal,
    isConnectOpen,
    copyText,
    avatarMic: {
      start: startAvMic,
      stop: stopAvMic,
      isActive: () => Boolean(_avMicStream && _avMicState === 'active'),
      getStatus: () => ({
        active: Boolean(_avMicStream && _avMicState === 'active'),
        state: _avMicState,
        deviceId: _avMicDeviceId,
      }),
    },
  };
})();
