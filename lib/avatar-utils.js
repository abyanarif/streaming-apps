'use strict';

// Pure CJS helpers for Reactive Avatar Studio (lazy-loaded via APP_PATH, 0 ms startup cost).

const OBS_EVENT_SUB_ALL = 2047;
const OBS_EVENT_SUB_INPUT_VOLUME_METERS = 1 << 16; // 65536
const OBS_EVENT_SUB_WITH_METERS = OBS_EVENT_SUB_ALL | OBS_EVENT_SUB_INPUT_VOLUME_METERS; // 67583

const AVATAR_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_SVG_TEMPLATE_MAX_BYTES = 512 * 1024;
const AVATAR_MAX_USER_TEMPLATES = 20;
const AVATAR_MAX_CUSTOM_EXPRS = 20;
const AVATAR_MAX_REACTION_RULES = 40;
const AVATAR_MAX_QUEUE = 5;

const REQUIRED_SVG_LAYER_IDS = [
  'layer-bg-fx',
  'layer-body',
  'layer-head',
  'layer-eyes',
  'layer-mouth',
  'layer-accessory',
  'layer-fg-fx',
];
const USER_TEMPLATE_ID_RE = /^user-[a-z0-9][a-z0-9_-]{1,42}$/;

const VALID_SLOTS = new Set(['idle', 'talk', 'blink', 'shout']);
const VALID_COLORS = new Set(['primary', 'accent', 'success', 'warning', 'danger', 'live']);
const VALID_ICONS = new Set([
  'smile', 'sparkles', 'flame', 'heart', 'zap', 'coins', 'star',
  'laugh', 'frown', 'angry', 'alert-triangle', 'moon', 'volume-2', 'mic', 'gift', 'users'
]);
const VALID_REACTION_SOURCES = new Set([
  'saweria', 'sociabuzz', 'youtube-superchat', 'youtube-membership',
  'tiktok-gift', 'tiktok-follow', 'any'
]);
const VALID_VOICE_SOURCES = new Set(['obs-ws', 'local-mic']);
const VALID_EXPR_MODES = new Set(['toggle', 'timed']);

const CUSTOM_EXPR_ID_RE = /^custom-[a-z0-9-]{2,32}$/;
const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const TEMPLATE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const ASSET_FILENAME_RE = /^[a-zA-Z0-9._-]{1,120}\.(png|webp|gif)$/;

const BUILTIN_EXPRESSIONS = [
  { id: 'neutral', label: 'Netral', icon: 'smile', color: 'primary', mode: 'toggle', durationMs: 0, isCustom: false },
  { id: 'happy', label: 'Senang', icon: 'laugh', color: 'success', mode: 'toggle', durationMs: 0, isCustom: false },
  { id: 'angry', label: 'Marah', icon: 'flame', color: 'danger', mode: 'toggle', durationMs: 0, isCustom: false },
  { id: 'shock', label: 'Kaget', icon: 'alert-triangle', color: 'warning', mode: 'timed', durationMs: 3500, isCustom: false },
  { id: 'sad', label: 'Sedih', icon: 'frown', color: 'accent', mode: 'toggle', durationMs: 0, isCustom: false },
  { id: 'rich', label: 'Sultan', icon: 'coins', color: 'warning', mode: 'timed', durationMs: 5500, isCustom: false },
  { id: 'hype', label: 'Hype', icon: 'zap', color: 'live', mode: 'timed', durationMs: 4500, isCustom: false },
  { id: 'sleepy', label: 'Ngantuk', icon: 'moon', color: 'accent', mode: 'toggle', durationMs: 0, isCustom: false },
];

const BUILTIN_EXPR_IDS = new Set(BUILTIN_EXPRESSIONS.map(e => e.id));

const AVATAR_DEFAULTS = {
  schemaVersion: 1,
  templateId: 'gamer-hoodie-cozy',
  colors: {
    skin: '#ffd6bd',
    hair: '#5b4b8a',
    outfit: '#2f9e95',
    accent: '#ffc43d',
    eye: '#3b6fd8',
    outline: '#241c38',
  },
  baseExpr: 'neutral',
  voiceSource: 'obs-ws',
  obsInputName: '',
  localMicDeviceId: '',
  talkThresholdDb: -42,
  shoutThresholdDb: -18,
  hysteresisDb: 3,
  holdMs: 180,
  autoBlink: true,
  blinkMinMs: 2600,
  blinkMaxMs: 5800,
  blinkDurMs: 130,
  physics: {
    breathing: true,
    bounce: true,
    shake: true,
    intensity: 1,
  },
  obsCanvas: {
    size: 512,
    mirror: false,
  },
  customExpressions: [],
  reactionsEnabled: true,
  reactionRules: [
    {
      id: 'rule-saweria-big',
      enabled: true,
      source: 'saweria',
      minAmount: 50000,
      exprId: 'rich',
      durationMs: 6000,
      cooldownMs: 3000,
      priority: 3,
    },
    {
      id: 'rule-sociabuzz-big',
      enabled: true,
      source: 'sociabuzz',
      minAmount: 50000,
      exprId: 'rich',
      durationMs: 6000,
      cooldownMs: 3000,
      priority: 3,
    },
    {
      id: 'rule-tiktok-gift',
      enabled: true,
      source: 'tiktok-gift',
      minAmount: 50,
      exprId: 'hype',
      durationMs: 4500,
      cooldownMs: 2000,
      priority: 2,
    },
  ],
};

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(val, min, max, fallback) {
  return Math.round(clampNum(val, min, max, fallback));
}

function normalizeHexColor(val, fallback) {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (HEX_COLOR_RE.test(trimmed)) return trimmed.toLowerCase();
  }
  return fallback;
}

// Supports the 5 required color tokens (skin, hair, outfit, accent, eye) plus optional outline.
function normalizeAvatarColors(raw, defaults = AVATAR_DEFAULTS.colors) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const def = defaults && typeof defaults === 'object' && !Array.isArray(defaults) ? defaults : AVATAR_DEFAULTS.colors;
  const out = {
    skin: normalizeHexColor(src.skin, normalizeHexColor(def.skin, AVATAR_DEFAULTS.colors.skin)),
    hair: normalizeHexColor(src.hair, normalizeHexColor(def.hair, AVATAR_DEFAULTS.colors.hair)),
    outfit: normalizeHexColor(src.outfit, normalizeHexColor(def.outfit, AVATAR_DEFAULTS.colors.outfit)),
    accent: normalizeHexColor(src.accent, normalizeHexColor(def.accent, AVATAR_DEFAULTS.colors.accent)),
    eye: normalizeHexColor(src.eye, normalizeHexColor(def.eye, AVATAR_DEFAULTS.colors.eye)),
  };
  const outlineCandidate = typeof src.outline === 'string' && HEX_COLOR_RE.test(src.outline.trim())
    ? src.outline.trim().toLowerCase()
    : (typeof def.outline === 'string' && HEX_COLOR_RE.test(def.outline.trim()) ? def.outline.trim().toLowerCase() : null);
  if (outlineCandidate) out.outline = outlineCandidate;
  return out;
}

function normalizeSlotFilename(val) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || !ASSET_FILENAME_RE.test(trimmed)) return null;
  return trimmed;
}

function normalizeCustomExpression(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!CUSTOM_EXPR_ID_RE.test(id)) return null;
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 40) : '';
  if (!label) return null;
  const icon = typeof raw.icon === 'string' && VALID_ICONS.has(raw.icon.trim()) ? raw.icon.trim() : 'sparkles';
  const color = typeof raw.color === 'string' && VALID_COLORS.has(raw.color.trim()) ? raw.color.trim() : 'primary';
  const mode = typeof raw.mode === 'string' && VALID_EXPR_MODES.has(raw.mode.trim()) ? raw.mode.trim() : 'toggle';
  const durationMs = mode === 'timed' ? clampInt(raw.durationMs, 500, 60000, 3500) : 0;
  const imgs = raw.images && typeof raw.images === 'object' && !Array.isArray(raw.images) ? raw.images : {};
  return {
    id,
    label,
    icon,
    color,
    mode,
    durationMs,
    images: {
      idle: normalizeSlotFilename(imgs.idle),
      talk: normalizeSlotFilename(imgs.talk),
      blink: normalizeSlotFilename(imgs.blink),
      shout: normalizeSlotFilename(imgs.shout),
    },
  };
}

function normalizeReactionRule(raw, idx = 0) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = typeof raw.source === 'string' ? raw.source.trim() : '';
  if (!VALID_REACTION_SOURCES.has(source)) return null;
  const exprId = typeof raw.exprId === 'string' ? raw.exprId.trim() : '';
  if (!exprId || (!BUILTIN_EXPR_IDS.has(exprId) && !CUSTOM_EXPR_ID_RE.test(exprId))) return null;
  const rawId = typeof raw.id === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(raw.id.trim())
    ? raw.id.trim()
    : `rule-${idx + 1}`;
  return {
    id: rawId,
    enabled: raw.enabled !== false,
    source,
    minAmount: clampNum(raw.minAmount, 0, 1000000000, 0),
    exprId,
    durationMs: clampInt(raw.durationMs, 500, 60000, 4500),
    cooldownMs: clampInt(raw.cooldownMs, 0, 300000, 2000),
    priority: clampInt(raw.priority, 1, 10, 2),
  };
}

function normalizeAvatarSettings(raw, defaults = AVATAR_DEFAULTS) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const def = defaults && typeof defaults === 'object' ? defaults : AVATAR_DEFAULTS;

  const templateId = typeof src.templateId === 'string' && TEMPLATE_ID_RE.test(src.templateId.trim())
    ? src.templateId.trim()
    : def.templateId;
  const voiceSource = typeof src.voiceSource === 'string' && VALID_VOICE_SOURCES.has(src.voiceSource.trim())
    ? src.voiceSource.trim()
    : def.voiceSource;

  const talkThresholdDb = clampNum(src.talkThresholdDb, -60, -5, def.talkThresholdDb);
  let shoutThresholdDb = clampNum(src.shoutThresholdDb, -40, 0, def.shoutThresholdDb);
  if (shoutThresholdDb <= talkThresholdDb) {
    shoutThresholdDb = Math.min(0, talkThresholdDb + 6);
  }
  const hysteresisDb = clampNum(src.hysteresisDb, 1, 8, def.hysteresisDb);
  const holdMs = clampInt(src.holdMs, 50, 1000, def.holdMs);

  const blinkMinMs = clampInt(src.blinkMinMs, 1000, 15000, def.blinkMinMs);
  let blinkMaxMs = clampInt(src.blinkMaxMs, 1000, 15000, def.blinkMaxMs);
  if (blinkMaxMs < blinkMinMs) blinkMaxMs = blinkMinMs;
  const blinkDurMs = clampInt(src.blinkDurMs, 70, 300, def.blinkDurMs);

  const rawPhys = src.physics && typeof src.physics === 'object' && !Array.isArray(src.physics) ? src.physics : {};
  const physics = {
    breathing: typeof rawPhys.breathing === 'boolean' ? rawPhys.breathing : def.physics.breathing,
    bounce: typeof rawPhys.bounce === 'boolean' ? rawPhys.bounce : def.physics.bounce,
    shake: typeof rawPhys.shake === 'boolean' ? rawPhys.shake : def.physics.shake,
    intensity: clampNum(rawPhys.intensity, 0.2, 2, def.physics.intensity),
  };

  const rawCanvas = src.obsCanvas && typeof src.obsCanvas === 'object' && !Array.isArray(src.obsCanvas) ? src.obsCanvas : {};
  const obsCanvas = {
    size: clampInt(rawCanvas.size, 256, 1024, def.obsCanvas.size),
    mirror: typeof rawCanvas.mirror === 'boolean' ? rawCanvas.mirror : def.obsCanvas.mirror,
  };

  const customSeen = new Set();
  const customExpressions = [];
  if (Array.isArray(src.customExpressions)) {
    for (const item of src.customExpressions) {
      if (customExpressions.length >= AVATAR_MAX_CUSTOM_EXPRS) break;
      const norm = normalizeCustomExpression(item);
      if (!norm || customSeen.has(norm.id)) continue;
      customSeen.add(norm.id);
      customExpressions.push(norm);
    }
  } else if (Array.isArray(def.customExpressions)) {
    for (const item of def.customExpressions) {
      const norm = normalizeCustomExpression(item);
      if (norm && !customSeen.has(norm.id)) {
        customSeen.add(norm.id);
        customExpressions.push(norm);
      }
    }
  }

  const reactionRules = [];
  const rawRules = Array.isArray(src.reactionRules) ? src.reactionRules : (Array.isArray(def.reactionRules) ? def.reactionRules : []);
  for (let i = 0; i < rawRules.length && reactionRules.length < AVATAR_MAX_REACTION_RULES; i++) {
    const norm = normalizeReactionRule(rawRules[i], i);
    if (norm) reactionRules.push(norm);
  }

  const candidateBase = typeof src.baseExpr === 'string' ? src.baseExpr.trim() : def.baseExpr;
  const baseExpr = (BUILTIN_EXPR_IDS.has(candidateBase) || customSeen.has(candidateBase))
    ? candidateBase
    : 'neutral';

  return {
    schemaVersion: 1,
    templateId,
    colors: normalizeAvatarColors(src.colors, def.colors),
    baseExpr,
    voiceSource,
    obsInputName: typeof src.obsInputName === 'string' ? src.obsInputName.trim().slice(0, 200) : def.obsInputName,
    localMicDeviceId: typeof src.localMicDeviceId === 'string' ? src.localMicDeviceId.trim().slice(0, 200) : def.localMicDeviceId,
    talkThresholdDb,
    shoutThresholdDb,
    hysteresisDb,
    holdMs,
    autoBlink: typeof src.autoBlink === 'boolean' ? src.autoBlink : def.autoBlink,
    blinkMinMs,
    blinkMaxMs,
    blinkDurMs,
    physics,
    obsCanvas,
    customExpressions,
    reactionsEnabled: typeof src.reactionsEnabled === 'boolean' ? src.reactionsEnabled : def.reactionsEnabled,
    reactionRules,
  };
}

// Safely extract highest finite peak from OBS WS v5 inputLevelsMul (supports nested [[mag, peak, inputPeak], ...] or flat arrays).
function extractObsMeterPeak(inputLevelsMul) {
  if (!Array.isArray(inputLevelsMul) || inputLevelsMul.length === 0) return 0;
  let maxPeak = 0;
  for (const ch of inputLevelsMul) {
    if (Array.isArray(ch)) {
      // Standard OBS WS v5 channel tuple: [magnitude, peak, inputPeak]
      const peakVal = Number(ch[1]);
      const magVal = Number(ch[0]);
      const inputPeakVal = Number(ch[2]);
      const candidate = Number.isFinite(peakVal) && peakVal >= 0
        ? peakVal
        : (Number.isFinite(magVal) && magVal >= 0 ? magVal : (Number.isFinite(inputPeakVal) && inputPeakVal >= 0 ? inputPeakVal : 0));
      if (candidate > maxPeak) maxPeak = candidate;
    } else {
      const flatVal = Number(ch);
      if (Number.isFinite(flatVal) && flatVal >= 0 && flatVal > maxPeak) {
        maxPeak = flatVal;
      }
    }
  }
  return maxPeak;
}

function selectObsMeterInput(inputs, preferredName = '') {
  if (!Array.isArray(inputs) || inputs.length === 0) return null;
  const pref = typeof preferredName === 'string' ? preferredName.trim() : '';
  if (pref) {
    const exact = inputs.find(i => i && typeof i.inputName === 'string' && i.inputName === pref);
    if (exact) return exact;
    const lower = pref.toLowerCase();
    const ci = inputs.find(i => i && typeof i.inputName === 'string' && i.inputName.toLowerCase() === lower);
    if (ci) return ci;
    return null;
  }
  const micLike = inputs.find(i => i && typeof i.inputName === 'string' && /mic|mikrofon|audio input/i.test(i.inputName));
  if (micLike) return micLike;
  return inputs.find(i => i && Array.isArray(i.inputLevelsMul) && i.inputLevelsMul.length > 0) || null;
}

function linearToDb(peak) {
  const p = Number(peak);
  if (!Number.isFinite(p) || p <= 0.0001) return -60;
  return Math.max(-60, Math.min(0, 20 * Math.log10(p)));
}

function dbToLevel(db) {
  const d = Number(db);
  if (!Number.isFinite(d)) return 0;
  return Math.max(0, Math.min(1, (d + 60) / 60));
}

function createVoiceStateMachine() {
  return {
    state: 'idle',
    db: -60,
    level: 0,
    holdUntilMs: 0,
  };
}

function stepVoiceState(prevState, rawDb, nowMs, cfg = AVATAR_DEFAULTS) {
  const prev = prevState && typeof prevState === 'object' ? prevState : createVoiceStateMachine();
  const db = clampNum(rawDb, -60, 0, -60);
  const level = dbToLevel(db);
  const talkTh = clampNum(cfg.talkThresholdDb, -60, -5, -42);
  const shoutTh = Math.max(talkTh + 1, clampNum(cfg.shoutThresholdDb, -40, 0, -18));
  const hyst = clampNum(cfg.hysteresisDb, 1, 8, 3);
  const holdMs = clampInt(cfg.holdMs, 50, 1000, 180);
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();

  let nextState = 'idle';
  let holdUntilMs = prev.holdUntilMs || 0;

  if (db >= shoutTh) {
    nextState = 'shout';
    holdUntilMs = now + holdMs;
  } else if (prev.state === 'shout' && db >= shoutTh - hyst) {
    nextState = 'shout';
    holdUntilMs = now + holdMs;
  } else if (db >= talkTh) {
    nextState = 'talk';
    holdUntilMs = now + holdMs;
  } else if ((prev.state === 'talk' || prev.state === 'shout') && db >= talkTh - hyst) {
    nextState = 'talk';
    holdUntilMs = now + holdMs;
  } else if ((prev.state === 'talk' || prev.state === 'shout') && now < holdUntilMs) {
    nextState = 'talk';
  } else {
    nextState = 'idle';
    holdUntilMs = 0;
  }

  return {
    state: nextState,
    db: Math.round(db * 10) / 10,
    level: Math.round(level * 1000) / 1000,
    holdUntilMs,
  };
}

function shouldEmitVoiceFrame(lastEmitted, next, nowMs, minIntervalMs = 40, minDelta = 0.03) {
  if (!next || typeof next !== 'object') return false;
  if (!lastEmitted || typeof lastEmitted !== 'object') return true;
  if (lastEmitted.state !== next.state) return true;
  const elapsed = nowMs - (lastEmitted.ts || 0);
  if (elapsed < minIntervalMs) return false;
  return Math.abs((next.level || 0) - (lastEmitted.level || 0)) >= minDelta;
}

// Raster-only magic-byte validation (PNG, GIF, WebP). Rejects SVG/HTML/arbitrary binaries.
function detectImageBufferType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47 &&
      buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A) {
    return { ext: '.png', mime: 'image/png' };
  }
  // GIF: GIF87a or GIF89a
  const gifSig = buf.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { ext: '.gif', mime: 'image/gif' };
  }
  // WebP: RIFF????WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function matchHighestTierReaction(rules, source, amount, cooldownMap, nowMs = Date.now()) {
  if (!Array.isArray(rules) || !rules.length) return null;
  const src = typeof source === 'string' ? source.trim() : '';
  const amt = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  let winner = null;
  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    if (rule.source !== source && rule.source !== 'any' && rule.source !== src) continue;
    if (amt < Number(rule.minAmount || 0)) continue;
    if (cooldownMap && typeof cooldownMap.get === 'function') {
      const lastAt = cooldownMap.get(rule.id) || 0;
      if (nowMs - lastAt < Number(rule.cooldownMs || 0)) continue;
    }
    if (!winner) {
      winner = rule;
    } else if (Number(rule.minAmount) > Number(winner.minAmount)) {
      winner = rule;
    } else if (Number(rule.minAmount) === Number(winner.minAmount) && Number(rule.priority || 0) > Number(winner.priority || 0)) {
      winner = rule;
    }
  }
  return winner;
}

function buildPublicExpressionsList(settings) {
  const customList = (settings && Array.isArray(settings.customExpressions)) ? settings.customExpressions : [];
  const builtins = BUILTIN_EXPRESSIONS.map(e => ({ ...e }));
  const customs = customList.map(c => ({
    id: c.id,
    label: c.label,
    icon: c.icon,
    color: c.color,
    mode: c.mode,
    durationMs: c.durationMs,
    isCustom: true,
    images: { ...c.images },
  }));
  return builtins.concat(customs);
}

function isValidExprId(exprId, settings) {
  if (typeof exprId !== 'string' || !exprId) return false;
  if (BUILTIN_EXPR_IDS.has(exprId)) return true;
  const list = (settings && Array.isArray(settings.customExpressions)) ? settings.customExpressions : [];
  return list.some(c => c && c.id === exprId);
}

function parseNumericAmount(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.,]/g, '');
    if (!cleaned) return 0;
    const digits = cleaned.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.');
    const n = Number(digits);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }
  return 0;
}

function sanitizeSvgStyleText(css) {
  return String(css || '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/behavior\s*:[^;}]*/gi, '')
    .replace(/(?:-webkit-)?backdrop-filter\s*:[^;}]*/gi, '');
}

function stripPairedTagsLoop(input, tags) {
  let out = input;
  const group = tags.join('|');
  const re = new RegExp(`<\\s*(?:${group})\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*(?:${group})\\s*>`, 'gi');
  let prev;
  do {
    prev = out;
    out = out.replace(re, '');
  } while (out !== prev);
  return out;
}

function stripSingleTagsLoop(input, tags) {
  let out = input;
  const group = tags.join('|');
  const re = new RegExp(`<\\s*\\/?\\s*(?:${group})\\b[^>]*\\/?>`, 'gi');
  let prev;
  do {
    prev = out;
    out = out.replace(re, '');
  } while (out !== prev);
  return out;
}

// Strict server-side sanitizer & validator for user-imported layered SVG avatar templates.
function sanitizeUserSvgTemplate(rawInput) {
  let str = '';
  let byteLen = 0;
  if (Buffer.isBuffer(rawInput)) {
    byteLen = rawInput.length;
    if (byteLen === 0) return { ok: false, status: 400, error: 'File SVG kosong.' };
    if (byteLen > AVATAR_SVG_TEMPLATE_MAX_BYTES) {
      return { ok: false, status: 413, error: 'Ukuran file SVG maksimal 512 KB.' };
    }
    str = rawInput.toString('utf8');
  } else if (typeof rawInput === 'string') {
    byteLen = Buffer.byteLength(rawInput, 'utf8');
    if (byteLen === 0 || !rawInput.trim()) return { ok: false, status: 400, error: 'File SVG kosong.' };
    if (byteLen > AVATAR_SVG_TEMPLATE_MAX_BYTES) {
      return { ok: false, status: 413, error: 'Ukuran file SVG maksimal 512 KB.' };
    }
    str = rawInput;
  } else {
    return { ok: false, status: 400, error: 'File bukan dokumen SVG yang valid.' };
  }

  if (str.includes('\0')) {
    return { ok: false, status: 400, error: 'File SVG mengandung karakter tidak valid.' };
  }

  // Strip UTF-8 BOM, XML prolog, DOCTYPE
  str = str.replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '');

  const startMatch = str.match(/<svg\b/i);
  const endIdx = str.toLowerCase().lastIndexOf('</svg>');
  if (!startMatch || endIdx < 0 || endIdx < startMatch.index) {
    return { ok: false, status: 400, error: 'File bukan dokumen SVG yang valid.' };
  }
  let cleaned = str.slice(startMatch.index, endIdx + 6);

  // Strip HTML comments
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');

  // Loop-strip dangerous paired blocks (prevents nested tag smuggling)
  const dangerousPaired = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'metadata', 'c2pa:manifest'];
  cleaned = stripPairedTagsLoop(cleaned, dangerousPaired);

  // Loop-strip standalone/self-closing dangerous tags
  const dangerousSingle = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'link', 'meta', 'image', 'audio', 'video', 'base', 'metadata', 'c2pa:manifest'];
  cleaned = stripSingleTagsLoop(cleaned, dangerousSingle);

  // Strip xmlns:c2pa declarations
  cleaned = cleaned.replace(/\s+xmlns:c2pa\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Loop-strip inline event handler attributes (on*)
  let prev;
  do {
    prev = cleaned;
    cleaned = cleaned.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  } while (cleaned !== prev);

  // Strip src attributes completely
  cleaned = cleaned.replace(/\s+src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Strip external href / xlink:href (allow internal #fragment only)
  cleaned = cleaned.replace(/\s+(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, dq, sq, uq) => {
    const val = String(dq ?? sq ?? uq ?? '').trim();
    if (val.startsWith('#')) return m;
    return '';
  });

  // Strip any attribute containing javascript:, vbscript:, or data: URI schemes
  cleaned = cleaned.replace(/\s+[a-z0-9:_-]+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (m, dq, sq, uq) => {
    const val = String(dq ?? sq ?? uq ?? '').trim();
    if (/^\s*(?:javascript|vbscript|data)\s*:/i.test(val) || /(?:javascript|vbscript)\s*:/i.test(val)) {
      return '';
    }
    return m;
  });

  // Sanitize <style> blocks
  cleaned = cleaned.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, open, css, close) => {
    return `${open}${sanitizeSvgStyleText(css)}${close}`;
  });

  // Sanitize inline style="..." attributes
  cleaned = cleaned.replace(/(\sstyle\s*=\s*")([^"]*)(")/gi, (_, open, css, close) => `${open}${sanitizeSvgStyleText(css)}${close}`);
  cleaned = cleaned.replace(/(\sstyle\s*=\s*')([^']*)(')/gi, (_, open, css, close) => `${open}${sanitizeSvgStyleText(css)}${close}`);

  // Ensure root <svg> has class "av" so OBS/Studio CSS sizing always applies
  cleaned = cleaned.replace(/^<svg\b([^>]*)>/i, (full, attrs) => {
    if (/\sclass\s*=\s*"([^"]*)"/i.test(attrs)) {
      const nextAttrs = attrs.replace(/(\sclass\s*=\s*")([^"]*)(")/i, (_, o, val, c) => {
        const tokens = val.trim().split(/\s+/).filter(Boolean);
        if (!tokens.includes('av')) tokens.push('av');
        return `${o}${tokens.join(' ')}${c}`;
      });
      return `<svg${nextAttrs}>`;
    }
    if (/\sclass\s*=\s*'([^']*)'/i.test(attrs)) {
      const nextAttrs = attrs.replace(/(\sclass\s*=\s*')([^']*)(')/i, (_, o, val, c) => {
        const tokens = val.trim().split(/\s+/).filter(Boolean);
        if (!tokens.includes('av')) tokens.push('av');
        return `${o}${tokens.join(' ')}${c}`;
      });
      return `<svg${nextAttrs}>`;
    }
    return `<svg class="av"${attrs}>`;
  });

  // Validate all 7 required layer IDs exist
  const missingLayers = [];
  for (const layerId of REQUIRED_SVG_LAYER_IDS) {
    const escaped = layerId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const idRe = new RegExp(`\\bid\\s*=\\s*(?:"${escaped}"|'${escaped}')`, 'i');
    if (!idRe.test(cleaned)) missingLayers.push(layerId);
  }
  if (missingLayers.length > 0) {
    return {
      ok: false,
      status: 400,
      missingLayers,
      error: `Template SVG belum lengkap. Layer wajib yang hilang: ${missingLayers.map(id => `#${id}`).join(', ')}`,
    };
  }

  // Extract optional default --av-* hex colors
  const extractedColors = {};
  const colorVarRe = /--av-(skin|hair|outfit|accent|eye|outline)\s*:\s*(#[0-9a-fA-F]{3,6})\b/gi;
  let cm;
  while ((cm = colorVarRe.exec(cleaned)) !== null) {
    const key = cm[1].toLowerCase();
    if (!extractedColors[key]) extractedColors[key] = cm[2].toLowerCase();
  }
  const defaultColors = normalizeAvatarColors(extractedColors, AVATAR_DEFAULTS.colors);

  // Final safety assertion
  if (/<(?:script|foreignobject|iframe|object|embed|image|metadata)\b/i.test(cleaned) ||
      /\son[a-z]+\s*=/i.test(cleaned) ||
      /javascript\s*:/i.test(cleaned) ||
      /c2pa:manifest|xmlns:c2pa/i.test(cleaned)) {
    return { ok: false, status: 400, error: 'Template SVG masih mengandung elemen tidak aman.' };
  }

  return { ok: true, svg: cleaned, defaultColors };
}

module.exports = {
  OBS_EVENT_SUB_ALL,
  OBS_EVENT_SUB_INPUT_VOLUME_METERS,
  OBS_EVENT_SUB_WITH_METERS,
  AVATAR_UPLOAD_MAX_BYTES,
  AVATAR_SVG_TEMPLATE_MAX_BYTES,
  AVATAR_MAX_USER_TEMPLATES,
  AVATAR_MAX_CUSTOM_EXPRS,
  AVATAR_MAX_REACTION_RULES,
  AVATAR_MAX_QUEUE,
  REQUIRED_SVG_LAYER_IDS,
  USER_TEMPLATE_ID_RE,
  VALID_SLOTS,
  VALID_COLORS,
  VALID_ICONS,
  VALID_REACTION_SOURCES,
  VALID_VOICE_SOURCES,
  VALID_EXPR_MODES,
  CUSTOM_EXPR_ID_RE,
  HEX_COLOR_RE,
  TEMPLATE_ID_RE,
  ASSET_FILENAME_RE,
  BUILTIN_EXPRESSIONS,
  BUILTIN_EXPR_IDS,
  AVATAR_DEFAULTS,
  normalizeHexColor,
  normalizeAvatarColors,
  normalizeCustomExpression,
  normalizeReactionRule,
  normalizeAvatarSettings,
  extractObsMeterPeak,
  selectObsMeterInput,
  linearToDb,
  dbToLevel,
  createVoiceStateMachine,
  stepVoiceState,
  shouldEmitVoiceFrame,
  detectImageBufferType,
  matchHighestTierReaction,
  buildPublicExpressionsList,
  isValidExprId,
  parseNumericAmount,
  sanitizeUserSvgTemplate,
};
