'use strict';

const SUBATHON_THEMES = Object.freeze([
  'bersih',
  'neon',
  'tegas',
  'radio',
  'paketdata',
  'retro',
  'cozy',
  'karcis'
]);

const SUBATHON_ROUNDING_MODES = Object.freeze(['floor', 'carryover', 'exact']);
const SUBATHON_SOURCES = Object.freeze(['saweria', 'sociabuzz', 'tiktok-gift']);
const SUBATHON_STATUSES = Object.freeze(['idle', 'running', 'paused', 'ended']);
const MAX_DURATION_SEC = 30 * 24 * 3600; // 30 days
const MAX_ADJUST_SEC = 24 * 3600;

const DEFAULT_SUBATHON_SETTINGS = Object.freeze({
  enabled: false,
  initialSeconds: 3600,
  maxCapSeconds: 0,
  roundingMode: 'floor',
  multiplier: 1,
  addWhilePaused: false,
  allowReviveAfterEnd: false,
  autoPauseOnRestart: true,
  sources: Object.freeze({
    saweria: true,
    sociabuzz: true,
    tiktokGift: true
  }),
  donationRule: Object.freeze({
    unitAmountIdr: 10000,
    secondsPerUnit: 60
  }),
  giftRule: Object.freeze({
    unitCoins: 100,
    secondsPerUnit: 60
  }),
  overlay: Object.freeze({
    theme: 'bersih',
    title: 'SUBATHON',
    opacity: 0.9,
    fontSize: 48,
    showDonor: true,
    showStatus: true,
    lowTimeWarnSec: 300
  })
});

const DEFAULT_SUBATHON_STATE = Object.freeze({
  status: 'idle',
  remainingMs: 3600000,
  endAtMs: null,
  totalAddedSeconds: 0,
  totalEvents: 0,
  totalDonationIdr: 0,
  totalGiftCoins: 0,
  carryoverIdr: 0,
  carryoverCoins: 0,
  lastAddition: null,
  updatedAtMs: 0
});

function clampInt(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampFloat(raw, min, max, decimals, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  const f = Math.pow(10, decimals);
  return Math.round(clamped * f) / f;
}

function sanitizeText(raw, maxLen, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, maxLen);
  return cleaned || fallback;
}

function formatDurationHMS(ms) {
  const totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDeltaShort(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `+${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function normalizeSubathonSettings(raw, fallback = DEFAULT_SUBATHON_SETTINGS) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_SUBATHON_SETTINGS;
  const srcSources = src.sources && typeof src.sources === 'object' ? src.sources : {};
  const fbSources = fb.sources && typeof fb.sources === 'object' ? fb.sources : DEFAULT_SUBATHON_SETTINGS.sources;
  const srcDon = src.donationRule && typeof src.donationRule === 'object' ? src.donationRule : {};
  const fbDon = fb.donationRule && typeof fb.donationRule === 'object' ? fb.donationRule : DEFAULT_SUBATHON_SETTINGS.donationRule;
  const srcGift = src.giftRule && typeof src.giftRule === 'object' ? src.giftRule : {};
  const fbGift = fb.giftRule && typeof fb.giftRule === 'object' ? fb.giftRule : DEFAULT_SUBATHON_SETTINGS.giftRule;
  const srcOv = src.overlay && typeof src.overlay === 'object' ? src.overlay : {};
  const fbOv = fb.overlay && typeof fb.overlay === 'object' ? fb.overlay : DEFAULT_SUBATHON_SETTINGS.overlay;

  const roundingMode = SUBATHON_ROUNDING_MODES.includes(src.roundingMode)
    ? src.roundingMode
    : (SUBATHON_ROUNDING_MODES.includes(fb.roundingMode) ? fb.roundingMode : DEFAULT_SUBATHON_SETTINGS.roundingMode);

  const theme = SUBATHON_THEMES.includes(srcOv.theme)
    ? srcOv.theme
    : (SUBATHON_THEMES.includes(fbOv.theme) ? fbOv.theme : DEFAULT_SUBATHON_SETTINGS.overlay.theme);

  return {
    enabled: src.enabled !== undefined ? !!src.enabled : !!fb.enabled,
    initialSeconds: clampInt(src.initialSeconds, 10, MAX_DURATION_SEC, fb.initialSeconds ?? DEFAULT_SUBATHON_SETTINGS.initialSeconds),
    maxCapSeconds: clampInt(src.maxCapSeconds, 0, MAX_DURATION_SEC, fb.maxCapSeconds ?? DEFAULT_SUBATHON_SETTINGS.maxCapSeconds),
    roundingMode,
    multiplier: clampFloat(src.multiplier, 0.5, 5, 2, fb.multiplier ?? DEFAULT_SUBATHON_SETTINGS.multiplier),
    addWhilePaused: src.addWhilePaused !== undefined ? !!src.addWhilePaused : !!fb.addWhilePaused,
    allowReviveAfterEnd: src.allowReviveAfterEnd !== undefined ? !!src.allowReviveAfterEnd : !!fb.allowReviveAfterEnd,
    autoPauseOnRestart: src.autoPauseOnRestart !== undefined ? !!src.autoPauseOnRestart : (fb.autoPauseOnRestart !== undefined ? !!fb.autoPauseOnRestart : true),
    sources: {
      saweria: srcSources.saweria !== undefined ? !!srcSources.saweria : (fbSources.saweria !== undefined ? !!fbSources.saweria : true),
      sociabuzz: srcSources.sociabuzz !== undefined ? !!srcSources.sociabuzz : (fbSources.sociabuzz !== undefined ? !!fbSources.sociabuzz : true),
      tiktokGift: srcSources.tiktokGift !== undefined ? !!srcSources.tiktokGift : (fbSources.tiktokGift !== undefined ? !!fbSources.tiktokGift : true)
    },
    donationRule: {
      unitAmountIdr: clampInt(srcDon.unitAmountIdr, 1000, 100000000, fbDon.unitAmountIdr ?? DEFAULT_SUBATHON_SETTINGS.donationRule.unitAmountIdr),
      secondsPerUnit: clampInt(srcDon.secondsPerUnit, 1, 86400, fbDon.secondsPerUnit ?? DEFAULT_SUBATHON_SETTINGS.donationRule.secondsPerUnit)
    },
    giftRule: {
      unitCoins: clampInt(srcGift.unitCoins, 1, 10000000, fbGift.unitCoins ?? DEFAULT_SUBATHON_SETTINGS.giftRule.unitCoins),
      secondsPerUnit: clampInt(srcGift.secondsPerUnit, 1, 86400, fbGift.secondsPerUnit ?? DEFAULT_SUBATHON_SETTINGS.giftRule.secondsPerUnit)
    },
    overlay: {
      theme,
      title: sanitizeText(srcOv.title, 40, sanitizeText(fbOv.title, 40, 'SUBATHON')),
      opacity: clampFloat(srcOv.opacity, 0.3, 1, 2, fbOv.opacity ?? DEFAULT_SUBATHON_SETTINGS.overlay.opacity),
      fontSize: clampInt(srcOv.fontSize, 24, 96, fbOv.fontSize ?? DEFAULT_SUBATHON_SETTINGS.overlay.fontSize),
      showDonor: srcOv.showDonor !== undefined ? !!srcOv.showDonor : (fbOv.showDonor !== undefined ? !!fbOv.showDonor : true),
      showStatus: srcOv.showStatus !== undefined ? !!srcOv.showStatus : (fbOv.showStatus !== undefined ? !!fbOv.showStatus : true),
      lowTimeWarnSec: clampInt(srcOv.lowTimeWarnSec, 0, 3600, fbOv.lowTimeWarnSec ?? DEFAULT_SUBATHON_SETTINGS.overlay.lowTimeWarnSec)
    }
  };
}

function normalizeSubathonState(raw, settings, nowMs = Date.now(), isStartup = false) {
  const cfg = normalizeSubathonSettings(settings);
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!src) {
    return {
      ...DEFAULT_SUBATHON_STATE,
      remainingMs: cfg.initialSeconds * 1000,
      updatedAtMs: nowMs
    };
  }

  let status = SUBATHON_STATUSES.includes(src.status) ? src.status : 'idle';
  let remainingMs = Math.max(0, Math.min(MAX_DURATION_SEC * 1000, Math.floor(Number(src.remainingMs) || 0)));
  let endAtMs = Number.isFinite(Number(src.endAtMs)) && Number(src.endAtMs) > 0 ? Math.floor(Number(src.endAtMs)) : null;
  const updatedAtMs = Number.isFinite(Number(src.updatedAtMs)) && Number(src.updatedAtMs) > 0 ? Math.floor(Number(src.updatedAtMs)) : 0;

  if (status === 'idle' && remainingMs <= 0) {
    remainingMs = cfg.initialSeconds * 1000;
  }

  if (status === 'running') {
    if (!endAtMs) {
      status = remainingMs > 0 ? 'paused' : 'ended';
    } else if (isStartup && cfg.autoPauseOnRestart) {
      const savedRem = updatedAtMs > 0 ? Math.max(0, endAtMs - updatedAtMs) : Math.max(0, endAtMs - nowMs);
      remainingMs = Math.min(MAX_DURATION_SEC * 1000, savedRem);
      status = remainingMs > 0 ? 'paused' : 'ended';
      endAtMs = null;
    } else {
      const rem = Math.max(0, endAtMs - nowMs);
      if (rem <= 0) {
        status = 'ended';
        remainingMs = 0;
        endAtMs = null;
      } else {
        remainingMs = rem;
      }
    }
  } else {
    endAtMs = null;
    if (status === 'ended') remainingMs = 0;
  }

  const lastAddition = src.lastAddition && typeof src.lastAddition === 'object' ? src.lastAddition : null;

  return {
    status,
    remainingMs,
    endAtMs,
    totalAddedSeconds: Math.max(0, Math.floor(Number(src.totalAddedSeconds) || 0)),
    totalEvents: Math.max(0, Math.floor(Number(src.totalEvents) || 0)),
    totalDonationIdr: Math.max(0, Math.floor(Number(src.totalDonationIdr) || 0)),
    totalGiftCoins: Math.max(0, Math.floor(Number(src.totalGiftCoins) || 0)),
    carryoverIdr: Math.max(0, Math.floor(Number(src.carryoverIdr) || 0)),
    carryoverCoins: Math.max(0, Math.floor(Number(src.carryoverCoins) || 0)),
    lastAddition,
    updatedAtMs: updatedAtMs || nowMs
  };
}

function calculateSubathonAddition({ source, amount, settings, carryover = 0 }) {
  const cfg = normalizeSubathonSettings(settings);
  const safeAmount = Math.max(0, Math.floor(Number(amount) || 0));
  const safeCarry = Math.max(0, Math.floor(Number(carryover) || 0));
  const isGift = source === 'tiktok-gift';
  const unitSize = isGift ? cfg.giftRule.unitCoins : cfg.donationRule.unitAmountIdr;
  const secondsPerUnit = isGift ? cfg.giftRule.secondsPerUnit : cfg.donationRule.secondsPerUnit;

  if (safeAmount <= 0 || unitSize <= 0 || secondsPerUnit <= 0) {
    return {
      addedSeconds: 0,
      units: 0,
      nextCarryover: safeCarry,
      appliedMultiplier: cfg.multiplier,
      unitSize,
      secondsPerUnit
    };
  }

  let units = 0;
  let nextCarryover = safeCarry;
  let rawSeconds = 0;

  if (cfg.roundingMode === 'carryover') {
    const pool = safeCarry + safeAmount;
    units = Math.floor(pool / unitSize);
    nextCarryover = pool - (units * unitSize);
    rawSeconds = units * secondsPerUnit;
  } else if (cfg.roundingMode === 'exact') {
    units = safeAmount / unitSize;
    nextCarryover = 0;
    rawSeconds = units * secondsPerUnit;
  } else {
    units = Math.floor(safeAmount / unitSize);
    nextCarryover = safeCarry;
    rawSeconds = units * secondsPerUnit;
  }

  const addedSeconds = Math.max(0, Math.round(rawSeconds * cfg.multiplier));
  return {
    addedSeconds,
    units,
    nextCarryover,
    appliedMultiplier: cfg.multiplier,
    unitSize,
    secondsPerUnit
  };
}

function isSourceEnabled(settings, source) {
  if (source === 'saweria') return settings.sources.saweria === true;
  if (source === 'sociabuzz') return settings.sources.sociabuzz === true;
  if (source === 'tiktok-gift') return settings.sources.tiktokGift === true;
  return false;
}

function createSubathonEngine(options = {}) {
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
  let settings = normalizeSubathonSettings(options.settings);
  let state = normalizeSubathonState(options.state, settings, nowFn(), options.isStartup === true);
  let eventSeq = 0;

  function nextId(prefix) {
    eventSeq += 1;
    return `${prefix}-${nowFn()}-${eventSeq}`;
  }

  function reconcile(now) {
    if (state.status === 'running' && state.endAtMs !== null) {
      const rem = state.endAtMs - now;
      if (rem <= 0) {
        state.status = 'ended';
        state.remainingMs = 0;
        state.endAtMs = null;
        state.updatedAtMs = now;
        return true;
      }
      state.remainingMs = rem;
    }
    return false;
  }

  function cloneSettings() {
    return {
      ...settings,
      sources: { ...settings.sources },
      donationRule: { ...settings.donationRule },
      giftRule: { ...settings.giftRule },
      overlay: { ...settings.overlay }
    };
  }

  function getState() {
    const now = nowFn();
    reconcile(now);
    const liveRemaining = state.status === 'running' && state.endAtMs !== null
      ? Math.max(0, state.endAtMs - now)
      : state.remainingMs;
    return {
      ...state,
      remainingMs: liveRemaining,
      serverNowMs: now,
      settings: cloneSettings()
    };
  }

  function getRawStateForPersist() {
    const now = nowFn();
    reconcile(now);
    return { ...state };
  }

  function getSettings() {
    return cloneSettings();
  }

  function updateSettings(nextRaw) {
    const now = nowFn();
    reconcile(now);
    const prevInitial = settings.initialSeconds;
    const incoming = nextRaw && typeof nextRaw === 'object' ? nextRaw : {};
    const merged = {
      ...settings,
      ...incoming,
      sources: incoming.sources && typeof incoming.sources === 'object' ? { ...settings.sources, ...incoming.sources } : settings.sources,
      donationRule: incoming.donationRule && typeof incoming.donationRule === 'object' ? { ...settings.donationRule, ...incoming.donationRule } : settings.donationRule,
      giftRule: incoming.giftRule && typeof incoming.giftRule === 'object' ? { ...settings.giftRule, ...incoming.giftRule } : settings.giftRule,
      overlay: incoming.overlay && typeof incoming.overlay === 'object' ? { ...settings.overlay, ...incoming.overlay } : settings.overlay
    };
    settings = normalizeSubathonSettings(merged, settings);
    if (state.status === 'idle' && settings.initialSeconds !== prevInitial) {
      state.remainingMs = settings.initialSeconds * 1000;
    }
    state.updatedAtMs = now;
    return { settings: cloneSettings(), state: getState() };
  }

  function control(action) {
    const now = nowFn();
    reconcile(now);
    if (action === 'start') {
      if (state.status === 'running') return { ok: true, state: getState() };
      if (state.status === 'paused' && state.remainingMs > 0) {
        state.status = 'running';
        state.endAtMs = now + state.remainingMs;
      } else {
        state.remainingMs = settings.initialSeconds * 1000;
        state.status = 'running';
        state.endAtMs = now + state.remainingMs;
      }
    } else if (action === 'pause') {
      if (state.status === 'running' && state.endAtMs !== null) {
        state.remainingMs = Math.max(0, state.endAtMs - now);
        state.status = state.remainingMs > 0 ? 'paused' : 'ended';
        state.endAtMs = null;
      }
    } else if (action === 'resume') {
      if (state.status === 'paused' && state.remainingMs > 0) {
        state.status = 'running';
        state.endAtMs = now + state.remainingMs;
      }
    } else if (action === 'reset') {
      state = {
        ...DEFAULT_SUBATHON_STATE,
        remainingMs: settings.initialSeconds * 1000,
        updatedAtMs: now
      };
      return { ok: true, state: getState() };
    } else {
      return { ok: false, error: 'Aksi subathon tidak valid.' };
    }
    state.updatedAtMs = now;
    return { ok: true, state: getState() };
  }

  function adjustManual(deltaSeconds, reason = 'Manual') {
    const now = nowFn();
    reconcile(now);
    const rawDelta = Math.round(Number(deltaSeconds) || 0);
    if (rawDelta === 0) {
      return { ok: true, appliedSeconds: 0, addition: null, state: getState() };
    }
    const clampedSec = Math.max(-MAX_ADJUST_SEC, Math.min(MAX_ADJUST_SEC, rawDelta));
    const maxMs = MAX_DURATION_SEC * 1000;
    const prevRem = state.status === 'running' && state.endAtMs !== null
      ? Math.max(0, state.endAtMs - now)
      : state.remainingMs;
    const nextRem = Math.max(0, Math.min(maxMs, prevRem + clampedSec * 1000));
    const appliedMs = nextRem - prevRem;
    const appliedSeconds = Math.round(appliedMs / 1000);

    if (state.status === 'running') {
      if (nextRem <= 0) {
        state.status = 'ended';
        state.remainingMs = 0;
        state.endAtMs = null;
      } else {
        state.remainingMs = nextRem;
        state.endAtMs = now + nextRem;
      }
    } else if (state.status === 'ended' && nextRem > 0) {
      state.status = 'paused';
      state.remainingMs = nextRem;
      state.endAtMs = null;
    } else {
      state.remainingMs = nextRem;
    }

    let addition = null;
    if (appliedSeconds > 0) {
      addition = {
        id: nextId('sub-adj'),
        source: 'manual',
        user: sanitizeText(reason, 60, 'Manual'),
        amount: 0,
        giftName: '',
        addedSeconds: appliedSeconds,
        deltaLabel: formatDeltaShort(appliedSeconds),
        capped: false,
        test: false,
        dryRun: false,
        ts: now
      };
      state.lastAddition = addition;
    }
    state.updatedAtMs = now;
    return { ok: true, appliedSeconds, addition, state: getState() };
  }

  function applyContribution({ source, user, amount, giftName = '', test = false, forceApply = false } = {}) {
    const now = nowFn();
    reconcile(now);
    if (!SUBATHON_SOURCES.includes(source)) {
      return { ok: false, applied: false, carryoverChanged: false, reason: 'invalid_source', state: getState() };
    }
    const safeAmount = Math.max(0, Math.floor(Number(amount) || 0));
    if (safeAmount <= 0) {
      return { ok: true, applied: false, carryoverChanged: false, reason: 'zero_amount', state: getState() };
    }
    if (!forceApply) {
      if (!settings.enabled) {
        return { ok: true, applied: false, carryoverChanged: false, reason: 'disabled', state: getState() };
      }
      if (!isSourceEnabled(settings, source)) {
        return { ok: true, applied: false, carryoverChanged: false, reason: 'source_disabled', state: getState() };
      }
      const canAdd =
        state.status === 'running' ||
        (state.status === 'paused' && settings.addWhilePaused) ||
        (state.status === 'ended' && settings.allowReviveAfterEnd);
      if (!canAdd) {
        return { ok: true, applied: false, carryoverChanged: false, reason: `status_${state.status}`, state: getState() };
      }
    }

    const isGift = source === 'tiktok-gift';
    const prevCarry = isGift ? state.carryoverCoins : state.carryoverIdr;
    const calc = calculateSubathonAddition({ source, amount: safeAmount, settings, carryover: prevCarry });

    let carryoverChanged = false;
    if (settings.roundingMode === 'carryover' && calc.nextCarryover !== prevCarry) {
      if (isGift) state.carryoverCoins = calc.nextCarryover;
      else state.carryoverIdr = calc.nextCarryover;
      carryoverChanged = true;
    }

    let addedSeconds = calc.addedSeconds;
    let capped = false;
    if (settings.maxCapSeconds > 0 && addedSeconds > 0) {
      const remainCap = Math.max(0, settings.maxCapSeconds - state.totalAddedSeconds);
      if (addedSeconds > remainCap) {
        addedSeconds = remainCap;
        capped = true;
      }
    }

    const maxMs = MAX_DURATION_SEC * 1000;
    const prevRem = state.status === 'running' && state.endAtMs !== null
      ? Math.max(0, state.endAtMs - now)
      : state.remainingMs;

    if (addedSeconds > 0) {
      const nextRem = Math.min(maxMs, prevRem + addedSeconds * 1000);
      if (state.status === 'running') {
        state.remainingMs = nextRem;
        state.endAtMs = now + nextRem;
      } else if (state.status === 'ended' && (settings.allowReviveAfterEnd || forceApply)) {
        state.status = 'running';
        state.remainingMs = nextRem;
        state.endAtMs = now + nextRem;
      } else {
        state.remainingMs = nextRem;
      }
      state.totalAddedSeconds += addedSeconds;
      state.totalEvents += 1;
      if (isGift) state.totalGiftCoins += safeAmount;
      else state.totalDonationIdr += safeAmount;
    }

    const addition = addedSeconds > 0 ? {
      id: nextId('sub'),
      source,
      user: sanitizeText(user, 80, isGift ? 'Penonton' : 'Anonim'),
      amount: safeAmount,
      giftName: sanitizeText(giftName, 60, ''),
      addedSeconds,
      deltaLabel: formatDeltaShort(addedSeconds),
      units: calc.units,
      capped,
      test: !!test,
      dryRun: false,
      ts: now
    } : null;

    if (addition) {
      state.lastAddition = addition;
    }
    if (addedSeconds > 0 || carryoverChanged) {
      state.updatedAtMs = now;
    }

    return {
      ok: true,
      applied: addedSeconds > 0,
      carryoverChanged,
      addedSeconds,
      units: calc.units,
      nextCarryover: calc.nextCarryover,
      capped,
      addition,
      state: getState()
    };
  }

  function simulateTest({ source, user, amount, giftName = '', applyToTimer = false } = {}) {
    const safeSource = SUBATHON_SOURCES.includes(source) ? source : 'saweria';
    const safeAmount = Math.max(1, Math.floor(Number(amount) || (safeSource === 'tiktok-gift' ? 100 : 25000)));
    const safeUser = sanitizeText(user, 80, safeSource === 'tiktok-gift' ? 'GifterTes' : 'DonaturTes');
    const safeGift = sanitizeText(giftName, 60, safeSource === 'tiktok-gift' ? 'Rose' : '');

    if (applyToTimer === true) {
      const res = applyContribution({
        source: safeSource,
        user: safeUser,
        amount: safeAmount,
        giftName: safeGift,
        test: true,
        forceApply: true
      });
      return { ...res, dryRun: false };
    }

    const now = nowFn();
    const isGift = safeSource === 'tiktok-gift';
    const prevCarry = isGift ? state.carryoverCoins : state.carryoverIdr;
    const calc = calculateSubathonAddition({ source: safeSource, amount: safeAmount, settings, carryover: prevCarry });
    const addition = {
      id: nextId('sub-test'),
      source: safeSource,
      user: safeUser,
      amount: safeAmount,
      giftName: safeGift,
      addedSeconds: calc.addedSeconds,
      deltaLabel: formatDeltaShort(calc.addedSeconds),
      units: calc.units,
      capped: false,
      test: true,
      dryRun: true,
      ts: now
    };
    return {
      ok: true,
      applied: false,
      dryRun: true,
      addedSeconds: calc.addedSeconds,
      units: calc.units,
      nextCarryover: calc.nextCarryover,
      addition,
      state: getState()
    };
  }

  return {
    getSettings,
    updateSettings,
    getState,
    getRawStateForPersist,
    control,
    adjustManual,
    applyContribution,
    simulateTest
  };
}

module.exports = {
  SUBATHON_THEMES,
  SUBATHON_ROUNDING_MODES,
  SUBATHON_SOURCES,
  SUBATHON_STATUSES,
  MAX_DURATION_SEC,
  DEFAULT_SUBATHON_SETTINGS,
  DEFAULT_SUBATHON_STATE,
  formatDurationHMS,
  formatDeltaShort,
  normalizeSubathonSettings,
  normalizeSubathonState,
  calculateSubathonAddition,
  createSubathonEngine
};
