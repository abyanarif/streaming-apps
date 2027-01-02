'use strict';

const LEADERBOARD_THEMES = [
  'bersih',
  'neon',
  'tegas',
  'radio',
  'paketdata',
  'retro',
  'cozy',
  'karcis'
];

const LEADERBOARD_MODES = ['both', 'rotate', 'likes', 'gifts'];

const DEFAULT_BOARD_SETTINGS = Object.freeze({
  enabled: true,
  theme: 'bersih',
  topCount: 5,
  showTotal: true,
  showAvatar: false,
  hideEmpty: false,
  opacity: 0.88,
  fontSize: 14,
  title: 'Top Like'
});

const DEFAULT_LEADERBOARD_OVERLAY = Object.freeze({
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
  likes: Object.freeze({ ...DEFAULT_BOARD_SETTINGS, title: 'Top Like' }),
  gifts: Object.freeze({ ...DEFAULT_BOARD_SETTINGS, title: 'Top Gift' })
});

function sanitizeTitle(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 40);
  return trimmed || fallback;
}

function normalizeBoardSettings(raw, fallback = DEFAULT_BOARD_SETTINGS, defaultTitle = 'Top Like') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_BOARD_SETTINGS;

  const theme = LEADERBOARD_THEMES.includes(src.theme)
    ? src.theme
    : (LEADERBOARD_THEMES.includes(fb.theme) ? fb.theme : DEFAULT_BOARD_SETTINGS.theme);

  const rawTop = Number(src.topCount);
  const fbTop = Number(fb.topCount);
  const topCount = Number.isFinite(rawTop)
    ? Math.max(1, Math.min(10, Math.round(rawTop)))
    : (Number.isFinite(fbTop) ? Math.max(1, Math.min(10, Math.round(fbTop))) : DEFAULT_BOARD_SETTINGS.topCount);

  const rawOp = Number(src.opacity);
  const fbOp = Number(fb.opacity);
  const opacityRaw = Number.isFinite(rawOp)
    ? Math.max(0.3, Math.min(1, rawOp))
    : (Number.isFinite(fbOp) ? Math.max(0.3, Math.min(1, fbOp)) : DEFAULT_BOARD_SETTINGS.opacity);
  const opacity = Math.round(opacityRaw * 100) / 100;

  const rawFs = Number(src.fontSize);
  const fbFs = Number(fb.fontSize);
  const fontSize = Number.isFinite(rawFs)
    ? Math.max(11, Math.min(22, Math.round(rawFs)))
    : (Number.isFinite(fbFs) ? Math.max(11, Math.min(22, Math.round(fbFs))) : DEFAULT_BOARD_SETTINGS.fontSize);

  return {
    enabled: src.enabled !== undefined ? !!src.enabled : (fb.enabled !== undefined ? !!fb.enabled : DEFAULT_BOARD_SETTINGS.enabled),
    theme,
    topCount,
    showTotal: src.showTotal !== undefined ? !!src.showTotal : (fb.showTotal !== undefined ? !!fb.showTotal : DEFAULT_BOARD_SETTINGS.showTotal),
    showAvatar: src.showAvatar !== undefined ? !!src.showAvatar : (fb.showAvatar !== undefined ? !!fb.showAvatar : DEFAULT_BOARD_SETTINGS.showAvatar),
    hideEmpty: src.hideEmpty !== undefined ? !!src.hideEmpty : (fb.hideEmpty !== undefined ? !!fb.hideEmpty : DEFAULT_BOARD_SETTINGS.hideEmpty),
    opacity,
    fontSize,
    title: sanitizeTitle(src.title, sanitizeTitle(fb.title, defaultTitle))
  };
}

function buildLegacyBoardPatch(src, titleKey) {
  const patch = {};
  for (const key of ['theme', 'topCount', 'showTotal', 'showAvatar', 'hideEmpty', 'opacity', 'fontSize']) {
    if (src[key] !== undefined) patch[key] = src[key];
  }
  if (src[titleKey] !== undefined) patch.title = src[titleKey];
  return patch;
}

function normalizeLeaderboardOverlay(raw, fallback = DEFAULT_LEADERBOARD_OVERLAY) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_LEADERBOARD_OVERLAY;

  const theme = LEADERBOARD_THEMES.includes(src.theme)
    ? src.theme
    : (LEADERBOARD_THEMES.includes(fb.theme) ? fb.theme : DEFAULT_LEADERBOARD_OVERLAY.theme);

  const displayMode = LEADERBOARD_MODES.includes(src.displayMode)
    ? src.displayMode
    : (LEADERBOARD_MODES.includes(fb.displayMode) ? fb.displayMode : DEFAULT_LEADERBOARD_OVERLAY.displayMode);

  const rawTop = Number(src.topCount);
  const fbTop = Number(fb.topCount);
  const topCount = Number.isFinite(rawTop)
    ? Math.max(1, Math.min(10, Math.round(rawTop)))
    : (Number.isFinite(fbTop) ? Math.max(1, Math.min(10, Math.round(fbTop))) : DEFAULT_LEADERBOARD_OVERLAY.topCount);

  const rawRot = Number(src.rotateSeconds);
  const fbRot = Number(fb.rotateSeconds);
  const rotateSeconds = Number.isFinite(rawRot)
    ? Math.max(3, Math.min(60, Math.round(rawRot)))
    : (Number.isFinite(fbRot) ? Math.max(3, Math.min(60, Math.round(fbRot))) : DEFAULT_LEADERBOARD_OVERLAY.rotateSeconds);

  const rawOp = Number(src.opacity);
  const fbOp = Number(fb.opacity);
  const opacityRaw = Number.isFinite(rawOp)
    ? Math.max(0.3, Math.min(1, rawOp))
    : (Number.isFinite(fbOp) ? Math.max(0.3, Math.min(1, fbOp)) : DEFAULT_LEADERBOARD_OVERLAY.opacity);
  const opacity = Math.round(opacityRaw * 100) / 100;

  const rawFs = Number(src.fontSize);
  const fbFs = Number(fb.fontSize);
  const fontSize = Number.isFinite(rawFs)
    ? Math.max(11, Math.min(22, Math.round(rawFs)))
    : (Number.isFinite(fbFs) ? Math.max(11, Math.min(22, Math.round(fbFs))) : DEFAULT_LEADERBOARD_OVERLAY.fontSize);

  const likesFallback = fb.likes && typeof fb.likes === 'object'
    ? fb.likes
    : { ...DEFAULT_BOARD_SETTINGS, theme, topCount, showTotal: fb.showTotal, showAvatar: fb.showAvatar, hideEmpty: fb.hideEmpty, opacity, fontSize, title: fb.titleLikes || 'Top Like' };
  const giftsFallback = fb.gifts && typeof fb.gifts === 'object'
    ? fb.gifts
    : { ...DEFAULT_BOARD_SETTINGS, theme, topCount, showTotal: fb.showTotal, showAvatar: fb.showAvatar, hideEmpty: fb.hideEmpty, opacity, fontSize, title: fb.titleGifts || 'Top Gift' };

  const likes = src.likes && typeof src.likes === 'object'
    ? normalizeBoardSettings(src.likes, likesFallback, 'Top Like')
    : normalizeBoardSettings(buildLegacyBoardPatch(src, 'titleLikes'), likesFallback, 'Top Like');

  const gifts = src.gifts && typeof src.gifts === 'object'
    ? normalizeBoardSettings(src.gifts, giftsFallback, 'Top Gift')
    : normalizeBoardSettings(buildLegacyBoardPatch(src, 'titleGifts'), giftsFallback, 'Top Gift');

  return {
    enabled: src.enabled !== undefined ? !!src.enabled : (fb.enabled !== undefined ? !!fb.enabled : DEFAULT_LEADERBOARD_OVERLAY.enabled),
    theme,
    displayMode,
    topCount,
    rotateSeconds,
    showTotal: src.showTotal !== undefined ? !!src.showTotal : (fb.showTotal !== undefined ? !!fb.showTotal : DEFAULT_LEADERBOARD_OVERLAY.showTotal),
    showAvatar: src.showAvatar !== undefined ? !!src.showAvatar : (fb.showAvatar !== undefined ? !!fb.showAvatar : DEFAULT_LEADERBOARD_OVERLAY.showAvatar),
    hideEmpty: src.hideEmpty !== undefined ? !!src.hideEmpty : (fb.hideEmpty !== undefined ? !!fb.hideEmpty : DEFAULT_LEADERBOARD_OVERLAY.hideEmpty),
    opacity,
    fontSize,
    titleLikes: likes.title,
    titleGifts: gifts.title,
    likes,
    gifts
  };
}

function createGiftLeaderboardTracker(options = {}) {
  const maxEntries = Number.isFinite(Number(options.maxEntries)) && Number(options.maxEntries) > 0
    ? Math.floor(Number(options.maxEntries))
    : 5000;
  const keepAfterPrune = Math.min(500, maxEntries);
  const streakTtlMs = Number.isFinite(Number(options.streakTtlMs)) && Number(options.streakTtlMs) > 0
    ? Math.floor(Number(options.streakTtlMs))
    : 60000;
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();

  const entries = new Map();
  const streaks = new Map();
  let totalDiamonds = 0;
  let totalGifts = 0;
  let lastPruneAt = 0;

  function pruneExpiredStreaks(now) {
    if (streaks.size <= 200 || now - lastPruneAt <= 15000) return;
    lastPruneAt = now;
    for (const [k, v] of streaks.entries()) {
      if (now - v.ts > streakTtlMs) streaks.delete(k);
    }
  }

  function pruneEntries() {
    if (entries.size <= maxEntries) return;
    const sorted = Array.from(entries.values()).sort((a, b) =>
      (b.diamonds - a.diamonds) ||
      (b.giftCount - a.giftCount) ||
      (a.updatedAt - b.updatedAt)
    );
    entries.clear();
    for (let i = 0; i < Math.min(keepAfterPrune, sorted.length); i++) {
      entries.set(sorted[i].id, sorted[i]);
    }
  }

  function recordGift(user, data) {
    const u = user && typeof user === 'object' ? user : {};
    const d = data && typeof data === 'object' ? data : {};
    const userKey = String(u.id || u.uniqueId || u.nickname || '').trim();
    if (!userKey) return { deltaCount: 0, deltaDiamonds: 0 };

    const now = nowFn();
    const diamondUnit = Math.max(
      0,
      Math.floor(Number(d.extendedGiftInfo?.diamondCount ?? d.diamondCount ?? d.diamonds ?? 0) || 0)
    );
    const repeatCount = Math.max(1, Math.floor(Number(d.repeatCount) || 1));
    const isStreakable = Number(d.giftType) === 1 || d.repeatEnd === false;

    let deltaCount = 0;
    if (!isStreakable) {
      deltaCount = repeatCount;
    } else {
      const giftId = String(d.giftId ?? d.gift?.id ?? d.giftName ?? 'gift');
      const groupId = d.groupId !== undefined && d.groupId !== null && String(d.groupId) !== ''
        ? String(d.groupId)
        : '';
      const streakKey = groupId ? `${userKey}:${giftId}:${groupId}` : `${userKey}:${giftId}`;
      const rawPrev = streaks.get(streakKey);
      const prev = rawPrev && (now - rawPrev.ts <= streakTtlMs) ? rawPrev : null;

      if (!prev) {
        deltaCount = repeatCount;
      } else if (repeatCount > prev.count) {
        deltaCount = repeatCount - prev.count;
      } else if (repeatCount === prev.count) {
        // TikTok sends a final repeatEnd:true packet repeating the same count.
        deltaCount = 0;
      } else {
        deltaCount = repeatCount;
      }

      if (d.repeatEnd === true) {
        streaks.delete(streakKey);
      } else {
        streaks.set(streakKey, { count: repeatCount, ts: now });
      }
      pruneExpiredStreaks(now);
    }

    const deltaDiamonds = deltaCount * diamondUnit;
    if (deltaCount > 0) {
      const existing = entries.get(userKey);
      if (existing) {
        existing.diamonds += deltaDiamonds;
        existing.giftCount += deltaCount;
        existing.user = u.nickname || existing.user || 'Anonymous';
        if (u.uniqueId) existing.uniqueId = u.uniqueId;
        if (u.profilePic) existing.avatarUrl = u.profilePic;
        if (d.giftName) existing.lastGiftName = String(d.giftName);
        existing.updatedAt = now;
      } else {
        entries.set(userKey, {
          id: userKey,
          user: u.nickname || 'Anonymous',
          uniqueId: u.uniqueId || '',
          avatarUrl: u.profilePic || '',
          diamonds: deltaDiamonds,
          giftCount: deltaCount,
          lastGiftName: String(d.giftName || ''),
          updatedAt: now
        });
      }
      totalDiamonds += deltaDiamonds;
      totalGifts += deltaCount;
      pruneEntries();
    }

    return { deltaCount, deltaDiamonds };
  }

  function getSnapshot(limit = 10) {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
    const topGifters = Array.from(entries.values())
      .sort((a, b) =>
        (b.diamonds - a.diamonds) ||
        (b.giftCount - a.giftCount) ||
        (a.updatedAt - b.updatedAt)
      )
      .slice(0, safeLimit)
      .map((entry, idx) => ({
        rank: idx + 1,
        id: entry.id,
        user: entry.user,
        uniqueId: entry.uniqueId,
        avatarUrl: entry.avatarUrl || '',
        diamonds: entry.diamonds,
        giftCount: entry.giftCount
      }));

    return {
      totalDiamonds,
      totalGifts,
      topGifters
    };
  }

  function reset() {
    entries.clear();
    streaks.clear();
    totalDiamonds = 0;
    totalGifts = 0;
    lastPruneAt = 0;
  }

  return { recordGift, getSnapshot, reset };
}

function buildTestLeaderboardPayload(testAvatarPath = '/icons/logo.png', rawScope = 'all') {
  const scope = rawScope === 'likes' || rawScope === 'gifts' ? rawScope : 'all';
  return {
    test: true,
    scope,
    likes: {
      totalLikes: 18420,
      topLikers: [
        { rank: 1, id: 'test-like-1', user: 'NadiaLive', uniqueId: 'nadia_live', avatarUrl: testAvatarPath, likes: 4820 },
        { rank: 2, id: 'test-like-2', user: 'BudiGaming', uniqueId: 'budigaming', avatarUrl: testAvatarPath, likes: 3650 },
        { rank: 3, id: 'test-like-3', user: 'SariStream', uniqueId: 'saristream', avatarUrl: testAvatarPath, likes: 2940 },
        { rank: 4, id: 'test-like-4', user: 'RakaGG', uniqueId: 'raka_gg', avatarUrl: testAvatarPath, likes: 2110 },
        { rank: 5, id: 'test-like-5', user: 'DimasClutch', uniqueId: 'dimas_clutch', avatarUrl: testAvatarPath, likes: 1680 }
      ]
    },
    gifts: {
      totalDiamonds: 2650,
      totalGifts: 42,
      topGifters: [
        { rank: 1, id: 'test-gift-1', user: 'Rizky07', uniqueId: 'rizky_07', avatarUrl: testAvatarPath, diamonds: 1050, giftCount: 5 },
        { rank: 2, id: 'test-gift-2', user: 'SarahM', uniqueId: 'sarah_m', avatarUrl: testAvatarPath, diamonds: 720, giftCount: 12 },
        { rank: 3, id: 'test-gift-3', user: 'FajarPlay', uniqueId: 'fajarplay', avatarUrl: testAvatarPath, diamonds: 450, giftCount: 9 },
        { rank: 4, id: 'test-gift-4', user: 'TioSantuy', uniqueId: 'tio_santuy', avatarUrl: testAvatarPath, diamonds: 280, giftCount: 10 },
        { rank: 5, id: 'test-gift-5', user: 'AlyaKawaii', uniqueId: 'alya_kawaii', avatarUrl: testAvatarPath, diamonds: 150, giftCount: 6 }
      ]
    }
  };
}

module.exports = {
  LEADERBOARD_THEMES,
  LEADERBOARD_MODES,
  DEFAULT_BOARD_SETTINGS,
  DEFAULT_LEADERBOARD_OVERLAY,
  normalizeBoardSettings,
  normalizeLeaderboardOverlay,
  createGiftLeaderboardTracker,
  buildTestLeaderboardPayload
};
