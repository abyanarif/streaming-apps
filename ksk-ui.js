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
  };

  // ── State ─────────────────────────────────────────────────────────
  let _lang = {};
  let _langCode = 'id';
  let _activePage = 'dashboard';
  let _theme = 'dark';
  let _ttState = 'offline';
  let _ttViewers = 0;
  let _ttStatusBound = false;
  let _obsOpen = false;

  const LANG_KEY = 'ksk_lang';
  const THEME_KEY = 'ksk_theme';

  // ── Page config ───────────────────────────────────────────────────
  const PAGES = [
    { key: 'dashboard',  href: '/',                i18n: 'nav_dashboard',   icon: I.home },
    { key: 'customdeck', href: '/customdeck.html', i18n: 'nav_custom_deck', icon: I.pencil },
    { key: 'deck',       href: '/deck.html',       i18n: 'nav_deck_view',   icon: I.grid },
    { key: 'soundboard', href: '/soundboard.html', i18n: 'nav_soundboard',  icon: I.volume },
    { key: 'tiktok',     href: '/tiktok.html',     i18n: 'nav_tiktok_live', icon: I.tiktok },
  ];

  const OBS_ITEMS = [
    { path: 'obs.html',       i18nName: 'shell_obs_meme',   i18nDesc: 'shell_obs_meme_desc',   icon: I.monitor },
    { path: 'obs-chat.html',  i18nName: 'shell_obs_chat',   i18nDesc: 'shell_obs_chat_desc',   icon: I.msgCircle },
    { path: 'obs-alerts.html',i18nName: 'shell_obs_alerts', i18nDesc: 'shell_obs_alerts_desc', icon: I.bell },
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

  // ── TikTok Status ────────────────────────────────────────────────
  function initTikTokStatus() {
    const s = window.socket || (typeof io === 'function' ? (window.socket = io()) : null);
    if (s && !_ttStatusBound) {
      _ttStatusBound = true;
      s.on('tiktok-status', onTikTokStatus);
      s.on('tiktok-viewers', d => {
        const count = Number(d && (d.count ?? d.viewers ?? d.viewerCount));
        if (Number.isFinite(count)) {
          _ttViewers = count;
          renderStatus();
        }
      });
    }
    fetch('/api/tiktok/status').then(r => r.json()).then(d => {
      if (d) onTikTokStatus(d);
    }).catch(() => {});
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
    renderStatus();
  }

  function renderStatus() {
    const pill = document.getElementById('ksk-status');
    if (!pill) return;
    pill.setAttribute('data-state', _ttState);

    const txt = pill.querySelector('.ksk-status-text');
    if (!txt) return;

    switch (_ttState) {
      case 'live':
        txt.textContent = `${t('shell_live')} · ${_ttViewers} ${t('shell_viewers')}`;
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
    if (line) line.classList.toggle('live', _ttState === 'live');

    const ttNav = document.querySelector('.ksk-nav-item[data-page="tiktok"]');
    if (ttNav) ttNav.classList.toggle('ksk-tt-live', _ttState === 'live');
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

  function copyObsUrl(path, btnEl) {
    const url = `${location.protocol}//${location.host}/${path}`;
    navigator.clipboard.writeText(url).then(() => {
      if (btnEl) {
        btnEl.innerHTML = I.check;
        btnEl.classList.add('copied');
        setTimeout(() => {
          btnEl.innerHTML = I.copy;
          btnEl.classList.remove('copied');
        }, 1500);
      }
    }).catch(() => {});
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

    const connectItem = _activePage === 'dashboard'
      ? `<a class="ksk-nav-item" data-action="openConnect" role="button" aria-label="${t('nav_connect_phone')}">
          <span class="ksk-nav-icon">${I.phone}</span>
          <span class="ksk-nav-label">${t('nav_connect_phone')}</span>
          <span class="ksk-tooltip">${t('nav_connect_phone')}</span>
        </a>`
      : '';

    const kdHref = _activePage === 'dashboard' ? '#' : '/';
    const kdAction = _activePage === 'dashboard' ? ' data-action="openKDSetup"' : '';
    const kdItem = `<a href="${kdHref}" class="ksk-nav-item"${kdAction} role="button" aria-label="${t('nav_kd_counter')}">
      <span class="ksk-nav-icon">${I.gamepad}</span>
      <span class="ksk-nav-label">${t('nav_kd_counter')}</span>
      <span class="ksk-tooltip">${t('nav_kd_counter')}</span>
    </a>`;

    const aboutHref = _activePage === 'dashboard' ? '#' : '/';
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

    const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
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

  // ── Public Init ───────────────────────────────────────────────────
  async function init(activePage) {
    _activePage = activePage || 'dashboard';
    initTheme();
    const saved = localStorage.getItem(LANG_KEY) || 'id';
    await loadLang(saved);
    injectShell();
    applyPageStrings();
    initTikTokStatus();
  }

  return { init, switchLang, t, applyPageStrings, openSidebar, closeSidebar, toggleTheme };
})();
