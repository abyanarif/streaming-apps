/* chat-member.js — Shared member-join throttle, state & overlay helper (zero innerHTML) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.KSKChatMember = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  function createMemberJoinThrottler(
    onEmit,
    intervalMs = 1000,
    nowFn = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = id => clearTimeout(id)
  ) {
    let lastEmit = 0;
    let pending = null;
    let timer = null;

    function push(payload) {
      if (!payload) return;
      const now = nowFn();
      if (lastEmit === 0 || (now - lastEmit) >= intervalMs) {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        pending = null;
        lastEmit = now;
        onEmit(payload);
        return;
      }
      pending = payload;
      if (timer === null) {
        const wait = Math.max(0, intervalMs - (now - lastEmit));
        timer = setTimer(() => {
          timer = null;
          const next = pending;
          pending = null;
          if (next) {
            lastEmit = nowFn();
            onEmit(next);
          }
        }, wait);
      }
    }

    function cancel() {
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
      pending = null;
      lastEmit = 0;
    }

    return { push, cancel };
  }

  function getTestMemberToastKey(savedCfg, uiState) {
    const savedObs = !(savedCfg && savedCfg.chatOverlay && savedCfg.chatOverlay.enabled === false)
      && !!(savedCfg && savedCfg.chatOverlay && savedCfg.chatOverlay.showMemberJoin);
    const uiObs = !(uiState && uiState.chatEnabled === false)
      && !!(uiState && uiState.showMemberJoin);
    const savedIg = !!(savedCfg && savedCfg.inGameOverlay && savedCfg.inGameOverlay.showMemberJoin);
    const uiIg = !!(uiState && uiState.inGameShowMemberJoin);

    if (!savedObs && !savedIg) {
      if (uiObs || uiIg) return 'tt_test_member_panel_unsaved';
      return 'tt_test_member_panel_only';
    }
    if ((!savedObs && uiObs) || (!savedIg && uiIg)) {
      return 'tt_test_member_partial_unsaved';
    }
    return 'tt_test_member_sent';
  }

  function createMemberBarController(opts) {
    const cfg = opts || {};
    const barEl = cfg.barEl || null;
    const textEl = cfg.textEl || null;
    const formatJoined = typeof cfg.formatJoined === 'function'
      ? cfg.formatJoined
      : (user => `${user} bergabung`);
    const formatIdle = typeof cfg.formatIdle === 'function'
      ? cfg.formatIdle
      : (() => '');
    const autoHideMs = Number(cfg.autoHideMs) > 0 ? Number(cfg.autoHideMs) : 0;
    const isEnabled = typeof cfg.isEnabled === 'function' ? cfg.isEnabled : null;
    const intervalMs = Number(cfg.intervalMs) > 0 ? Number(cfg.intervalMs) : 1000;
    const nowFn = typeof cfg.nowFn === 'function' ? cfg.nowFn : (() => Date.now());
    const setTimer = typeof cfg.setTimer === 'function' ? cfg.setTimer : ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = typeof cfg.clearTimer === 'function' ? cfg.clearTimer : (id => clearTimeout(id));

    let lastUser = '';
    let hideTimer = null;
    let connState = { connected: false, username: '', roomId: null };

    function renderIdle() {
      lastUser = '';
      if (autoHideMs > 0) {
        if (textEl) textEl.textContent = '';
        if (barEl) barEl.hidden = true;
      } else {
        if (barEl && barEl.classList) barEl.classList.add('is-idle');
        if (textEl) textEl.textContent = formatIdle();
      }
    }

    function clearHideTimer() {
      if (hideTimer !== null) {
        clearTimer(hideTimer);
        hideTimer = null;
      }
    }

    const throttler = createMemberJoinThrottler(
      ev => {
        if (isEnabled && !isEnabled()) return;
        const user = String(ev && ev.user ? ev.user : '').trim();
        if (!user) return;
        lastUser = user;
        if (textEl) textEl.textContent = formatJoined(user);
        if (barEl) {
          if (barEl.classList) barEl.classList.remove('is-idle');
          if (autoHideMs > 0) barEl.hidden = false;
        }
        if (autoHideMs > 0) {
          clearHideTimer();
          hideTimer = setTimer(() => {
            hideTimer = null;
            renderIdle();
          }, autoHideMs);
        }
      },
      intervalMs,
      nowFn,
      setTimer,
      clearTimer
    );

    function handleMember(ev) {
      if (isEnabled && !isEnabled()) return;
      const name = String(ev && ev.user ? ev.user : '').trim();
      if (!name) return;
      throttler.push({ user: name, test: !!(ev && ev.test) });
    }

    function reset() {
      throttler.cancel();
      clearHideTimer();
      renderIdle();
    }

    function handleStatus(d) {
      if (!d || typeof d !== 'object') return;
      const nextConnected = !!d.connected;
      const nextUser = String(d.username || '').trim().toLowerCase();
      const nextRoom = d.roomId != null ? String(d.roomId) : null;

      if (!nextConnected) {
        reset();
      } else if (
        !connState.connected ||
        (connState.username && nextUser && nextUser !== connState.username) ||
        (connState.roomId && nextRoom && nextRoom !== connState.roomId)
      ) {
        reset();
      }

      connState = { connected: nextConnected, username: nextUser, roomId: nextRoom };
    }

    function refreshLabels() {
      if (lastUser) {
        if (textEl) textEl.textContent = formatJoined(lastUser);
      } else if (autoHideMs <= 0) {
        if (barEl && barEl.classList) barEl.classList.add('is-idle');
        if (textEl) textEl.textContent = formatIdle();
      }
    }

    function syncEnabled() {
      if (isEnabled && !isEnabled()) reset();
    }

    return {
      handleMember,
      handleStatus,
      reset,
      refreshLabels,
      syncEnabled,
      getLastUser: () => lastUser
    };
  }

  function mountOverlay(opts) {
    const cfg = opts || {};
    const getConfig = typeof cfg.getConfig === 'function' ? cfg.getConfig : (() => ({}));
    const configSection = cfg.configSection === 'inGameOverlay' ? 'inGameOverlay' : 'chatOverlay';
    const requireChatEnabled = !!cfg.requireChatEnabled;
    const autoHideMs = Number(cfg.autoHideMs) > 0 ? Number(cfg.autoHideMs) : 6000;

    const ctrl = createMemberBarController({
      barEl: cfg.barEl || null,
      textEl: cfg.textEl || null,
      formatJoined: user => `${user} bergabung`,
      autoHideMs,
      isEnabled: () => {
        const c = getConfig() || {};
        const co = c.chatOverlay || {};
        if (configSection === 'inGameOverlay') {
          const ig = c.inGameOverlay || {};
          return ig.showMemberJoin !== undefined ? !!ig.showMemberJoin : !!co.showMemberJoin;
        }
        return !!co.showMemberJoin && (!requireChatEnabled || co.enabled !== false);
      },
      intervalMs: Number(cfg.intervalMs) > 0 ? Number(cfg.intervalMs) : 1000,
      nowFn: cfg.nowFn,
      setTimer: cfg.setTimer,
      clearTimer: cfg.clearTimer
    });

    ctrl.reset();
    if (cfg.socket && typeof cfg.socket.on === 'function') {
      cfg.socket.on('tiktok-member', d => ctrl.handleMember(d));
      cfg.socket.on('tiktok-status', d => ctrl.handleStatus(d));
    }
    return ctrl;
  }

  function attachOverlayResizeHandle(opts) {
    const cfg = opts || {};
    const handleEl = cfg.handleEl || null;
    if (!handleEl || typeof handleEl.addEventListener !== 'function') return { destroy() {} };
    const onResize = typeof cfg.onResize === 'function' ? cfg.onResize : (() => {});
    const getSize = typeof cfg.getSize === 'function'
      ? cfg.getSize
      : (() => ({
          width: typeof window !== 'undefined' ? window.innerWidth : 380,
          height: typeof window !== 'undefined' ? window.innerHeight : 450
        }));
    const minWidth = Number.isFinite(cfg.minWidth) ? cfg.minWidth : 200;
    const minHeight = Number.isFinite(cfg.minHeight) ? cfg.minHeight : 140;
    const maxWidth = Number.isFinite(cfg.maxWidth) ? cfg.maxWidth : 4000;
    const maxHeight = Number.isFinite(cfg.maxHeight) ? cfg.maxHeight : 4000;

    let dragging = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let startW = minWidth;
    let startH = minHeight;
    let lastW = minWidth;
    let lastH = minHeight;

    const clamp = (val, min, max) => Math.round(Math.max(min, Math.min(max, val)));

    function onPointerDown(e) {
      if (e && e.button !== undefined && e.button !== 0) return;
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      const s = getSize() || {};
      startW = Number.isFinite(s.width) ? s.width : minWidth;
      startH = Number.isFinite(s.height) ? s.height : minHeight;
      lastW = clamp(startW, minWidth, maxWidth);
      lastH = clamp(startH, minHeight, maxHeight);
      startX = e && Number.isFinite(e.screenX) ? e.screenX : 0;
      startY = e && Number.isFinite(e.screenY) ? e.screenY : 0;
      pointerId = e && e.pointerId !== undefined ? e.pointerId : null;
      dragging = true;
      if (pointerId !== null && typeof handleEl.setPointerCapture === 'function') {
        try { handleEl.setPointerCapture(pointerId); } catch {}
      }
    }

    function onPointerMove(e) {
      if (!dragging) return;
      const sx = e && Number.isFinite(e.screenX) ? e.screenX : startX;
      const sy = e && Number.isFinite(e.screenY) ? e.screenY : startY;
      lastW = clamp(startW + (sx - startX), minWidth, maxWidth);
      lastH = clamp(startH + (sy - startY), minHeight, maxHeight);
      onResize({ width: lastW, height: lastH, final: false });
    }

    function onPointerUp(e) {
      if (!dragging) return;
      dragging = false;
      const pid = e && e.pointerId !== undefined ? e.pointerId : pointerId;
      pointerId = null;
      if (pid !== null && typeof handleEl.releasePointerCapture === 'function') {
        try { handleEl.releasePointerCapture(pid); } catch {}
      }
      onResize({ width: lastW, height: lastH, final: true });
    }

    handleEl.addEventListener('pointerdown', onPointerDown);
    handleEl.addEventListener('pointermove', onPointerMove);
    handleEl.addEventListener('pointerup', onPointerUp);
    handleEl.addEventListener('pointercancel', onPointerUp);

    return {
      destroy() {
        if (typeof handleEl.removeEventListener === 'function') {
          handleEl.removeEventListener('pointerdown', onPointerDown);
          handleEl.removeEventListener('pointermove', onPointerMove);
          handleEl.removeEventListener('pointerup', onPointerUp);
          handleEl.removeEventListener('pointercancel', onPointerUp);
        }
      }
    };
  }

  return {
    createMemberJoinThrottler,
    getTestMemberToastKey,
    createMemberBarController,
    mountOverlay,
    attachOverlayResizeHandle
  };
});
