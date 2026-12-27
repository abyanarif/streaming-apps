'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const CSS_PATH = path.join(ROOT, 'public', 'css', 'pages', 'tiktok.css');
const JS_PATH = path.join(ROOT, 'public', 'js', 'pages', 'tiktok.js');
const ID_LANG_PATH = path.join(ROOT, 'lang', 'id.json');

function loadViewerHelpers() {
  const src = fs.readFileSync(SERVER_PATH, 'utf8');
  const startIdx = src.indexOf('let ttConnection = null;');
  const endIdx = src.indexOf('function loadTTSettings()');
  assert.ok(startIdx >= 0 && endIdx > startIdx, 'Could not find TikTok viewer helpers block in server.js');

  const emitted = [];
  const logs = [];
  const ctx = vm.createContext({
    Map, Array, Number, String, Math, Date,
    console: { log: (...args) => logs.push(args), error: () => {} },
    io: { emit: (ev, payload) => emitted.push({ ev, payload: JSON.parse(JSON.stringify(payload)) }) },
    setTimeout: () => 1,
    clearTimeout: () => {}
  });

  vm.runInContext(
    `${src.slice(startIdx, endIdx)}
globalThis.__tt = {
  resolveRoomViewers,
  handleRoomUserEvent,
  getTikTokStatusPayload,
  setState(connected, viewers, roomId = '12345', username = 'streamer') {
    ttConnected = connected;
    ttViewers = viewers;
    ttRoomInfo = connected ? { roomId } : null;
    ttUsername = username;
  },
  getViewers() { return ttViewers; }
};`,
    ctx
  );

  return { api: ctx.__tt, emitted, logs };
}

describe('TikTok roomUser viewer count logic', () => {
  it('uses v3 total (current viewers) and never falls back to cumulative totalUser', () => {
    const { api, emitted, logs } = loadViewerHelpers();
    api.setState(true, 0);

    const payload = { total: '8', totalUser: '249', popularity: '1200' };
    api.handleRoomUserEvent(payload);

    assert.equal(api.getViewers(), 8);
    assert.deepEqual(emitted.at(-1), { ev: 'tiktok-viewers', payload: { count: 8, viewers: 8 } });
    assert.equal(api.getTikTokStatusPayload().viewers, 8);
    assert.equal(logs.length, 1);
    assert.equal(logs[0][0], '[TikTok] roomUser raw:');
    assert.deepEqual(logs[0][1], payload);
  });

  it('prefers viewerCount over total and totalUser via ??', () => {
    const { api, emitted } = loadViewerHelpers();
    api.setState(true, 8);

    api.handleRoomUserEvent({ viewerCount: 12, total: '99', totalUser: '500' });

    assert.equal(api.getViewers(), 12);
    assert.deepEqual(emitted.at(-1).payload, { count: 12, viewers: 12 });
    assert.equal(api.getTikTokStatusPayload().viewers, 12);
  });

  it('respects explicit 0 values with ?? instead of falling through with ||', () => {
    const { api } = loadViewerHelpers();
    api.setState(true, 8);

    api.handleRoomUserEvent({ viewerCount: 0, total: '15', totalUser: '249' });
    assert.equal(api.getViewers(), 0);
    assert.equal(api.getTikTokStatusPayload().viewers, 0);

    api.setState(true, 8);
    api.handleRoomUserEvent({ total: '0', totalUser: '249' });
    assert.equal(api.getViewers(), 0);
    assert.equal(api.getTikTokStatusPayload().viewers, 0);
  });

  it('preserves previous viewer count when viewerCount and total are missing', () => {
    const { api, emitted } = loadViewerHelpers();
    api.setState(true, 8);

    for (const payload of [{ totalUser: '249' }, {}, null, undefined]) {
      api.handleRoomUserEvent(payload);
      assert.equal(api.getViewers(), 8);
      assert.deepEqual(emitted.at(-1).payload, { count: 8, viewers: 8 });
      assert.equal(api.getTikTokStatusPayload().viewers, 8);
    }
  });

  it('preserves previous viewer count for invalid, empty, or negative values', () => {
    const { api } = loadViewerHelpers();
    api.setState(true, 8);

    for (const payload of [
      { total: 'abc', totalUser: '249' },
      { total: '', totalUser: '249' },
      { total: -5, totalUser: '249' },
      { viewerCount: NaN, total: 'bad', totalUser: '249' }
    ]) {
      api.handleRoomUserEvent(payload);
      assert.equal(api.getViewers(), 8);
      assert.equal(api.getTikTokStatusPayload().viewers, 8);
    }
  });

  it('converts numeric total and numeric-string viewerCount with Number()', () => {
    const { api } = loadViewerHelpers();
    api.setState(true, 0);

    assert.equal(api.resolveRoomViewers({ total: 17, totalUser: 249 }, 0), 17);
    assert.equal(api.resolveRoomViewers({ viewerCount: '21', total: '99', totalUser: '249' }, 0), 21);
  });

  it('reports 0 viewers in getTikTokStatusPayload when disconnected', () => {
    const { api } = loadViewerHelpers();
    api.setState(false, 8);

    assert.equal(api.getTikTokStatusPayload().viewers, 0);
  });
});

describe('TikTok tab visibility and keyboard navigation', () => {
  it('defines display: none for hidden tab panels in tiktok.css', () => {
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    const ruleRe = /\.tt-panel\[hidden\]\s*,\s*\.rp-body\[hidden\]\s*\{[^}]*display\s*:\s*none\s*;/;
    assert.match(css, ruleRe, 'tiktok.css must override display: flex on .tt-panel[hidden] and .rp-body[hidden]');
  });

  it('shows only the active panel for click and keyboard navigation on left and right tabs', async () => {
    const byId = new Map();
    const idLang = JSON.parse(fs.readFileSync(ID_LANG_PATH, 'utf8'));

    function matchSimple(el, sel) {
      if (sel.startsWith('#')) return el.attrs.id === sel.slice(1);
      if (sel.startsWith('.')) {
        const attrMatch = sel.match(/^\.([^[]+)\[([^=]+)="([^"]+)"\]$/);
        if (attrMatch) return el._classes.has(attrMatch[1]) && el.getAttribute(attrMatch[2]) === attrMatch[3];
        return el._classes.has(sel.slice(1));
      }
      return el.tagName === sel.toUpperCase();
    }

    function queryAll(sel, root) {
      const parts = sel.trim().split(/\s+/);
      const all = [];
      (function walk(node) {
        for (const ch of node.children || []) {
          all.push(ch);
          walk(ch);
        }
      })(root);
      if (parts.length === 1) return all.filter(el => matchSimple(el, parts[0]));
      let out = [];
      for (const first of all.filter(el => matchSimple(el, parts[0]))) {
        out = out.concat(queryAll(parts.slice(1).join(' '), first));
      }
      return out;
    }

    class MockEl {
      constructor(tag, id, cls) {
        this.tagName = tag.toUpperCase();
        this.parentNode = null;
        this.children = [];
        this.attrs = {};
        this.dataset = {};
        this.style = {};
        this.value = '';
        this.checked = false;
        this.disabled = false;
        this.hidden = false;
        this._text = '';
        this._classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : []);
        this.listeners = {};
        this.scrollTop = 0;
        this.scrollHeight = 100;
        this.clientHeight = 100;
        this.classList = {
          add: (...c) => c.forEach(x => this._classes.add(x)),
          remove: (...c) => c.forEach(x => this._classes.delete(x)),
          toggle: (x, force) => {
            const on = force === undefined ? !this._classes.has(x) : !!force;
            if (on) this._classes.add(x); else this._classes.delete(x);
          },
          contains: x => this._classes.has(x)
        };
        if (id) this.setAttribute('id', id);
      }
      get id() { return this.attrs.id || ''; }
      set id(v) { this.setAttribute('id', v); }
      get textContent() { return this._text; }
      set textContent(v) { this._text = String(v); }
      get options() { return this.children; }
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
      append(...cs) { cs.forEach(c => this.appendChild(c)); }
      removeChild(c) { this.children = this.children.filter(x => x !== c); }
      replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); }
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'id') byId.set(String(v), this);
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[camel] = String(v);
        }
      }
      getAttribute(k) { return this.attrs[k] ?? null; }
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matchSimple(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      }
      addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
      dispatch(ev, eventObj = {}) {
        const evt = { target: this, preventDefault() {}, ...eventObj };
        let cur = this;
        while (cur) {
          for (const fn of cur.listeners[ev] || []) fn(evt);
          cur = cur.parentNode;
        }
      }
      focus() { doc.activeElement = this; }
      select() {}
      querySelector(sel) { return queryAll(sel, this)[0] || null; }
      querySelectorAll(sel) { return queryAll(sel, this); }
    }

    const body = new MockEl('body');
    const doc = {
      title: '',
      body,
      activeElement: null,
      getElementById: id => byId.get(id) || null,
      querySelector: sel => queryAll(sel, body)[0] || null,
      querySelectorAll: sel => queryAll(sel, body),
      createElement: tag => new MockEl(tag),
      createElementNS: (_, tag) => new MockEl(tag),
      createTextNode: text => { const t = new MockEl('#text'); t.textContent = text; return t; }
    };

    const leftTablist = body.appendChild(new MockEl('div', null, 'tt-tabs'));
    const leftKeys = ['connect', 'gifts', 'commands', 'overlay', 'spam'];
    const leftBtns = {};
    const leftPanels = {};
    for (const [i, key] of leftKeys.entries()) {
      const btn = new MockEl('button', `tab-btn-${key}`, i === 0 ? 'tt-tab active' : 'tt-tab');
      btn.setAttribute('data-tab', key);
      btn.setAttribute('aria-controls', `panel-${key}`);
      btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      btn.setAttribute('tabindex', i === 0 ? '0' : '-1');
      btn.appendChild(new MockEl('span'));
      leftTablist.appendChild(btn);
      leftBtns[key] = btn;

      const panel = new MockEl('section', `panel-${key}`, 'tt-panel');
      panel.hidden = i !== 0;
      body.appendChild(panel);
      leftPanels[key] = panel;
    }

    const rightTablist = body.appendChild(new MockEl('div', null, 'rp-tabs'));
    const rightKeys = ['activity', 'likes'];
    const rightBtns = {};
    const rightPanels = {};
    for (const [i, key] of rightKeys.entries()) {
      const btn = new MockEl('button', `rp-btn-${key}`, i === 0 ? 'rp-tab active' : 'rp-tab');
      btn.setAttribute('data-rpanel', key);
      btn.setAttribute('aria-controls', key === 'activity' ? 'rp-activity' : 'rp-likes');
      btn.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
      btn.setAttribute('tabindex', i === 0 ? '0' : '-1');
      btn.appendChild(new MockEl('span'));
      rightTablist.appendChild(btn);
      rightBtns[key] = btn;

      const panel = new MockEl('div', key === 'activity' ? 'rp-activity' : 'rp-likes', 'rp-body');
      panel.hidden = i !== 0;
      body.appendChild(panel);
      rightPanels[key] = panel;
    }

    [
      'tt-user', 'btn-con', 'btn-dis', 'cc', 'tt-info', 'tt-err',
      'gift-rows', 'gift-empty', 'cmd-rows', 'cmd-empty',
      'tgl-follow', 'follow-snd', 'follow-msg',
      'tgl-chat', 'ch-max', 'ch-fs', 'ch-op', 'ch-op-val',
      'tgl-spam', 'sp-cd', 'sp-mx', 'ig-op', 'ig-op-val', 'ig-fs',
      'log-list', 'log-empty', 'log-empty-text', 'log-resume',
      'log-sdot', 'log-vc', 'likes-total', 'likes-tab-badge',
      'likes-list', 'likes-empty', 'toast-container'
    ].forEach(id => body.appendChild(new MockEl('div', id)));

    const ctx = vm.createContext({
      console, Math, Number, String, Array, Object, RegExp, Set, Promise, JSON,
      Date: Object.assign(function () { return { toLocaleTimeString: () => '09:00:00' }; }, { now: () => 1000 }),
      io: () => ({ on: () => {} }),
      KSK: { init: async () => {}, t: k => idLang[k] || k },
      fetch: async url => ({
        json: async () => {
          if (url === '/api/media') return [];
          if (url === '/api/tiktok/settings') return {};
          if (url === '/api/tiktok/status') return { connected: false, viewers: 0, likes: { totalLikes: 0, topLikers: [] } };
          return { ok: true };
        }
      }),
      setTimeout: () => 1,
      clearTimeout: () => {},
      window: { addEventListener: () => {} },
      document: doc
    });

    vm.runInContext(fs.readFileSync(JS_PATH, 'utf8'), ctx);
    await new Promise(r => setImmediate(r));

    function assertOnlyVisible(groupBtns, groupPanels, activeKey) {
      for (const key of Object.keys(groupPanels)) {
        const expected = key === activeKey;
        assert.equal(groupPanels[key].hidden, !expected, `Panel ${key} hidden mismatch when ${activeKey} active`);
        assert.equal(groupBtns[key].getAttribute('aria-selected'), expected ? 'true' : 'false');
        assert.equal(groupBtns[key].getAttribute('tabindex'), expected ? '0' : '-1');
      }
    }

    assertOnlyVisible(leftBtns, leftPanels, 'connect');
    assertOnlyVisible(rightBtns, rightPanels, 'activity');

    // Click left tab
    leftBtns.commands.dispatch('click');
    assertOnlyVisible(leftBtns, leftPanels, 'commands');

    // Keyboard navigation on left tabs
    leftBtns.commands.focus();
    leftBtns.commands.dispatch('keydown', { key: 'ArrowRight' });
    assertOnlyVisible(leftBtns, leftPanels, 'overlay');

    leftBtns.overlay.dispatch('keydown', { key: 'End' });
    assertOnlyVisible(leftBtns, leftPanels, 'spam');

    leftBtns.spam.dispatch('keydown', { key: 'ArrowRight' });
    assertOnlyVisible(leftBtns, leftPanels, 'connect');

    leftBtns.connect.dispatch('keydown', { key: 'ArrowLeft' });
    assertOnlyVisible(leftBtns, leftPanels, 'spam');

    leftBtns.spam.dispatch('keydown', { key: 'Home' });
    assertOnlyVisible(leftBtns, leftPanels, 'connect');

    // Keyboard & click on right tabs (including focus/target inside child span)
    rightBtns.likes.dispatch('click');
    assertOnlyVisible(rightBtns, rightPanels, 'likes');

    const innerSpan = rightBtns.likes.children[0];
    innerSpan.focus();
    innerSpan.dispatch('keydown', { key: 'ArrowLeft' });
    assertOnlyVisible(rightBtns, rightPanels, 'activity');

    rightBtns.activity.focus();
    rightBtns.activity.dispatch('keydown', { key: 'ArrowRight' });
    assertOnlyVisible(rightBtns, rightPanels, 'likes');
  });
});
