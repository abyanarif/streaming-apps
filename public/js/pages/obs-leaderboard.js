/* obs-leaderboard.js — TikTok Top Like & Top Gift OBS overlay controller & DOM renderer */

(function (root) {
  'use strict';

  const ALLOWED_THEMES = ['bersih', 'neon', 'tegas', 'radio', 'paketdata', 'retro', 'cozy', 'karcis'];
  const ALLOWED_MODES = ['both', 'rotate', 'likes', 'gifts'];

  const DEFAULT_BOARD_SETTINGS = {
    enabled: true,
    theme: 'bersih',
    topCount: 5,
    showTotal: true,
    showAvatar: false,
    hideEmpty: false,
    opacity: 0.88,
    fontSize: 14,
    title: 'Top Like'
  };

  const DEFAULT_SETTINGS = {
    enabled: true,
    theme: 'bersih',
    displayMode: 'both',
    topCount: 5,
    rotateSeconds: 8,
    showTotal: true,
    showAvatar: false,
    hideEmpty: false,
    opacity: 0.88,
    fontSize: 14,
    titleLikes: 'Top Like',
    titleGifts: 'Top Gift',
    likes: { ...DEFAULT_BOARD_SETTINGS, title: 'Top Like' },
    gifts: { ...DEFAULT_BOARD_SETTINGS, title: 'Top Gift' }
  };

  function resolveModeFromPathname(pathname) {
    const p = String(pathname || '').toLowerCase();
    if (p === '/obs-top-like' || p === '/obs-top-like.html') return 'likes';
    if (p === '/obs-top-gift' || p === '/obs-top-gift.html') return 'gifts';
    return null;
  }

  function formatCompactNumber(val) {
    const n = Math.max(0, Math.floor(Number(val) || 0));
    if (n >= 1000000) return `${(n / 1000000).toFixed(n >= 10000000 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (n >= 10000) return `${(n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '')}K`;
    return n.toLocaleString('id-ID');
  }

  function sanitizeBoard(raw, fallback, defaultTitle) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_BOARD_SETTINGS;

    const theme = ALLOWED_THEMES.includes(src.theme)
      ? src.theme
      : (ALLOWED_THEMES.includes(fb.theme) ? fb.theme : DEFAULT_BOARD_SETTINGS.theme);

    const rawTop = Number(src.topCount);
    const topCount = Number.isFinite(rawTop)
      ? Math.max(1, Math.min(10, Math.round(rawTop)))
      : (Number.isFinite(Number(fb.topCount)) ? Math.max(1, Math.min(10, Math.round(Number(fb.topCount)))) : 5);

    const rawOp = Number(src.opacity);
    const opacity = Number.isFinite(rawOp)
      ? Math.round(Math.max(0.3, Math.min(1, rawOp)) * 100) / 100
      : (Number.isFinite(Number(fb.opacity)) ? Math.round(Math.max(0.3, Math.min(1, Number(fb.opacity))) * 100) / 100 : 0.88);

    const rawFs = Number(src.fontSize);
    const fontSize = Number.isFinite(rawFs)
      ? Math.max(11, Math.min(22, Math.round(rawFs)))
      : (Number.isFinite(Number(fb.fontSize)) ? Math.max(11, Math.min(22, Math.round(Number(fb.fontSize)))) : 14);

    const title = (typeof src.title === 'string' && src.title.trim())
      ? src.title.trim().slice(0, 40)
      : (fb.title || defaultTitle);

    return {
      enabled: src.enabled !== undefined ? !!src.enabled : (fb.enabled !== undefined ? !!fb.enabled : true),
      theme,
      topCount,
      showTotal: src.showTotal !== undefined ? !!src.showTotal : (fb.showTotal !== undefined ? !!fb.showTotal : true),
      showAvatar: src.showAvatar !== undefined ? !!src.showAvatar : !!fb.showAvatar,
      hideEmpty: src.hideEmpty !== undefined ? !!src.hideEmpty : !!fb.hideEmpty,
      opacity,
      fontSize,
      title
    };
  }

  function legacyBoardPatch(src, titleKey) {
    const patch = {};
    for (const key of ['theme', 'topCount', 'showTotal', 'showAvatar', 'hideEmpty', 'opacity', 'fontSize']) {
      if (src[key] !== undefined) patch[key] = src[key];
    }
    if (src[titleKey] !== undefined) patch.title = src[titleKey];
    return patch;
  }

  function sanitizeSettings(raw, fallback) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_SETTINGS;

    const theme = ALLOWED_THEMES.includes(src.theme)
      ? src.theme
      : (ALLOWED_THEMES.includes(fb.theme) ? fb.theme : DEFAULT_SETTINGS.theme);

    const displayMode = ALLOWED_MODES.includes(src.displayMode)
      ? src.displayMode
      : (ALLOWED_MODES.includes(fb.displayMode) ? fb.displayMode : DEFAULT_SETTINGS.displayMode);

    const rawTop = Number(src.topCount);
    const topCount = Number.isFinite(rawTop)
      ? Math.max(1, Math.min(10, Math.round(rawTop)))
      : (Number.isFinite(Number(fb.topCount)) ? Math.max(1, Math.min(10, Math.round(Number(fb.topCount)))) : 5);

    const rawRot = Number(src.rotateSeconds);
    const rotateSeconds = Number.isFinite(rawRot)
      ? Math.max(3, Math.min(60, Math.round(rawRot)))
      : (Number.isFinite(Number(fb.rotateSeconds)) ? Math.max(3, Math.min(60, Math.round(Number(fb.rotateSeconds)))) : 8);

    const rawOp = Number(src.opacity);
    const opacity = Number.isFinite(rawOp)
      ? Math.round(Math.max(0.3, Math.min(1, rawOp)) * 100) / 100
      : (Number.isFinite(Number(fb.opacity)) ? Math.round(Math.max(0.3, Math.min(1, Number(fb.opacity))) * 100) / 100 : 0.88);

    const rawFs = Number(src.fontSize);
    const fontSize = Number.isFinite(rawFs)
      ? Math.max(11, Math.min(22, Math.round(rawFs)))
      : (Number.isFinite(Number(fb.fontSize)) ? Math.max(11, Math.min(22, Math.round(Number(fb.fontSize)))) : 14);

    const likesFb = fb.likes && typeof fb.likes === 'object' ? fb.likes : DEFAULT_SETTINGS.likes;
    const giftsFb = fb.gifts && typeof fb.gifts === 'object' ? fb.gifts : DEFAULT_SETTINGS.gifts;

    const likes = src.likes && typeof src.likes === 'object'
      ? sanitizeBoard(src.likes, likesFb, 'Top Like')
      : sanitizeBoard(legacyBoardPatch(src, 'titleLikes'), likesFb, 'Top Like');
    const gifts = src.gifts && typeof src.gifts === 'object'
      ? sanitizeBoard(src.gifts, giftsFb, 'Top Gift')
      : sanitizeBoard(legacyBoardPatch(src, 'titleGifts'), giftsFb, 'Top Gift');

    return {
      enabled: src.enabled !== undefined ? !!src.enabled : !!fb.enabled,
      theme,
      displayMode,
      topCount,
      rotateSeconds,
      showTotal: src.showTotal !== undefined ? !!src.showTotal : !!fb.showTotal,
      showAvatar: src.showAvatar !== undefined ? !!src.showAvatar : !!fb.showAvatar,
      hideEmpty: src.hideEmpty !== undefined ? !!src.hideEmpty : !!fb.hideEmpty,
      opacity,
      fontSize,
      titleLikes: likes.title,
      titleGifts: gifts.title,
      likes,
      gifts
    };
  }

  function sanitizeOverrides(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      mode: ALLOWED_MODES.includes(src.mode) ? src.mode : null,
      theme: ALLOWED_THEMES.includes(src.theme) ? src.theme : null
    };
  }

  function normalizeLivePayload(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const rawLikes = src.likes && typeof src.likes === 'object' ? src.likes : {};
    const rawGifts = src.gifts && typeof src.gifts === 'object' ? src.gifts : {};
    return {
      scope: src.scope === 'likes' || src.scope === 'gifts' ? src.scope : 'all',
      likes: {
        totalLikes: Math.max(0, Number(rawLikes.totalLikes) || 0),
        topLikers: Array.isArray(rawLikes.topLikers) ? rawLikes.topLikers : []
      },
      gifts: {
        totalDiamonds: Math.max(0, Number(rawGifts.totalDiamonds) || 0),
        totalGifts: Math.max(0, Number(rawGifts.totalGifts) || 0),
        topGifters: Array.isArray(rawGifts.topGifters) ? rawGifts.topGifters : []
      }
    };
  }

  function hasAnyLiveData(data) {
    if (!data) return false;
    return data.likes.topLikers.length > 0 ||
      data.gifts.topGifters.length > 0 ||
      data.likes.totalLikes > 0 ||
      data.gifts.totalDiamonds > 0 ||
      data.gifts.totalGifts > 0;
  }

  function hasKindLiveData(data, kind) {
    if (!data) return false;
    if (kind === 'likes') return data.likes.topLikers.length > 0 || data.likes.totalLikes > 0;
    return data.gifts.topGifters.length > 0 || data.gifts.totalDiamonds > 0 || data.gifts.totalGifts > 0;
  }

  function createLeaderboardOverlayController(options) {
    const opts = options || {};
    const setTimer = typeof opts.setTimer === 'function' ? opts.setTimer : (fn, ms) => setInterval(fn, ms);
    const clearTimer = typeof opts.clearTimer === 'function' ? opts.clearTimer : (id) => clearInterval(id);
    const onRender = typeof opts.onRender === 'function' ? opts.onRender : () => {};
    const overrides = sanitizeOverrides(opts.overrides);

    let settings = sanitizeSettings(opts.initialSettings, DEFAULT_SETTINGS);
    let liveData = normalizeLivePayload(null);
    let testData = null;
    let testScope = 'all';
    let activeTab = 'likes';
    let rotateTimer = null;
    let prevRanks = { likes: new Map(), gifts: new Map() };

    function getEffectiveMode() {
      return overrides.mode || settings.displayMode;
    }

    function isBoardTestActive(kind) {
      return testData !== null && (testScope === 'all' || testScope === kind);
    }

    function getEligibleRotateKinds() {
      const list = [];
      for (const kind of ['likes', 'gifts']) {
        const boardCfg = settings[kind];
        if (!boardCfg.enabled) continue;
        const isTest = isBoardTestActive(kind);
        const rawEntries = kind === 'likes' ? (isTest ? testData.likes.topLikers : liveData.likes.topLikers) : (isTest ? testData.gifts.topGifters : liveData.gifts.topGifters);
        if (boardCfg.hideEmpty && !isTest && rawEntries.length === 0) continue;
        list.push(kind);
      }
      return list;
    }

    function stopRotation() {
      if (rotateTimer !== null) {
        clearTimer(rotateTimer);
        rotateTimer = null;
      }
    }

    function syncRotation() {
      stopRotation();
      if (!settings.enabled || getEffectiveMode() !== 'rotate') return;
      const eligible = getEligibleRotateKinds();
      if (eligible.length && !eligible.includes(activeTab)) {
        activeTab = eligible[0];
      }
      if (eligible.length < 2) return;
      rotateTimer = setTimer(() => {
        const curEligible = getEligibleRotateKinds();
        if (curEligible.length === 0) return;
        if (curEligible.length === 1) {
          if (activeTab !== curEligible[0]) {
            activeTab = curEligible[0];
            emitRender(true);
          }
          return;
        }
        const nextIdx = (curEligible.indexOf(activeTab) + 1) % curEligible.length;
        activeTab = curEligible[nextIdx];
        emitRender(true);
      }, settings.rotateSeconds * 1000);
    }

    function buildRows(kind, rawEntries, limit, scoreFn, detectBump) {
      const nextMap = new Map();
      const prevMap = prevRanks[kind];
      const rows = rawEntries.slice(0, limit).map((entry, idx) => {
        const rank = idx + 1;
        const id = String(entry.id || entry.uniqueId || entry.user || `row-${idx}`);
        const numericScore = scoreFn(entry);
        const prev = prevMap.get(id);
        const bumped = !!(detectBump && (!prev || prev.score < numericScore || prev.rank > rank));
        nextMap.set(id, { rank, score: numericScore });
        return {
          rank,
          id,
          user: String(entry.user || 'Anonymous'),
          avatarUrl: typeof entry.avatarUrl === 'string' ? entry.avatarUrl : '',
          scoreText: formatCompactNumber(numericScore),
          bumped
        };
      });
      if (detectBump) {
        prevRanks[kind] = nextMap;
      }
      return rows;
    }

    function buildSnapshot(isRotatingTransition) {
      const mode = getEffectiveMode();
      const fallbackTheme = overrides.theme || settings.likes.theme;
      const anyTest = testData !== null;

      if (!settings.enabled) {
        return {
          hidden: true,
          theme: fallbackTheme,
          displayMode: mode,
          activeTab,
          isTest: anyTest,
          entering: false,
          showDots: false,
          settings: { ...settings, likes: { ...settings.likes }, gifts: { ...settings.gifts } },
          panels: []
        };
      }

      let kinds;
      let showDots = false;
      if (mode === 'both') {
        kinds = ['likes', 'gifts'];
      } else if (mode === 'rotate') {
        const eligible = getEligibleRotateKinds();
        if (eligible.length === 0) {
          kinds = [];
        } else {
          if (!eligible.includes(activeTab)) activeTab = eligible[0];
          kinds = [activeTab];
          showDots = eligible.length >= 2;
        }
      } else {
        kinds = [mode];
      }

      const panels = [];
      for (let i = 0; i < kinds.length; i++) {
        const kind = kinds[i];
        const isLikes = kind === 'likes';
        const boardCfg = isLikes ? settings.likes : settings.gifts;
        if (!boardCfg.enabled) continue;

        const isTest = isBoardTestActive(kind);
        const source = isTest ? testData : liveData;
        const rawEntries = isLikes ? source.likes.topLikers : source.gifts.topGifters;
        if (boardCfg.hideEmpty && !isTest && rawEntries.length === 0) {
          continue;
        }
        const totalNum = isLikes ? source.likes.totalLikes : source.gifts.totalDiamonds;
        const scoreFn = isLikes
          ? (e) => Math.max(0, Math.floor(Number(e.likes) || 0))
          : (e) => {
            const d = Math.max(0, Math.floor(Number(e.diamonds) || 0));
            return d > 0 ? d : Math.max(0, Math.floor(Number(e.giftCount) || 0));
          };
        const unitLabel = isLikes
          ? ''
          : (rawEntries.some(e => (Number(e.diamonds) || 0) > 0) ? ' koin' : ' gift');
        const rows = buildRows(kind, rawEntries, boardCfg.topCount, scoreFn, !isTest && !isRotatingTransition).map(r => ({
          ...r,
          scoreText: unitLabel ? `${r.scoreText}${unitLabel}` : r.scoreText
        }));

        panels.push({
          kind,
          theme: overrides.theme || boardCfg.theme,
          opacity: boardCfg.opacity,
          fontSize: boardCfg.fontSize,
          showAvatar: !!boardCfg.showAvatar,
          isTest,
          title: boardCfg.title,
          totalText: boardCfg.showTotal ? formatCompactNumber(totalNum) : '',
          totalSuffix: isLikes ? 'like' : 'koin',
          rows,
          emptyText: isLikes ? 'Belum ada like masuk' : 'Belum ada gift masuk'
        });
      }

      return {
        hidden: panels.length === 0,
        theme: panels[0] ? panels[0].theme : fallbackTheme,
        displayMode: mode,
        activeTab,
        isTest: panels.some(p => p.isTest),
        entering: !!isRotatingTransition,
        showDots,
        settings: { ...settings, likes: { ...settings.likes }, gifts: { ...settings.gifts } },
        panels
      };
    }

    function emitRender(isRotatingTransition) {
      onRender(buildSnapshot(!!isRotatingTransition));
    }

    function setSettings(nextSettings) {
      settings = sanitizeSettings(nextSettings, settings);
      syncRotation();
      emitRender(false);
    }

    function setLiveData(payload) {
      const normalized = normalizeLivePayload(payload);
      liveData = normalized;
      if (testData !== null) {
        if (testScope === 'all' && hasAnyLiveData(normalized)) {
          testData = null;
          testScope = 'all';
        } else if (testScope !== 'all' && hasKindLiveData(normalized, testScope)) {
          testData = null;
          testScope = 'all';
        }
      }
      if (!hasKindLiveData(normalized, 'likes')) prevRanks.likes = new Map();
      if (!hasKindLiveData(normalized, 'gifts')) prevRanks.gifts = new Map();
      syncRotation();
      emitRender(false);
    }

    function setTestData(payload) {
      const normalized = normalizeLivePayload(payload);
      testData = normalized;
      testScope = normalized.scope;
      syncRotation();
      emitRender(false);
    }

    function clearTest() {
      testData = null;
      testScope = 'all';
      syncRotation();
      emitRender(false);
    }

    function getState() {
      const snap = buildSnapshot(false);
      return {
        settings: { ...settings, likes: { ...settings.likes }, gifts: { ...settings.gifts } },
        displayMode: getEffectiveMode(),
        theme: snap.theme,
        activeTab,
        isTest: testData !== null,
        testScope,
        snapshot: snap
      };
    }

    function destroy() {
      stopRotation();
    }

    syncRotation();
    emitRender(false);

    return {
      setSettings,
      setLiveData,
      setTestData,
      clearTest,
      getState,
      destroy
    };
  }

  function createSvgIcon(doc, className, paths) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < paths.length; i++) {
      const p = doc.createElementNS(svgNS, paths[i].tag || 'path');
      const attrs = paths[i];
      for (const k of Object.keys(attrs)) {
        if (k !== 'tag') p.setAttribute(k, attrs[k]);
      }
      svg.appendChild(p);
    }
    return svg;
  }

  function createKindIcon(doc, kind) {
    if (kind === 'likes') {
      return createSvgIcon(doc, 'lb-header-icon', [
        { d: 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5' }
      ]);
    }
    return createSvgIcon(doc, 'lb-header-icon', [
      { tag: 'rect', x: '3', y: '8', width: '18', height: '4', rx: '1' },
      { d: 'M12 8v13' },
      { d: 'M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7' },
      { d: 'M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5' }
    ]);
  }

  function createCrownIcon(doc) {
    return createSvgIcon(doc, 'lb-rank-crown', [
      { d: 'M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z' },
      { d: 'M5 21h14' }
    ]);
  }

  function renderLeaderboardDom(rootEl, viewModel, opts) {
    if (!rootEl || !viewModel) return;
    const cfg = opts || {};
    const doc = cfg.doc || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const avatarHelper = cfg.avatarHelper || (typeof root !== 'undefined' && root.KSKChatAvatar) || null;

    rootEl.setAttribute('data-mode', viewModel.displayMode || 'both');
    rootEl.classList.toggle('is-hidden', !!viewModel.hidden);
    rootEl.classList.toggle('is-single', viewModel.panels.length === 1);

    if (viewModel.hidden) {
      rootEl.replaceChildren();
      return;
    }

    const grid = doc.createElement('div');
    grid.className = 'lb-grid';

    for (let p = 0; p < viewModel.panels.length; p++) {
      const panelData = viewModel.panels[p];
      const panelTheme = panelData.theme || viewModel.theme || 'bersih';
      const panelAlpha = Number.isFinite(Number(panelData.opacity)) ? Number(panelData.opacity) : 0.88;
      const panelFs = Number.isFinite(Number(panelData.fontSize)) ? Number(panelData.fontSize) : 14;
      const showAvatar = panelData.showAvatar !== undefined ? !!panelData.showAvatar : !!viewModel.settings?.showAvatar;
      const isTestPanel = panelData.isTest !== undefined ? !!panelData.isTest : !!viewModel.isTest;

      const section = doc.createElement('section');
      section.className = 'lb-panel' + (viewModel.entering ? ' is-entering' : '');
      section.setAttribute('data-kind', panelData.kind);
      section.setAttribute('data-theme', panelTheme);
      section.style.setProperty('--ov-alpha', String(panelAlpha));
      section.style.setProperty('--lb-font-size', `${panelFs}px`);

      const header = doc.createElement('div');
      header.className = 'lb-header';
      header.appendChild(createKindIcon(doc, panelData.kind));

      const title = doc.createElement('h2');
      title.className = 'lb-title';
      title.textContent = panelData.title;
      header.appendChild(title);

      if (isTestPanel) {
        const testPill = doc.createElement('span');
        testPill.className = 'lb-test-pill';
        testPill.textContent = 'TES';
        header.appendChild(testPill);
      }

      if (panelData.totalText) {
        const total = doc.createElement('span');
        total.className = 'lb-total';
        total.textContent = `${panelData.totalText} ${panelData.totalSuffix}`;
        header.appendChild(total);
      }

      if (viewModel.displayMode === 'rotate' && viewModel.showDots !== false) {
        const dots = doc.createElement('span');
        dots.className = 'lb-dots';
        dots.setAttribute('aria-hidden', 'true');
        const dotL = doc.createElement('span');
        dotL.className = 'lb-dot' + (viewModel.activeTab === 'likes' ? ' is-active' : '');
        const dotG = doc.createElement('span');
        dotG.className = 'lb-dot' + (viewModel.activeTab === 'gifts' ? ' is-active' : '');
        dots.append(dotL, dotG);
        header.appendChild(dots);
      }

      section.appendChild(header);

      if (!panelData.rows.length) {
        const empty = doc.createElement('div');
        empty.className = 'lb-empty';
        empty.textContent = panelData.emptyText;
        section.appendChild(empty);
      } else {
        const list = doc.createElement('ol');
        list.className = 'lb-list';

        for (let r = 0; r < panelData.rows.length; r++) {
          const item = panelData.rows[r];
          const li = doc.createElement('li');
          li.className = 'lb-row' +
            (item.rank === 1 ? ' is-top1' : '') +
            (item.bumped ? ' is-bumped' : '');

          const rankEl = doc.createElement('span');
          rankEl.className = 'lb-rank' + (item.rank <= 3 ? ` is-r${item.rank}` : '');
          if (item.rank === 1) {
            rankEl.appendChild(createCrownIcon(doc));
            rankEl.setAttribute('aria-label', '#1');
          } else {
            rankEl.textContent = String(item.rank);
          }
          li.appendChild(rankEl);

          if (showAvatar) {
            const avi = doc.createElement('span');
            avi.className = 'lb-avatar';
            if (avatarHelper && typeof avatarHelper.mountChatAvatar === 'function') {
              avatarHelper.mountChatAvatar({
                containerEl: avi,
                initial: item.user,
                url: item.avatarUrl,
                enabled: true,
                isTest: isTestPanel,
                doc
              });
            } else {
              const ini = doc.createElement('span');
              ini.className = 'avatar-initial';
              ini.textContent = String(item.user || '?').charAt(0).toUpperCase() || '?';
              avi.appendChild(ini);
            }
            li.appendChild(avi);
          }

          const userEl = doc.createElement('span');
          userEl.className = 'lb-user';
          userEl.textContent = item.user;
          li.appendChild(userEl);

          const scoreEl = doc.createElement('span');
          scoreEl.className = 'lb-score';
          scoreEl.textContent = item.scoreText;
          li.appendChild(scoreEl);

          list.appendChild(li);
        }

        section.appendChild(list);
      }

      grid.appendChild(section);
    }

    rootEl.replaceChildren(grid);
  }

  function mountBrowserOverlay() {
    if (typeof document === 'undefined' || !document.body || !document.body.classList.contains('obs-lb-page')) {
      return;
    }
    const rootEl = document.getElementById('lb-root');
    if (!rootEl) return;

    const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
    const overrides = {
      mode: params.get('mode') || resolveModeFromPathname(typeof location !== 'undefined' ? location.pathname : ''),
      theme: params.get('theme')
    };

    const ctrl = createLeaderboardOverlayController({
      overrides,
      onRender(vm) {
        renderLeaderboardDom(rootEl, vm);
      }
    });

    async function syncInitial() {
      try {
        const [setRes, lbRes] = await Promise.all([
          fetch('/api/tiktok/settings'),
          fetch('/api/tiktok/leaderboard')
        ]);
        if (setRes.ok) {
          const s = await setRes.json();
          if (s && s.leaderboardOverlay) ctrl.setSettings(s.leaderboardOverlay);
        }
        if (lbRes.ok) {
          ctrl.setLiveData(await lbRes.json());
        }
      } catch {}
    }

    syncInitial();

    if (typeof io === 'function') {
      const socket = io();
      socket.on('tiktok-settings-updated', s => {
        if (s && s.leaderboardOverlay) ctrl.setSettings(s.leaderboardOverlay);
      });
      socket.on('tiktok-leaderboard', payload => {
        ctrl.setLiveData(payload);
      });
      socket.on('tiktok-leaderboard-test', payload => {
        ctrl.setTestData(payload);
      });
      socket.on('reconnect', () => {
        syncInitial();
      });
    }
  }

  const exportsObj = {
    ALLOWED_THEMES,
    ALLOWED_MODES,
    DEFAULT_BOARD_SETTINGS,
    DEFAULT_SETTINGS,
    resolveModeFromPathname,
    formatCompactNumber,
    createLeaderboardOverlayController,
    renderLeaderboardDom
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  if (root) {
    root.KSKLeaderboardRenderer = exportsObj;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountBrowserOverlay);
    } else {
      mountBrowserOverlay();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
