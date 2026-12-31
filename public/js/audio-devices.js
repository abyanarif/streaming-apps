/* audio-devices.js — Shared audio input/output device selector & sink routing helper */

(function () {
  'use strict';

  const STORAGE_KEY = 'ksk_audio_devices';
  const DEFAULTS = { inputDeviceId: '', outputDeviceId: '' };

  function isLoopbackHost() {
    try {
      return ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    } catch {
      return false;
    }
  }

  function normalizeId(val) {
    if (typeof val !== 'string') return '';
    return val.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 256);
  }

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      inputDeviceId: normalizeId(src.inputDeviceId),
      outputDeviceId: normalizeId(src.outputDeviceId),
    };
  }

  function getCachedSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return normalizeSettings(parsed);
    } catch {
      return { ...DEFAULTS };
    }
  }

  function writeCache(settings) {
    const norm = normalizeSettings(settings);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(norm)); } catch {}
    return norm;
  }

  async function loadSettings() {
    const cached = getCachedSettings();
    if (!isLoopbackHost()) return cached;
    try {
      const r = await fetch('/api/audio-settings');
      if (!r.ok) return cached;
      const data = await r.json();
      return writeCache(data);
    } catch {
      return cached;
    }
  }

  async function saveSettings(partial) {
    const next = writeCache({ ...getCachedSettings(), ...(partial || {}) });
    if (!isLoopbackHost()) return { ok: true, settings: next, localOnly: true };
    try {
      const r = await fetch('/api/audio-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d && d.settings) {
        return { ok: true, settings: writeCache(d.settings) };
      }
      return { ok: false, settings: next, error: (d && d.error) || ('HTTP ' + r.status) };
    } catch (err) {
      return { ok: false, settings: next, error: (err && err.message) || 'Network error' };
    }
  }

  function isSinkIdSupported(mediaEl) {
    if (mediaEl && typeof mediaEl.setSinkId === 'function') return true;
    try {
      return typeof HTMLMediaElement !== 'undefined' &&
        typeof HTMLMediaElement.prototype.setSinkId === 'function';
    } catch {
      return false;
    }
  }

  async function applySinkId(mediaEl, deviceId) {
    if (!mediaEl || typeof mediaEl.setSinkId !== 'function') return false;
    const id = normalizeId(deviceId);
    try {
      await mediaEl.setSinkId(id);
      return true;
    } catch {
      // Device unplugged or permission unavailable -> safely fall back to system default.
      if (id) {
        try { await mediaEl.setSinkId(''); } catch {}
      }
      return false;
    }
  }

  async function enumerateDevices(options) {
    const requestPermission = Boolean(options && options.requestPermission);
    const md = (typeof navigator !== 'undefined' && navigator.mediaDevices) ? navigator.mediaDevices : null;
    if (!md || typeof md.enumerateDevices !== 'function') {
      return { inputs: [], outputs: [], hasLabels: false, sinkIdSupported: isSinkIdSupported() };
    }

    let list = [];
    try {
      list = await md.enumerateDevices();
    } catch {
      return { inputs: [], outputs: [], hasLabels: false, sinkIdSupported: isSinkIdSupported() };
    }

    let inputs = list.filter(d => d && d.kind === 'audioinput');
    let outputs = list.filter(d => d && d.kind === 'audiooutput');
    let hasLabels = inputs.some(d => d.label) || outputs.some(d => d.label);

    if (requestPermission && !hasLabels && typeof md.getUserMedia === 'function') {
      let tmpStream = null;
      try {
        tmpStream = await md.getUserMedia({ audio: true });
      } catch {
        // User denied or no mic available; continue with whatever enumerateDevices returned.
      } finally {
        if (tmpStream) {
          try { tmpStream.getTracks().forEach(t => { try { t.stop(); } catch {} }); } catch {}
        }
      }
      try {
        list = await md.enumerateDevices();
        inputs = list.filter(d => d && d.kind === 'audioinput');
        outputs = list.filter(d => d && d.kind === 'audiooutput');
        hasLabels = inputs.some(d => d.label) || outputs.some(d => d.label);
      } catch {}
    }

    return {
      inputs: inputs.map(d => ({ deviceId: d.deviceId || '', label: d.label || '' })),
      outputs: outputs.map(d => ({ deviceId: d.deviceId || '', label: d.label || '' })),
      hasLabels,
      sinkIdSupported: isSinkIdSupported(),
    };
  }

  function createTestToneWavUrl() {
    const sampleRate = 22050;
    const durationSec = 0.32;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = t < 0.14 ? 523.25 : 659.25; // gentle C5 -> E5 chime
      const env = Math.min(1, i / 400) * Math.max(0, 1 - (i / numSamples));
      const s = Math.sin(2 * Math.PI * freq * t) * env * 0.45;
      view.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(s * 32767))), true);
    }

    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  }

  async function playTestTone(outputDeviceId) {
    const url = createTestToneWavUrl();
    const audio = new Audio(url);
    audio.volume = 0.35;
    await applySinkId(audio, outputDeviceId);
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        try { URL.revokeObjectURL(url); } catch {}
        resolve(ok);
      };
      audio.addEventListener('ended', () => done(true), { once: true });
      audio.addEventListener('error', () => done(false), { once: true });
      setTimeout(() => done(true), 1200);
      audio.play().catch(() => done(false));
    });
  }

  function bindSocketSync(socket, onUpdated) {
    if (!socket || typeof socket.on !== 'function') return;
    socket.on('audio-settings-updated', (data) => {
      const norm = writeCache(data);
      if (typeof onUpdated === 'function') onUpdated(norm);
    });
  }

  function onDeviceChange(cb) {
    const md = (typeof navigator !== 'undefined' && navigator.mediaDevices) ? navigator.mediaDevices : null;
    if (!md || typeof md.addEventListener !== 'function' || typeof cb !== 'function') return () => {};
    md.addEventListener('devicechange', cb);
    return () => {
      try { md.removeEventListener('devicechange', cb); } catch {}
    };
  }

  window.KSKAudioDevices = {
    isLoopbackHost,
    getCachedSettings,
    loadSettings,
    saveSettings,
    isSinkIdSupported,
    applySinkId,
    enumerateDevices,
    playTestTone,
    bindSocketSync,
    onDeviceChange,
  };
})();
