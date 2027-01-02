/* obs-subathon.js — Animated OBS Subathon Timer controller & DOM renderer */

(function (root) {
  'use strict';

  const DEFAULT_OVERLAY = {
    theme: 'bersih',
    title: 'SUBATHON',
    opacity: 0.9,
    fontSize: 48,
    showDonor: true,
    showStatus: true,
    lowTimeWarnSec: 300
  };

  function formatHMS(ms) {
    const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatAmountLabel(addition) {
    if (!addition || typeof addition !== 'object') return '';
    if (addition.source === 'tiktok-gift') {
      const coins = Math.max(0, Math.floor(Number(addition.amount) || 0)).toLocaleString('id-ID');
      return addition.giftName ? `${addition.giftName} (${coins} koin)` : `${coins} koin`;
    }
    if (addition.source === 'saweria' || addition.source === 'sociabuzz') {
      const idr = Math.max(0, Math.floor(Number(addition.amount) || 0)).toLocaleString('id-ID');
      return `Rp${idr}`;
    }
    return '';
  }

  function formatDelta(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `+${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function createSubathonOverlayController(options) {
    const opts = options || {};
    const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : () => Date.now();
    const previewMode = opts.previewMode === true;

    let state = {
      status: 'idle',
      remainingMs: 3600000,
      endAtMs: null,
      settings: {
        enabled: previewMode,
        overlay: { ...DEFAULT_OVERLAY }
      }
    };
    let clockOffsetMs = 0; // serverNow - localNow
    let rollAnim = null;   // { fromMs, toMs, startAt, durationMs }

    function getOverlayCfg() {
      const ov = state.settings && state.settings.overlay && typeof state.settings.overlay === 'object'
        ? state.settings.overlay
        : DEFAULT_OVERLAY;
      return {
        ...DEFAULT_OVERLAY,
        ...ov
      };
    }

    function getLiveRemainingMs(localNow) {
      const now = localNow !== undefined ? localNow : nowFn();
      if (rollAnim) {
        const t = Math.min(1, Math.max(0, (now - rollAnim.startAt) / rollAnim.durationMs));
        const eased = 1 - Math.pow(1 - t, 3);
        const val = rollAnim.fromMs + (rollAnim.toMs - rollAnim.fromMs) * eased;
        if (t >= 1) rollAnim = null;
        return Math.max(0, val);
      }
      if (state.status === 'running' && state.endAtMs) {
        const serverNow = now + clockOffsetMs;
        return Math.max(0, state.endAtMs - serverNow);
      }
      return Math.max(0, Number(state.remainingMs) || 0);
    }

    function syncState(nextState) {
      if (!nextState || typeof nextState !== 'object') return;
      if (Number.isFinite(Number(nextState.serverNowMs))) {
        clockOffsetMs = Number(nextState.serverNowMs) - nowFn();
      }
      state = {
        ...state,
        ...nextState,
        settings: nextState.settings && typeof nextState.settings === 'object'
          ? {
              ...state.settings,
              ...nextState.settings,
              overlay: nextState.settings.overlay && typeof nextState.settings.overlay === 'object'
                ? { ...DEFAULT_OVERLAY, ...nextState.settings.overlay }
                : getOverlayCfg()
            }
          : state.settings
      };
    }

    function triggerRoll(addedSeconds) {
      const addMs = Math.max(0, Math.floor(Number(addedSeconds) || 0)) * 1000;
      if (addMs <= 0) return;
      const now = nowFn();
      const currentDisplay = getLiveRemainingMs(now);
      const target = Math.max(0, currentDisplay - 0);
      // Roll smoothly toward the new remaining value (already updated for real events, simulated for dry-run)
      rollAnim = {
        fromMs: Math.max(0, target - addMs),
        toMs: target,
        startAt: now,
        durationMs: 600
      };
    }

    function triggerTestRoll(addedSeconds) {
      const addMs = Math.max(0, Math.floor(Number(addedSeconds) || 0)) * 1000;
      if (addMs <= 0) return;
      const now = nowFn();
      const base = getLiveRemainingMs(now);
      rollAnim = {
        fromMs: base,
        toMs: base + addMs,
        startAt: now,
        durationMs: 550
      };
    }

    function getSnapshot(localNow) {
      const now = localNow !== undefined ? localNow : nowFn();
      const ov = getOverlayCfg();
      const enabled = previewMode ? true : !!(state.settings && state.settings.enabled);
      const remainingMs = getLiveRemainingMs(now);
      const effectiveStatus = state.status === 'running' && remainingMs <= 0 ? 'ended' : state.status;
      const lowTimeWarn = effectiveStatus === 'running' && ov.lowTimeWarnSec > 0 && remainingMs > 0 && remainingMs <= ov.lowTimeWarnSec * 1000;
      return {
        hidden: !enabled,
        status: effectiveStatus,
        remainingMs,
        formatted: formatHMS(remainingMs),
        lowTimeWarn,
        clockOffsetMs,
        overlay: ov
      };
    }

    return {
      syncState,
      triggerRoll,
      triggerTestRoll,
      getSnapshot
    };
  }

  function createTimerSvg(doc) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'sub-head-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const l1 = doc.createElementNS(svgNS, 'line');
    l1.setAttribute('x1', '10'); l1.setAttribute('x2', '14'); l1.setAttribute('y1', '2'); l1.setAttribute('y2', '2');
    const l2 = doc.createElementNS(svgNS, 'line');
    l2.setAttribute('x1', '12'); l2.setAttribute('x2', '15'); l2.setAttribute('y1', '14'); l2.setAttribute('y2', '11');
    const c = doc.createElementNS(svgNS, 'circle');
    c.setAttribute('cx', '12'); c.setAttribute('cy', '14'); c.setAttribute('r', '8');
    svg.append(l1, l2, c);
    return svg;
  }

  function mountSubathonCard(rootEl, options) {
    if (!rootEl || typeof document === 'undefined') return null;
    const opts = options || {};
    const ctrl = createSubathonOverlayController({ previewMode: opts.previewMode === true });

    const card = document.createElement('div');
    card.className = 'sub-card';
    card.setAttribute('data-theme', 'bersih');

    const head = document.createElement('div');
    head.className = 'sub-head';
    head.appendChild(createTimerSvg(document));

    const titleEl = document.createElement('span');
    titleEl.className = 'sub-title';
    titleEl.textContent = 'SUBATHON';
    head.appendChild(titleEl);

    const statusEl = document.createElement('span');
    statusEl.className = 'sub-status-pill is-idle';
    statusEl.textContent = 'SIAP';
    head.appendChild(statusEl);

    const clockWrap = document.createElement('div');
    clockWrap.className = 'sub-clock-wrap';

    const timeEl = document.createElement('div');
    timeEl.className = 'sub-time';
    timeEl.textContent = '01:00:00';

    const deltaLayer = document.createElement('div');
    deltaLayer.className = 'sub-delta-layer';
    deltaLayer.setAttribute('aria-hidden', 'true');
    clockWrap.append(timeEl, deltaLayer);

    const donorToast = document.createElement('div');
    donorToast.className = 'sub-donor-toast is-hidden';

    card.append(head, clockWrap, donorToast);
    rootEl.replaceChildren(card);

    let donorTimer = null;
    let punchTimer = null;
    let tickTimer = null;

    function statusLabel(st) {
      if (st === 'running') return 'LIVE';
      if (st === 'paused') return 'JEDA';
      if (st === 'ended') return 'SELESAI';
      return 'SIAP';
    }

    function renderFrame() {
      const snap = ctrl.getSnapshot();
      rootEl.classList.toggle('is-hidden', snap.hidden);
      if (snap.hidden) return;

      card.setAttribute('data-theme', snap.overlay.theme || 'bersih');
      card.style.setProperty('--ov-alpha', String(snap.overlay.opacity));
      card.style.setProperty('--sub-font-size', `${snap.overlay.fontSize}px`);
      card.classList.toggle('is-low-time', snap.lowTimeWarn);
      card.classList.toggle('is-paused', snap.status === 'paused');
      card.classList.toggle('is-ended', snap.status === 'ended');

      titleEl.textContent = snap.overlay.title || 'SUBATHON';
      timeEl.textContent = snap.formatted;

      statusEl.style.display = snap.overlay.showStatus ? '' : 'none';
      statusEl.textContent = statusLabel(snap.status);
      statusEl.className = `sub-status-pill is-${snap.status}`;
    }

    function playAddedAnimation(addition, isDryRunTest) {
      if (!addition || typeof addition !== 'object') return;
      const addedSec = Math.max(0, Math.floor(Number(addition.addedSeconds) || 0));
      if (addedSec <= 0 && !isDryRunTest) return;

      if (isDryRunTest) {
        ctrl.triggerTestRoll(addedSec);
      } else {
        ctrl.triggerRoll(addedSec);
      }

      // Punch main clock
      timeEl.classList.remove('is-added');
      void timeEl.offsetWidth;
      timeEl.classList.add('is-added');
      if (punchTimer) clearTimeout(punchTimer);
      punchTimer = setTimeout(() => {
        timeEl.classList.remove('is-added');
      }, 420);

      // Spawn floating delta badge (cap 4 concurrent)
      while (deltaLayer.childNodes.length >= 4) {
        deltaLayer.removeChild(deltaLayer.firstChild);
      }
      const badge = document.createElement('span');
      badge.className = 'sub-float-delta' + (addition.test ? ' is-test' : '');
      badge.textContent = addition.deltaLabel || formatDelta(addedSec);
      deltaLayer.appendChild(badge);
      setTimeout(() => {
        if (badge.parentNode === deltaLayer) deltaLayer.removeChild(badge);
      }, 1650);

      // Donor toast
      const snap = ctrl.getSnapshot();
      if (snap.overlay.showDonor && addition.user) {
        donorToast.replaceChildren();
        const nameEl = document.createElement('span');
        nameEl.textContent = addition.user;
        donorToast.appendChild(nameEl);

        const amtLabel = formatAmountLabel(addition);
        if (amtLabel) {
          const sep1 = document.createElement('span');
          sep1.textContent = ' · ';
          const amtEl = document.createElement('span');
          amtEl.textContent = amtLabel;
          donorToast.append(sep1, amtEl);
        }

        const sep2 = document.createElement('span');
        sep2.textContent = ' → ';
        const deltaEl = document.createElement('span');
        deltaEl.className = 'sub-donor-accent';
        deltaEl.textContent = addition.deltaLabel || formatDelta(addedSec);
        donorToast.append(sep2, deltaEl);

        if (addition.test) {
          const tEl = document.createElement('span');
          tEl.textContent = ' (TES)';
          donorToast.appendChild(tEl);
        }

        donorToast.classList.remove('is-hidden');
        if (donorTimer) clearTimeout(donorTimer);
        donorTimer = setTimeout(() => {
          donorToast.classList.add('is-hidden');
        }, 4500);
      }

      renderFrame();
    }

    tickTimer = setInterval(renderFrame, 100);
    renderFrame();

    return {
      syncState(nextState) {
        ctrl.syncState(nextState);
        renderFrame();
      },
      playAdded(addition) {
        playAddedAnimation(addition, false);
      },
      playTest(addition) {
        playAddedAnimation(addition, true);
      },
      destroy() {
        if (tickTimer) clearInterval(tickTimer);
        if (donorTimer) clearTimeout(donorTimer);
        if (punchTimer) clearTimeout(punchTimer);
      }
    };
  }

  function mountBrowserOverlay() {
    if (typeof document === 'undefined' || !document.body || !document.body.classList.contains('obs-sub-page')) {
      return;
    }
    const rootEl = document.getElementById('sub-root');
    if (!rootEl) return;

    const view = mountSubathonCard(rootEl, { previewMode: false });
    if (!view) return;

    async function syncInitial() {
      try {
        const r = await fetch('/api/subathon/state');
        if (r.ok) view.syncState(await r.json());
      } catch {}
    }

    syncInitial();

    if (typeof io === 'function') {
      const socket = io();
      socket.on('subathon-state', (st) => view.syncState(st));
      socket.on('subathon-added', (add) => view.playAdded(add));
      socket.on('subathon-test', (add) => view.playTest(add));
      socket.on('reconnect', () => syncInitial());
    }
  }

  const exportsObj = {
    DEFAULT_OVERLAY,
    formatHMS,
    formatDelta,
    createSubathonOverlayController,
    mountSubathonCard
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  if (root) {
    root.KSKSubathonRenderer = exportsObj;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountBrowserOverlay);
    } else {
      mountBrowserOverlay();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
