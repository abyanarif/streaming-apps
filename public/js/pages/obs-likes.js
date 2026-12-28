/* obs-likes.js — TikTok tap-tap likes overlay controller & DOM renderer */

(function (root) {
  'use strict';

  function createLikesOverlayController(options) {
    const opts = options || {};
    const maxVisible = Number.isFinite(opts.maxVisible) ? opts.maxVisible : 5;
    const maxQueue = Number.isFinite(opts.maxQueue) ? opts.maxQueue : 10;
    const ttlMs = Number.isFinite(opts.ttlMs) ? opts.ttlMs : 4000;
    const minDisplayMs = Number.isFinite(opts.minDisplayMs) ? opts.minDisplayMs : 1500;
    const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : () => Date.now();
    const setTimer = typeof opts.setTimer === 'function' ? opts.setTimer : (fn, ms) => setTimeout(fn, ms);
    const clearTimer = typeof opts.clearTimer === 'function' ? opts.clearTimer : (id) => clearTimeout(id);
    const onRender = typeof opts.onRender === 'function' ? opts.onRender : () => {};

    let settings = { enabled: true, minLikes: 1 };
    const visible = []; // [{ key, user, count, shownAt, expiresAt, expireTimer }]
    const queue = [];   // [{ key, user, count, enqueuedAt }]
    let promoteTimer = null;

    function snapshot(bumpedKey) {
      return visible.map(row => ({
        key: row.key,
        user: row.user,
        count: row.count,
        shownAt: row.shownAt,
        expiresAt: row.expiresAt,
        bumped: bumpedKey === row.key
      }));
    }

    function clearPromoteTimer() {
      if (promoteTimer !== null) {
        clearTimer(promoteTimer);
        promoteTimer = null;
      }
    }

    function clearRowTimer(row) {
      if (row && row.expireTimer !== null) {
        clearTimer(row.expireTimer);
        row.expireTimer = null;
      }
    }

    function scheduleExpire(row) {
      clearRowTimer(row);
      const waitMs = Math.max(0, row.expiresAt - nowFn());
      row.expireTimer = setTimer(() => {
        row.expireTimer = null;
        const idx = visible.indexOf(row);
        if (idx >= 0) {
          visible.splice(idx, 1);
          processQueue(false);
          onRender(snapshot(null));
        }
      }, waitMs);
    }

    function promoteNext(now) {
      if (!queue.length) return false;
      const next = queue.shift();
      const row = {
        key: next.key,
        user: next.user,
        count: next.count,
        shownAt: now,
        expiresAt: now + ttlMs,
        expireTimer: null
      };
      visible.push(row);
      scheduleExpire(row);
      return true;
    }

    function processQueue(emitRender) {
      clearPromoteTimer();
      const now = nowFn();
      let changed = false;

      while (queue.length > 0 && visible.length < maxVisible) {
        if (promoteNext(now)) changed = true;
      }

      if (queue.length > 0 && visible.length >= maxVisible) {
        const oldest = visible[0];
        const age = now - oldest.shownAt;
        if (age >= minDisplayMs) {
          clearRowTimer(oldest);
          visible.shift();
          promoteNext(now);
          changed = true;
          if (queue.length > 0 && visible.length >= maxVisible) {
            const nextOldest = visible[0];
            const remain = Math.max(0, minDisplayMs - (now - nextOldest.shownAt));
            promoteTimer = setTimer(() => {
              promoteTimer = null;
              processQueue(true);
            }, remain);
          }
        } else {
          const remain = Math.max(0, minDisplayMs - age);
          promoteTimer = setTimer(() => {
            promoteTimer = null;
            processQueue(true);
          }, remain);
        }
      }

      if (changed && emitRender !== false) {
        onRender(snapshot(null));
      }
      return changed;
    }

    function setSettings(nextSettings) {
      if (!nextSettings || typeof nextSettings !== 'object') return;
      const enabled = nextSettings.enabled !== undefined ? !!nextSettings.enabled : settings.enabled;
      const rawMin = Number(nextSettings.minLikes);
      const minLikes = Number.isFinite(rawMin) && rawMin >= 1 ? Math.floor(rawMin) : settings.minLikes;
      settings = { enabled, minLikes };
      if (!enabled) {
        clearPromoteTimer();
        visible.forEach(clearRowTimer);
        visible.length = 0;
        queue.length = 0;
        onRender([]);
      }
    }

    function handleLike(evt) {
      if (!settings.enabled || !evt || typeof evt !== 'object') return false;
      const key = String(evt.userId || evt.user || '').trim();
      const delta = Math.floor(Number(evt.likeCount) || 0);
      if (!key || delta <= 0) return false;
      const userName = String(evt.user || 'Anonymous');
      const now = nowFn();

      // 1) User currently visible: accumulate on same row and reset 4s TTL (shownAt unchanged)
      const activeRow = visible.find(r => r.key === key);
      if (activeRow) {
        activeRow.count += delta;
        activeRow.user = userName;
        activeRow.expiresAt = now + ttlMs;
        scheduleExpire(activeRow);
        onRender(snapshot(key));
        return true;
      }

      // 2) User currently waiting in queue: accumulate in place
      const queuedRow = queue.find(q => q.key === key);
      if (queuedRow) {
        queuedRow.count += delta;
        queuedRow.user = userName;
        return true;
      }

      // 3) New user: apply minLikes threshold
      if (delta < settings.minLikes) return false;

      if (visible.length < maxVisible) {
        const row = {
          key,
          user: userName,
          count: delta,
          shownAt: now,
          expiresAt: now + ttlMs,
          expireTimer: null
        };
        visible.push(row);
        scheduleExpire(row);
        onRender(snapshot(key));
        return true;
      }

      // 5 rows full: enqueue (max 10, drop oldest queued)
      queue.push({ key, user: userName, count: delta, enqueuedAt: now });
      while (queue.length > maxQueue) {
        queue.shift();
      }
      processQueue(true);
      return true;
    }

    function getState() {
      return {
        settings: { ...settings },
        visible: visible.map(r => ({ key: r.key, user: r.user, count: r.count, shownAt: r.shownAt, expiresAt: r.expiresAt })),
        queue: queue.map(q => ({ key: q.key, user: q.user, count: q.count, enqueuedAt: q.enqueuedAt }))
      };
    }

    function destroy() {
      clearPromoteTimer();
      visible.forEach(clearRowTimer);
      visible.length = 0;
      queue.length = 0;
    }

    return { setSettings, handleLike, getState, destroy };
  }

  function createHeartSvg(doc) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'like-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5');
    svg.appendChild(path);
    return svg;
  }

  function mountBrowserOverlay() {
    if (typeof document === 'undefined') return;
    const stage = document.getElementById('likes-stage');
    if (!stage) return;

    const rowNodes = new Map();

    function render(rows) {
      const nextKeys = new Set(rows.map(r => r.key));

      for (const [key, node] of rowNodes.entries()) {
        if (!nextKeys.has(key)) {
          rowNodes.delete(key);
          node.classList.remove('bump');
          node.classList.add('leaving');
          setTimeout(() => {
            if (node.parentNode === stage) stage.removeChild(node);
          }, 210);
        }
      }

      rows.forEach(item => {
        let node = rowNodes.get(item.key);
        if (!node) {
          node = document.createElement('div');
          node.className = 'like-row';
          node.setAttribute('data-user-key', item.key);

          const icon = createHeartSvg(document);
          const userEl = document.createElement('span');
          userEl.className = 'like-user';
          userEl.textContent = item.user;

          const countEl = document.createElement('span');
          countEl.className = 'like-count';
          countEl.textContent = '+' + item.count.toLocaleString('id-ID');

          node.appendChild(icon);
          node.appendChild(userEl);
          node.appendChild(countEl);
          stage.appendChild(node);
          rowNodes.set(item.key, node);
        } else {
          const userEl = node.querySelector('.like-user');
          const countEl = node.querySelector('.like-count');
          if (userEl) userEl.textContent = item.user;
          if (countEl) countEl.textContent = '+' + item.count.toLocaleString('id-ID');
          if (item.bumped) {
            node.classList.remove('bump');
            void node.offsetWidth;
            node.classList.add('bump');
          }
        }
      });
    }

    const controller = createLikesOverlayController({ onRender: render });

    fetch('/api/tiktok/settings')
      .then(r => r.json())
      .then(cfg => {
        if (cfg && cfg.likesOverlay) controller.setSettings(cfg.likesOverlay);
      })
      .catch(() => {});

    if (typeof io === 'function') {
      const socket = io();
      socket.on('tiktok-settings-updated', cfg => {
        if (cfg && cfg.likesOverlay) controller.setSettings(cfg.likesOverlay);
      });
      socket.on('tiktok-like', evt => {
        controller.handleLike(evt);
      });
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createLikesOverlayController };
  }

  if (root && typeof root.document !== 'undefined') {
    mountBrowserOverlay();
  }
})(typeof window !== 'undefined' ? window : null);
