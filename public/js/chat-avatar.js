/* chat-avatar.js — Shared optional viewer avatar helper (zero innerHTML, strict allowlist) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.KSKChatAvatar = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const TIKTOK_AVATAR_ALLOWED_SUFFIXES = ['.tiktokcdn.com', '.tiktokcdn-us.com'];
  const TIKTOK_AVATAR_CSP_SOURCES = ['https://*.tiktokcdn.com', 'https://*.tiktokcdn-us.com'];
  const YOUTUBE_AVATAR_ALLOWED_HOSTS = ['yt3.ggpht.com', 'yt3.googleusercontent.com'];
  const YOUTUBE_AVATAR_CSP_SOURCES = ['https://yt3.ggpht.com', 'https://yt3.googleusercontent.com'];
  const YOUTUBE_EMOJI_ALLOWED_HOSTS = ['yt3.ggpht.com', 'yt3.googleusercontent.com', 'lh3.googleusercontent.com'];
  const YOUTUBE_EMOJI_PATH_PREFIXES = ['/s/gaming/emoji/', '/s/emoji/'];
  const EMOJI_CSP_SOURCES = [
    'https://yt3.ggpht.com',
    'https://yt3.googleusercontent.com',
    'https://lh3.googleusercontent.com',
    'https://www.youtube.com/s/gaming/emoji/',
    'https://www.youtube.com/s/emoji/'
  ];
  const AVATAR_CSP_SOURCES = [...TIKTOK_AVATAR_CSP_SOURCES, ...YOUTUBE_AVATAR_CSP_SOURCES];
  const CHAT_IMG_CSP_SOURCES = Array.from(new Set([...AVATAR_CSP_SOURCES, ...EMOJI_CSP_SOURCES]));
  const MAX_MESSAGE_PARTS = 60;
  const TEST_CHAT_AVATAR_PATH = '/icons/logo.png';
  const MAX_AVATAR_URL_LEN = 2048;
  const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

  function isValidSubdomainHostname(hostname) {
    if (!hostname || hostname.includes('..')) return false;
    const labels = hostname.split('.');
    if (labels.length < 3) return false;
    for (let i = 0; i < labels.length; i++) {
      if (!HOST_LABEL_RE.test(labels[i])) return false;
    }
    return TIKTOK_AVATAR_ALLOWED_SUFFIXES.some(sfx =>
      hostname.length > sfx.length && hostname.endsWith(sfx)
    );
  }

  function isAllowedYouTubeAvatarHost(hostname) {
    if (!hostname) return false;
    return YOUTUBE_AVATAR_ALLOWED_HOSTS.includes(hostname);
  }

  function isAllowedAvatarUrl(rawUrl, options) {
    const opts = options && typeof options === 'object' ? options : {};
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > MAX_AVATAR_URL_LEN) return '';
    if (opts.allowTestLocal === true && trimmed === TEST_CHAT_AVATAR_PATH) {
      return TEST_CHAT_AVATAR_PATH;
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return '';
    }
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    if (parsed.port && parsed.port !== '443') return '';
    const hostname = String(parsed.hostname || '').toLowerCase();
    if (!isValidSubdomainHostname(hostname) && !isAllowedYouTubeAvatarHost(hostname)) return '';
    return parsed.href;
  }

  function collectCandidateUrls(imgObj) {
    if (!imgObj) return [];
    if (typeof imgObj === 'string') return [imgObj];
    if (Array.isArray(imgObj.urlList)) return imgObj.urlList;
    if (Array.isArray(imgObj.url)) return imgObj.url;
    if (Array.isArray(imgObj)) return imgObj;
    return [];
  }

  function extractSafeAvatarUrl(payload) {
    const user = payload && payload.user && typeof payload.user === 'object' ? payload.user : payload;
    if (!user || typeof user !== 'object') return '';
    const candidates = [
      ...collectCandidateUrls(user.avatarThumb),
      ...collectCandidateUrls(user.avatarLarge)
    ];
    for (let i = 0; i < candidates.length; i++) {
      const safe = isAllowedAvatarUrl(candidates[i], { allowTestLocal: false });
      if (safe) return safe;
    }
    return '';
  }

  function mountChatAvatar(opts) {
    const cfg = opts && typeof opts === 'object' ? opts : {};
    const containerEl = cfg.containerEl;
    if (!containerEl) return { loaded: false, requested: false };

    const d = cfg.doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.createElement !== 'function') return { loaded: false, requested: false };

    const initialText = String(cfg.initial || '?').charAt(0).toUpperCase() || '?';
    let initialEl = null;
    if (typeof containerEl.querySelector === 'function') {
      initialEl = containerEl.querySelector('.avatar-initial');
    }
    if (!initialEl) {
      initialEl = d.createElement('span');
      initialEl.className = 'avatar-initial';
      containerEl.appendChild(initialEl);
    }
    initialEl.textContent = initialText;
    if (containerEl.classList && typeof containerEl.classList.remove === 'function') {
      containerEl.classList.remove('has-photo');
    }

    if (!cfg.enabled) {
      return { loaded: false, requested: false };
    }

    const safeUrl = isAllowedAvatarUrl(cfg.url, { allowTestLocal: !!cfg.isTest });
    if (!safeUrl) {
      return { loaded: false, requested: false };
    }

    const img = d.createElement('img');
    img.className = 'avatar-img';
    img.alt = '';
    if (typeof img.setAttribute === 'function') {
      img.setAttribute('aria-hidden', 'true');
      img.setAttribute('decoding', 'async');
      img.setAttribute('referrerpolicy', 'no-referrer');
    }
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    let released = false;
    function cleanupImg() {
      if (released) return;
      released = true;
      if (typeof img.removeEventListener === 'function') {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
      }
      if (typeof img.removeAttribute === 'function') {
        img.removeAttribute('src');
      } else {
        img.src = '';
      }
      if (img.parentNode && typeof img.parentNode.removeChild === 'function') {
        img.parentNode.removeChild(img);
      }
      if (containerEl.classList && typeof containerEl.classList.remove === 'function') {
        containerEl.classList.remove('has-photo');
      }
      if (containerEl._kskReleaseAvatar === cleanupImg) {
        containerEl._kskReleaseAvatar = null;
      }
    }

    function onLoad() {
      if (released) return;
      if (containerEl.isConnected === false) {
        cleanupImg();
        return;
      }
      if (typeof img.naturalWidth === 'number' && img.naturalWidth === 0) {
        cleanupImg();
        return;
      }
      if (containerEl.classList && typeof containerEl.classList.add === 'function') {
        containerEl.classList.add('has-photo');
      }
    }

    function onError() {
      cleanupImg();
    }

    if (typeof img.addEventListener === 'function') {
      img.addEventListener('load', onLoad);
      img.addEventListener('error', onError);
    }

    containerEl._kskReleaseAvatar = cleanupImg;
    img.src = safeUrl;
    containerEl.appendChild(img);

    return { loaded: false, requested: true, img, release: cleanupImg };
  }

  function isAllowedEmojiUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > MAX_AVATAR_URL_LEN) return '';
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return '';
    }
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    if (parsed.port && parsed.port !== '443') return '';
    const hostname = String(parsed.hostname || '').toLowerCase();
    if (YOUTUBE_EMOJI_ALLOWED_HOSTS.includes(hostname)) return parsed.href;
    if (hostname === 'www.youtube.com' && YOUTUBE_EMOJI_PATH_PREFIXES.some(p => parsed.pathname.startsWith(p))) {
      return parsed.href;
    }
    return '';
  }

  function sanitizeMessageParts(parts) {
    if (!Array.isArray(parts) || !parts.length) return null;
    const out = [];
    let hasEmoji = false;
    const pushText = (val) => {
      const s = String(val || '').slice(0, 500);
      if (!s) return;
      if (out.length && out[out.length - 1].t === 'text') {
        out[out.length - 1].v = (out[out.length - 1].v + s).slice(0, 500);
      } else {
        out.push({ t: 'text', v: s });
      }
    };
    for (let i = 0; i < parts.length && out.length < MAX_MESSAGE_PARTS; i++) {
      const p = parts[i];
      if (!p || typeof p !== 'object') continue;
      if (p.t === 'emoji') {
        const alt = String(p.alt || '').slice(0, 64);
        const safeUrl = isAllowedEmojiUrl(p.url);
        if (safeUrl) {
          out.push({ t: 'emoji', url: safeUrl, alt });
          hasEmoji = true;
        } else if (alt) {
          pushText(alt);
        }
      } else if (p.t === 'text' && typeof p.v === 'string') {
        pushText(p.v);
      }
    }
    return hasEmoji ? out : null;
  }

  function renderMessageContent(containerEl, fallbackText, parts, doc) {
    if (!containerEl) return;
    const d = doc || (typeof document !== 'undefined' ? document : null);
    containerEl.textContent = '';
    const safeParts = sanitizeMessageParts(parts);
    if (!safeParts || !d || typeof d.createElement !== 'function' || typeof d.createTextNode !== 'function') {
      containerEl.textContent = String(fallbackText || '');
      return;
    }
    for (let i = 0; i < safeParts.length; i++) {
      const p = safeParts[i];
      if (p.t === 'emoji') {
        const img = d.createElement('img');
        img.className = 'chat-emoji';
        img.alt = p.alt || '';
        img.title = p.alt || '';
        if (typeof img.setAttribute === 'function') {
          img.setAttribute('decoding', 'async');
          img.setAttribute('referrerpolicy', 'no-referrer');
        }
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        const onErr = () => {
          if (typeof img.removeEventListener === 'function') {
            img.removeEventListener('error', onErr);
          }
          if (typeof img.removeAttribute === 'function') {
            img.removeAttribute('src');
          } else {
            img.src = '';
          }
          if (img.parentNode && typeof img.parentNode.replaceChild === 'function') {
            img.parentNode.replaceChild(d.createTextNode(p.alt || ''), img);
          } else if (img.parentNode && typeof img.parentNode.removeChild === 'function') {
            img.parentNode.removeChild(img);
          }
        };
        if (typeof img.addEventListener === 'function') {
          img.addEventListener('error', onErr);
        }
        img.src = p.url;
        containerEl.appendChild(img);
      } else {
        containerEl.appendChild(d.createTextNode(String(p.v || '')));
      }
    }
  }

  function releaseRowAvatars(rootEl) {
    if (!rootEl) return;
    if (typeof rootEl._kskReleaseAvatar === 'function') {
      rootEl._kskReleaseAvatar();
    }
    if (typeof rootEl.querySelectorAll === 'function') {
      const holders = rootEl.querySelectorAll('.msg-avatar, .log-avatar');
      for (let i = 0; i < holders.length; i++) {
        if (typeof holders[i]._kskReleaseAvatar === 'function') {
          holders[i]._kskReleaseAvatar();
        }
        if (holders[i].classList && typeof holders[i].classList.remove === 'function') {
          holders[i].classList.remove('has-photo');
        }
      }
      const imgs = rootEl.querySelectorAll('img.avatar-img, .chat-emoji');
      for (let i = 0; i < imgs.length; i++) {
        const im = imgs[i];
        if (typeof im.removeAttribute === 'function') {
          im.removeAttribute('src');
        } else {
          im.src = '';
        }
        if (im.parentNode && typeof im.parentNode.removeChild === 'function') {
          im.parentNode.removeChild(im);
        }
      }
    }
  }

  return {
    TIKTOK_AVATAR_ALLOWED_SUFFIXES,
    TIKTOK_AVATAR_CSP_SOURCES,
    YOUTUBE_AVATAR_ALLOWED_HOSTS,
    YOUTUBE_AVATAR_CSP_SOURCES,
    YOUTUBE_EMOJI_ALLOWED_HOSTS,
    EMOJI_CSP_SOURCES,
    AVATAR_CSP_SOURCES,
    CHAT_IMG_CSP_SOURCES,
    TEST_CHAT_AVATAR_PATH,
    isAllowedAvatarUrl,
    isAllowedEmojiUrl,
    sanitizeMessageParts,
    renderMessageContent,
    extractSafeAvatarUrl,
    mountChatAvatar,
    releaseRowAvatars
  };
});
