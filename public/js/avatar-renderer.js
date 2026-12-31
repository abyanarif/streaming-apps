(function () {
  'use strict';

  const FORBIDDEN_TAGS = new Set([
    'script', 'foreignobject', 'iframe', 'object', 'embed',
    'link', 'meta', 'image', 'audio', 'video', 'base'
  ]);
  const COLOR_VAR_MAP = {
    skin: '--av-skin',
    hair: '--av-hair',
    outfit: '--av-outfit',
    accent: '--av-accent',
    eye: '--av-eye',
    outline: '--av-outline',
  };
  const VALID_ASSET_RE = /^[a-zA-Z0-9._-]{1,120}\.(png|webp|gif)$/;
  const VALID_TEMPLATE_URL_RE = /^\/(?:assets\/avatars\/templates|avatar-templates)\/[a-zA-Z0-9._-]+\.svg$/;

  function sanitizeCssText(css) {
    return String(css || '')
      .replace(/@import[^;]*;?/gi, '')
      .replace(/url\s*\([^)]*\)/gi, 'none')
      .replace(/expression\s*\([^)]*\)/gi, 'none')
      .replace(/behavior\s*:[^;}]*/gi, '')
      .replace(/(?:-webkit-)?backdrop-filter\s*:[^;}]*/gi, '');
  }

  function sanitizeElementTree(node) {
    const children = Array.from(node.childNodes || []);
    for (const child of children) {
      if (child.nodeType === 1) {
        const tag = String(child.tagName || '').toLowerCase();
        if (FORBIDDEN_TAGS.has(tag)) {
          node.removeChild(child);
          continue;
        }
        if (tag === 'style') {
          child.textContent = sanitizeCssText(child.textContent);
          continue;
        }
        const attrs = Array.from(child.attributes || []);
        for (const attr of attrs) {
          const name = String(attr.name || '').toLowerCase();
          const val = String(attr.value || '').trim();
          if (name.startsWith('on')) {
            child.removeAttribute(attr.name);
            continue;
          }
          if ((name === 'href' || name === 'xlink:href') && val && !val.startsWith('#')) {
            child.removeAttribute(attr.name);
          }
        }
        sanitizeElementTree(child);
      } else if (child.nodeType === 8) {
        node.removeChild(child);
      }
    }
  }

  function sanitizeSvgDocument(svgText) {
    if (typeof svgText !== 'string' || !svgText.trim()) return null;
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    const root = doc.documentElement;
    if (!root || String(root.tagName || '').toLowerCase() !== 'svg') return null;

    const rootAttrs = Array.from(root.attributes || []);
    for (const attr of rootAttrs) {
      const name = String(attr.name || '').toLowerCase();
      if (name.startsWith('on')) root.removeAttribute(attr.name);
    }
    sanitizeElementTree(root);
    return document.importNode(root, true);
  }

  function mountAvatarRenderer(options) {
    const stageEl = options && options.stageEl;
    const onError = (options && typeof options.onError === 'function') ? options.onError : () => {};
    if (!stageEl) {
      return { applyState() {}, applyVoice() {}, triggerBlink() {}, destroy() {} };
    }

    let manifestCache = null;
    const svgTextCache = new Map();
    let curState = null;
    let curVoice = { state: 'idle', level: 0, db: -60 };
    let isBlinking = false;
    let blinkTimeout = null;
    let blinkEndTimeout = null;
    let loadedTemplateId = null;
    let svgEl = null;
    let rasterWrapEl = null;
    let rasterImgEl = null;
    let activeRasterSrc = '';
    let destroyed = false;

    function clearBlinkTimers() {
      if (blinkTimeout) { clearTimeout(blinkTimeout); blinkTimeout = null; }
      if (blinkEndTimeout) { clearTimeout(blinkEndTimeout); blinkEndTimeout = null; }
    }

    function setBlinkAttr(val) {
      isBlinking = val === 1;
      if (svgEl) svgEl.setAttribute('data-blink', val ? '1' : '0');
      updateRasterSlot();
    }

    function scheduleNextBlink() {
      clearBlinkTimers();
      if (destroyed || !curState || curState.enabled !== true) return;
      if (curState.autoBlink === false || curState.activeExpr === 'sleepy') {
        setBlinkAttr(0);
        return;
      }
      const minMs = Math.max(1000, Number(curState.blinkMinMs) || 2600);
      const maxMs = Math.max(minMs, Number(curState.blinkMaxMs) || 5800);
      const durMs = Math.max(70, Math.min(300, Number(curState.blinkDurMs) || 130));
      const delay = minMs + Math.random() * (maxMs - minMs);
      blinkTimeout = setTimeout(() => {
        blinkTimeout = null;
        if (destroyed || !curState || curState.enabled !== true || curState.activeExpr === 'sleepy') return;
        setBlinkAttr(1);
        blinkEndTimeout = setTimeout(() => {
          blinkEndTimeout = null;
          setBlinkAttr(0);
          scheduleNextBlink();
        }, durMs);
      }, delay);
    }

    function triggerBlink() {
      if (destroyed) return;
      const durMs = Math.max(70, Math.min(300, Number(curState && curState.blinkDurMs) || 130));
      setBlinkAttr(1);
      if (blinkEndTimeout) clearTimeout(blinkEndTimeout);
      blinkEndTimeout = setTimeout(() => {
        blinkEndTimeout = null;
        setBlinkAttr(0);
      }, durMs);
    }

    async function loadManifest(forceRefresh) {
      if (manifestCache && !forceRefresh) return manifestCache;
      try {
        let res = await fetch('/api/avatar/templates');
        if (!res.ok) res = await fetch('/assets/avatars/templates/manifest.json');
        if (!res.ok) throw new Error('manifest ' + res.status);
        manifestCache = await res.json();
      } catch (err) {
        onError(err);
        if (!manifestCache) manifestCache = { templates: [] };
      }
      return manifestCache;
    }

    async function ensureTemplateLoaded(templateId) {
      const targetId = templateId || 'gamer-hoodie-cozy';
      if (loadedTemplateId === targetId && svgEl) return;
      const hadCache = Boolean(manifestCache);
      let manifest = await loadManifest(false);
      let list = Array.isArray(manifest.templates) ? manifest.templates : [];
      let meta = list.find(t => t && t.id === targetId);
      if (!meta && hadCache) {
        manifest = await loadManifest(true);
        list = Array.isArray(manifest.templates) ? manifest.templates : [];
        meta = list.find(t => t && t.id === targetId);
      }
      if (!meta) meta = list[0];
      const file = (meta && typeof meta.file === 'string' && /^[a-z0-9._-]+\.svg$/i.test(meta.file))
        ? meta.file
        : 'gamer-hoodie-cozy.svg';
      const candidateUrl = (meta && typeof meta.url === 'string' && VALID_TEMPLATE_URL_RE.test(meta.url))
        ? meta.url
        : '/assets/avatars/templates/' + encodeURIComponent(file);
      const fetchUrl = VALID_TEMPLATE_URL_RE.test(candidateUrl)
        ? candidateUrl
        : '/assets/avatars/templates/gamer-hoodie-cozy.svg';
      const resolvedId = (meta && meta.id) || targetId;

      let text = svgTextCache.get(fetchUrl);
      if (!text) {
        try {
          const res = await fetch(fetchUrl);
          if (!res.ok) throw new Error('svg ' + res.status);
          text = await res.text();
          svgTextCache.set(fetchUrl, text);
        } catch (err) {
          onError(err);
          return;
        }
      }
      if (destroyed) return;
      const cleanNode = sanitizeSvgDocument(text);
      if (!cleanNode) {
        onError(new Error('Invalid SVG template: ' + file));
        return;
      }
      if (svgEl && svgEl.parentNode === stageEl) {
        stageEl.removeChild(svgEl);
      }
      svgEl = cleanNode;
      loadedTemplateId = resolvedId;
      stageEl.insertBefore(svgEl, stageEl.firstChild);
      syncVisualProps();
    }

    function invalidateTemplates() {
      manifestCache = null;
      svgTextCache.clear();
      loadedTemplateId = null;
    }

    function ensureRasterNode() {
      if (rasterWrapEl) return;
      rasterWrapEl = document.createElement('div');
      rasterWrapEl.className = 'av-raster-wrap';
      rasterImgEl = document.createElement('img');
      rasterImgEl.className = 'av-custom-img';
      rasterImgEl.alt = 'Custom avatar expression';
      rasterImgEl.draggable = false;
      rasterImgEl.addEventListener('error', () => {
        if (rasterWrapEl) rasterWrapEl.hidden = true;
        if (svgEl) svgEl.style.display = '';
      });
      rasterWrapEl.appendChild(rasterImgEl);
      rasterWrapEl.hidden = true;
      stageEl.appendChild(rasterWrapEl);
    }

    function getActiveCustomExpr() {
      if (!curState || !Array.isArray(curState.expressions)) return null;
      const expr = curState.expressions.find(e => e && e.id === curState.activeExpr && e.isCustom);
      if (!expr || !expr.images || !expr.images.idle) return null;
      return expr;
    }

    function pickRasterSlotFile(images) {
      if (!images) return null;
      const v = curVoice.state || 'idle';
      let picked = null;
      if (v === 'shout') picked = images.shout || images.talk || images.idle;
      else if (v === 'talk') picked = images.talk || images.idle;
      else if (isBlinking) picked = images.blink || images.idle;
      else picked = images.idle;
      if (!picked || !VALID_ASSET_RE.test(picked)) return null;
      return picked;
    }

    function updateRasterSlot() {
      const custom = getActiveCustomExpr();
      if (!custom) {
        if (rasterWrapEl) rasterWrapEl.hidden = true;
        if (svgEl) svgEl.style.display = '';
        activeRasterSrc = '';
        return;
      }
      ensureRasterNode();
      const file = pickRasterSlotFile(custom.images);
      if (!file) {
        rasterWrapEl.hidden = true;
        if (svgEl) svgEl.style.display = '';
        return;
      }
      const nextSrc = '/avatar-assets/' + encodeURIComponent(file);
      if (activeRasterSrc !== nextSrc) {
        activeRasterSrc = nextSrc;
        rasterImgEl.src = nextSrc;
      }
      rasterWrapEl.hidden = false;
      if (svgEl) svgEl.style.display = 'none';
      applyPhysicsAndVoiceToEl(rasterWrapEl);
    }

    function applyPhysicsAndVoiceToEl(el) {
      if (!el) return;
      const phys = (curState && curState.physics) || {};
      const v = curVoice.state || 'idle';
      const lvl = Math.max(0, Math.min(1, Number(curVoice.level) || 0));
      el.setAttribute('data-voice', v);
      el.style.setProperty('--av-level', String(lvl));
      el.style.setProperty('--av-intensity', String(Number(phys.intensity) || 1));
      el.setAttribute('data-no-breathe', phys.breathing === false ? '1' : '0');
      el.setAttribute('data-no-bounce', phys.bounce === false ? '1' : '0');
      el.setAttribute('data-no-shake', phys.shake === false ? '1' : '0');
    }

    function syncVisualProps() {
      if (!curState) return;
      stageEl.hidden = curState.enabled !== true;
      stageEl.classList.toggle('is-mirrored', curState.mirror === true);
      if (svgEl) {
        svgEl.setAttribute('data-expr', String(curState.activeExpr || 'neutral'));
        svgEl.setAttribute('data-blink', isBlinking ? '1' : '0');
        const colors = curState.colors && typeof curState.colors === 'object' ? curState.colors : {};
        for (const [k, cssVar] of Object.entries(COLOR_VAR_MAP)) {
          if (typeof colors[k] === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colors[k])) {
            svgEl.style.setProperty(cssVar, colors[k]);
          }
        }
        applyPhysicsAndVoiceToEl(svgEl);
      }
      updateRasterSlot();
    }

    function applyState(state) {
      if (destroyed || !state || typeof state !== 'object') return;
      const prevBlinkKey = curState
        ? `${curState.enabled}:${curState.autoBlink}:${curState.blinkMinMs}:${curState.blinkMaxMs}:${curState.blinkDurMs}:${curState.activeExpr === 'sleepy'}`
        : '';
      curState = state;
      if (state.enabled !== true) {
        clearBlinkTimers();
        stageEl.hidden = true;
        return;
      }
      stageEl.hidden = false;
      ensureTemplateLoaded(state.templateId);
      syncVisualProps();
      const nextBlinkKey = `${state.enabled}:${state.autoBlink}:${state.blinkMinMs}:${state.blinkMaxMs}:${state.blinkDurMs}:${state.activeExpr === 'sleepy'}`;
      if (nextBlinkKey !== prevBlinkKey) {
        scheduleNextBlink();
      }
    }

    function applyVoice(voice) {
      if (destroyed || !voice || typeof voice !== 'object') return;
      curVoice = {
        state: (voice.state === 'talk' || voice.state === 'shout') ? voice.state : 'idle',
        level: Math.max(0, Math.min(1, Number(voice.level) || 0)),
        db: Number.isFinite(Number(voice.db)) ? Number(voice.db) : -60,
      };
      if (svgEl) applyPhysicsAndVoiceToEl(svgEl);
      updateRasterSlot();
    }

    function destroy() {
      destroyed = true;
      clearBlinkTimers();
      while (stageEl.firstChild) stageEl.removeChild(stageEl.firstChild);
      svgEl = null;
      rasterWrapEl = null;
      rasterImgEl = null;
    }

    return { applyState, applyVoice, triggerBlink, invalidateTemplates, destroy };
  }

  window.KSKAvatarRenderer = {
    sanitizeCssText,
    sanitizeSvgDocument,
    mountAvatarRenderer,
  };
})();
