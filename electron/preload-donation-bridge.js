'use strict';

// Isolated one-way extractor preload for hidden muted Saweria / SociaBuzz bridge windows.
// Intentionally does NOT use contextBridge, fs, path, child_process, or shell.
const { ipcRenderer } = require('electron');

const PLATFORM_HOSTS = {
  saweria: ['saweria.co', 'www.saweria.co', 'overlays.saweria.co'],
  sociabuzz: ['sociabuzz.com', 'www.sociabuzz.com', 'tribe.sociabuzz.com', 'overlay.sociabuzz.com'],
};

function detectPlatform(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (PLATFORM_HOSTS.saweria.includes(h)) return 'saweria';
  if (PLATFORM_HOSTS.sociabuzz.includes(h)) return 'sociabuzz';
  return null;
}

const platform = detectPlatform(window.location && window.location.hostname);
if (platform) {
  const CURRENCY_RE = /(?:Rp\.?|IDR)\s*[\d.,]+|[\d.,]+\s*(?:Rp\.?|IDR)/i;
  const VERB_AMOUNT_RE = /(?:baru saja|memberikan?|mengirimkan?|mendukung|sebesar|sawer|just gave|gave|donated|sent|tip(?:ped)?)\s+(?:Rp\.?\s*|IDR\s*)?(?:\d{1,3}(?:[.,]\d{3})+|\d{4,})/i;
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);
  const SETTLE_MS = 180;
  const DEDUP_TTL_MS = 4000;
  const MAX_TEXT_LEN = 600;
  const MAX_SEEN = 100;

  let observer = null;
  let settleTimer = null;
  let lastFp = '';
  const seen = new Map(); // fingerprint -> expiresAt

  function shortHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${platform}-${(h >>> 0).toString(36)}-${str.length}`;
  }

  function normalizeText(raw) {
    return String(raw || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function hasSkippedAncestor(node) {
    let cur = node && node.parentElement;
    while (cur) {
      if (cur.tagName && SKIP_TAGS.has(String(cur.tagName).toUpperCase())) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  // Extract visible rendered text only (ignores Next.js <script id="__NEXT_DATA__"> even when window is hidden).
  function extractVisibleText() {
    if (!document.body) return '';
    if (typeof document.createTreeWalker === 'function' && typeof NodeFilter !== 'undefined') {
      const chunks = [];
      let total = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (hasSkippedAncestor(node)) continue;
        const t = normalizeText(node.nodeValue);
        if (!t) continue;
        chunks.push(t);
        total += t.length + 1;
        if (total >= MAX_TEXT_LEN + 80) break;
      }
      return normalizeText(chunks.join(' '));
    }
    return normalizeText(document.body.innerText || '');
  }

  // [perlu verifikasi runtime] Matches rendered alert text changes in overlay DOM.
  function scanCandidateText() {
    const raw = extractVisibleText();
    if (!raw || (!CURRENCY_RE.test(raw) && !VERB_AMOUNT_RE.test(raw))) {
      lastFp = '';
      return;
    }
    const clipped = raw.slice(0, MAX_TEXT_LEN);
    const fingerprint = shortHash(clipped).slice(0, 128);
    const now = Date.now();
    const exp = seen.get(fingerprint) || 0;
    if (fingerprint === lastFp || exp > now) return;

    lastFp = fingerprint;
    seen.set(fingerprint, now + DEDUP_TTL_MS);
    while (seen.size > MAX_SEEN) {
      const oldest = seen.keys().next().value;
      seen.delete(oldest);
    }
    ipcRenderer.send('donation-bridge-event', {
      platform,
      rawText: clipped,
      fingerprint,
      ts: now,
    });
  }

  function scheduleScan() {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      scanCandidateText();
    }, SETTLE_MS);
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }

  window.addEventListener('beforeunload', () => {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    seen.clear();
  });
}
