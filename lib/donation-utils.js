'use strict';

const net = require('node:net');

const DONATION_PLATFORMS = Object.freeze(['saweria', 'sociabuzz']);
const DONATION_PLATFORM_SET = new Set(DONATION_PLATFORMS);

const DONATION_MODES = Object.freeze(['off', 'official_embed', 'local_bridge']);
const DONATION_MODE_SET = new Set(DONATION_MODES);

const INGAME_DISPLAY_MODES = Object.freeze(['piggyback_chat', 'separate_window', 'none']);
const INGAME_DISPLAY_SET = new Set(INGAME_DISPLAY_MODES);

const DONATION_ALERT_ANIMS = Object.freeze(['pop', 'slide', 'bounce']);
const DONATION_ALERT_ANIM_SET = new Set(DONATION_ALERT_ANIMS);

const TRIGGER_ACTION_TYPES = Object.freeze(['media', 'obs-scene', 'obs-action']);
const TRIGGER_ACTION_SET = new Set(TRIGGER_ACTION_TYPES);

const DONATION_URL_MASK = '********';
const MAX_DONATION_URL_LEN = 1024;
const MAX_TRIGGERS = 50;
const MAX_RAW_TEXT_LEN = 600;
const MAX_AMOUNT = 1000000000;
const MAX_COOLDOWN_MS = 60000;

// [perlu verifikasi runtime] Confirm final live overlay hostnames for Saweria & SociaBuzz.
const ALLOWED_DONATION_HOSTS = Object.freeze({
  saweria: Object.freeze(['saweria.co', 'www.saweria.co', 'overlays.saweria.co']),
  sociabuzz: Object.freeze(['sociabuzz.com', 'www.sociabuzz.com', 'tribe.sociabuzz.com', 'overlay.sociabuzz.com']),
});

const ALLOWED_DONATION_HOST_SETS = Object.freeze({
  saweria: new Set(ALLOWED_DONATION_HOSTS.saweria),
  sociabuzz: new Set(ALLOWED_DONATION_HOSTS.sociabuzz),
});

const DONATION_DEFAULTS = Object.freeze({
  schemaVersion: 1,
  saweria: Object.freeze({
    mode: 'off',
    overlayUrl: '',
    autoFallbackToEmbed: true,
    bounds: Object.freeze({ x: 40, y: 40, width: 640, height: 500 }),
  }),
  sociabuzz: Object.freeze({
    mode: 'off',
    overlayUrl: '',
    autoFallbackToEmbed: true,
    bounds: Object.freeze({ x: 40, y: 120, width: 640, height: 500 }),
  }),
  inGameDisplay: 'piggyback_chat',
  popupBounds: Object.freeze({ x: 420, y: 32, width: 440, height: 180 }),
  alertStyle: Object.freeze({
    durationMs: 5500,
    sound: '',
    volume: 80,
    animation: 'pop',
  }),
  triggers: Object.freeze([]),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_SEG_RE = /^[A-Za-z0-9_-]{12,}$/;

function validateDonationUrl(platform, rawUrl) {
  if (!DONATION_PLATFORM_SET.has(platform)) {
    return { ok: false, error: 'Platform donasi tidak valid.' };
  }
  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'URL overlay harus berupa teks.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'URL overlay tidak boleh kosong.' };
  }
  if (trimmed.length > MAX_DONATION_URL_LEN) {
    return { ok: false, error: `URL overlay terlalu panjang (maks ${MAX_DONATION_URL_LEN} karakter).` };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Format URL overlay tidak valid.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'URL overlay wajib menggunakan HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL overlay tidak boleh mengandung kredensial.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'URL overlay hanya diizinkan pada port HTTPS standar (443).' };
  }
  const hostname = String(parsed.hostname || '').toLowerCase();
  if (!hostname || hostname === 'localhost' || net.isIP(hostname) !== 0) {
    return { ok: false, error: 'Hostname atau IP pada URL overlay tidak diizinkan.' };
  }
  const allowSet = ALLOWED_DONATION_HOST_SETS[platform];
  if (!allowSet.has(hostname)) {
    return { ok: false, error: `Domain overlay tidak berada dalam daftar resmi ${platform}.` };
  }
  return { ok: true, url: parsed.href };
}

function maskOverlayUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return DONATION_URL_MASK;
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    return DONATION_URL_MASK;
  }
  const pathParts = parsed.pathname.split('/').map((seg) => {
    if (!seg) return seg;
    if (UUID_RE.test(seg) || TOKEN_SEG_RE.test(seg)) {
      return DONATION_URL_MASK;
    }
    return seg;
  });
  const maskedPath = pathParts.join('/');
  const queryKeys = Array.from(parsed.searchParams.keys());
  const maskedQuery = queryKeys.length
    ? '?' + queryKeys.map((k) => `${encodeURIComponent(k)}=${DONATION_URL_MASK}`).join('&')
    : '';
  return `https://${parsed.hostname.toLowerCase()}${maskedPath}${maskedQuery}`;
}

function resolveSubmittedOverlayUrl(platform, submittedRaw, savedUrl) {
  if (typeof submittedRaw !== 'string') {
    return { ok: false, error: 'URL overlay harus berupa teks.' };
  }
  const trimmed = submittedRaw.trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  const existing = typeof savedUrl === 'string' ? savedUrl.trim() : '';
  if (existing && (trimmed === DONATION_URL_MASK || trimmed === maskOverlayUrl(existing))) {
    return { ok: true, url: existing };
  }
  if (trimmed.includes(DONATION_URL_MASK)) {
    return { ok: false, error: 'URL overlay mengandung mask tetapi tidak cocok dengan URL tersimpan.' };
  }
  return validateDonationUrl(platform, trimmed);
}

function normalizeBounds(raw, fallback) {
  const fb = fallback && typeof fallback === 'object' ? fallback : { x: 40, y: 40, width: 460, height: 260 };
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const x = Number.isFinite(Number(src.x)) ? Math.round(Number(src.x)) : fb.x;
  const y = Number.isFinite(Number(src.y)) ? Math.round(Number(src.y)) : fb.y;
  const rawW = Number(src.width);
  const rawH = Number(src.height);
  const width = Number.isFinite(rawW) && rawW >= 200 && rawW <= 4000 ? Math.round(rawW) : fb.width;
  const height = Number.isFinite(rawH) && rawH >= 120 && rawH <= 4000 ? Math.round(rawH) : fb.height;
  return { x, y, width, height };
}

function sanitizeObsPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = typeof raw.type === 'string' ? raw.type.trim() : '';
  if (type === 'switch-scene') {
    const sceneName = typeof raw.sceneName === 'string' ? raw.sceneName.trim().slice(0, 200) : '';
    if (!sceneName) return null;
    const out = { type: 'switch-scene', sceneName };
    if (typeof raw.transitionName === 'string' && raw.transitionName.trim()) {
      out.transitionName = raw.transitionName.trim().slice(0, 120);
    }
    if (raw.transitionDuration !== undefined && raw.transitionDuration !== null && raw.transitionDuration !== '') {
      const dur = Number(raw.transitionDuration);
      if (Number.isInteger(dur) && dur >= 50 && dur <= 20000) out.transitionDuration = dur;
    }
    return out;
  }
  if (type === 'toggle-mute') {
    const inputName = typeof raw.inputName === 'string' ? raw.inputName.trim().slice(0, 200) : '';
    return inputName ? { type: 'toggle-mute', inputName } : null;
  }
  if (type === 'toggle-source') {
    const sceneName = typeof raw.sceneName === 'string' ? raw.sceneName.trim().slice(0, 200) : '';
    const sceneItemId = Number(raw.sceneItemId);
    if (!sceneName || !Number.isInteger(sceneItemId) || sceneItemId < 0 || typeof raw.enabled !== 'boolean') {
      return null;
    }
    return { type: 'toggle-source', sceneName, sceneItemId, enabled: raw.enabled };
  }
  if (type === 'save-replay') {
    return { type: 'save-replay' };
  }
  return null;
}

function normalizeTrigger(raw, idx = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const idRaw = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : `trg-${idx + 1}`;
  const platform = raw.platform === 'saweria' || raw.platform === 'sociabuzz' ? raw.platform : 'any';
  const actionType = TRIGGER_ACTION_SET.has(raw.actionType) ? raw.actionType : 'media';
  const minRaw = Number(raw.minAmount);
  const minAmount = Number.isFinite(minRaw) ? Math.max(0, Math.min(MAX_AMOUNT, Math.floor(minRaw))) : 0;
  const cdRaw = Number(raw.cooldownMs);
  const cooldownMs = Number.isFinite(cdRaw) ? Math.max(0, Math.min(MAX_COOLDOWN_MS, Math.floor(cdRaw))) : 3000;
  const target = typeof raw.target === 'string' ? raw.target.trim().slice(0, 255) : '';
  const obsPayload = actionType === 'media' ? null : sanitizeObsPayload(raw.obsPayload);
  return {
    id: idRaw,
    enabled: raw.enabled !== false,
    platform,
    minAmount,
    actionType,
    target,
    obsPayload,
    cooldownMs,
  };
}

function normalizePlatformConfig(raw, fallback) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const mode = DONATION_MODE_SET.has(src.mode) ? src.mode : fallback.mode;
  const overlayUrl = typeof src.overlayUrl === 'string' ? src.overlayUrl.trim().slice(0, MAX_DONATION_URL_LEN) : fallback.overlayUrl;
  const autoFallbackToEmbed = src.autoFallbackToEmbed !== undefined
    ? src.autoFallbackToEmbed === true
    : fallback.autoFallbackToEmbed === true;
  const rawBounds = src.bounds && typeof src.bounds === 'object' && !Array.isArray(src.bounds) ? src.bounds : {};
  const isLegacySmallDefault = Number(rawBounds.width) === 460 && Number(rawBounds.height) === 260;
  const bounds = normalizeBounds(
    isLegacySmallDefault ? { ...rawBounds, width: 640, height: 500 } : rawBounds,
    fallback.bounds
  );
  return { mode, overlayUrl, autoFallbackToEmbed, bounds };
}

function normalizeDonationSettings(raw, fallback = DONATION_DEFAULTS) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const inGameDisplay = INGAME_DISPLAY_SET.has(src.inGameDisplay)
    ? src.inGameDisplay
    : (INGAME_DISPLAY_SET.has(fallback.inGameDisplay) ? fallback.inGameDisplay : 'piggyback_chat');
  const alertSrc = src.alertStyle && typeof src.alertStyle === 'object' && !Array.isArray(src.alertStyle)
    ? src.alertStyle
    : {};
  const durRaw = Number(alertSrc.durationMs);
  const durationMs = Number.isFinite(durRaw)
    ? Math.max(2000, Math.min(15000, Math.round(durRaw)))
    : fallback.alertStyle.durationMs;
  const animation = DONATION_ALERT_ANIM_SET.has(alertSrc.animation)
    ? alertSrc.animation
    : fallback.alertStyle.animation;
  const sound = typeof alertSrc.sound === 'string'
    ? alertSrc.sound.trim().slice(0, 255)
    : fallback.alertStyle.sound;
  const volRaw = Number(alertSrc.volume);
  const volume = Number.isFinite(volRaw)
    ? Math.max(0, Math.min(100, Math.round(volRaw)))
    : (Number.isFinite(Number(fallback.alertStyle?.volume))
      ? Math.max(0, Math.min(100, Math.round(Number(fallback.alertStyle.volume))))
      : 80);

  const rawTriggers = Array.isArray(src.triggers) ? src.triggers : (Array.isArray(fallback.triggers) ? fallback.triggers : []);
  const triggers = [];
  const seenIds = new Set();
  for (let i = 0; i < rawTriggers.length && triggers.length < MAX_TRIGGERS; i++) {
    const t = normalizeTrigger(rawTriggers[i], i);
    if (!t) continue;
    let id = t.id;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${t.id}-${suffix++}`;
    }
    seenIds.add(id);
    t.id = id;
    triggers.push(t);
  }

  return {
    schemaVersion: 1,
    saweria: normalizePlatformConfig(src.saweria, fallback.saweria || DONATION_DEFAULTS.saweria),
    sociabuzz: normalizePlatformConfig(src.sociabuzz, fallback.sociabuzz || DONATION_DEFAULTS.sociabuzz),
    inGameDisplay,
    popupBounds: normalizeBounds(src.popupBounds, fallback.popupBounds || DONATION_DEFAULTS.popupBounds),
    alertStyle: { durationMs, sound, volume, animation },
    triggers,
  };
}

function computeDonationRamEstimate(settings, perfEnabled) {
  if (!perfEnabled) {
    return { min: 0, max: 0, display: 0, activeWindows: 0 };
  }
  const s = settings && typeof settings === 'object' ? settings : DONATION_DEFAULTS;
  let min = 0;
  let max = 0;
  let display = 0;
  let activeWindows = 0;
  let hasBridge = false;

  for (const p of DONATION_PLATFORMS) {
    const mode = s[p] && s[p].mode;
    if (mode === 'official_embed') {
      min += 60;
      max += 90;
      display += 75;
      activeWindows += 1;
    } else if (mode === 'local_bridge') {
      min += 45;
      max += 65;
      display += 55;
      activeWindows += 1;
      hasBridge = true;
    }
  }

  if (hasBridge && s.inGameDisplay === 'separate_window') {
    min += 35;
    max += 50;
    display += 40;
    activeWindows += 1;
  }

  return { min, max, display, activeWindows };
}

function maskDonationSettings(settings, opts = {}) {
  const s = settings && typeof settings === 'object' ? settings : DONATION_DEFAULTS;
  const perfEnabled = opts.perfEnabled === true;
  const estimatedRamMb = opts.estimatedRamMb || computeDonationRamEstimate(s, perfEnabled);
  return {
    schemaVersion: s.schemaVersion || 1,
    saweria: {
      ...s.saweria,
      overlayUrl: maskOverlayUrl(s.saweria?.overlayUrl || ''),
      hasUrl: Boolean(s.saweria?.overlayUrl),
    },
    sociabuzz: {
      ...s.sociabuzz,
      overlayUrl: maskOverlayUrl(s.sociabuzz?.overlayUrl || ''),
      hasUrl: Boolean(s.sociabuzz?.overlayUrl),
    },
    inGameDisplay: s.inGameDisplay,
    popupBounds: s.popupBounds,
    alertStyle: s.alertStyle,
    triggers: s.triggers,
    perfEnabled,
    estimatedRamMb,
  };
}

function formatIdrAmount(amount) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  const grouped = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp${grouped}`;
}

function parseIdrAmount(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.min(MAX_AMOUNT, Math.floor(raw)) : 0;
  }
  if (typeof raw !== 'string') return 0;
  let cleaned = raw.trim().replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;

  // Strip trailing decimal cents like ",00" or ".00" (1-2 digits after last separator when preceded by digits).
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > lastDot && cleaned.length - lastComma - 1 <= 2) {
    cleaned = cleaned.slice(0, lastComma);
  } else if (lastDot > lastComma && cleaned.length - lastDot - 1 <= 2) {
    cleaned = cleaned.slice(0, lastDot);
  }

  const digits = cleaned.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 0 ? Math.min(MAX_AMOUNT, Math.floor(n)) : 0;
}

function stripControlChars(str) {
  return String(str || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// [perlu verifikasi runtime] Heuristic parser for rendered Saweria / SociaBuzz alert text.
function parseDonationText(platform, rawText) {
  if (!DONATION_PLATFORM_SET.has(platform)) return { ok: false };
  const cleaned = stripControlChars(rawText).slice(0, MAX_RAW_TEXT_LEN);
  if (!cleaned) return { ok: false };

  let matchIdx = -1;
  let matchLen = 0;
  let amount = 0;

  const currencyFirst = cleaned.match(/(?:Rp\.?|IDR)\s*[\d.,]+/i);
  const currencyAfter = !currencyFirst ? cleaned.match(/[\d.,]+\s*(?:IDR|Rp\.?)/i) : null;
  if (currencyFirst) {
    matchIdx = currencyFirst.index;
    matchLen = currencyFirst[0].length;
    amount = parseIdrAmount(currencyFirst[0]);
  } else if (currencyAfter) {
    matchIdx = currencyAfter.index;
    matchLen = currencyAfter[0].length;
    amount = parseIdrAmount(currencyAfter[0]);
  } else {
    const verbMatch = cleaned.match(
      /(?:baru saja\s+)?(?:memberikan?|mengirimkan?|mendukung|sebesar|sawer|just gave|gave|donated|sent|tip(?:ped)?)\s+(?:Rp\.?\s*|IDR\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{4,})/i
    );
    if (!verbMatch) return { ok: false };
    matchIdx = verbMatch.index;
    matchLen = verbMatch[0].length;
    amount = parseIdrAmount(verbMatch[1]);
  }

  if (amount <= 0) return { ok: false };

  const before = stripControlChars(cleaned.slice(0, matchIdx))
    .replace(/\b(?:baru saja|telah|mengirim(?:kan)?|memberi(?:kan)?|mendukung|donasi|sawer|support|dukungan|sebesar|dari|just gave|gave|donated|sent|tipped?)\b.*$/i, '')
    .replace(/[:\-–—|]+$/, '')
    .trim();

  const after = stripControlChars(cleaned.slice(matchIdx + matchLen))
    .replace(/^[:\-–—|]+/, '')
    .trim();

  const user = (before || 'Anonim').slice(0, 80);
  const message = after.slice(0, 240);

  return {
    ok: true,
    platform,
    user,
    amount,
    amountFormatted: formatIdrAmount(amount),
    currency: 'IDR',
    message,
  };
}

// Tiered matching: per actionType, only the eligible rule with the highest minAmount (not in cooldown) wins.
function selectDonationTriggers(triggers, event, cooldownMap, nowMs = Date.now()) {
  if (!Array.isArray(triggers) || !triggers.length || !event || typeof event !== 'object') {
    return [];
  }
  const platform = event.platform;
  const amount = Math.max(0, Math.floor(Number(event.amount) || 0));
  const winners = new Map();

  for (let i = 0; i < triggers.length; i++) {
    const t = triggers[i];
    if (!t || t.enabled === false) continue;
    if (t.platform !== 'any' && t.platform !== platform) continue;
    if (!TRIGGER_ACTION_SET.has(t.actionType)) continue;
    const minAmount = Math.max(0, Math.floor(Number(t.minAmount) || 0));
    if (amount < minAmount) continue;
    if (cooldownMap && typeof cooldownMap.get === 'function') {
      const expiresAt = Number(cooldownMap.get(t.id)) || 0;
      if (expiresAt > nowMs) continue;
    }

    const prev = winners.get(t.actionType);
    if (!prev || minAmount > prev.minAmount) {
      winners.set(t.actionType, t);
    }
  }

  return Array.from(winners.values());
}

module.exports = {
  DONATION_PLATFORMS,
  DONATION_MODES,
  INGAME_DISPLAY_MODES,
  DONATION_ALERT_ANIMS,
  TRIGGER_ACTION_TYPES,
  DONATION_URL_MASK,
  MAX_DONATION_URL_LEN,
  MAX_TRIGGERS,
  ALLOWED_DONATION_HOSTS,
  DONATION_DEFAULTS,
  validateDonationUrl,
  maskOverlayUrl,
  resolveSubmittedOverlayUrl,
  normalizeBounds,
  normalizeTrigger,
  normalizeDonationSettings,
  computeDonationRamEstimate,
  maskDonationSettings,
  formatIdrAmount,
  parseIdrAmount,
  parseDonationText,
  selectDonationTriggers,
};
