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
  const AMOUNT_RE = /(?:Rp\.?|IDR)\s*[\d.,]+/i;
  const THROTTLE_MS = 100;
  const MAX_TEXT_LEN = 600;
  const MAX_SEEN = 100;

  let observer = null;
  let lastScanAt = 0;
  let pendingTimer = null;
  const seen = new Set();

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

  // [perlu verifikasi runtime] Matches rendered alert text changes in overlay DOM.
  function scanCandidateText() {
    if (!document.body) return;
    const raw = normalizeText(document.body.innerText || document.body.textContent || '');
    if (!raw || !AMOUNT_RE.test(raw)) return;
    const clipped = raw.slice(0, MAX_TEXT_LEN);
    const fingerprint = shortHash(clipped).slice(0, 128);
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    while (seen.size > MAX_SEEN) {
      const oldest = seen.values().next().value;
      seen.delete(oldest);
    }
    ipcRenderer.send('donation-bridge-event', {
      platform,
      rawText: clipped,
      fingerprint,
      ts: Date.now(),
    });
  }

  function scheduleScan() {
    const now = Date.now();
    const wait = Math.max(0, THROTTLE_MS - (now - lastScanAt));
    if (wait === 0) {
      lastScanAt = now;
      scanCandidateText();
      return;
    }
    if (pendingTimer) return;
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      lastScanAt = Date.now();
      scanCandidateText();
    }, wait);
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
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    seen.clear();
  });
}
