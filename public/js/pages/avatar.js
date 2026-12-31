/* avatar.js — Reactive Avatar Studio controller */

(() => {
  'use strict';

  const socket = io();
  window.socket = socket;

  const COLOR_KEYS = ['skin', 'hair', 'outfit', 'accent', 'eye', 'outline'];
  const SLOTS = ['idle', 'talk', 'blink', 'shout'];
  const EXPR_I18N = {
    neutral: 'av_expr_neutral',
    happy: 'av_expr_happy',
    angry: 'av_expr_angry',
    shock: 'av_expr_shock',
    sad: 'av_expr_sad',
    rich: 'av_expr_rich',
    hype: 'av_expr_hype',
    sleepy: 'av_expr_sleepy',
  };
  const REACTION_SOURCES = [
    { value: 'saweria', key: 'av_react_src_saweria', fallback: 'Saweria (Rp)' },
    { value: 'sociabuzz', key: 'av_react_src_sociabuzz', fallback: 'SociaBuzz (Rp)' },
    { value: 'youtube-superchat', key: 'av_react_src_yt_sc', fallback: 'YouTube Super Chat' },
    { value: 'youtube-membership', key: 'av_react_src_yt_mem', fallback: 'YouTube Membership' },
    { value: 'tiktok-gift', key: 'av_react_src_tt_gift', fallback: 'TikTok Gift (coin)' },
    { value: 'tiktok-follow', key: 'av_react_src_tt_follow', fallback: 'TikTok Follow' },
    { value: 'any', key: 'av_react_src_any', fallback: 'Semua sumber' },
  ];

  const DEFAULT_COLORS = {
    skin: '#ffd6bd',
    hair: '#5b4b8a',
    outfit: '#2f9e95',
    accent: '#ffc43d',
    eye: '#3b6fd8',
    outline: '#241c38',
  };

  let _templates = [];
  let _settings = null;
  let _pubState = { enabled: false, activeExpr: 'neutral', baseExpr: 'neutral', expressions: [] };
  let _obsState = { enabled: false, connected: false, inputs: [] };
  let _perfEnabled = false;
  let _editingCustomId = null;
  let _promptMode = 'png-1';
  let _settingsLoaded = false;

  function tAv(key, fallback) {
    if (typeof KSK !== 'undefined' && typeof KSK.t === 'function') {
      const val = KSK.t(key);
      if (val && val !== key) return val;
    }
    return fallback || key;
  }

  function showToast(msg) {
    if (typeof KSK !== 'undefined' && typeof KSK.showToast === 'function') {
      KSK.showToast(msg);
      return;
    }
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function makeIcon(name, cls) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', cls ? `icon ${cls}` : 'icon icon-sm');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `/icons/sprite.svg#${name}`);
    svg.appendChild(use);
    return svg;
  }

  function exprLabel(expr) {
    if (!expr) return '';
    if (!expr.isCustom && EXPR_I18N[expr.id]) {
      return tAv(EXPR_I18N[expr.id], expr.label || expr.id);
    }
    return expr.label || expr.id;
  }

  function dbToPct(db) {
    const clamped = Math.max(-60, Math.min(0, Number(db) || -60));
    return ((clamped + 60) / 60) * 100;
  }

  const stageEl = document.getElementById('av-preview-stage');
  const renderer = window.KSKAvatarRenderer.mountAvatarRenderer({ stageEl });

  function buildDraftPreviewState() {
    if (!_settings) return _pubState;
    const exprs = Array.isArray(_pubState.expressions) && _pubState.expressions.length
      ? _pubState.expressions
      : (Array.isArray(_settings.customExpressions) ? _settings.customExpressions.map(c => ({ ...c, isCustom: true })) : []);
    return {
      ..._pubState,
      enabled: _perfEnabled,
      templateId: _settings.templateId,
      colors: { ..._settings.colors },
      mirror: Boolean(_settings.obsCanvas && _settings.obsCanvas.mirror),
      physics: { ..._settings.physics },
      autoBlink: Boolean(_settings.autoBlink),
      blinkMinMs: Number(_settings.blinkMinMs) || 2600,
      blinkMaxMs: Number(_settings.blinkMaxMs) || 5800,
      blinkDurMs: Number(_settings.blinkDurMs) || 130,
      expressions: exprs,
    };
  }

  function syncPreview() {
    const disabledOverlay = document.getElementById('av-preview-disabled');
    if (disabledOverlay) disabledOverlay.hidden = _perfEnabled;
    renderer.applyState(buildDraftPreviewState());
  }

  function syncPerfBanner() {
    const banner = document.getElementById('av-perf-banner');
    if (banner) banner.classList.toggle('hidden', _perfEnabled);
    const needEnable = document.getElementById('av-custom-need-enable');
    if (needEnable) needEnable.classList.toggle('hidden', _perfEnabled);
    const addCustomBtn = document.getElementById('av-add-custom-btn');
    if (addCustomBtn) addCustomBtn.disabled = !_perfEnabled;
    const importSvgBtn = document.getElementById('av-import-svg-btn');
    if (importSvgBtn) importSvgBtn.disabled = !_perfEnabled;
    const blinkBtn = document.getElementById('av-btn-blink');
    if (blinkBtn) blinkBtn.disabled = !_perfEnabled;
    const resetBtn = document.getElementById('av-btn-reset');
    if (resetBtn) resetBtn.disabled = !_perfEnabled;
    if (_settingsLoaded && !_perfEnabled) stopLocalMic(true);
  }

  function updateMeterMarkers() {
    const talkEl = document.getElementById('av-talk-db');
    const shoutEl = document.getElementById('av-shout-db');
    const mTalk = document.getElementById('av-marker-talk');
    const mShout = document.getElementById('av-marker-shout');
    const talkVal = talkEl ? Number(talkEl.value) : -42;
    const shoutVal = shoutEl ? Number(shoutEl.value) : -18;
    if (mTalk) mTalk.style.left = `${dbToPct(talkVal)}%`;
    if (mShout) mShout.style.left = `${dbToPct(shoutVal)}%`;
  }

  function updateMeterUI(voice) {
    const state = (voice && (voice.state === 'talk' || voice.state === 'shout')) ? voice.state : 'idle';
    const db = Number.isFinite(Number(voice && voice.db)) ? Number(voice.db) : -60;
    const pct = Math.max(0, Math.min(100, dbToPct(db)));
    const fill = document.getElementById('av-meter-fill');
    const track = document.getElementById('av-meter-track');
    const dbEl = document.getElementById('av-meter-db');
    const stEl = document.getElementById('av-meter-state');
    if (fill) {
      fill.style.width = `${pct.toFixed(1)}%`;
      fill.setAttribute('data-state', state);
    }
    if (track) track.setAttribute('aria-valuenow', String(Math.round(db)));
    if (dbEl) dbEl.textContent = `${db.toFixed(1)} dB`;
    if (stEl) {
      stEl.setAttribute('data-state', state);
      const key = state === 'shout' ? 'av_meter_shout' : (state === 'talk' ? 'av_meter_talk' : 'av_meter_idle');
      const fallback = state === 'shout' ? 'Teriak' : (state === 'talk' ? 'Bicara' : 'Diam');
      stEl.textContent = tAv(key, fallback);
    }
  }

  function getAllSelectableExpressions() {
    const list = Array.isArray(_pubState.expressions) ? [..._pubState.expressions] : [];
    if (!list.length) {
      ['neutral', 'happy', 'angry', 'shock', 'sad', 'rich', 'hype', 'sleepy'].forEach(id => {
        list.push({ id, label: tAv(EXPR_I18N[id], id), icon: 'smile', isCustom: false });
      });
      if (_settings && Array.isArray(_settings.customExpressions)) {
        _settings.customExpressions.forEach(c => list.push({ ...c, isCustom: true }));
      }
    }
    return list;
  }

  function renderQuickExpressions() {
    const wrap = document.getElementById('av-quick-exprs');
    if (!wrap) return;
    wrap.replaceChildren();
    const list = getAllSelectableExpressions();
    for (const expr of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'av-expr-btn' + (_pubState.activeExpr === expr.id ? ' is-active' : '');
      btn.disabled = !_perfEnabled;
      btn.setAttribute('aria-pressed', String(_pubState.activeExpr === expr.id));
      if (expr.isCustom && expr.images && expr.images.idle) {
        const img = document.createElement('img');
        img.className = 'av-expr-btn-thumb';
        img.src = `/avatar-assets/${encodeURIComponent(expr.images.idle)}`;
        img.alt = '';
        btn.appendChild(img);
      } else {
        btn.appendChild(makeIcon(expr.icon || 'smile'));
      }
      const span = document.createElement('span');
      span.textContent = exprLabel(expr);
      btn.appendChild(span);
      btn.addEventListener('click', () => triggerExpr(expr));
      wrap.appendChild(btn);
    }
  }

  async function triggerExpr(expr) {
    if (!_perfEnabled) {
      showToast(tAv('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return;
    }
    try {
      const r = await fetch('/api/avatar/expr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exprId: expr.id,
          mode: expr.mode || 'toggle',
          durationMs: expr.durationMs || 3500,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || 'Gagal mengganti ekspresi.');
        return;
      }
      if (d.state) {
        _pubState = d.state;
        syncPreview();
        renderQuickExpressions();
      }
    } catch {
      showToast('Gagal menghubungi server lokal.');
    }
  }

  async function resetExpr() {
    if (!_perfEnabled) return;
    try {
      const r = await fetch('/api/avatar/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json().catch(() => ({}));
      if (d && d.state) {
        _pubState = d.state;
        syncPreview();
        renderQuickExpressions();
      }
    } catch {}
  }

  function renderTemplateGrid() {
    const grid = document.getElementById('av-template-grid');
    if (!grid) return;
    grid.replaceChildren();
    const curId = (_settings && _settings.templateId) || 'gamer-hoodie-cozy';
    for (const tpl of _templates) {
      const isUser = tpl.isCustomTemplate === true;
      const item = document.createElement('div');
      item.className = 'av-tpl-item' + (isUser ? ' is-custom' : '');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'av-tpl-card' + (tpl.id === curId ? ' is-active' : '');
      btn.setAttribute('aria-pressed', String(tpl.id === curId));
      const nm = document.createElement('span');
      nm.className = 'av-tpl-name';
      nm.textContent = tpl.name || tpl.id;
      const st = document.createElement('span');
      st.className = 'av-tpl-style';
      st.textContent = tpl.style || 'SVG';
      btn.append(nm, st);
      if (isUser) {
        const badge = document.createElement('span');
        badge.className = 'av-tpl-badge';
        badge.textContent = tAv('av_tpl_custom_badge', 'Kustom');
        btn.appendChild(badge);
      }
      btn.addEventListener('click', () => {
        if (!_settings) return;
        _settings.templateId = tpl.id;
        if (tpl.defaultColors && typeof tpl.defaultColors === 'object') {
          _settings.colors = { ...DEFAULT_COLORS, ...tpl.defaultColors };
        }
        applyColorsToInputs();
        renderTemplateGrid();
        syncPreview();
      });
      item.appendChild(btn);

      if (isUser) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'av-tpl-del-btn';
        delBtn.disabled = !_perfEnabled;
        delBtn.setAttribute('aria-label', `${tAv('av_custom_clear_btn', 'Hapus')} ${tpl.name || tpl.id}`);
        delBtn.title = tAv('av_custom_clear_btn', 'Hapus');
        delBtn.appendChild(makeIcon('trash-2'));
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteUserTemplate(tpl);
        });
        item.appendChild(delBtn);
      }

      grid.appendChild(item);
    }
  }

  async function importSvgTemplateFile(file) {
    if (!_perfEnabled) {
      showToast(tAv('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return;
    }
    if (!file) return;
    if (file.size > 512 * 1024) {
      showToast(tAv('av_tpl_import_too_big', 'Ukuran file SVG maksimal 512 KB.'));
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    const stem = String(file.name || '').replace(/\.svg$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40);
    if (stem) fd.append('name', stem);
    try {
      const r = await fetch('/api/avatar/templates/import', { method: 'POST', body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || tAv('av_tpl_import_err', 'Import SVG gagal.'));
        return;
      }
      if (Array.isArray(d.templates)) _templates = d.templates;
      if (typeof renderer.invalidateTemplates === 'function') renderer.invalidateTemplates();
      if (d.template && _settings) {
        _settings.templateId = d.template.id;
        if (d.template.defaultColors) {
          _settings.colors = { ...DEFAULT_COLORS, ...d.template.defaultColors };
        }
        applyColorsToInputs();
      }
      renderTemplateGrid();
      syncPreview();
      showToast(tAv('av_tpl_import_ok', 'Template SVG berhasil diimpor. Klik Simpan pengaturan untuk menyimpan pilihan aktif.'));
    } catch {
      showToast(tAv('av_tpl_import_err', 'Import SVG gagal.'));
    }
  }

  async function deleteUserTemplate(tpl) {
    if (!_perfEnabled || !tpl || !tpl.id) return;
    const msg = tAv('av_tpl_delete_confirm', 'Hapus template SVG ini?');
    if (!confirm(`${msg} (${tpl.name || tpl.id})`)) return;
    try {
      const r = await fetch(`/api/avatar/templates/${encodeURIComponent(tpl.id)}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || tAv('av_tpl_delete_err', 'Gagal menghapus template SVG.'));
        return;
      }
      if (Array.isArray(d.templates)) _templates = d.templates;
      if (d.settings) _settings = d.settings;
      if (typeof renderer.invalidateTemplates === 'function') renderer.invalidateTemplates();
      applyColorsToInputs();
      renderTemplateGrid();
      syncPreview();
      showToast(tAv('av_tpl_deleted_toast', 'Template SVG dihapus.'));
    } catch {
      showToast(tAv('av_tpl_delete_err', 'Gagal menghapus template SVG.'));
    }
  }

  // ── AI Character Prompt Generator ─────────────────────
  function buildAiAvatarPrompt(opts) {
    const mode = opts.mode || 'png-1';
    const lang = opts.lang === 'en' ? 'en' : 'id';
    const ph = (idText, enText) => (lang === 'en' ? `[FILL HERE: ${enText}]` : `[ISI DI SINI: ${idText}]`);
    const charVal = (opts.character || '').trim() || ph('karakter, contoh: kucing oren pakai hoodie gaming', 'character, e.g. orange cat wearing a gaming hoodie');
    const styleVal = (opts.style || '').trim() || ph('gaya visual, contoh: semi-chibi anime flat-shaded', 'visual style, e.g. semi-chibi anime flat-shaded');
    const detailVal = (opts.details || '').trim() || ph('warna dominan & aksesori, contoh: hoodie teal, headset kucing', 'main colors & accessories, e.g. teal hoodie, cat headset');
    const tplNameVal = (opts.templateName || '').trim() || ph('nama template, contoh: Oyen Hoodie', 'template name, e.g. Ginger Hoodie');

    const bgDescId = opts.bg === 'chroma-green'
      ? 'latar belakang hijau polos solid (#00FF00) tanpa bayangan agar mudah dihapus'
      : (opts.bg === 'chroma-magenta'
        ? 'latar belakang magenta polos solid (#FF00FF) tanpa bayangan agar mudah dihapus'
        : 'latar belakang transparan penuh (PNG RGBA, tanpa kotak putih/checkerboard)');
    const bgDescEn = opts.bg === 'chroma-green'
      ? 'solid flat chroma green background (#00FF00) with no shadows for easy removal'
      : (opts.bg === 'chroma-magenta'
        ? 'solid flat chroma magenta background (#FF00FF) with no shadows for easy removal'
        : 'fully transparent background (PNG RGBA, no white box or painted checkerboard)');

    if (mode === 'png-1') {
      if (lang === 'en') {
        return [
          'Create a single 1:1 PNGTuber avatar illustration ready for live streaming.',
          `Character: ${charVal}`,
          `Art style: ${styleVal}`,
          `Colors & accessories: ${detailVal}`,
          '',
          'Composition requirements:',
          '- Resolution 512x512 square (1:1 aspect ratio).',
          '- Chest-up portrait, facing forward or slight 3/4 view, centered with comfortable headroom.',
          '- Neutral resting expression, eyes open, mouth gently closed.',
          '- Clean bold dark outlines and crisp flat shading so it stays readable when small on screen.',
          `- Background: ${bgDescEn}.`,
          '- No text, no watermark, no frame, no props cropped off awkwardly.',
        ].join('\n');
      }
      return [
        'Buatkan 1 ilustrasi avatar PNGTuber rasio 1:1 yang siap dipakai untuk live streaming.',
        `Karakter: ${charVal}`,
        `Gaya visual: ${styleVal}`,
        `Warna & aksesori: ${detailVal}`,
        '',
        'Aturan komposisi:',
        '- Ukuran 512x512 persegi (rasio 1:1).',
        '- Framing setengah badan (dada ke atas), menghadap depan atau agak 3/4, posisi tengah dengan ruang kosong di atas kepala.',
        '- Ekspresi netral santai, mata terbuka, mulut tertutup tipis.',
        '- Outline tegas dan shading bersih agar tetap jelas saat diperkecil di OBS.',
        `- Latar belakang: ${bgDescId}.`,
        '- Tanpa teks, tanpa watermark, tanpa bingkai.',
      ].join('\n');
    }

    if (mode === 'png-4') {
      if (lang === 'en') {
        return [
          'Create a consistent 4-state PNGTuber avatar sprite set for the exact same character.',
          `Character: ${charVal}`,
          `Art style: ${styleVal}`,
          `Colors & accessories: ${detailVal}`,
          '',
          'Generate 4 separate images (or clearly separated identical frames) keeping head size, position, camera angle, lighting, colors, and outfit 100% locked across all 4 states:',
          '1) IDLE: eyes open, mouth closed, calm expression.',
          '2) TALK: eyes open, mouth open speaking, slight cheerful energy.',
          '3) BLINK: eyes closed gently, mouth closed, exact same head angle.',
          '4) SHOUT: wide excited eyes or intense brows, mouth wide open shouting/hyped.',
          '',
          'Technical requirements:',
          '- Each image must be 512x512 square (1:1 aspect ratio), chest-up centered with generous headroom.',
          '- Clean bold outlines, consistent line weight, zero drift between frames.',
          `- Background: ${bgDescEn}.`,
          '- No text labels inside the artwork, no watermark, no frame.',
        ].join('\n');
      }
      return [
        'Buatkan set 4 gambar avatar PNGTuber yang 100% konsisten untuk karakter yang sama persis.',
        `Karakter: ${charVal}`,
        `Gaya visual: ${styleVal}`,
        `Warna & aksesori: ${detailVal}`,
        '',
        'Hasilkan 4 gambar terpisah dengan ukuran kepala, posisi, sudut kamera, pencahayaan, warna, dan pakaian yang TIDAK berubah di keempat state:',
        '1) IDLE (Diam): mata terbuka, mulut tertutup, ekspresi santai.',
        '2) TALK (Bicara): mata terbuka, mulut terbuka seperti sedang bicara.',
        '3) BLINK (Kedip): mata terpejam, mulut tertutup, posisi kepala tetap sama.',
        '4) SHOUT (Teriak): alis naik/tegas, mulut terbuka lebar penuh energi.',
        '',
        'Aturan teknis:',
        '- Setiap gambar berukuran 512x512 persegi (rasio 1:1), framing dada ke atas di tengah dengan ruang kosong di atas kepala.',
        '- Outline tegas dengan ketebalan konsisten agar tidak melompat saat berganti state.',
        `- Latar belakang: ${bgDescId}.`,
        '- Tanpa label teks di dalam gambar, tanpa watermark, tanpa bingkai.',
      ].join('\n');
    }

    // Layered SVG mode (Stream Kit AIO contract)
    if (lang === 'en') {
      return [
        `Create a single self-contained, animated, layered SVG avatar file compatible with Stream Kit AIO Avatar Studio. Return ONLY clean raw SVG code inside one \`\`\`svg code block.`,
        `Template name: ${tplNameVal}`,
        `Character: ${charVal}`,
        `Art style: ${styleVal}`,
        `Colors & accessories: ${detailVal}`,
        '',
        'Strict Stream Kit AIO SVG contract (must follow all):',
        '- Root element: `<svg class="av" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" data-expr="neutral" data-voice="idle" data-blink="0">`.',
        '- Must contain ALL 7 exact layer group IDs in back-to-front order:',
        '  1. `#layer-bg-fx` (background effects: flames, aura, speed lines)',
        '  2. `#layer-body` (torso, shoulders, hoodie/outfit)',
        '  3. `#layer-head` (face shape, ears, neck)',
        '  4. `#layer-eyes` (open eyes, blink eyes, expressive eyes, brows)',
        '  5. `#layer-mouth` (idle mouth, talk mouth, shout mouth, expression mouths)',
        '  6. `#layer-accessory` (hair bangs, headset, glasses, rich sunglasses)',
        '  7. `#layer-fg-fx` (foreground FX: anger vein, tears, coins, hearts, stars, Zzz)',
        '- Define customizable CSS variables inside embedded `<style>` on `svg.av`:',
        '  `--av-skin`, `--av-hair`, `--av-outfit`, `--av-accent`, `--av-eye`, `--av-outline` (using valid hex defaults, e.g. `#ffd6bd`).',
        '- Use outline helpers that respect explicit strokes (for example `.line:not([stroke]){stroke:var(--av-outline)}` and `.line:not([stroke-width]){stroke-width:6}`).',
        '- Support all 8 `data-expr` values via CSS rules: `neutral`, `happy`, `angry`, `shock`, `sad`, `rich`, `hype`, `sleepy`.',
        '- Support `data-voice="idle|talk|shout"`, `data-blink="0|1"`, and physics opt-out flags `data-no-breathe="1"`, `data-no-bounce="1"`, `data-no-shake="1"`.',
        '- Add `@media (prefers-reduced-motion: reduce)` disabling animations cleanly.',
        '- Leave comfortable headroom (~4-8% top margin) so the character never clips during bounce/shout.',
        '',
        'Security rules (strict):',
        '- Zero `<script>`, zero `on*=` attributes, zero `<foreignObject>`, zero `<image>`, zero `<metadata>` / `c2pa:manifest`.',
        '- Zero `@import`, zero external `href`/`xlink:href`, zero `url(...)`, zero `backdrop-filter`.',
      ].join('\n');
    }
    return [
      'Buatkan 1 file avatar SVG berlapis yang siap langsung diimpor ke Stream Kit AIO Avatar Studio. Kembalikan HANYA kode SVG utuh dalam 1 blok ```svg.',
      `Nama template: ${tplNameVal}`,
      `Karakter: ${charVal}`,
      `Gaya visual: ${styleVal}`,
      `Warna & aksesori: ${detailVal}`,
      '',
      'Kontrak wajib SVG Stream Kit AIO (harus ada semua):',
      '- Root element: `<svg class="av" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" data-expr="neutral" data-voice="idle" data-blink="0">`.',
      '- Wajib memiliki 7 ID layer persis berikut (urutan belakang ke depan):',
      '  1. `#layer-bg-fx` (efek belakang: api, aura, garis kejut)',
      '  2. `#layer-body` (badan, bahu, hoodie/baju)',
      '  3. `#layer-head` (bentuk kepala, telinga, leher)',
      '  4. `#layer-eyes` (mata terbuka, mata kedip, mata ekspresi, alis)',
      '  5. `#layer-mouth` (mulut diam, bicara, teriak, dan ekspresi)',
      '  6. `#layer-accessory` (poni rambut, headset, kacamata, kacamata sultan)',
      '  7. `#layer-fg-fx` (efek depan: urat marah, air mata, koin, hati, bintang, Zzz)',
      '- Deklarasikan variabel warna CSS di `<style>` internal pada `svg.av`:',
      '  `--av-skin`, `--av-hair`, `--av-outfit`, `--av-accent`, `--av-eye`, `--av-outline` dengan nilai hex default yang valid.',
      '- Pakai selector outline yang menghormati stroke eksplisit (mis. `.line:not([stroke]){stroke:var(--av-outline)}` dan `.line:not([stroke-width]){stroke-width:6}`).',
      '- Dukung semua 8 nilai `data-expr`: `neutral`, `happy`, `angry`, `shock`, `sad`, `rich`, `hype`, `sleepy`.',
      '- Dukung `data-voice="idle|talk|shout"`, `data-blink="0|1"`, dan flag `data-no-breathe="1"`, `data-no-bounce="1"`, `data-no-shake="1"`.',
      '- Tambahkan `@media (prefers-reduced-motion: reduce)` untuk mematikan animasi.',
      '- Sisakan ruang kosong di atas kepala (~4-8%) agar karakter tidak terpotong saat memantul/teriak.',
      '',
      'Aturan keamanan (wajib):',
      '- Tanpa `<script>`, tanpa atribut `on*=`, tanpa `<foreignObject>`, tanpa `<image>`, tanpa `<metadata>` / `c2pa:manifest`.',
      '- Tanpa `@import`, tanpa `href`/`xlink:href` eksternal, tanpa `url(...)`, tanpa `backdrop-filter`.',
    ].join('\n');
  }

  function syncPromptModalUI() {
    document.querySelectorAll('.av-prompt-mode-btn').forEach(btn => {
      const active = btn.dataset.promptMode === _promptMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
    const isSvg = _promptMode === 'svg';
    document.getElementById('av-prompt-bg-wrap')?.classList.toggle('hidden', isSvg);
    document.getElementById('av-prompt-name-wrap')?.classList.toggle('hidden', !isSvg);

    const nextText = document.getElementById('av-prompt-next-text');
    const gotoBtn = document.getElementById('av-prompt-goto-btn');
    if (nextText) {
      nextText.textContent = isSvg
        ? tAv('av_prompt_next_svg', 'Setelah kode SVG disimpan menjadi file .svg, klik Import SVG di tab Template & Warna.')
        : tAv('av_prompt_next_png', 'Setelah gambar jadi, unggah file PNG/WebP/GIF di tab Ekspresi Kustom.');
    }
    if (gotoBtn) {
      gotoBtn.textContent = isSvg
        ? tAv('av_prompt_goto_import', 'Buka Import SVG')
        : tAv('av_prompt_goto_custom', 'Buka Ekspresi Kustom');
    }

    const out = document.getElementById('av-prompt-output');
    if (out) {
      out.value = buildAiAvatarPrompt({
        mode: _promptMode,
        lang: document.getElementById('av-prompt-lang')?.value || 'id',
        character: document.getElementById('av-prompt-char')?.value || '',
        style: document.getElementById('av-prompt-style')?.value || '',
        details: document.getElementById('av-prompt-details')?.value || '',
        bg: document.getElementById('av-prompt-bg')?.value || 'transparent',
        templateName: document.getElementById('av-prompt-name')?.value || '',
      });
    }
  }

  function openPromptModal(defaultMode) {
    _promptMode = (defaultMode === 'svg' || defaultMode === 'png-4') ? defaultMode : 'png-1';
    const langSel = document.getElementById('av-prompt-lang');
    if (langSel && typeof KSK !== 'undefined' && typeof KSK.getLang === 'function') {
      const cur = KSK.getLang();
      if (cur === 'id' || cur === 'en') langSel.value = cur;
    }
    syncPromptModalUI();
    const dlg = document.getElementById('av-prompt-modal');
    if (!dlg) return;
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  function closePromptModal() {
    const dlg = document.getElementById('av-prompt-modal');
    if (!dlg) return;
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  }

  function applyColorsToInputs() {
    if (!_settings) return;
    const tpl = _templates.find(t => t.id === _settings.templateId);
    const hasOutline = !tpl || !tpl.defaultColors || Boolean(tpl.defaultColors.outline) || Boolean(_settings.colors && _settings.colors.outline);
    const outlineWrap = document.getElementById('av-color-outline-wrap');
    if (outlineWrap) outlineWrap.classList.toggle('hidden', !hasOutline);
    for (const k of COLOR_KEYS) {
      const inp = document.getElementById(`av-color-${k}`);
      if (inp && _settings.colors && _settings.colors[k]) {
        inp.value = _settings.colors[k];
      }
    }
  }

  function renderBaseExprSelect() {
    const sel = document.getElementById('av-base-expr');
    if (!sel) return;
    const cur = (_settings && _settings.baseExpr) || 'neutral';
    sel.replaceChildren();
    for (const expr of getAllSelectableExpressions()) {
      const opt = document.createElement('option');
      opt.value = expr.id;
      opt.textContent = exprLabel(expr);
      if (expr.id === cur) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderObsInputsSelect() {
    const sel = document.getElementById('av-obs-input');
    const note = document.getElementById('av-obs-offline-note');
    if (!sel) return;
    const cur = (_settings && _settings.obsInputName) || '';
    const inputs = Array.isArray(_obsState.inputs) ? _obsState.inputs : [];
    sel.replaceChildren();
    const autoOpt = document.createElement('option');
    autoOpt.value = '';
    autoOpt.textContent = tAv('av_voice_obs_auto', 'Otomatis (cari Mic / Mikrofon)');
    sel.appendChild(autoOpt);
    for (const inp of inputs) {
      if (!inp || !inp.name) continue;
      const opt = document.createElement('option');
      opt.value = inp.name;
      opt.textContent = inp.name;
      if (inp.name === cur) opt.selected = true;
      sel.appendChild(opt);
    }
    if (cur && !inputs.some(i => i && i.name === cur)) {
      const customOpt = document.createElement('option');
      customOpt.value = cur;
      customOpt.textContent = `${cur} (offline)`;
      customOpt.selected = true;
      sel.appendChild(customOpt);
    }
    if (note) note.classList.toggle('hidden', _obsState.enabled === true && _obsState.connected === true);
  }

  function syncVoiceSourceUI() {
    const src = (_settings && _settings.voiceSource === 'local-mic') ? 'local-mic' : 'obs-ws';
    document.querySelectorAll('.av-source-pill').forEach(btn => {
      const active = btn.dataset.voiceSrc === src;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    });
    document.getElementById('av-obs-voice-box')?.classList.toggle('hidden', src !== 'obs-ws');
    document.getElementById('av-mic-voice-box')?.classList.toggle('hidden', src !== 'local-mic');
    if (src === 'obs-ws') {
      stopLocalMic(true);
    } else {
      enumerateMicDevices();
      syncMicStatusFromEngine();
    }
  }

  function syncMicStatusFromEngine() {
    if (typeof KSK !== 'undefined' && KSK.avatarMic && typeof KSK.avatarMic.getStatus === 'function') {
      const st = KSK.avatarMic.getStatus();
      if (st.active) {
        setMicStatusUI('active', tAv('av_voice_mic_active', 'Mic aktif'));
      } else if (st.state === 'error') {
        setMicStatusUI('error', tAv('av_voice_mic_err', 'Gagal mengakses mikrofon. Pastikan izin mikrofon diberikan.'));
      } else {
        setMicStatusUI('stopped', tAv('av_voice_mic_stopped', 'Mic tidak aktif'));
      }
    }
  }

  async function persistVoiceSelection(patch) {
    if (!_settings || !patch || typeof patch !== 'object') return false;
    const nextVoice = patch.voiceSource === 'local-mic' ? 'local-mic' : 'obs-ws';
    const nextDev = typeof patch.localMicDeviceId === 'string' ? patch.localMicDeviceId : (_settings.localMicDeviceId || '');
    _settings.voiceSource = nextVoice;
    _settings.localMicDeviceId = nextDev;
    try {
      const r = await fetch('/api/avatar/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceSource: nextVoice,
          localMicDeviceId: nextDev,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.settings) {
        _settings.voiceSource = d.settings.voiceSource;
        _settings.localMicDeviceId = d.settings.localMicDeviceId;
        return true;
      }
    } catch {}
    return false;
  }

  async function enumerateMicDevices(requestPermission = false) {
    const sel = document.getElementById('av-mic-device');
    if (!sel) return;
    const prevSelected = sel.value || '';
    let audioInputs = [];
    if (window.KSKAudioDevices) {
      const res = await window.KSKAudioDevices.enumerateDevices({ requestPermission });
      audioInputs = res.inputs || [];
    } else if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        audioInputs = devices.filter(d => d.kind === 'audioinput');
      } catch {}
    } else {
      return;
    }
    const globalIn = window.KSKAudioDevices ? window.KSKAudioDevices.getCachedSettings().inputDeviceId : '';
    const cur = (_settings && _settings.localMicDeviceId) || prevSelected || globalIn || '';
    sel.replaceChildren();
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = tAv('av_voice_mic_default', 'Mikrofon default sistem');
    sel.appendChild(defOpt);
    audioInputs.forEach((d, idx) => {
      if (!d.deviceId || d.deviceId === 'default' || d.deviceId === 'communications') return;
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Microphone ${idx + 1}`;
      if (d.deviceId === cur) opt.selected = true;
      sel.appendChild(opt);
    });
    if (cur && sel.value !== cur) sel.value = '';
  }

  function setMicStatusUI(state, text) {
    const btn = document.getElementById('av-mic-toggle-btn');
    const st = document.getElementById('av-mic-status');
    if (st) {
      st.setAttribute('data-state', state);
      st.textContent = text;
    }
    if (btn) {
      btn.textContent = state === 'active'
        ? tAv('av_voice_mic_stop', 'Hentikan mic')
        : tAv('av_voice_mic_start', 'Mulai dengarkan mic');
    }
  }

  function stopLocalMic(userStopped = true) {
    if (typeof KSK !== 'undefined' && KSK.avatarMic && typeof KSK.avatarMic.stop === 'function') {
      KSK.avatarMic.stop({ userStopped: Boolean(userStopped) });
    }
    setMicStatusUI('stopped', tAv('av_voice_mic_stopped', 'Mic tidak aktif'));
  }

  async function startLocalMic() {
    if (!_perfEnabled) {
      showToast(tAv('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return;
    }
    if (typeof KSK === 'undefined' || !KSK.avatarMic || typeof KSK.avatarMic.start !== 'function') {
      setMicStatusUI('error', tAv('av_voice_mic_err', 'Gagal mengakses mikrofon.'));
      return;
    }
    const sel = document.getElementById('av-mic-device');
    const globalIn = window.KSKAudioDevices ? window.KSKAudioDevices.getCachedSettings().inputDeviceId : '';
    const devId = (sel && sel.value) || (_settings && _settings.localMicDeviceId) || globalIn || '';

    // Persist voiceSource & localMicDeviceId BEFORE starting so server accepts avatar-voice-input immediately.
    await persistVoiceSelection({ voiceSource: 'local-mic', localMicDeviceId: devId });
    const res = await KSK.avatarMic.start(devId);
    if (res && res.reason === 'superseded') return;
    if (res && res.ok) {
      if (_settings) _settings.localMicDeviceId = res.deviceId || '';
      setMicStatusUI('active', tAv('av_voice_mic_active', 'Mic aktif'));
      await enumerateMicDevices(false);
    } else {
      setMicStatusUI('error', tAv('av_voice_mic_err', 'Gagal mengakses mikrofon. Pastikan izin mikrofon diberikan.'));
    }
  }

  function applySettingsToForm() {
    if (!_settings) return;
    renderTemplateGrid();
    applyColorsToInputs();
    renderBaseExprSelect();
    const mirror = document.getElementById('av-mirror');
    if (mirror) mirror.checked = Boolean(_settings.obsCanvas && _settings.obsCanvas.mirror);
    const size = document.getElementById('av-canvas-size');
    if (size) size.value = String((_settings.obsCanvas && _settings.obsCanvas.size) || 512);
    syncObsDimensionFields();

    syncVoiceSourceUI();
    renderObsInputsSelect();

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };
    setVal('av-talk-db', _settings.talkThresholdDb);
    setVal('av-shout-db', _settings.shoutThresholdDb);
    setVal('av-hold-ms', _settings.holdMs);
    setVal('av-hyst-db', _settings.hysteresisDb);
    updateSliderLabels();
    updateMeterMarkers();

    setChk('av-auto-blink', _settings.autoBlink);
    setVal('av-blink-min', _settings.blinkMinMs);
    setVal('av-blink-max', _settings.blinkMaxMs);
    setVal('av-blink-dur', _settings.blinkDurMs);

    setChk('av-phys-breathing', _settings.physics && _settings.physics.breathing !== false);
    setChk('av-phys-bounce', _settings.physics && _settings.physics.bounce !== false);
    setChk('av-phys-shake', _settings.physics && _settings.physics.shake !== false);
    setVal('av-phys-intensity', (_settings.physics && _settings.physics.intensity) || 1);
    const intVal = document.getElementById('av-phys-intensity-val');
    if (intVal) intVal.textContent = `${Number((_settings.physics && _settings.physics.intensity) || 1).toFixed(1)}×`;

    setChk('av-reactions-enabled', _settings.reactionsEnabled !== false);
    renderCustomList();
    renderRulesList();
    syncPreview();
  }

  function updateSliderLabels() {
    const tVal = document.getElementById('av-talk-db')?.value ?? '-42';
    const sVal = document.getElementById('av-shout-db')?.value ?? '-18';
    const hVal = document.getElementById('av-hold-ms')?.value ?? '180';
    const yVal = document.getElementById('av-hyst-db')?.value ?? '3';
    const iVal = document.getElementById('av-phys-intensity')?.value ?? '1';
    const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    set('av-talk-db-val', `${tVal} dB`);
    set('av-shout-db-val', `${sVal} dB`);
    set('av-hold-ms-val', `${hVal} ms`);
    set('av-hyst-db-val', `${yVal} dB`);
    set('av-phys-intensity-val', `${Number(iVal).toFixed(1)}×`);
  }

  function collectSettingsFromForm() {
    const num = (id, fb) => {
      const v = Number(document.getElementById(id)?.value);
      return Number.isFinite(v) ? v : fb;
    };
    const chk = (id, fb) => {
      const el = document.getElementById(id);
      return el ? Boolean(el.checked) : fb;
    };
    const colors = {};
    for (const k of COLOR_KEYS) {
      const v = document.getElementById(`av-color-${k}`)?.value;
      if (v) colors[k] = v;
    }
    return {
      ..._settings,
      colors,
      baseExpr: document.getElementById('av-base-expr')?.value || 'neutral',
      obsCanvas: {
        size: num('av-canvas-size', 512),
        mirror: chk('av-mirror', false),
      },
      obsInputName: document.getElementById('av-obs-input')?.value || '',
      localMicDeviceId: document.getElementById('av-mic-device')?.value || '',
      talkThresholdDb: num('av-talk-db', -42),
      shoutThresholdDb: num('av-shout-db', -18),
      holdMs: num('av-hold-ms', 180),
      hysteresisDb: num('av-hyst-db', 3),
      autoBlink: chk('av-auto-blink', true),
      blinkMinMs: num('av-blink-min', 2600),
      blinkMaxMs: num('av-blink-max', 5800),
      blinkDurMs: num('av-blink-dur', 130),
      physics: {
        breathing: chk('av-phys-breathing', true),
        bounce: chk('av-phys-bounce', true),
        shake: chk('av-phys-shake', true),
        intensity: num('av-phys-intensity', 1),
      },
      reactionsEnabled: chk('av-reactions-enabled', true),
    };
  }

  async function saveSettingsToServer() {
    const payload = collectSettingsFromForm();
    try {
      const r = await fetch('/api/avatar/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || 'Gagal menyimpan pengaturan avatar.');
        return;
      }
      _settings = d.settings || payload;
      _perfEnabled = d.perfEnabled === true;
      showToast(d.draft
        ? tAv('av_save_draft_toast', 'Draf avatar disimpan (aktifkan untuk memakai).')
        : tAv('av_saved_toast', 'Pengaturan avatar disimpan.'));
      syncPerfBanner();
      applySettingsToForm();
    } catch {
      showToast('Gagal menghubungi server lokal.');
    }
  }

  // ── Custom Expressions ────────────────────────────────
  function renderCustomList() {
    const listEl = document.getElementById('av-custom-list');
    if (!listEl) return;
    listEl.replaceChildren();
    const items = (_settings && Array.isArray(_settings.customExpressions)) ? _settings.customExpressions : [];
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'av-custom-empty';
      empty.textContent = tAv('av_custom_empty', 'Belum ada ekspresi kustom. Klik Tambah ekspresi untuk membuat tombol baru.');
      listEl.appendChild(empty);
      return;
    }
    for (const c of items) {
      const row = document.createElement('div');
      row.className = 'av-custom-row';
      const thumb = document.createElement('div');
      thumb.className = 'av-custom-thumb';
      if (c.images && c.images.idle) {
        const img = document.createElement('img');
        img.src = `/avatar-assets/${encodeURIComponent(c.images.idle)}`;
        img.alt = '';
        thumb.appendChild(img);
      } else {
        thumb.appendChild(makeIcon(c.icon || 'sparkles'));
      }
      const meta = document.createElement('div');
      meta.className = 'av-custom-meta';
      const name = document.createElement('div');
      name.className = 'av-custom-name';
      name.textContent = c.label;
      const sub = document.createElement('div');
      sub.className = 'av-custom-sub';
      const hasOnlyIdle = Boolean(c.images && c.images.idle && !c.images.talk && !c.images.blink && !c.images.shout);
      sub.textContent = `${c.mode === 'timed' ? `Timed ${c.durationMs}ms` : 'Toggle'}${hasOnlyIdle ? ' · ' + tAv('av_custom_fallback_note', 'Fallback 1 gambar aktif') : ''}`;
      meta.append(name, sub);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-secondary btn-compact';
      editBtn.disabled = !_perfEnabled;
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => openCustomEditor(c));

      row.append(thumb, meta, editBtn);
      listEl.appendChild(row);
    }
  }

  function openCustomEditor(expr) {
    if (!_perfEnabled) {
      showToast(tAv('av_custom_need_enable', 'Aktifkan Avatar Studio terlebih dahulu.'));
      return;
    }
    _editingCustomId = expr ? expr.id : null;
    const editor = document.getElementById('av-custom-editor');
    if (editor) editor.classList.remove('hidden');
    const title = document.getElementById('av-custom-editor-title');
    if (title) title.textContent = expr ? expr.label : tAv('av_custom_add_btn', 'Tambah ekspresi');
    document.getElementById('av-custom-label').value = expr ? expr.label : '';
    document.getElementById('av-custom-mode').value = expr ? expr.mode : 'toggle';
    document.getElementById('av-custom-dur').value = String(expr && expr.durationMs ? expr.durationMs : 3500);
    document.getElementById('av-custom-icon').value = expr ? expr.icon : 'sparkles';
    document.getElementById('av-custom-color').value = expr ? expr.color : 'primary';
    document.getElementById('av-custom-delete-btn')?.classList.toggle('hidden', !expr);
    updateCustomDurVisibility();
    const slotsSec = document.getElementById('av-slots-section');
    if (slotsSec) slotsSec.classList.toggle('hidden', !expr);
    if (expr) renderUploadSlots(expr);
  }

  function updateCustomDurVisibility() {
    const mode = document.getElementById('av-custom-mode')?.value || 'toggle';
    document.getElementById('av-custom-dur-wrap')?.classList.toggle('hidden', mode !== 'timed');
  }

  function renderUploadSlots(expr) {
    const grid = document.getElementById('av-slots-grid');
    const fbBadge = document.getElementById('av-fallback-badge');
    if (!grid) return;
    grid.replaceChildren();
    const imgs = (expr && expr.images) || {};
    const onlyIdle = Boolean(imgs.idle && !imgs.talk && !imgs.blink && !imgs.shout);
    if (fbBadge) fbBadge.classList.toggle('hidden', !onlyIdle);

    const slotMeta = {
      idle: { key: 'av_custom_slot_idle', fallback: 'Diam (idle)' },
      talk: { key: 'av_custom_slot_talk', fallback: 'Bicara (talk)' },
      blink: { key: 'av_custom_slot_blink', fallback: 'Kedip (blink)' },
      shout: { key: 'av_custom_slot_shout', fallback: 'Teriak (shout)' },
    };

    for (const slot of SLOTS) {
      const card = document.createElement('div');
      card.className = 'av-slot-card';
      const lbl = document.createElement('div');
      lbl.className = 'av-slot-label';
      lbl.textContent = tAv(slotMeta[slot].key, slotMeta[slot].fallback);

      const prev = document.createElement('div');
      prev.className = 'av-slot-preview';
      if (imgs[slot]) {
        const img = document.createElement('img');
        img.src = `/avatar-assets/${encodeURIComponent(imgs[slot])}`;
        img.alt = lbl.textContent;
        prev.appendChild(img);
      } else {
        prev.appendChild(makeIcon('upload'));
      }

      const actions = document.createElement('div');
      actions.className = 'av-slot-actions';
      const fileInp = document.createElement('input');
      fileInp.type = 'file';
      fileInp.accept = 'image/png,image/webp,image/gif';
      fileInp.className = 'av-slot-file-inp';
      fileInp.addEventListener('change', () => {
        if (fileInp.files && fileInp.files[0]) uploadCustomSlot(expr.id, slot, fileInp.files[0]);
        fileInp.value = '';
      });

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-secondary btn-compact';
      upBtn.textContent = tAv('av_custom_upload_btn', 'Pilih gambar');
      upBtn.addEventListener('click', () => fileInp.click());
      actions.append(fileInp, upBtn);

      if (imgs[slot]) {
        const clrBtn = document.createElement('button');
        clrBtn.type = 'button';
        clrBtn.className = 'btn btn-danger btn-compact';
        clrBtn.textContent = tAv('av_custom_clear_btn', 'Hapus');
        clrBtn.addEventListener('click', () => deleteCustomSlot(expr.id, slot));
        actions.appendChild(clrBtn);
      }

      card.append(lbl, prev, actions);
      grid.appendChild(card);
    }
  }

  async function saveCustomExpression(e) {
    e.preventDefault();
    if (!_perfEnabled) return;
    const label = document.getElementById('av-custom-label').value.trim();
    if (!label) {
      showToast('Isi nama ekspresi terlebih dahulu.');
      return;
    }
    const mode = document.getElementById('av-custom-mode').value;
    const durationMs = mode === 'timed' ? Number(document.getElementById('av-custom-dur').value) || 3500 : 0;
    try {
      const r = await fetch('/api/avatar/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: _editingCustomId || undefined,
          label,
          mode,
          durationMs,
          icon: document.getElementById('av-custom-icon').value,
          color: document.getElementById('av-custom-color').value,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || 'Gagal menyimpan ekspresi kustom.');
        return;
      }
      _settings = d.settings || _settings;
      renderCustomList();
      renderBaseExprSelect();
      renderRulesList();
      if (d.expression) openCustomEditor(d.expression);
      showToast('Ekspresi kustom disimpan.');
    } catch {
      showToast('Gagal menyimpan ekspresi kustom.');
    }
  }

  async function deleteCustomExpression() {
    if (!_editingCustomId || !_perfEnabled) return;
    const cur = (_settings.customExpressions || []).find(c => c.id === _editingCustomId);
    if (!confirm(`Hapus ekspresi "${(cur && cur.label) || _editingCustomId}"?`)) return;
    try {
      const r = await fetch(`/api/avatar/custom/${encodeURIComponent(_editingCustomId)}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || 'Gagal menghapus ekspresi kustom.');
        return;
      }
      _settings = d.settings || _settings;
      _editingCustomId = null;
      document.getElementById('av-custom-editor')?.classList.add('hidden');
      renderCustomList();
      renderBaseExprSelect();
      renderRulesList();
      showToast('Ekspresi kustom dihapus.');
    } catch {}
  }

  async function uploadCustomSlot(id, slot, file) {
    if (file.size > 2 * 1024 * 1024) {
      showToast('Ukuran gambar maksimal 2 MB.');
      return;
    }
    const fd = new FormData();
    fd.append('file', file);
    try {
      const r = await fetch(`/api/avatar/custom/${encodeURIComponent(id)}/asset/${encodeURIComponent(slot)}`, {
        method: 'POST',
        body: fd,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) {
        showToast(d.error || 'Upload gambar gagal.');
        return;
      }
      if (d.expression && _settings && Array.isArray(_settings.customExpressions)) {
        const idx = _settings.customExpressions.findIndex(c => c.id === id);
        if (idx >= 0) _settings.customExpressions[idx] = d.expression;
        renderCustomList();
        renderUploadSlots(d.expression);
      }
      showToast('Gambar slot diperbarui.');
    } catch {
      showToast('Upload gambar gagal.');
    }
  }

  async function deleteCustomSlot(id, slot) {
    try {
      const r = await fetch(`/api/avatar/custom/${encodeURIComponent(id)}/asset/${encodeURIComponent(slot)}`, { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) return;
      if (d.expression && _settings && Array.isArray(_settings.customExpressions)) {
        const idx = _settings.customExpressions.findIndex(c => c.id === id);
        if (idx >= 0) _settings.customExpressions[idx] = d.expression;
        renderCustomList();
        renderUploadSlots(d.expression);
      }
    } catch {}
  }

  // ── Reaction Rules ────────────────────────────────────
  function renderRulesList() {
    const wrap = document.getElementById('av-rules-list');
    if (!wrap) return;
    wrap.replaceChildren();
    const rules = (_settings && Array.isArray(_settings.reactionRules)) ? _settings.reactionRules : [];
    if (!rules.length) {
      const empty = document.createElement('div');
      empty.className = 'av-custom-empty';
      empty.textContent = tAv('av_react_empty', 'Belum ada aturan reaksi. Tambahkan aturan untuk menghubungkan donasi atau gift ke ekspresi avatar.');
      wrap.appendChild(empty);
      return;
    }

    const exprs = getAllSelectableExpressions();
    rules.forEach((rule, idx) => {
      const card = document.createElement('div');
      card.className = 'av-rule-card';

      const top = document.createElement('div');
      top.className = 'av-rule-top';

      const srcGroup = document.createElement('div');
      srcGroup.className = 'input-group';
      const srcLbl = document.createElement('label');
      srcLbl.className = 'input-label';
      srcLbl.htmlFor = `av-rule-src-${idx}`;
      srcLbl.textContent = tAv('av_react_source', 'Sumber event');
      const srcSel = document.createElement('select');
      srcSel.id = `av-rule-src-${idx}`;
      srcSel.className = 'input';
      for (const s of REACTION_SOURCES) {
        const opt = document.createElement('option');
        opt.value = s.value;
        opt.textContent = tAv(s.key, s.fallback);
        if (rule.source === s.value) opt.selected = true;
        srcSel.appendChild(opt);
      }
      srcSel.addEventListener('change', () => { rule.source = srcSel.value; });
      srcGroup.append(srcLbl, srcSel);

      const expGroup = document.createElement('div');
      expGroup.className = 'input-group';
      const expLbl = document.createElement('label');
      expLbl.className = 'input-label';
      expLbl.htmlFor = `av-rule-expr-${idx}`;
      expLbl.textContent = tAv('av_react_expr', 'Ekspresi');
      const expSel = document.createElement('select');
      expSel.id = `av-rule-expr-${idx}`;
      expSel.className = 'input';
      for (const ex of exprs) {
        const opt = document.createElement('option');
        opt.value = ex.id;
        opt.textContent = exprLabel(ex);
        if (rule.exprId === ex.id) opt.selected = true;
        expSel.appendChild(opt);
      }
      expSel.addEventListener('change', () => { rule.exprId = expSel.value; });
      expGroup.append(expLbl, expSel);

      const tglWrap = document.createElement('label');
      tglWrap.className = 'toggle';
      const tglInp = document.createElement('input');
      tglInp.type = 'checkbox';
      tglInp.checked = rule.enabled !== false;
      tglInp.setAttribute('aria-label', 'Aktifkan aturan');
      tglInp.addEventListener('change', () => { rule.enabled = tglInp.checked; });
      const tglTrack = document.createElement('span');
      tglTrack.className = 'toggle-track';
      tglWrap.append(tglInp, tglTrack);

      top.append(srcGroup, expGroup, tglWrap);

      const nums = document.createElement('div');
      nums.className = 'av-rule-nums';
      const mkNum = (field, labelKey, labelFb, min, max, step) => {
        const g = document.createElement('div');
        g.className = 'input-group';
        const l = document.createElement('label');
        l.className = 'input-label';
        l.htmlFor = `av-rule-${field}-${idx}`;
        l.textContent = tAv(labelKey, labelFb);
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.id = `av-rule-${field}-${idx}`;
        inp.className = 'input font-mono';
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(rule[field] ?? min);
        inp.addEventListener('input', () => { rule[field] = Number(inp.value) || 0; });
        g.append(l, inp);
        return g;
      };
      nums.append(
        mkNum('minAmount', 'av_react_min_amount', 'Min nominal', 0, 1000000000, 1),
        mkNum('durationMs', 'av_react_duration_ms', 'Durasi (ms)', 500, 60000, 100),
        mkNum('cooldownMs', 'av_react_cooldown_ms', 'Cooldown (ms)', 0, 300000, 100),
        mkNum('priority', 'av_react_priority', 'Prioritas', 1, 10, 1)
      );

      const foot = document.createElement('div');
      foot.className = 'av-rule-foot';
      const testBtn = document.createElement('button');
      testBtn.type = 'button';
      testBtn.className = 'btn btn-secondary btn-compact';
      testBtn.disabled = !_perfEnabled;
      testBtn.textContent = tAv('av_react_test_btn', 'Tes reaksi');
      testBtn.addEventListener('click', () => testReactionRule(rule));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-compact';
      delBtn.textContent = tAv('av_custom_clear_btn', 'Hapus');
      delBtn.addEventListener('click', () => {
        _settings.reactionRules.splice(idx, 1);
        renderRulesList();
      });

      foot.append(testBtn, delBtn);
      card.append(top, nums, foot);
      wrap.appendChild(card);
    });
  }

  async function testReactionRule(rule) {
    if (!_perfEnabled) return;
    try {
      const r = await fetch('/api/avatar/test-reaction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: rule.source === 'any' ? 'saweria' : rule.source,
          amount: Math.max(Number(rule.minAmount) || 0, 1),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (d && d.ok) showToast(tAv('av_react_test_sent', 'Reaksi uji dikirim ke avatar.'));
      else showToast(tAv('av_react_test_nomatch', 'Tidak ada aturan aktif yang cocok untuk simulasi ini.'));
    } catch {}
  }

  // ── Tabs & Keyboard Navigation ────────────────────────
  const tabBtns = Array.from(document.querySelectorAll('.av-tab[role="tab"]'));
  function activateTab(key) {
    tabBtns.forEach(btn => {
      const active = btn.dataset.tab === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      const panel = document.getElementById(`av-panel-${btn.dataset.tab}`);
      if (panel) panel.hidden = !active;
    });
  }
  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
    btn.addEventListener('keydown', (e) => {
      let next = -1;
      if (e.key === 'ArrowRight') next = (idx + 1) % tabBtns.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + tabBtns.length) % tabBtns.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabBtns.length - 1;
      if (next >= 0) {
        e.preventDefault();
        tabBtns[next].focus();
        activateTab(tabBtns[next].dataset.tab);
      }
    });
  });

  // ── Event Bindings ────────────────────────────────────
  document.getElementById('av-enable-perf-btn')?.addEventListener('click', async () => {
    try {
      const rCur = await fetch('/api/perf-settings');
      const cur = rCur.ok ? await rCur.json() : {};
      const r = await fetch('/api/perf-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...cur, avatar: true }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      _perfEnabled = true;
      showToast(tAv('av_perf_enabled_toast', 'Avatar Studio diaktifkan.'));
      await refreshAll();
    } catch {
      showToast('Gagal mengaktifkan Avatar Studio.');
    }
  });

  document.getElementById('av-btn-blink')?.addEventListener('click', () => renderer.triggerBlink());
  document.getElementById('av-btn-reset')?.addEventListener('click', resetExpr);

  function syncObsDimensionFields() {
    const raw = Number(document.getElementById('av-canvas-size')?.value);
    const val = Number.isFinite(raw) ? Math.max(256, Math.min(1024, Math.round(raw))) : 512;
    const wEl = document.getElementById('av-obs-width');
    const hEl = document.getElementById('av-obs-height');
    if (wEl) wEl.value = String(val);
    if (hEl) hEl.value = String(val);
  }

  async function copyTextSafe(text) {
    if (typeof KSK !== 'undefined' && typeof KSK.copyText === 'function') {
      return KSK.copyText(text);
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); return true; } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text);
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = Boolean(document.execCommand && document.execCommand('copy'));
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function copyNumericField(inputId) {
    const inp = document.getElementById(inputId);
    if (!inp || !inp.value) return;
    const text = String(inp.value).trim();
    const okMsg = `${tAv('av_obs_dim_copied', 'Ukuran disalin')}: ${text}px`;
    copyTextSafe(text).then((ok) => {
      showToast(ok ? okMsg : 'Gagal menyalin.');
    });
  }

  document.getElementById('av-copy-obs-btn')?.addEventListener('click', () => {
    const inp = document.getElementById('av-obs-url');
    const lbl = document.getElementById('av-copy-obs-label');
    if (!inp || !inp.value) return;
    copyTextSafe(inp.value).then((ok) => {
      if (!ok) { showToast('Gagal menyalin URL.'); return; }
      if (lbl) {
        lbl.textContent = tAv('av_copy_obs_copied', 'Tersalin');
        setTimeout(() => { lbl.textContent = tAv('av_copy_obs_btn', 'Salin URL'); }, 1500);
      }
      showToast('URL disalin!');
    });
  });
  document.getElementById('av-copy-obs-w')?.addEventListener('click', () => copyNumericField('av-obs-width'));
  document.getElementById('av-copy-obs-h')?.addEventListener('click', () => copyNumericField('av-obs-height'));
  document.getElementById('av-canvas-size')?.addEventListener('change', syncObsDimensionFields);

  COLOR_KEYS.forEach(k => {
    document.getElementById(`av-color-${k}`)?.addEventListener('input', (e) => {
      if (!_settings) return;
      if (!_settings.colors) _settings.colors = { ...DEFAULT_COLORS };
      _settings.colors[k] = e.target.value;
      syncPreview();
    });
  });

  document.getElementById('av-reset-colors-btn')?.addEventListener('click', () => {
    if (!_settings) return;
    const tpl = _templates.find(t => t.id === _settings.templateId);
    _settings.colors = { ...DEFAULT_COLORS, ...(tpl && tpl.defaultColors ? tpl.defaultColors : {}) };
    applyColorsToInputs();
    syncPreview();
  });

  document.getElementById('av-mirror')?.addEventListener('change', (e) => {
    if (!_settings) return;
    if (!_settings.obsCanvas) _settings.obsCanvas = { size: 512, mirror: false };
    _settings.obsCanvas.mirror = Boolean(e.target.checked);
    syncPreview();
  });

  document.querySelectorAll('.av-source-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!_settings) return;
      const nextSrc = btn.dataset.voiceSrc === 'local-mic' ? 'local-mic' : 'obs-ws';
      _settings.voiceSource = nextSrc;
      syncVoiceSourceUI();
      persistVoiceSelection({
        voiceSource: nextSrc,
        localMicDeviceId: _settings.localMicDeviceId || '',
      });
    });
  });

  document.getElementById('av-mic-device')?.addEventListener('change', async (e) => {
    if (!_settings) return;
    const nextDev = String(e.target.value || '');
    _settings.localMicDeviceId = nextDev;
    await persistVoiceSelection({ voiceSource: 'local-mic', localMicDeviceId: nextDev });
    if (typeof KSK !== 'undefined' && KSK.avatarMic && KSK.avatarMic.isActive() &&
        KSK.avatarMic.getStatus().deviceId !== nextDev) {
      await startLocalMic();
    }
  });

  document.getElementById('av-mic-toggle-btn')?.addEventListener('click', () => {
    const active = typeof KSK !== 'undefined' && KSK.avatarMic && KSK.avatarMic.isActive();
    if (active) stopLocalMic(true);
    else startLocalMic();
  });
  document.getElementById('av-mic-refresh-btn')?.addEventListener('click', async () => {
    await enumerateMicDevices(true);
    showToast(tAv('audio_dev_refreshed_toast', 'Daftar perangkat audio diperbarui.'));
  });
  if (window.KSKAudioDevices) {
    window.KSKAudioDevices.bindSocketSync(socket, () => enumerateMicDevices(false));
    window.KSKAudioDevices.onDeviceChange(() => enumerateMicDevices(false));
  }

  ['av-talk-db', 'av-shout-db', 'av-hold-ms', 'av-hyst-db', 'av-phys-intensity'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
      updateSliderLabels();
      updateMeterMarkers();
      if (_settings && id === 'av-phys-intensity') {
        _settings.physics.intensity = Number(document.getElementById(id).value) || 1;
        syncPreview();
      }
    });
  });

  document.getElementById('av-save-template')?.addEventListener('click', saveSettingsToServer);
  document.getElementById('av-save-voice')?.addEventListener('click', saveSettingsToServer);
  document.getElementById('av-save-reactions')?.addEventListener('click', saveSettingsToServer);

  document.getElementById('av-add-custom-btn')?.addEventListener('click', () => openCustomEditor(null));
  document.getElementById('av-open-prompt-btn')?.addEventListener('click', () => openPromptModal('svg'));
  document.getElementById('av-open-prompt-png-btn')?.addEventListener('click', () => openPromptModal('png-1'));
  document.getElementById('av-import-svg-btn')?.addEventListener('click', () => {
    if (!_perfEnabled) {
      showToast(tAv('deck_avatar_disabled_toast', 'Avatar Studio dimatikan di Performance Mode.'));
      return;
    }
    document.getElementById('av-import-svg-file')?.click();
  });
  document.getElementById('av-import-svg-file')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importSvgTemplateFile(file);
    e.target.value = '';
  });

  // AI Prompt modal listeners
  document.querySelectorAll('.av-prompt-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _promptMode = btn.dataset.promptMode || 'png-1';
      syncPromptModalUI();
    });
  });
  ['av-prompt-char', 'av-prompt-style', 'av-prompt-details', 'av-prompt-name'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', syncPromptModalUI);
  });
  ['av-prompt-bg', 'av-prompt-lang'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', syncPromptModalUI);
  });
  document.getElementById('av-prompt-reset-btn')?.addEventListener('click', () => {
    ['av-prompt-char', 'av-prompt-style', 'av-prompt-details', 'av-prompt-name'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const bg = document.getElementById('av-prompt-bg');
    if (bg) bg.value = 'transparent';
    syncPromptModalUI();
  });
  document.getElementById('av-prompt-close-btn')?.addEventListener('click', closePromptModal);
  document.getElementById('av-prompt-cancel-btn')?.addEventListener('click', closePromptModal);
  document.getElementById('av-prompt-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closePromptModal();
  });
  document.getElementById('av-prompt-copy-btn')?.addEventListener('click', () => {
    const out = document.getElementById('av-prompt-output');
    const lbl = document.getElementById('av-prompt-copy-label');
    if (!out || !out.value) return;
    copyTextSafe(out.value).then((ok) => {
      if (!ok) { showToast(tAv('av_prompt_copy_err', 'Gagal menyalin prompt.')); return; }
      if (lbl) {
        lbl.textContent = tAv('av_copy_obs_copied', 'Tersalin');
        setTimeout(() => { lbl.textContent = tAv('av_prompt_copy_btn', 'Salin Prompt'); }, 1600);
      }
      showToast(tAv('av_prompt_copied_toast', 'Prompt AI disalin! Tempel di AI favorit kamu.'));
    });
  });
  document.getElementById('av-prompt-goto-btn')?.addEventListener('click', () => {
    const isSvg = _promptMode === 'svg';
    closePromptModal();
    if (isSvg) {
      activateTab('template');
      if (_perfEnabled) document.getElementById('av-import-svg-file')?.click();
    } else {
      activateTab('custom');
    }
  });
  document.getElementById('av-custom-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('av-custom-editor')?.classList.add('hidden');
    _editingCustomId = null;
  });
  document.getElementById('av-custom-mode')?.addEventListener('change', updateCustomDurVisibility);
  document.getElementById('av-custom-form')?.addEventListener('submit', saveCustomExpression);
  document.getElementById('av-custom-delete-btn')?.addEventListener('click', deleteCustomExpression);

  document.getElementById('av-add-rule-btn')?.addEventListener('click', () => {
    if (!_settings) return;
    if (!Array.isArray(_settings.reactionRules)) _settings.reactionRules = [];
    _settings.reactionRules.push({
      id: `rule-${Date.now().toString(36)}`,
      enabled: true,
      source: 'saweria',
      minAmount: 10000,
      exprId: 'happy',
      durationMs: 4500,
      cooldownMs: 2000,
      priority: 2,
    });
    renderRulesList();
  });

  // Sync UI state with shared KSK.avatarMic engine (keeps mic alive across pages & tabs)
  window.addEventListener('ksk-avatar-mic-status', () => {
    syncMicStatusFromEngine();
  });

  // Socket events
  socket.on('avatar-state', (state) => {
    if (!state || typeof state !== 'object') return;
    _pubState = state;
    _perfEnabled = state.enabled === true;
    syncPerfBanner();
    syncPreview();
    renderQuickExpressions();
  });
  socket.on('avatar-voice', (voice) => {
    if (!voice || typeof voice !== 'object') return;
    renderer.applyVoice(voice);
    updateMeterUI(voice);
  });
  socket.on('avatar-settings-updated', (s) => {
    if (!s || typeof s !== 'object') return;
    _settings = s;
    _perfEnabled = s.perfEnabled === true;
    syncPerfBanner();
    applySettingsToForm();
  });
  socket.on('avatar-templates-updated', (data) => {
    if (data && Array.isArray(data.templates)) {
      _templates = data.templates;
      if (typeof renderer.invalidateTemplates === 'function') renderer.invalidateTemplates();
      renderTemplateGrid();
      syncPreview();
    }
  });
  socket.on('obs-ws-state', (st) => {
    if (st && typeof st === 'object') {
      _obsState = st;
      renderObsInputsSelect();
    }
  });
  socket.on('perf-settings-updated', (s) => {
    if (s && typeof s === 'object') {
      _perfEnabled = s.avatar === true;
      syncPerfBanner();
      syncPreview();
      renderQuickExpressions();
      renderCustomList();
      renderRulesList();
    }
  });

  function applyI18nPlaceholders() {
    document.querySelectorAll('[data-i18n-ph]').forEach(el => {
      const k = el.getAttribute('data-i18n-ph');
      if (k) {
        const val = tAv(k, el.getAttribute('placeholder') || '');
        if (val) el.setAttribute('placeholder', val);
      }
    });
  }

  window.addEventListener('ksk-lang-changed', () => {
    applyI18nPlaceholders();
    renderTemplateGrid();
    renderQuickExpressions();
    renderBaseExprSelect();
    renderObsInputsSelect();
    renderCustomList();
    renderRulesList();
    updateMeterUI({ state: 'idle', db: -60 });
    syncPromptModalUI();
  });

  async function refreshAll() {
    try {
      const [tplRes, setRes, stRes, obsRes] = await Promise.all([
        fetch('/api/avatar/templates').catch(() => null),
        fetch('/api/avatar/settings').catch(() => null),
        fetch('/api/avatar/state').catch(() => null),
        fetch('/api/obs-ws/state').catch(() => null),
      ]);
      if (tplRes && tplRes.ok) {
        const m = await tplRes.json();
        _templates = Array.isArray(m.templates) ? m.templates : [];
      } else {
        const fbRes = await fetch('/assets/avatars/templates/manifest.json').catch(() => null);
        if (fbRes && fbRes.ok) {
          const m = await fbRes.json();
          _templates = Array.isArray(m.templates) ? m.templates : [];
        }
      }
      if (setRes && setRes.ok) {
        _settings = await setRes.json();
        _perfEnabled = _settings.perfEnabled === true;
        _settingsLoaded = true;
      }
      if (stRes && stRes.ok) {
        _pubState = await stRes.json();
        if (typeof _pubState.enabled === 'boolean') _perfEnabled = _pubState.enabled;
      }
      if (obsRes && obsRes.ok) {
        _obsState = await obsRes.json();
      }
    } catch {}

    const urlEl = document.getElementById('av-obs-url');
    if (urlEl) urlEl.value = `${location.protocol}//${location.host}/obs-avatar.html`;
    syncPerfBanner();
    applySettingsToForm();
    renderQuickExpressions();
  }

  KSK.init('avatar').then(() => {
    applyI18nPlaceholders();
    return refreshAll();
  });
})();
