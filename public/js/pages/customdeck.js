/* customdeck.js — Custom Deck page logic */

const socket = io();
window.socket = socket;
let files = [], active = null, filt = 'all', editing = null;
let origW = 0, origH = 0, posX = 0, posY = 0, curW = 600, curH = 400;
let cdReady = false, cropReady = false, thumbDataUrl = null, thumbChanged = false;
let lockAR = true, aspectRatio = 1.5;
let cropMode = false;
let cropTop = 0, cropBottom = 0, cropLeft = 0, cropRight = 0;
let audioThumbImgData = null;

function icon(name, cls) {
  return '<svg class="icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="/icons/sprite.svg#' + name + '"/></svg>';
}
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeThumbUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!s) return null;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^\/(assets|api\/thumb)\/[^?#\s\\]+$/.test(s) && !s.includes('..')) return s;
  return null;
}
function renderThumbPreviewImg(container, url) {
  if (!container) return;
  const safe = safeThumbUrl(url);
  if (!safe) {
    const span = document.createElement('span');
    span.textContent = 'none';
    container.replaceChildren(span);
    return;
  }
  const img = document.createElement('img');
  img.src = safe;
  img.alt = '';
  container.replaceChildren(img);
}
function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function getType(n) {
  const e = n.split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(e)) return 'image';
  if (['mp4', 'webm', 'mov'].includes(e)) return 'video';
  return 'audio';
}
function getLabel(f) {
  return (f.settings && f.settings.displayName) || f.name;
}

/* ── TOAST ─────────────────────────────────────────────────── */
function toast(msg) {
  let c = document.querySelector('.toast-container');
  if (!c) { c = document.createElement('div'); c.className = 'toast-container'; document.body.appendChild(c); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => { t.remove(); }, 2800);
}

/* ── LOAD & FILTER ─────────────────────────────────────────── */
async function loadFiles() {
  try { const r = await fetch('/api/media'); files = await r.json(); } catch { files = []; }
  render();
}

function setF(btn) {
  filt = btn.dataset.t;
  document.querySelectorAll('.fb').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  render();
}

function render() {
  const q = document.getElementById('srch').value.toLowerCase();
  let fs = files.filter(f => {
    const lbl = getLabel(f).toLowerCase();
    return lbl.includes(q) || f.name.toLowerCase().includes(q);
  });
  if (filt !== 'all') fs = fs.filter(f => getType(f.name) === filt);

  document.getElementById('glbl').textContent = fs.length + ' file' + (fs.length !== 1 ? 's' : '');
  const g = document.getElementById('grid');
  if (!fs.length) {
    g.innerHTML = '<div class="empty-grid">' + icon('upload') + '<br>No files. Upload above!</div>';
    return;
  }
  g.innerHTML = fs.map(f => {
    const t = getType(f.name);
    const nm = escAttr(f.name);
    const label = escHtml(getLabel(f));
    const hasCfg = !!f.settings, isAct = f.name === active;
    let thumb;
    if (t === 'image') {
      thumb = '<img src="/assets/' + encodeURIComponent(f.name) + '" loading="lazy" alt="">';
    } else if (t === 'video') {
      const td = safeThumbUrl(f.settings && f.settings.thumbnailData);
      thumb = '<img src="' + escAttr(td || '/api/thumb/' + encodeURIComponent(f.name)) + '" loading="lazy" alt=""'
        + ' style="width:100%;height:100%;object-fit:cover;display:block;" data-fallback-icon="video">';
    } else {
      const s = f.settings || {};
      const safeAudioImg = safeThumbUrl(s.audioThumbImg);
      if (s.audioThumbMode === 'image' && safeAudioImg) {
        thumb = '<img src="' + escAttr(safeAudioImg) + '" loading="lazy" alt="" style="width:100%;height:100%;object-fit:cover;display:block;">';
      } else if (s.audioThumbMode === 'text' && s.audioThumbText) {
        thumb = '<div class="vaudio"><div class="vaudio-ic emoji">' + escHtml(s.audioThumbText) + '</div></div>';
      } else {
        thumb = '<div class="vaudio"><div class="vaudio-ic">' + icon('music') + '</div><div class="vaudio-nm">' + label + '</div></div>';
      }
    }
    return '<div class="card' + (isAct ? ' act' : '') + (hasCfg ? '' : ' nc') + '" data-nm="' + nm + '">'
      + '<div class="clive">LIVE</div>'
      + '<div class="cbadge">' + t.toUpperCase() + '</div>'
      + '<div class="cacts">'
      + '<button class="cact e" data-action="edit" title="Edit">' + icon('pencil') + '</button>'
      + '<button class="cact" data-action="delete" title="Delete">' + icon('trash-2') + '</button>'
      + '</div>'
      + thumb
      + (!hasCfg ? '<div class="nc-lbl">' + icon('settings') + ' tap to configure</div>' : '')
      + '<div class="clbl">' + label + '</div>'
      + '</div>';
  }).join('');
}

/* ── TRIGGER & DELETE ──────────────────────────────────────── */
async function trigger(name) {
  const f = files.find(x => x.name === name);
  if (!f) return;
  active = name;
  render();
  await fetch('/trigger', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: name, ...(f.settings || {}) })
  });
  toast(getLabel(f));
}

async function delF(e, name) {
  e.stopPropagation();
  const f = files.find(x => x.name === name);
  const label = f ? getLabel(f) : name;
  if (!confirm('Delete "' + label + '"?')) return;
  await fetch('/api/media/' + encodeURIComponent(name), { method: 'DELETE' });
  if (active === name) active = null;
  toast('Deleted');
  loadFiles();
}

/* ── UPLOAD ────────────────────────────────────────────────── */
async function doUpload(fl) {
  if (!fl.length) return;
  const fd = new FormData();
  Array.from(fl).forEach(f => fd.append('files', f));
  toast('Uploading ' + fl.length + ' file(s)...');
  try {
    const r = await fetch('/upload', { method: 'POST', body: fd });
    const d = await r.json();
    await loadFiles();
    if (d.files && d.files.length) openM(null, d.files[0]);
  } catch { toast('Upload failed!'); }
  document.getElementById('fi').value = '';
}

const uz = document.getElementById('uz');
uz.addEventListener('dragover', e => { e.preventDefault(); uz.classList.add('drag'); });
uz.addEventListener('dragleave', () => uz.classList.remove('drag'));
uz.addEventListener('drop', e => { e.preventDefault(); uz.classList.remove('drag'); doUpload(e.dataTransfer.files); });

/* ── CONFIGURE MODAL ───────────────────────────────────────── */
function openM(e, name) {
  if (e) e.stopPropagation();
  editing = name; cdReady = false; cropReady = false;
  const f = files.find(x => x.name === name) || {};
  const s = f.settings || {};
  const t = getType(name);
  const url = '/assets/' + encodeURIComponent(name);

  document.getElementById('mtit').textContent = s.animIn ? 'Edit Settings' : 'Configure';
  document.getElementById('mfn').textContent = name;
  document.getElementById('dname').value = s.displayName || '';

  origW = 0; origH = 0;
  const mp = document.getElementById('mprev');
  if (t === 'image') {
    const im = new Image();
    im.onload = () => {
      origW = im.naturalWidth; origH = im.naturalHeight;
      fillSz(s);
      setCanvasThumb(url, null);
    };
    im.src = url;
    mp.innerHTML = '<img src="' + escAttr(url) + '" alt="">';
  } else if (t === 'video') {
    const v = document.createElement('video');
    v.muted = true; v.src = url; v.style.width = '100%'; v.controls = true;
    v.onloadedmetadata = () => {
      origW = v.videoWidth; origH = v.videoHeight;
      fillSz(s);
      setCanvasThumb(null, safeThumbUrl(s.thumbnailData));
    };
    mp.innerHTML = '';
    mp.appendChild(v);
    initThumbPicker(url, safeThumbUrl(s.thumbnailData));
  } else {
    mp.innerHTML = '<div class="aprev">' + icon('music') + '</div>';
    setCanvasThumb(null, null);
  }

  sv('ain', s.animIn || 'pop');
  sv('aout', s.animOut || 'fade');
  srng('inspd', s.animInSpeed || 400, 'rv-in', 'ms');
  srng('outspd', s.animOutSpeed || 350, 'rv-out', 'ms');
  srng('dur', s.duration != null ? s.duration : 5, 'rv-dur', 's');
  srng('vol', s.volume != null ? s.volume : 80, 'rv-vol', '%');

  curW = s.maxW || 600; curH = s.maxH || 400;
  aspectRatio = curW / curH;
  document.getElementById('mw').value = curW;
  document.getElementById('mh').value = curH;
  lockAR = true;
  document.getElementById('lock-ar').classList.add('on');
  document.getElementById('lock-ar').textContent = 'AR';

  cropMode = false;
  cropTop = 0; cropBottom = 0; cropLeft = 0; cropRight = 0;
  document.getElementById('crop-toggle').classList.remove('on');
  document.getElementById('crop-overlay').style.display = 'none';

  posX = s.posX != null ? s.posX : Math.round((1920 - curW) / 2);
  posY = s.posY != null ? s.posY : Math.round((1080 - curH) / 2);
  syncSnap();

  document.getElementById('thumb-section').style.display = (t === 'video') ? '' : 'none';
  document.getElementById('dur-wrap').style.display = (t === 'video') ? 'none' : '';
  document.getElementById('audio-thumb-wrap').style.display = (t === 'audio') ? '' : 'none';
  document.getElementById('acc-anim').style.display = (t === 'audio') ? 'none' : '';
  document.getElementById('acc-pos').style.display = (t === 'audio') ? 'none' : '';
  document.getElementById('acc-chroma').style.display = (t === 'audio') ? 'none' : '';
  document.getElementById('mprev').style.display = (t === 'audio') ? 'none' : '';

  // Chroma key init
  document.getElementById('chroma-toggle').checked = !!s.chromaKey;
  document.getElementById('chroma-options').style.display = s.chromaKey ? '' : 'none';
  const ckColor = s.chromaColor || '#00ff00';
  document.getElementById('chroma-color').value = ckColor;
  document.getElementById('chroma-color-swatch').style.background = ckColor;
  document.getElementById('chroma-color-hex').textContent = ckColor;
  srng('chroma-sens', s.chromaSens != null ? s.chromaSens : 0.35, 'rv-chroma', '');
  srng('chroma-blend', s.chromaBlend != null ? s.chromaBlend : 0.1, 'rv-blend', '');

  // Audio thumbnail init
  if (t === 'audio') {
    const athMode = s.audioThumbMode || 'text';
    setAudioThumbMode(athMode);
    document.getElementById('athumb-text').value = s.audioThumbText || '';
    const safeAudioImg = safeThumbUrl(s.audioThumbImg);
    if (safeAudioImg) {
      renderThumbPreviewImg(document.getElementById('athumb-img-preview'), safeAudioImg);
    } else {
      document.getElementById('athumb-img-preview').textContent = 'none';
    }
    audioThumbImgData = safeAudioImg;
  }

  if (t !== 'audio') {
    document.getElementById('awrap').style.display = '';
    const af = files.filter(x => getType(x.name) === 'audio');
    document.getElementById('alist').innerHTML =
      '<option value=""' + (s.companionAudio ? '' : ' selected') + '>— No sound —</option>'
      + af.map(x => {
        const lbl = escHtml(getLabel(x));
        return '<option value="' + escAttr(x.name) + '"' + (s.companionAudio === x.name ? ' selected' : '') + '>' + lbl + '</option>';
      }).join('');
  } else {
    document.getElementById('awrap').style.display = 'none';
  }

  document.getElementById('modal').showModal();

  requestAnimationFrame(() => requestAnimationFrame(() => {
    updCanvas();
    initDrag();
    initCropDrag();
    updateAccSummaries();
    if (editing) {
      const _f = files.find(x => x.name === editing) || {};
      const _s = _f.settings || {};
      const _t = getType(editing);
      const _url = '/assets/' + encodeURIComponent(editing);
      if (_t === 'image') setCanvasThumb(_url, null);
      else if (_t === 'video') setCanvasThumb(null, _s.thumbnailData || null);
    }
  }));
}

function fillSz(s) {
  if (origW && origH) {
    curW = s.maxW || Math.min(origW, 1920);
    curH = s.maxH || Math.min(origH, 1080);
  } else {
    curW = s.maxW || 600;
    curH = s.maxH || 400;
  }
  aspectRatio = curW / curH;
  document.getElementById('mw').value = curW;
  document.getElementById('mh').value = curH;

  if (origW && origH) {
    const ns = document.getElementById('native-sz');
    if (ns) ns.textContent = 'Native: ' + origW + '\u00d7' + origH;
  }

  cropTop = s.cropTop || 0;
  cropBottom = s.cropBottom || 0;
  cropLeft = s.cropLeft || 0;
  cropRight = s.cropRight || 0;

  posX = s.posX != null ? s.posX : Math.round((1920 - curW) / 2);
  posY = s.posY != null ? s.posY : Math.round((1080 - curH) / 2);
  syncSnap();
  updCanvas();
  updCropOverlay();
  updPprevCrop();
}

function updCanvas() {
  curW = +document.getElementById('mw').value || 600;
  curH = +document.getElementById('mh').value || 400;
  const c = document.getElementById('pcanvas'), p = document.getElementById('pprev');
  if (!c || !p) return;

  const lPct = posX / 1920 * 100;
  const tPct = posY / 1080 * 100;
  const wPct = curW / 1920 * 100;
  const hPct = curH / 1080 * 100;

  p.style.left = lPct + '%';
  p.style.top = tPct + '%';
  p.style.width = wPct + '%';
  p.style.height = hPct + '%';

  document.getElementById('px-l').textContent = 'X: ' + posX;
  document.getElementById('py-l').textContent = 'Y: ' + posY;
  document.getElementById('pw-l').textContent = 'W: ' + curW;
  document.getElementById('ph-l').textContent = 'H: ' + curH;
  document.getElementById('mw').value = curW;
  document.getElementById('mh').value = curH;
  updCropOverlay();
}

/* ── CANVAS THUMBNAIL ──────────────────────────────────────── */
function updPprevCrop() {
  const p = document.getElementById('pprev');
  if (!p) return;
  if (!cropMode && (cropTop || cropBottom || cropLeft || cropRight)) {
    p.style.clipPath = 'inset(' + cropTop + '% ' + cropRight + '% ' + cropBottom + '% ' + cropLeft + '%)';
  } else {
    p.style.clipPath = 'none';
  }
}

function setCanvasThumb(imgUrl, tdUrl) {
  const pb = document.getElementById('pprev-thumb');
  if (!pb) return;
  const src = safeThumbUrl(imgUrl) || safeThumbUrl(tdUrl) || null;
  pb.style.backgroundImage = src ? 'url("' + src.replace(/"/g, '%22') + '")' : 'none';
  const bg = document.getElementById('pthumb');
  if (bg) bg.style.backgroundImage = 'none';
}

/* ── DRAG & RESIZE ─────────────────────────────────────────── */
function initDrag() {
  const c = document.getElementById('pcanvas');
  const p = document.getElementById('pprev');
  if (!c || !p || cdReady) return;
  cdReady = true;

  let mode = null;
  let startX = 0, startY = 0, startPosX = 0, startPosY = 0, startW = 0, startH = 0;

  function clientPos(e) {
    return e.touches ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
      : { x: e.clientX, y: e.clientY };
  }

  p.querySelectorAll('.prh').forEach(h => {
    h.addEventListener('mousedown', e => {
      e.stopPropagation(); e.preventDefault();
      mode = 'resize-' + h.dataset.d;
      const { x, y } = clientPos(e);
      startX = x; startY = y;
      startPosX = posX; startPosY = posY; startW = curW; startH = curH;
    });
    h.addEventListener('touchstart', e => {
      e.stopPropagation();
      mode = 'resize-' + h.dataset.d;
      const { x, y } = clientPos(e);
      startX = x; startY = y;
      startPosX = posX; startPosY = posY; startW = curW; startH = curH;
    }, { passive: true });
  });

  p.addEventListener('mousedown', e => {
    if (e.target.classList.contains('prh')) return;
    e.preventDefault();
    mode = 'move';
    const { x, y } = clientPos(e);
    startX = x; startY = y; startPosX = posX; startPosY = posY;
  });
  p.addEventListener('touchstart', e => {
    if (e.target.classList.contains('prh')) return;
    mode = 'move';
    const { x, y } = clientPos(e);
    startX = x; startY = y; startPosX = posX; startPosY = posY;
  }, { passive: true });

  function onMove(e) {
    if (!mode) return;
    const { x, y } = clientPos(e);
    const r = c.getBoundingClientRect();
    const dx = (x - startX) / r.width * 1920;
    const dy = (y - startY) / r.height * 1080;
    const MIN = 20;

    if (mode === 'move') {
      posX = Math.round(startPosX + dx);
      posY = Math.round(startPosY + dy);
    } else {
      let nx = startPosX, ny = startPosY, nw = startW, nh = startH;
      const d = mode.replace('resize-', '');
      if (d.includes('e')) nw = Math.max(MIN, startW + dx);
      if (d.includes('s')) nh = Math.max(MIN, startH + dy);
      if (d.includes('w')) { nw = Math.max(MIN, startW - dx); nx = startPosX + startW - nw; }
      if (d.includes('n')) { nh = Math.max(MIN, startH - dy); ny = startPosY + startH - nh; }
      if (lockAR && aspectRatio > 0) {
        if (d === 'n' || d === 's') { nw = Math.round(nh * aspectRatio); }
        else if (d === 'e' || d === 'w') { nh = Math.round(nw / aspectRatio); }
        else { nh = Math.round(nw / aspectRatio); }
        if (d.includes('w')) nx = startPosX + startW - nw;
        if (d.includes('n')) ny = startPosY + startH - nh;
      }
      nx = Math.max(0, Math.min(1920 - MIN, nx));
      ny = Math.max(0, Math.min(1080 - MIN, ny));
      nw = Math.min(nw, 1920 - nx);
      nh = Math.min(nh, 1080 - ny);
      posX = Math.round(nx); posY = Math.round(ny);
      curW = Math.round(nw); curH = Math.round(nh);
      document.getElementById('mw').value = curW;
      document.getElementById('mh').value = curH;
    }
    document.querySelectorAll('.snap-btn').forEach(b => b.classList.remove('on'));
    updCanvas();
    syncSnap();
    if (mode !== 'move') updateAccSummaries();
  }

  function onUp() { mode = null; }

  document.addEventListener('mousemove', onMove);
  document.addEventListener('touchmove', e => { if (mode) onMove(e); }, { passive: true });
  document.addEventListener('mouseup', onUp);
  document.addEventListener('touchend', onUp);
}

/* ── SNAP ──────────────────────────────────────────────────── */
function syncSnap() {
  const m = snapMap();
  document.querySelectorAll('.snap-btn').forEach(b => {
    const v = m[b.dataset.s];
    b.classList.toggle('on', v && v.x === posX && v.y === posY);
  });
}
function snapMap() {
  const cx = Math.round((1920 - curW) / 2), cy = Math.round((1080 - curH) / 2), rx = 1920 - curW, ry = 1080 - curH;
  return { tl: { x: 0, y: 0 }, tc: { x: cx, y: 0 }, tr: { x: rx, y: 0 }, ml: { x: 0, y: cy }, mc: { x: cx, y: cy }, mr: { x: rx, y: cy }, bl: { x: 0, y: ry }, bc: { x: cx, y: ry }, br: { x: rx, y: ry } };
}
function snap(btn) {
  document.querySelectorAll('.snap-btn').forEach(b => b.classList.remove('on'));
  btn.classList.add('on');
  curW = +document.getElementById('mw').value || 600;
  curH = +document.getElementById('mh').value || 400;
  const v = snapMap()[btn.dataset.s];
  posX = v.x; posY = v.y;
  updCanvas();
}

/* ── ASPECT RATIO LOCK ─────────────────────────────────────── */
function toggleLockAR() {
  lockAR = !lockAR;
  document.getElementById('lock-ar').classList.toggle('on', lockAR);
  document.getElementById('lock-ar').textContent = lockAR ? 'AR' : 'Free';
  if (lockAR && curW && curH) aspectRatio = curW / curH;
}

function onWH(axis) {
  const w = Math.max(1, +document.getElementById('mw').value || 1);
  const h = Math.max(1, +document.getElementById('mh').value || 1);
  if (lockAR && aspectRatio > 0) {
    if (axis === 'w') {
      curW = w;
      curH = Math.max(1, Math.round(w / aspectRatio));
      document.getElementById('mh').value = curH;
    } else {
      curH = h;
      curW = Math.max(1, Math.round(h * aspectRatio));
      document.getElementById('mw').value = curW;
    }
  } else {
    curW = w;
    curH = h;
  }
  updCanvas();
}

function resetSz() {
  curW = origW || 600; curH = origH || 400;
  aspectRatio = curW / curH;
  document.getElementById('mw').value = curW;
  document.getElementById('mh').value = curH;
  cropTop = 0; cropBottom = 0; cropLeft = 0; cropRight = 0;
  updCropOverlay();
  updPprevCrop();
  updCanvas();
  toast('Size reset');
}

/* ── CROP MODE ─────────────────────────────────────────────── */
function toggleCropMode() {
  cropMode = !cropMode;
  document.getElementById('crop-toggle').classList.toggle('on', cropMode);
  document.getElementById('crop-overlay').style.display = cropMode ? '' : 'none';
  updPprevCrop();
  if (cropMode) updCropOverlay();
}

function updCropOverlay() {
  const overlay = document.getElementById('crop-overlay');
  if (!overlay || overlay.style.display === 'none') return;

  const pprev = document.getElementById('pprev');
  const canvas = document.getElementById('pcanvas');
  if (!pprev || !canvas) return;

  const pL = parseFloat(pprev.style.left) || 0;
  const pT = parseFloat(pprev.style.top) || 0;
  const pW = parseFloat(pprev.style.width) || 10;
  const pH = parseFloat(pprev.style.height) || 10;

  const cL = pL + pW * cropLeft / 100;
  const cT = pT + pH * cropTop / 100;
  const cR = pL + pW * (100 - cropRight) / 100;
  const cB = pT + pH * (100 - cropBottom) / 100;

  const mt = document.getElementById('crop-mask-top');
  const mb = document.getElementById('crop-mask-bottom');
  const ml = document.getElementById('crop-mask-left');
  const mr = document.getElementById('crop-mask-right');
  const border = document.getElementById('crop-border');

  mt.style.cssText = 'position:absolute;top:' + pT + '%;left:' + pL + '%;width:' + pW + '%;height:' + Math.max(0, cT - pT) + '%;background:rgba(0,0,0,.5);';
  mb.style.cssText = 'position:absolute;top:' + cB + '%;left:' + pL + '%;width:' + pW + '%;height:' + Math.max(0, pT + pH - cB) + '%;background:rgba(0,0,0,.5);';
  ml.style.cssText = 'position:absolute;top:' + cT + '%;left:' + pL + '%;width:' + Math.max(0, cL - pL) + '%;height:' + Math.max(0, cB - cT) + '%;background:rgba(0,0,0,.5);';
  mr.style.cssText = 'position:absolute;top:' + cT + '%;left:' + cR + '%;width:' + Math.max(0, pL + pW - cR) + '%;height:' + Math.max(0, cB - cT) + '%;background:rgba(0,0,0,.5);';
  border.style.cssText = 'position:absolute;left:' + cL + '%;top:' + cT + '%;width:' + (cR - cL) + '%;height:' + (cB - cT) + '%;border:1.5px dashed var(--danger);z-index:7;pointer-events:none;';

  updPprevCrop();
}

function initCropDrag() {
  if (cropReady) return;
  cropReady = true;
  const canvas = document.getElementById('pcanvas');
  const overlay = document.getElementById('crop-overlay');
  if (!canvas || !overlay) return;

  let cropDragMode = null;
  let cStartX = 0, cStartY = 0, cStartCrop = {};

  overlay.querySelectorAll('.crh').forEach(h => {
    h.addEventListener('mousedown', e => {
      e.stopPropagation(); e.preventDefault();
      cropDragMode = h.dataset.d;
      cStartX = e.clientX; cStartY = e.clientY;
      cStartCrop = { t: cropTop, b: cropBottom, l: cropLeft, r: cropRight };
    });
    h.addEventListener('touchstart', e => {
      e.stopPropagation();
      cropDragMode = h.dataset.d;
      const t = e.touches[0];
      cStartX = t.clientX; cStartY = t.clientY;
      cStartCrop = { t: cropTop, b: cropBottom, l: cropLeft, r: cropRight };
    }, { passive: true });
  });

  function onCropMove(e) {
    if (!cropDragMode) return;
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    const r = canvas.getBoundingClientRect();
    const pprev = document.getElementById('pprev');
    const pW = parseFloat(pprev.style.width) || 10;
    const pH = parseFloat(pprev.style.height) || 10;
    const dxPct = (cx - cStartX) / r.width * 100 / pW * 100;
    const dyPct = (cy - cStartY) / r.height * 100 / pH * 100;
    const d = cropDragMode;
    if (d.includes('n')) cropTop = Math.max(0, Math.min(100 - cropBottom - 5, cStartCrop.t + dyPct));
    if (d.includes('s')) cropBottom = Math.max(0, Math.min(100 - cropTop - 5, cStartCrop.b - dyPct));
    if (d.includes('w')) cropLeft = Math.max(0, Math.min(100 - cropRight - 5, cStartCrop.l + dxPct));
    if (d.includes('e')) cropRight = Math.max(0, Math.min(100 - cropLeft - 5, cStartCrop.r - dxPct));
    updCropOverlay();
  }

  document.addEventListener('mousemove', onCropMove);
  document.addEventListener('touchmove', e => { if (cropDragMode) onCropMove(e); }, { passive: true });
  document.addEventListener('mouseup', () => { cropDragMode = null; });
  document.addEventListener('touchend', () => { cropDragMode = null; });
}

/* ── THUMBNAIL PICKER ──────────────────────────────────────── */
function initThumbPicker(url, savedThumb) {
  thumbChanged = false;
  const tv = document.getElementById('thumb-video');
  const slider = document.getElementById('thumb-slider');
  const timeEl = document.getElementById('thumb-time');
  const curEl = document.getElementById('thumb-cur');

  const safeSaved = safeThumbUrl(savedThumb);
  if (safeSaved) {
    thumbDataUrl = safeSaved;
    renderThumbPreviewImg(curEl, safeSaved);
  } else {
    thumbDataUrl = null;
    renderThumbPreviewImg(curEl, null);
  }

  tv.src = url;
  tv.onloadedmetadata = () => {
    const dur = tv.duration;
    slider.max = dur;
    slider.value = 0;
    timeEl.textContent = '0:00 / ' + fmt(dur);
    tv.currentTime = 0;
  };
  tv.onseeked = () => {
    slider.style.background = 'linear-gradient(to right, var(--primary) 0%, var(--primary) ' + (tv.currentTime / tv.duration * 100) + '%, var(--line-control) ' + (tv.currentTime / tv.duration * 100) + '%, var(--line-control) 100%)';
  };
}

function scrubThumb(val) {
  const tv = document.getElementById('thumb-video');
  const timeEl = document.getElementById('thumb-time');
  if (!tv.duration) return;
  tv.currentTime = parseFloat(val);
  timeEl.textContent = fmt(tv.currentTime) + ' / ' + fmt(tv.duration);
}

function captureThumb() {
  const tv = document.getElementById('thumb-video');
  if (!tv.videoWidth) return;
  const c = document.createElement('canvas');
  const scale = Math.min(1, 640 / tv.videoWidth);
  c.width = Math.round(tv.videoWidth * scale);
  c.height = Math.round(tv.videoHeight * scale);
  c.getContext('2d').drawImage(tv, 0, 0, c.width, c.height);
  const captured = safeThumbUrl(c.toDataURL('image/jpeg', 0.85));
  thumbDataUrl = captured;
  thumbChanged = true;
  renderThumbPreviewImg(document.getElementById('thumb-cur'), captured);
  setCanvasThumb(null, captured);
  toast('Thumbnail captured!');
}

function clearThumb() {
  thumbDataUrl = null; thumbChanged = true;
  document.getElementById('thumb-cur').innerHTML = '<span>none</span>';
  document.getElementById('thumb-slider').style.background = '';
  setCanvasThumb(null, null);
  toast('Thumbnail removed');
}

function fmt(s) {
  const m = Math.floor(s / 60);
  return m + ':' + (Math.floor(s % 60) + '').padStart(2, '0');
}

/* ── CLOSE MODAL ───────────────────────────────────────────── */
function closeM() {
  cropMode = false;
  cropTop = 0; cropBottom = 0; cropLeft = 0; cropRight = 0;
  const cropToggle = document.getElementById('crop-toggle');
  const cropOverlay = document.getElementById('crop-overlay');
  if (cropToggle) cropToggle.classList.remove('on');
  if (cropOverlay) cropOverlay.style.display = 'none';

  document.getElementById('modal').close();
  editing = null; cdReady = false;
  const tv = document.getElementById('thumb-video');
  if (tv) tv.src = '';
}

/* ── CHROMA KEY ────────────────────────────────────────────── */
function onChromaToggle() {
  const cb = document.getElementById('chroma-toggle');
  document.getElementById('chroma-options').style.display = cb.checked ? '' : 'none';
  updateAccSummaries();
}
function onChromaColorChange(hex) {
  document.getElementById('chroma-color-swatch').style.background = hex;
  document.getElementById('chroma-color-hex').textContent = hex;
  document.getElementById('chroma-color').value = hex;
}

document.getElementById('mprev').addEventListener('click', function (e) {
  if (!editing) return;
  if (getType(editing) !== 'video') return;
  if (!document.getElementById('chroma-toggle').checked) return;

  const video = this.querySelector('video');
  if (!video || !video.videoWidth) return;

  const rect = video.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const scaleX = video.videoWidth / rect.width;
  const scaleY = video.videoHeight / rect.height;

  const tc = document.createElement('canvas');
  tc.width = video.videoWidth;
  tc.height = video.videoHeight;
  const tctx = tc.getContext('2d');
  tctx.drawImage(video, 0, 0);
  const px = tctx.getImageData(Math.round(x * scaleX), Math.round(y * scaleY), 1, 1).data;
  const hex = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  onChromaColorChange(hex);
  toast('Color picked: ' + hex);
});

/* ── AUDIO THUMBNAIL ───────────────────────────────────────── */
function setAudioThumbMode(mode) {
  document.getElementById('athumb-mode-text').classList.toggle('on', mode === 'text');
  document.getElementById('athumb-mode-img').classList.toggle('on', mode === 'image');
  document.getElementById('athumb-text-section').style.display = mode === 'text' ? '' : 'none';
  document.getElementById('athumb-img-section').style.display = mode === 'image' ? '' : 'none';
}
function onAudioThumbText() {
  const inp = document.getElementById('athumb-text');
  const chars = [...inp.value];
  if (chars.length > 5) inp.value = chars.slice(0, 5).join('');
}
function onAudioThumbImg(file) {
  if (!file) return;
  if (file.type && !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
    toast('Format thumbnail tidak didukung. Gunakan PNG, JPG, WEBP, atau GIF.');
    document.getElementById('athumb-img-input').value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    const safe = safeThumbUrl(e.target.result);
    if (!safe) {
      toast('Gambar thumbnail tidak valid. Gunakan PNG, JPG, WEBP, atau GIF.');
      document.getElementById('athumb-img-input').value = '';
      return;
    }
    audioThumbImgData = safe;
    renderThumbPreviewImg(document.getElementById('athumb-img-preview'), safe);
  };
  reader.readAsDataURL(file);
}
function clearAudioThumbImg() {
  audioThumbImgData = null;
  document.getElementById('athumb-img-preview').textContent = 'none';
  document.getElementById('athumb-img-input').value = '';
}

/* ── PLAY PREVIEW ──────────────────────────────────────────── */
async function playPreview() {
  if (!editing) return;
  const cfg = {
    filename: editing,
    animIn: document.getElementById('ain').value,
    animOut: document.getElementById('aout').value,
    animInSpeed: +document.getElementById('inspd').value,
    animOutSpeed: +document.getElementById('outspd').value,
    duration: getType(editing) === 'video' ? 0 : +document.getElementById('dur').value,
    maxW: +document.getElementById('mw').value || 600,
    maxH: +document.getElementById('mh').value || 400,
    volume: +document.getElementById('vol').value,
    posX, posY,
    companionAudio: document.getElementById('alist').value || '',
    chromaKey: document.getElementById('chroma-toggle').checked,
    chromaColor: document.getElementById('chroma-color').value || '#00ff00',
    chromaSens: +document.getElementById('chroma-sens').value || 0.35,
    chromaBlend: +document.getElementById('chroma-blend').value || 0.1,
    cropTop: cropTop || 0, cropBottom: cropBottom || 0, cropLeft: cropLeft || 0, cropRight: cropRight || 0
  };
  await fetch('/trigger', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg) });
  toast('Preview sent!');
}

/* ── SAVE SETTINGS ─────────────────────────────────────────── */
async function saveM() {
  if (!editing) return;
  const ca = document.getElementById('alist').value || '';
  const dn = document.getElementById('dname').value.trim();
  const t = getType(editing);
  const cfg = {
    animIn: document.getElementById('ain').value,
    animOut: document.getElementById('aout').value,
    animInSpeed: +document.getElementById('inspd').value,
    animOutSpeed: +document.getElementById('outspd').value,
    duration: t === 'video' ? 0 : +document.getElementById('dur').value,
    maxW: +document.getElementById('mw').value || 600,
    maxH: +document.getElementById('mh').value || 400,
    volume: +document.getElementById('vol').value,
    posX, posY,
    companionAudio: ca,
    displayName: dn,
    chromaKey: document.getElementById('chroma-toggle').checked,
    chromaColor: document.getElementById('chroma-color').value || '#00ff00',
    chromaSens: +document.getElementById('chroma-sens').value || 0.35,
    chromaBlend: +document.getElementById('chroma-blend').value || 0.1,
    cropTop: cropTop || 0,
    cropBottom: cropBottom || 0,
    cropLeft: cropLeft || 0,
    cropRight: cropRight || 0,
    thumbnailData: thumbChanged ? thumbDataUrl : ((files.find(x => x.name === editing) || {}).settings || {}).thumbnailData || null
  };
  if (t === 'audio') {
    const mode = document.getElementById('athumb-mode-text').classList.contains('on') ? 'text' : 'image';
    cfg.audioThumbMode = mode;
    cfg.audioThumbText = document.getElementById('athumb-text').value || '';
    cfg.audioThumbImg = audioThumbImgData || null;
  }
  await fetch('/api/media/' + encodeURIComponent(editing) + '/settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cfg)
  });
  closeM();
  await loadFiles();
  toast('Saved!');
}

/* ── HELPERS ───────────────────────────────────────────────── */
function sv(id, v) { const e = document.getElementById(id); if (e) e.value = v; }
function srng(id, v, lid, u) { const e = document.getElementById(id), l = document.getElementById(lid); if (e) e.value = v; if (l) l.textContent = v + u; }
function rv(el, lid, u) { const l = document.getElementById(lid); if (l) l.textContent = el.value + u; }

/* ── PHONE CONNECT ─────────────────────────────────────────── */
let _phoneBaseUrl = location.origin;
let _currentPhoneUrl = '';

(async () => {
  try {
    const r = await fetch('/api/local-ip');
    const d = await r.json();
    _phoneBaseUrl = 'http://' + d.ip + ':' + d.port;
  } catch {}
})();

function showCdConnectState(state) {
  const map = {
    loading: 'cd-connect-loading',
    off: 'cd-connect-off',
    on: 'cd-connect-on',
    error: 'cd-connect-error'
  };
  Object.entries(map).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', key !== state);
  });
}

async function waitForCdServerReady(fetcher, retries = 8, delayMs = 250) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetcher();
      if (res) return res;
    } catch (e) {
      lastErr = e;
    }
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
  if (lastErr) throw lastErr;
  return null;
}

function renderCdPhoneQR(url) {
  const target = document.getElementById('phone-qr-target');
  if (!target) return;
  target.replaceChildren();
  try {
    if (typeof QRCode === 'undefined') throw new Error('QR library unavailable');
    new QRCode(target, {
      text: url, width: 180, height: 180,
      colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.L
    });
  } catch {
    const fallback = document.createElement('div');
    fallback.style.cssText = 'font-size:11px;color:#333;text-align:center;padding:10px;';
    fallback.textContent = 'QR tidak tersedia. Salin URL di bawah.';
    target.appendChild(fallback);
  }
}

async function refreshPhoneConnectModal() {
  showCdConnectState('loading');
  try {
    const [ipRes, lanRes] = await Promise.all([
      fetch('/api/local-ip'),
      fetch('/api/lan-token')
    ]);
    if (!lanRes.ok) throw new Error('HTTP ' + lanRes.status);
    const ipD = ipRes.ok ? await ipRes.json() : { ip: '127.0.0.1', port: 3000 };
    const lanD = await lanRes.json();
    _phoneBaseUrl = 'http://' + ipD.ip + ':' + ipD.port;

    if (!lanD.enabled || !lanD.token) {
      _currentPhoneUrl = '';
      showCdConnectState('off');
      return;
    }

    _currentPhoneUrl = _phoneBaseUrl + '/api/lan-auth?token=' + encodeURIComponent(lanD.token) + '&redirect=/deck.html';
    document.getElementById('phone-connect-url').textContent = _currentPhoneUrl;
    renderCdPhoneQR(_currentPhoneUrl);
    showCdConnectState('on');
  } catch (e) {
    _currentPhoneUrl = '';
    const errEl = document.getElementById('cd-connect-error-msg');
    if (errEl) errEl.textContent = e.message || 'Tidak dapat menghubungi server lokal.';
    showCdConnectState('error');
  }
}

async function enableLanFromCustomDeck() {
  const btn = document.getElementById('cd-enable-lan-btn');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  btn.classList.add('btn-loading');
  try {
    const r = await fetch('/api/lan-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true })
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    await waitForCdServerReady(async () => {
      const lr = await fetch('/api/lan-token');
      if (!lr.ok) return null;
      const d = await lr.json();
      return d.enabled && d.token ? d : null;
    });
    await refreshPhoneConnectModal();
    toast('Akses HP aktif! Scan QR Code dari HP kamu.');
  } catch (e) {
    toast('Gagal mengaktifkan akses LAN: ' + (e.message || e));
  } finally {
    btn.disabled = false;
    btn.classList.remove('btn-loading');
  }
}

function openPhoneConnect() {
  document.getElementById('phone-connect-modal').showModal();
  refreshPhoneConnectModal();
}
function closePhoneConnect() {
  document.getElementById('phone-connect-modal').close();
}
function copyPhoneConnectUrl() {
  if (!_currentPhoneUrl) {
    toast('Aktifkan akses LAN dulu untuk menyalin URL HP.');
    return;
  }
  const url = _currentPhoneUrl;
  if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('URL Copied!'));
  else {
    const t = document.createElement('textarea');
    t.value = url; t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t); t.select();
    document.execCommand('copy'); document.body.removeChild(t);
    toast('URL Copied!');
  }
}

/* ── ACCORDION ─────────────────────────────────────────────── */
function toggleAcc(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const wasOpen = el.classList.contains('open');
  el.classList.toggle('open');
  if (!wasOpen && id === 'acc-pos') {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      updCanvas();
      if (!cdReady) initDrag();
      if (!cropReady) initCropDrag();
    }));
  }
}

function updateAccSummaries() {
  const ain = document.getElementById('ain');
  const aout = document.getElementById('aout');
  const inspd = document.getElementById('inspd');
  const dur = document.getElementById('dur');
  if (ain && aout) {
    const durEl = document.getElementById('dur-wrap');
    const durVisible = durEl && durEl.style.display !== 'none';
    const durStr = durVisible ? ' \u00b7 ' + (dur ? dur.value + 's' : '5s') : '';
    document.getElementById('acc-anim-summary').textContent =
      ain.value + ' \u2192 ' + aout.value + ' \u00b7 ' + (inspd ? inspd.value + 'ms' : '400ms') + durStr;
  }

  const mw = document.getElementById('mw');
  const mh = document.getElementById('mh');
  if (mw && mh) {
    const snapOn = document.querySelector('.snap-btn.on');
    const snapLabels = { tl: 'top-left', tc: 'top', tr: 'top-right', ml: 'left', mc: 'center', mr: 'right', bl: 'bottom-left', bc: 'bottom', br: 'bottom-right' };
    const snapLabel = snapOn ? (snapLabels[snapOn.dataset.s] || 'custom') : 'custom';
    const hasCrop = (cropTop || cropBottom || cropLeft || cropRight) ? ' \u00b7 cropped' : '';
    document.getElementById('acc-pos-summary').textContent = mw.value + '\u00d7' + mh.value + ' \u00b7 ' + snapLabel + hasCrop;
  }

  const vol = document.getElementById('vol');
  const alist = document.getElementById('alist');
  if (vol) {
    const companion = alist && alist.value ? alist.options[alist.selectedIndex].text : 'no companion';
    document.getElementById('acc-audio-summary').textContent = vol.value + '% \u00b7 ' + companion;
  }

  const cb = document.getElementById('chroma-toggle');
  if (cb) {
    const on = cb.checked;
    const hex = document.getElementById('chroma-color') ? document.getElementById('chroma-color').value : '#00ff00';
    document.getElementById('acc-chroma-summary').textContent = on ? 'on \u00b7 ' + hex : 'off';
  }
}

/* ── GRID EVENT DELEGATION ─────────────────────────────────── */
document.getElementById('grid').addEventListener('click', function (e) {
  const editBtn = e.target.closest('[data-action="edit"]');
  if (editBtn) { e.stopPropagation(); const card = editBtn.closest('[data-nm]'); if (card) openM(e, card.dataset.nm); return; }
  const delBtn = e.target.closest('[data-action="delete"]');
  if (delBtn) { e.stopPropagation(); const card = delBtn.closest('[data-nm]'); if (card) delF(e, card.dataset.nm); return; }
  const card = e.target.closest('.card[data-nm]');
  if (card) trigger(card.dataset.nm);
});
document.getElementById('grid').addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.dataset.fallbackIcon) return;
  const div = document.createElement('div');
  div.className = 'vaudio';
  const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ic.setAttribute('class', 'icon');
  ic.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '/icons/sprite.svg#' + img.dataset.fallbackIcon);
  ic.appendChild(use);
  div.appendChild(ic);
  img.replaceWith(div);
}, true);

/* ── CLEAR THUMB CACHE ─────────────────────────────────────── */
function clearThumbCache() {
  document.querySelectorAll('img[src*="/api/thumb/"]').forEach(img => {
    const s = img.src.split('?')[0];
    img.src = s + '?t=' + Date.now();
  });
  KSK.closeSidebar();
  toast('Thumbnail cache cleared!');
}

/* ── INIT ──────────────────────────────────────────────────── */
loadFiles();
KSK.init('customdeck');
