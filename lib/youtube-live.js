'use strict';

const { EventEmitter } = require('node:events');
const chatAvatar = require('../public/js/chat-avatar.js');

const ALLOWED_YT_HOSTS = Object.freeze([
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
]);
const ALLOWED_YT_HOST_SET = new Set(ALLOWED_YT_HOSTS);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const HANDLE_RE = /^@[A-Za-z0-9._-]{3,60}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{10,40}$/;

const DEFAULT_CLIENT_VERSION = '2.20250101.00.00';
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function isAllowedYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;
  return ALLOWED_YT_HOST_SET.has(String(parsed.hostname || '').toLowerCase());
}

function parseYouTubeTarget(rawInput) {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 300) return null;

  if (HANDLE_RE.test(trimmed)) {
    return {
      kind: 'handle',
      normalized: trimmed,
      fetchUrl: `https://www.youtube.com/${trimmed}/live`,
      videoId: null,
    };
  }

  if (VIDEO_ID_RE.test(trimmed)) {
    return {
      kind: 'video',
      normalized: trimmed,
      fetchUrl: `https://www.youtube.com/watch?v=${trimmed}`,
      videoId: trimmed,
    };
  }

  let candidate = trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (!/^https:\/\//i.test(candidate)) return null;
  } else if (/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else {
    return null;
  }

  if (!isAllowedYouTubeUrl(candidate)) return null;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '/';

  if (host === 'youtu.be') {
    const id = pathname.replace(/^\/+/, '').split('/')[0];
    if (VIDEO_ID_RE.test(id)) {
      return {
        kind: 'video',
        normalized: id,
        fetchUrl: `https://www.youtube.com/watch?v=${id}`,
        videoId: id,
      };
    }
    return null;
  }

  if (pathname === '/watch') {
    const v = parsed.searchParams.get('v') || '';
    if (VIDEO_ID_RE.test(v)) {
      return {
        kind: 'video',
        normalized: v,
        fetchUrl: `https://www.youtube.com/watch?v=${v}`,
        videoId: v,
      };
    }
    return null;
  }

  const liveMatch = pathname.match(/^\/live\/([A-Za-z0-9_-]{11})(?:\/|$)/);
  if (liveMatch) {
    const id = liveMatch[1];
    return {
      kind: 'video',
      normalized: id,
      fetchUrl: `https://www.youtube.com/watch?v=${id}`,
      videoId: id,
    };
  }

  const handleMatch = pathname.match(/^\/(@[A-Za-z0-9._-]{3,60})(?:\/live)?\/?$/);
  if (handleMatch) {
    const handle = handleMatch[1];
    return {
      kind: 'handle',
      normalized: handle,
      fetchUrl: `https://www.youtube.com/${handle}/live`,
      videoId: null,
    };
  }

  const channelMatch = pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{10,40})(?:\/live)?\/?$/);
  if (channelMatch) {
    const chId = channelMatch[1];
    if (!CHANNEL_ID_RE.test(chId)) return null;
    return {
      kind: 'channel',
      normalized: chId,
      fetchUrl: `https://www.youtube.com/channel/${chId}/live`,
      videoId: null,
    };
  }

  return null;
}

function extractJsonObjectAfter(src, marker) {
  if (typeof src !== 'string' || !src) return null;
  const idx = src.indexOf(marker);
  if (idx < 0) return null;

  const start = src.indexOf('{', idx + marker.length);
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const raw = src.slice(start, i + 1);
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function readContinuationToken(continuations) {
  if (!Array.isArray(continuations)) return { token: null, timeoutMs: null };
  for (let i = 0; i < continuations.length; i++) {
    const entry = continuations[i];
    if (!entry || typeof entry !== 'object') continue;
    const data =
      entry.invalidationContinuationData ||
      entry.timedContinuationData ||
      entry.reloadContinuationData ||
      entry.liveChatReplayContinuationData;
    if (data && typeof data.continuation === 'string' && data.continuation) {
      const timeout = Number(data.timeoutMs);
      return {
        token: data.continuation,
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : null,
      };
    }
  }
  return { token: null, timeoutMs: null };
}

function extractIntegerFromText(raw) {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function isUnicodeEmojiId(id) {
  if (typeof id !== 'string') return false;
  const t = id.trim();
  if (!t || t.length > 32) return false;
  return !/^[A-Za-z0-9_:/-]+$/.test(t);
}

function extractSafeEmojiThumbUrl(emojiObj) {
  const thumbs = emojiObj && emojiObj.image && Array.isArray(emojiObj.image.thumbnails)
    ? emojiObj.image.thumbnails
    : [];
  if (!thumbs.length) return '';
  const valid = [];
  for (let i = 0; i < thumbs.length; i++) {
    const t = thumbs[i];
    if (!t || typeof t.url !== 'string' || !t.url.trim()) continue;
    const safeUrl = chatAvatar.isAllowedEmojiUrl(t.url);
    if (!safeUrl) continue;
    const w = Number(t.width);
    valid.push({ url: safeUrl, width: Number.isFinite(w) && w > 0 ? w : 0 });
  }
  if (!valid.length) return '';
  const preferred = valid
    .filter(t => t.width >= 24 && t.width <= 64)
    .sort((a, b) => Math.abs(a.width - 48) - Math.abs(b.width - 48));
  return (preferred[0] || valid[0]).url;
}

function parseMessageRuns(runs) {
  if (!Array.isArray(runs)) return '';
  let out = '';
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r || typeof r !== 'object') continue;
    if (typeof r.text === 'string') {
      out += r.text;
    } else if (r.emoji && typeof r.emoji === 'object') {
      if (!r.emoji.isCustomEmoji && isUnicodeEmojiId(r.emoji.emojiId)) {
        out += r.emoji.emojiId.trim();
        continue;
      }
      const sc = Array.isArray(r.emoji.shortcuts) && typeof r.emoji.shortcuts[0] === 'string'
        ? r.emoji.shortcuts[0]
        : '';
      const label = r.emoji.image?.accessibility?.accessibilityData?.label || '';
      out += sc || label || '';
    }
  }
  return out;
}

function parseMessageParts(runs) {
  if (!Array.isArray(runs)) return null;
  const rawParts = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (!r || typeof r !== 'object') continue;
    if (typeof r.text === 'string') {
      rawParts.push({ t: 'text', v: r.text });
    } else if (r.emoji && typeof r.emoji === 'object') {
      if (!r.emoji.isCustomEmoji && isUnicodeEmojiId(r.emoji.emojiId)) {
        rawParts.push({ t: 'text', v: r.emoji.emojiId.trim() });
        continue;
      }
      const sc = Array.isArray(r.emoji.shortcuts) && typeof r.emoji.shortcuts[0] === 'string'
        ? r.emoji.shortcuts[0]
        : '';
      const label = r.emoji.image?.accessibility?.accessibilityData?.label || '';
      const alt = sc || label || '';
      const url = extractSafeEmojiThumbUrl(r.emoji);
      if (url) {
        rawParts.push({ t: 'emoji', url, alt });
      } else if (alt) {
        rawParts.push({ t: 'text', v: alt });
      }
    }
  }
  return chatAvatar.sanitizeMessageParts(rawParts);
}

function extractMessageParts(obj) {
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.runs)) return null;
  return parseMessageParts(obj.runs);
}

function extractViewCountObject(vcObj) {
  if (!vcObj || typeof vcObj !== 'object') return null;
  if (typeof vcObj.simpleText === 'string') {
    return extractIntegerFromText(vcObj.simpleText);
  }
  if (Array.isArray(vcObj.runs)) {
    return extractIntegerFromText(parseMessageRuns(vcObj.runs));
  }
  return null;
}

function extractInitialViewers(initialData) {
  try {
    const contents =
      initialData?.contents?.twoColumnWatchNextResults?.results?.results?.contents || [];
    for (let i = 0; i < contents.length; i++) {
      const renderer = contents[i]?.videoPrimaryInfoRenderer;
      if (!renderer) continue;
      const vvr = renderer.viewCount?.videoViewCountRenderer;
      if (!vvr) continue;
      const count = extractViewCountObject(vvr.viewCount) ?? extractViewCountObject(vvr.shortViewCount);
      if (count !== null) return count;
    }
  } catch {}
  return null;
}

function extractWatchMetadata(html) {
  if (typeof html !== 'string' || !html) {
    return { ok: false, code: 'PARSE_FAILED', error: 'Halaman YouTube kosong.' };
  }

  const keyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const apiKey = keyMatch ? keyMatch[1] : null;
  const verMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
  const clientVersion = verMatch ? verMatch[1] : DEFAULT_CLIENT_VERSION;

  const initialData =
    extractJsonObjectAfter(html, 'var ytInitialData =') ||
    extractJsonObjectAfter(html, 'window["ytInitialData"] =') ||
    extractJsonObjectAfter(html, 'ytInitialData =');

  const playerResponse =
    extractJsonObjectAfter(html, 'var ytInitialPlayerResponse =') ||
    extractJsonObjectAfter(html, 'window["ytInitialPlayerResponse"] =');

  const videoDetails = playerResponse?.videoDetails || null;
  const isLive = Boolean(
    videoDetails?.isLive === true ||
    videoDetails?.isLiveContent === true && playerResponse?.playabilityStatus?.liveStreamability
  );

  const liveChatRenderer =
    initialData?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer || null;

  const cont = readContinuationToken(liveChatRenderer?.continuations);
  const videoId =
    (typeof videoDetails?.videoId === 'string' && videoDetails.videoId) ||
    (typeof initialData?.currentVideoEndpoint?.watchEndpoint?.videoId === 'string'
      ? initialData.currentVideoEndpoint.watchEndpoint.videoId
      : null) ||
    ((html.match(/"videoId":"([A-Za-z0-9_-]{11})"/) || [])[1] || null);

  const channelTitle =
    (typeof videoDetails?.author === 'string' && videoDetails.author) ||
    ((html.match(/"ownerChannelName":"([^"]+)"/) || [])[1] || '');

  const initialViewers = extractInitialViewers(initialData);

  if (!apiKey) {
    return {
      ok: false,
      code: 'PARSE_FAILED',
      error: 'Gagal membaca konfigurasi InnerTube dari halaman YouTube.',
    };
  }

  if (!videoId || (!isLive && !cont.token)) {
    return {
      ok: false,
      code: 'LIVE_OFFLINE',
      error: 'Channel sedang tidak live.',
    };
  }

  if (!cont.token) {
    return {
      ok: false,
      code: 'CHAT_DISABLED',
      error: 'Live chat dinonaktifkan pada siaran ini.',
      videoId,
      channelTitle,
      isLive,
    };
  }

  return {
    ok: true,
    apiKey,
    clientVersion,
    videoId,
    channelTitle,
    continuation: cont.token,
    timeoutMs: cont.timeoutMs,
    isLive,
    initialViewers,
  };
}

function parseAuthorBadges(authorBadges) {
  if (!Array.isArray(authorBadges)) return [];
  const badges = [];
  for (let i = 0; i < authorBadges.length; i++) {
    const r = authorBadges[i]?.liveChatAuthorBadgeRenderer;
    if (!r) continue;
    const iconType = String(r.icon?.iconType || '').toUpperCase();
    const tooltip = String(r.tooltip || '').toLowerCase();
    if (iconType === 'OWNER' || tooltip.includes('owner') || tooltip.includes('pemilik')) {
      if (!badges.includes('owner')) badges.push('owner');
    } else if (iconType === 'MODERATOR' || tooltip.includes('moderator')) {
      if (!badges.includes('moderator')) badges.push('moderator');
    } else if (r.customThumbnail || tooltip.includes('member') || tooltip.includes('anggota')) {
      if (!badges.includes('member')) badges.push('member');
    }
  }
  return badges;
}

function extractSafeYouTubeAvatar(authorPhoto) {
  const thumbs = authorPhoto && Array.isArray(authorPhoto.thumbnails) ? authorPhoto.thumbnails : [];
  if (!thumbs.length) return '';
  const sorted = [...thumbs]
    .filter(t => t && typeof t.url === 'string' && t.url.trim())
    .sort((a, b) => (Number(a.width) || 9999) - (Number(b.width) || 9999));

  // Prefer thumbnail <= 64px if available, otherwise fall back to smallest available.
  const preferred = sorted.find(t => {
    const w = Number(t.width);
    return Number.isFinite(w) && w > 0 && w <= 64;
  }) || sorted[0];

  if (!preferred) return '';
  return chatAvatar.isAllowedAvatarUrl(preferred.url, { allowTestLocal: false });
}

function extractTextFromSimpleOrRuns(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return parseMessageRuns(obj.runs);
  return '';
}

function parseLiveChatActions(actions) {
  if (!Array.isArray(actions)) return [];
  const items = [];

  for (let i = 0; i < actions.length; i++) {
    const item = actions[i]?.addChatItemAction?.item;
    if (!item || typeof item !== 'object') continue;

    if (item.liveChatTextMessageRenderer) {
      const r = item.liveChatTextMessageRenderer;
      const user = extractTextFromSimpleOrRuns(r.authorName) || 'Anonymous';
      const userId = String(r.authorExternalChannelId || user);
      const comment = extractTextFromSimpleOrRuns(r.message);
      const messageParts = extractMessageParts(r.message);
      const id = String(r.id || `yt-chat-${i}-${userId}`);
      items.push({
        kind: 'chat',
        id,
        platform: 'youtube',
        user,
        userId,
        comment,
        messageParts,
        avatarUrl: extractSafeYouTubeAvatar(r.authorPhoto),
        badges: parseAuthorBadges(r.authorBadges),
        isSuperChat: false,
        amount: null,
        isMembership: false,
      });
      continue;
    }

    if (item.liveChatPaidMessageRenderer) {
      const r = item.liveChatPaidMessageRenderer;
      const user = extractTextFromSimpleOrRuns(r.authorName) || 'Anonymous';
      const userId = String(r.authorExternalChannelId || user);
      const amount = extractTextFromSimpleOrRuns(r.purchaseAmountText) || '';
      const comment = extractTextFromSimpleOrRuns(r.message);
      const messageParts = extractMessageParts(r.message);
      const id = String(r.id || `yt-sc-${i}-${userId}`);
      items.push({
        kind: 'superchat',
        id,
        platform: 'youtube',
        user,
        userId,
        comment,
        messageParts,
        avatarUrl: extractSafeYouTubeAvatar(r.authorPhoto),
        badges: parseAuthorBadges(r.authorBadges),
        isSuperChat: true,
        amount,
        isMembership: false,
      });
      continue;
    }

    if (item.liveChatPaidStickerRenderer) {
      const r = item.liveChatPaidStickerRenderer;
      const user = extractTextFromSimpleOrRuns(r.authorName) || 'Anonymous';
      const userId = String(r.authorExternalChannelId || user);
      const amount = extractTextFromSimpleOrRuns(r.purchaseAmountText) || '';
      const id = String(r.id || `yt-sticker-${i}-${userId}`);
      items.push({
        kind: 'superchat',
        id,
        platform: 'youtube',
        user,
        userId,
        comment: '[Super Sticker]',
        avatarUrl: extractSafeYouTubeAvatar(r.authorPhoto),
        badges: parseAuthorBadges(r.authorBadges),
        isSuperChat: true,
        amount,
        isMembership: false,
      });
      continue;
    }

    if (item.liveChatMembershipItemRenderer) {
      const r = item.liveChatMembershipItemRenderer;
      const user = extractTextFromSimpleOrRuns(r.authorName) || 'Anonymous';
      const userId = String(r.authorExternalChannelId || user);
      const headerText = extractTextFromSimpleOrRuns(r.headerSubtext);
      const headerPrimary = extractTextFromSimpleOrRuns(r.headerPrimaryText);
      const bodyText = extractTextFromSimpleOrRuns(r.message);
      const comment = bodyText || headerText || headerPrimary || 'Bergabung menjadi member!';
      const messageParts = bodyText ? extractMessageParts(r.message) : null;
      const id = String(r.id || `yt-mem-${i}-${userId}`);
      items.push({
        kind: 'membership',
        id,
        platform: 'youtube',
        user,
        userId,
        comment,
        messageParts,
        avatarUrl: extractSafeYouTubeAvatar(r.authorPhoto),
        badges: parseAuthorBadges(r.authorBadges),
        isSuperChat: false,
        amount: null,
        isMembership: true,
      });
      continue;
    }

    if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
      const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
      const header = r.header?.liveChatSponsorshipsHeaderRenderer || {};
      const user = extractTextFromSimpleOrRuns(header.authorName) || 'Anonymous';
      const userId = String(r.authorExternalChannelId || user);
      const primary = extractTextFromSimpleOrRuns(header.primaryText) || 'Member gift membership!';
      const id = String(r.id || `yt-giftmem-${i}-${userId}`);
      items.push({
        kind: 'membership',
        id,
        platform: 'youtube',
        user,
        userId,
        comment: primary,
        avatarUrl: extractSafeYouTubeAvatar(header.authorPhoto),
        badges: parseAuthorBadges(header.authorBadges),
        isSuperChat: false,
        amount: null,
        isMembership: true,
      });
    }
  }

  return items;
}

function parseViewersFromMetadata(json) {
  const actions = json && Array.isArray(json.actions) ? json.actions : [];
  for (let i = 0; i < actions.length; i++) {
    const vc = actions[i]?.updateViewershipAction?.viewCount?.videoViewCountRenderer?.viewCount;
    const count = extractViewCountObject(vc);
    if (count !== null) return count;
  }
  return null;
}

function clampPollDelay(ms, fallbackMs = 2500) {
  const n = Number(ms);
  const val = Number.isFinite(n) && n > 0 ? n : fallbackMs;
  return Math.max(1000, Math.min(10000, Math.round(val)));
}

class YouTubeLiveClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this._fetch = options.fetchImpl || globalThis.fetch;
    this._chatPollFallbackMs = options.chatPollFallbackMs || 2500;
    this._viewerPollIntervalMs = options.viewerPollIntervalMs || 15000;
    this._maxSeenIds = Number.isInteger(options.maxSeenIds) && options.maxSeenIds > 0
      ? options.maxSeenIds
      : 500;
    this._maxConsecutiveErrors = Number.isInteger(options.maxConsecutiveErrors) && options.maxConsecutiveErrors > 0
      ? options.maxConsecutiveErrors
      : 5;
    this._requestTimeoutMs = options.requestTimeoutMs || 12000;

    this._connected = false;
    this._stopped = false;
    this._isFirstPoll = true;
    this._apiKey = null;
    this._clientVersion = DEFAULT_CLIENT_VERSION;
    this._videoId = null;
    this._channelTitle = '';
    this._continuation = null;
    this._consecutiveErrors = 0;

    this._seenIds = new Set();
    this._chatTimer = null;
    this._viewerTimer = null;
    this._activeControllers = new Set();
  }

  isConnected() {
    return this._connected;
  }

  _trackSeenId(id) {
    if (!id) return false;
    if (this._seenIds.has(id)) return false;
    this._seenIds.add(id);
    if (this._seenIds.size > this._maxSeenIds) {
      const oldest = this._seenIds.values().next().value;
      if (oldest !== undefined) this._seenIds.delete(oldest);
    }
    return true;
  }

  async _fetchWithAbort(url, init = {}) {
    const controller = new AbortController();
    this._activeControllers.add(controller);
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this._requestTimeoutMs);
    if (timeoutId && typeof timeoutId.unref === 'function') timeoutId.unref();

    try {
      const res = await this._fetch(url, { ...init, signal: controller.signal });
      return res;
    } catch (err) {
      if (timedOut) {
        const timeoutErr = new Error('Permintaan ke YouTube timeout.');
        timeoutErr.code = 'TIMEOUT';
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      this._activeControllers.delete(controller);
    }
  }

  _clearTimers() {
    if (this._chatTimer) {
      clearTimeout(this._chatTimer);
      this._chatTimer = null;
    }
    if (this._viewerTimer) {
      clearInterval(this._viewerTimer);
      this._viewerTimer = null;
    }
  }

  _abortAll() {
    for (const ctrl of this._activeControllers) {
      try { ctrl.abort(); } catch {}
    }
    this._activeControllers.clear();
  }

  async connect(rawTarget) {
    const parsed = parseYouTubeTarget(rawTarget);
    if (!parsed) {
      const err = new Error('Target YouTube tidak valid. Gunakan @handle, URL Live YouTube, atau Video ID.');
      err.code = 'INVALID_TARGET';
      throw err;
    }

    if (typeof this._fetch !== 'function') {
      const err = new Error('Fetch API tidak tersedia di runtime ini.');
      err.code = 'FETCH_UNAVAILABLE';
      throw err;
    }

    this._stopped = false;
    this._isFirstPoll = true;
    this._consecutiveErrors = 0;
    this._seenIds.clear();

    const res = await this._fetchWithAbort(parsed.fetchUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });

    if (this._stopped) {
      const err = new Error('Koneksi YouTube dibatalkan.');
      err.code = 'ABORTED';
      throw err;
    }

    // Prevent SSRF via HTTP redirect to non-YouTube or non-HTTPS origins.
    if (res.url && !isAllowedYouTubeUrl(res.url)) {
      const err = new Error('Redirect YouTube menuju alamat yang tidak diizinkan.');
      err.code = 'INVALID_REDIRECT';
      throw err;
    }

    if (!res.ok) {
      const err = new Error(`Gagal membuka halaman YouTube (HTTP ${res.status}).`);
      err.code = 'HTTP_ERROR';
      throw err;
    }

    const html = await res.text();
    if (this._stopped) {
      const err = new Error('Koneksi YouTube dibatalkan.');
      err.code = 'ABORTED';
      throw err;
    }

    const meta = extractWatchMetadata(html);
    if (!meta.ok) {
      const err = new Error(meta.error || 'Gagal membaca data siaran YouTube.');
      err.code = meta.code || 'PARSE_FAILED';
      throw err;
    }

    this._apiKey = meta.apiKey;
    this._clientVersion = meta.clientVersion || DEFAULT_CLIENT_VERSION;
    this._videoId = meta.videoId;
    this._channelTitle = meta.channelTitle || '';
    this._continuation = meta.continuation;
    this._connected = true;

    const initialDelay = clampPollDelay(meta.timeoutMs, this._chatPollFallbackMs);
    this._scheduleChatPoll(0);
    this._startViewerPolling();

    return {
      videoId: this._videoId,
      channelTitle: this._channelTitle,
      viewers: meta.initialViewers !== null ? meta.initialViewers : 0,
      target: parsed.normalized,
      pollDelayMs: initialDelay,
    };
  }

  _scheduleChatPoll(delayMs) {
    if (this._stopped || !this._connected) return;
    if (this._chatTimer) clearTimeout(this._chatTimer);
    this._chatTimer = setTimeout(() => {
      this._chatTimer = null;
      this._pollChatOnce();
    }, Math.max(0, delayMs));
    if (this._chatTimer && typeof this._chatTimer.unref === 'function') {
      this._chatTimer.unref();
    }
  }

  async _pollChatOnce() {
    if (this._stopped || !this._connected || !this._continuation || !this._apiKey) return;

    const endpoint = `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(this._apiKey)}`;
    const body = JSON.stringify({
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: this._clientVersion,
          hl: 'id',
          gl: 'ID',
        },
      },
      continuation: this._continuation,
    });

    try {
      const res = await this._fetchWithAbort(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': DEFAULT_USER_AGENT,
        },
        body,
      });

      if (this._stopped || !this._connected) return;
      if (res.url && !isAllowedYouTubeUrl(res.url)) {
        throw new Error('Redirect API YouTube tidak diizinkan.');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} saat mengambil chat YouTube.`);
      }

      const data = await res.json();
      if (this._stopped || !this._connected) return;

      this._consecutiveErrors = 0;
      const contData = data?.continuationContents?.liveChatContinuation;
      const actions = contData?.actions || [];
      const items = parseLiveChatActions(actions);

      if (this._isFirstPoll) {
        // Record initial backlog IDs without emitting alerts or !commands.
        for (let i = 0; i < items.length; i++) {
          this._trackSeenId(items[i].id);
        }
        this._isFirstPoll = false;
      } else {
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (!this._trackSeenId(it.id)) continue;
          this.emit('chat', it);
          if (it.kind === 'superchat') {
            this.emit('superchat', it);
          } else if (it.kind === 'membership') {
            this.emit('membership', it);
          }
        }
      }

      const nextCont = readContinuationToken(contData?.continuations);
      if (!nextCont.token) {
        this._connected = false;
        this._clearTimers();
        this.emit('streamEnd', { videoId: this._videoId });
        return;
      }

      this._continuation = nextCont.token;
      this._scheduleChatPoll(clampPollDelay(nextCont.timeoutMs, this._chatPollFallbackMs));
    } catch (err) {
      if (this._stopped || !this._connected || err?.name === 'AbortError') return;
      this._consecutiveErrors++;
      const msg = err?.message || 'Gagal polling chat YouTube.';
      this.emit('error', { message: msg, attempt: this._consecutiveErrors });

      if (this._consecutiveErrors >= this._maxConsecutiveErrors) {
        this._connected = false;
        this._clearTimers();
        this.emit('disconnected', { reason: 'error_limit', error: msg });
        return;
      }

      const backoffMs = Math.min(12000, 3000 * (2 ** (this._consecutiveErrors - 1)));
      this._scheduleChatPoll(backoffMs);
    }
  }

  _startViewerPolling() {
    if (this._viewerTimer) clearInterval(this._viewerTimer);
    if (!this._videoId || !this._apiKey) return;
    this._viewerTimer = setInterval(() => {
      this._pollViewersOnce();
    }, this._viewerPollIntervalMs);
    if (this._viewerTimer && typeof this._viewerTimer.unref === 'function') {
      this._viewerTimer.unref();
    }
  }

  async _pollViewersOnce() {
    if (this._stopped || !this._connected || !this._videoId || !this._apiKey) return;
    const endpoint = `https://www.youtube.com/youtubei/v1/updated_metadata?key=${encodeURIComponent(this._apiKey)}`;
    try {
      const res = await this._fetchWithAbort(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': DEFAULT_USER_AGENT,
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: this._clientVersion,
            },
          },
          videoId: this._videoId,
        }),
      });
      if (this._stopped || !this._connected || !res.ok) return;
      if (res.url && !isAllowedYouTubeUrl(res.url)) return;
      const data = await res.json();
      if (this._stopped || !this._connected) return;
      const viewers = parseViewersFromMetadata(data);
      if (viewers !== null) {
        this.emit('viewers', { viewers });
      }
    } catch {}
  }

  disconnect() {
    this._stopped = true;
    this._connected = false;
    this._clearTimers();
    this._abortAll();
    this._seenIds.clear();
    this._apiKey = null;
    this._continuation = null;
    this._videoId = null;
    this._channelTitle = '';
  }
}

module.exports = {
  YouTubeLiveClient,
  ALLOWED_YT_HOSTS,
  isAllowedYouTubeUrl,
  parseYouTubeTarget,
  extractWatchMetadata,
  parseMessageParts,
  parseLiveChatActions,
  parseViewersFromMetadata,
};
