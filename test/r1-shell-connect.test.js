'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT, 'server.js');
const KSK_UI_PATH = path.join(ROOT, 'ksk-ui.js');
const SHELL_CSS_PATH = path.join(ROOT, 'public', 'css', 'shell.css');
const DECK_JS_PATH = path.join(ROOT, 'public', 'js', 'pages', 'deck.js');
const DASHBOARD_JS_PATH = path.join(ROOT, 'public', 'js', 'pages', 'dashboard.js');
const ID_LANG = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'id.json'), 'utf8'));
const EN_LANG = JSON.parse(fs.readFileSync(path.join(ROOT, 'lang', 'en.json'), 'utf8'));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function waitForServer(port, proc, timeoutMs = 10000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (proc.exitCode !== null) return reject(new Error(`Server exited early with code ${proc.exitCode}`));
      const req = http.get({ host: '127.0.0.1', port, path: '/api/stats', timeout: 500 }, res => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start in time'));
        setTimeout(check, 150);
      });
      req.on('timeout', () => req.destroy());
    };
    check();
  });
}

function httpGet(port, urlPath) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: urlPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
}

function createDomHarness({ hostname = '127.0.0.1', lanEnabled = false, lanToken = null } = {}) {
  const byId = new Map();
  const dispatchedEvents = [];
  const fetchCalls = [];
  const qrInstances = [];
  let store = {};

  function createEl(tag) {
    const el = {
      tagName: tag.toUpperCase(),
      _id: '',
      get id() { return this._id; },
      set id(v) { this._id = String(v); if (this._id) byId.set(this._id, this); this.attrs.id = this._id; },
      className: '',
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      parentNode: null,
      open: false,
      disabled: false,
      value: '',
      textContent: '',
      _innerHTML: '',
      listeners: {},
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach(c => this._set.add(c)); el.className = Array.from(this._set).join(' '); },
        remove(...cs) { cs.forEach(c => this._set.delete(c)); el.className = Array.from(this._set).join(' '); },
        toggle(c, force) {
          const on = force === undefined ? !this._set.has(c) : !!force;
          if (on) this._set.add(c); else this._set.delete(c);
          el.className = Array.from(this._set).join(' ');
        },
        contains(c) { return this._set.has(c); }
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'id') { this.id = String(v); byId.set(this.id, this); }
        if (k === 'class') {
          this.className = String(v);
          this.classList._set = new Set(String(v).split(/\s+/).filter(Boolean));
        }
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[camel] = String(v);
        }
      },
      removeAttribute(k) {
        delete this.attrs[k];
      },
      getAttribute(k) { return this.attrs[k] ?? null; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      prepend(c) { c.parentNode = this; this.children.unshift(c); return c; },
      replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); },
      closest(sel) {
        if (sel.startsWith('.') && this.classList.contains(sel.slice(1))) return this;
        return null;
      },
      addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
      dispatch(ev, evtObj = {}) {
        const evt = { target: this, preventDefault() {}, stopPropagation() {}, ...evtObj };
        (this.listeners[ev] || []).forEach(fn => fn(evt));
      },
      showModal() { this.open = true; },
      close() { this.open = false; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const results = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            if (matches(ch, sel)) results.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return results;
      },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(html) {
        this._innerHTML = String(html);
        this.children = [];
        // Parse simplified tag/id/attr structure so querySelectorAll works on injected shell & modal
        const tagRe = /<(a|button|div|span|p|nav|header|dialog|h2)\b([^>]*)>/gi;
        let m;
        while ((m = tagRe.exec(this._innerHTML)) !== null) {
          const node = createEl(m[1]);
          const attrStr = m[2];
          const attrRe = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
          let am;
          while ((am = attrRe.exec(attrStr)) !== null) {
            node.setAttribute(am[1], am[2] ?? '');
          }
          // Capture text immediately following the opening tag when simple
          const after = this._innerHTML.slice(m.index + m[0].length);
          const textMatch = after.match(/^([^<]+)/);
          if (textMatch) node.textContent = textMatch[1].trim();
          this.appendChild(node);
        }
      }
    };
    return el;
  }

  function matches(el, sel) {
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) {
      const m = sel.match(/^\.([^[]+)\[([^=]+)="([^"]+)"\]$/);
      if (m) return el.classList.contains(m[1]) && el.getAttribute(m[2]) === m[3];
      return el.classList.contains(sel.slice(1));
    }
    const attrOnly = sel.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrOnly) return el.getAttribute(attrOnly[1]) !== null;
    return el.tagName === sel.toUpperCase();
  }

  const body = createEl('body');
  const head = createEl('head');
  const sidebar = createEl('nav'); sidebar.setAttribute('id', 'ksk-sidebar');
  const mask = createEl('div'); mask.setAttribute('id', 'ksk-mask');
  const topbar = createEl('header'); topbar.setAttribute('id', 'ksk-topbar');
  body.appendChild(sidebar);
  body.appendChild(mask);
  body.appendChild(topbar);

  const document = {
    documentElement: createEl('html'),
    head,
    body,
    createElement: createEl,
    getElementById: id => byId.get(id) || null,
    querySelector: sel => body.querySelectorAll(sel)[0] || null,
    querySelectorAll: sel => body.querySelectorAll(sel),
    addEventListener: () => {}
  };

  let curLanEnabled = lanEnabled;
  let curLanToken = lanToken;

  const win = {
    innerWidth: 1280,
    location: { hostname, protocol: 'http:', host: `${hostname}:3000`, href: `http://${hostname}:3000/` },
    document,
    CustomEvent: function (type, opts) { this.type = type; this.detail = opts?.detail; },
    dispatchEvent: (e) => dispatchedEvents.push(e.type),
    addEventListener: () => {},
    QRCode: function (target, opts) { qrInstances.push({ target, opts }); },
    io: () => ({ on: () => {} }),
  };
  win.QRCode.CorrectLevel = { L: 1 };

  const ctx = vm.createContext({
    ...win,
    window: win,
    location: win.location,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }
    },
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: async (url, opts) => {
      fetchCalls.push({ url, opts });
      if (url === '/lang/id.json') return { ok: true, json: async () => ID_LANG };
      if (url === '/lang/en.json') return { ok: true, json: async () => EN_LANG };
      if (url === '/api/tiktok/status') return { ok: true, json: async () => ({ connected: false, viewers: 0 }) };
      if (url === '/api/local-ip') return { ok: true, json: async () => ({ ip: '192.168.1.25', port: 3000 }) };
      if (url === '/api/lan-token') return { ok: true, json: async () => ({ ok: true, enabled: curLanEnabled, token: curLanToken }) };
      if (url === '/api/lan-access') {
        const bodyObj = JSON.parse(opts?.body || '{}');
        curLanEnabled = !!bodyObj.enabled;
        curLanToken = curLanEnabled ? 'tokentest123' : null;
        return { ok: true, json: async () => ({ ok: true, enabled: curLanEnabled }) };
      }
      return { ok: true, json: async () => ({}) };
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    console
  });

  const kskObj = vm.runInContext(fs.readFileSync(KSK_UI_PATH, 'utf8') + '\nKSK;', ctx);
  return { KSK: kskObj, win, document, sidebar, topbar, byId, qrInstances, fetchCalls, dispatchedEvents };
}

describe('R1: Sidebar konsisten & modal koneksi HP terpusat', () => {
  let srv;

  before(async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksk-r1-test-'));
    const userDataDir = path.join(rootDir, 'user-data');
    const assetsDir = path.join(userDataDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const port = await getFreePort();
    const proc = spawn(process.execPath, [SERVER_PATH], {
      env: { ...process.env, ELECTRON: '1', PORT: String(port), USER_DATA_DIR: userDataDir, ASSETS_DIR_OVERRIDE: assetsDir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    await waitForServer(port, proc);
    srv = {
      port,
      stop: async () => {
        if (proc.exitCode === null) {
          proc.kill();
          await new Promise(r => proc.once('exit', r));
        }
        fs.rmSync(rootDir, { recursive: true, force: true });
      }
    };
  });

  after(async () => {
    if (srv) await srv.stop();
  });

  it('serves all desktop pages and shortcut routes without duplicate connect modals or inline scripts', async () => {
    for (const p of ['/', '/customdeck', '/customdeck.html', '/deck.html', '/soundboard', '/soundboard.html', '/tiktok', '/tiktok.html', '/avatar', '/avatar.html']) {
      const res = await httpGet(srv.port, p);
      assert.equal(res.status, 200, `Expected 200 for ${p}`);
      assert.equal(res.text.includes('id="connect-modal"'), false, `Old #connect-modal found on ${p}`);
      assert.equal(res.text.includes('id="phone-connect-modal"'), false, `Old #phone-connect-modal found on ${p}`);
      assert.doesNotMatch(res.text, /<script(?![^>]*\bsrc=)[^>]*>/i, `Inline <script> found on ${p}`);
    }
    const uiRes = await httpGet(srv.port, '/ksk-ui.js');
    assert.equal(uiRes.status, 200);
    assert.equal(uiRes.text.includes('onclick='), false, 'ksk-ui.js must not use inline onclick=');
  });

  it('contains no raw hex colors in shell.css', () => {
    const css = fs.readFileSync(SHELL_CSS_PATH, 'utf8');
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'shell.css should reference design tokens only');
  });

  it('renders identical sidebar items and order across all 6 desktop pages with a single connect modal', async () => {
    const pages = ['dashboard', 'customdeck', 'deck', 'soundboard', 'tiktok', 'avatar'];
    const signatures = [];

    for (const page of pages) {
      const h = createDomHarness({ hostname: '127.0.0.1' });
      await h.KSK.init(page);
      const navItems = h.sidebar.querySelectorAll('.ksk-nav-item').map(el => ({
        id: el.id || null,
        page: el.getAttribute('data-page'),
        connect: el.getAttribute('data-ksk-connect'),
        aria: el.getAttribute('aria-label')
      }));
      signatures.push({ page, navItems });

      const modals = h.document.querySelectorAll('#ksk-connect-modal');
      assert.equal(modals.length, 1, `Expected exactly 1 connect modal on ${page}`);
      assert.ok(h.byId.get('ksk-nav-connect'), `Expected #ksk-nav-connect on ${page}`);
      assert.equal(h.document.body.classList.contains('lan-mode'), false);
    }

    const baseline = signatures[0].navItems;
    assert.deepEqual(
      baseline.map(x => x.page || (x.connect ? 'connect' : x.aria)),
      ['dashboard', 'customdeck', 'deck', 'soundboard', 'tiktok', 'avatar', 'connect', 'K/D · W/L Counter', 'Feedback & Bug', 'Tentang']
    );
    for (const sig of signatures.slice(1)) {
      assert.deepEqual(sig.navItems, baseline, `Sidebar mismatch on ${sig.page}`);
    }

    const indexHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    assert.match(indexHtml, /id="btn-support-feedback"/);
    assert.match(indexHtml, /id="btn-about-feedback"/);
    assert.match(indexHtml, /https:\/\/tally\.so\/r\/Z9lNKa/);
    assert.doesNotMatch(indexHtml, /id="btn-(?:support|about)-feedback"[^>]*onclick=/i);

    for (const page of pages) {
      const h = createDomHarness({ hostname: '127.0.0.1' });
      await h.KSK.init(page);
      const fb = h.byId.get('ksk-nav-feedback');
      assert.ok(fb, `Expected #ksk-nav-feedback on ${page}`);
      assert.equal(fb.getAttribute('href'), 'https://tally.so/r/Z9lNKa');
      assert.equal(fb.getAttribute('target'), '_blank');
      assert.equal(fb.getAttribute('rel'), 'noopener noreferrer');
    }
  });

  it('opens centralized connect modal from any desktop page, enables LAN, renders QR, and translates on switchLang', async () => {
    const h = createDomHarness({ hostname: '127.0.0.1', lanEnabled: false, lanToken: null });
    await h.KSK.init('soundboard');

    h.byId.get('ksk-nav-connect').dispatch('click');
    await new Promise(r => setImmediate(r));

    const modal = h.byId.get('ksk-connect-modal');
    assert.equal(modal.open, true);
    assert.equal(h.byId.get('ksk-connect-off').classList.contains('hidden'), false);
    assert.equal(h.byId.get('ksk-connect-on').classList.contains('hidden'), true);

    await h.byId.get('ksk-connect-enable-btn').listeners.click[0]();
    assert.equal(h.byId.get('ksk-connect-on').classList.contains('hidden'), false);
    assert.match(h.byId.get('ksk-phone-url-disp').textContent, /^http:\/\/192\.168\.1\.25:3000\/api\/lan-auth\?token=tokentest123&redirect=\/deck\.html$/);
    assert.equal(h.qrInstances.length, 1);
    assert.ok(h.dispatchedEvents.includes('ksk-lan-changed'));

    await h.KSK.switchLang('en');
    assert.equal(h.byId.get('ksk-nav-connect').getAttribute('aria-label'), EN_LANG.nav_connect_phone);
  });

  it('hides connect button and omits connect modal on LAN clients', async () => {
    for (const page of ['deck', 'soundboard']) {
      const h = createDomHarness({ hostname: '192.168.1.50' });
      await h.KSK.init(page);
      assert.equal(h.document.body.classList.contains('lan-mode'), true);
      assert.equal(h.document.getElementById('ksk-nav-connect'), null, `LAN client must not render #ksk-nav-connect on ${page}`);
      assert.equal(h.document.getElementById('ksk-connect-modal'), null, `LAN client must not render #ksk-connect-modal on ${page}`);
      h.KSK.openConnect();
      assert.equal(h.document.getElementById('ksk-connect-modal'), null);
    }
  });
});

describe('Pre-R1 cleanups: deck.js saveTab & dashboard.js atomic counter + perf sync', () => {
  it('keeps tab.id and tabShortcuts key identical in deck.js saveTab()', () => {
    const src = fs.readFileSync(DECK_JS_PATH, 'utf8');
    const start = src.indexOf('function saveTab()');
    const end = src.indexOf('function deleteTab(');
    assert.ok(start > 0 && end > start);

    let tick = 1000;
    const FakeDate = { now: () => ++tick };
    const ctx = vm.createContext({
      Date: FakeDate,
      Array,
      document: {
        getElementById: (id) => ({ value: id === 'tab-name-inp' ? 'TestTab' : '', focus() {} }),
        querySelectorAll: () => []
      },
      settings: { tabs: [], tabShortcuts: {} },
      selectedCounters: [],
      editingTabId: null,
      curTab: 'all',
      _editingTabShortcut: { ctrl: true, key: 'K' },
      saveSettings: () => {},
      closeTabPanel: () => {},
      renderTabs: () => {},
      render: () => {},
      updateCounterDisplay: () => {},
      updateGlobalKeyListeners: () => {}
    });

    vm.runInContext(src.slice(start, end) + '\nsaveTab();', ctx);
    assert.equal(ctx.settings.tabs.length, 1);
    const createdId = ctx.settings.tabs[0].id;
    assert.deepEqual(ctx.settings.tabShortcuts[createdId], { ctrl: true, key: 'K' });
    assert.equal(Object.keys(ctx.settings.tabShortcuts).length, 1);
  });

  it('uses atomic POST /api/counters/:fn/op for global shortcuts and syncs loadPerfUI with /api/perf-settings', async () => {
    const src = fs.readFileSync(DASHBOARD_JS_PATH, 'utf8');
    assert.doesNotMatch(src, /\/api\/counters\/[^;]+\/value/);

    const calls = [];
    let shortcutCb = null;
    const inputs = {
      'perf-tiktok': { checked: true },
      'perf-overlay': { checked: true },
      'perf-shortcuts': { checked: true },
      'perf-thumbs': { checked: true },
      'perf-ram': { textContent: '' }
    };
    const fakeEl = () => ({
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      addEventListener() {},
      removeAttribute() {},
      setAttribute() {},
      replaceChildren() {},
      appendChild() {},
      querySelector: () => fakeEl(),
      style: {},
      className: '',
      textContent: '',
      innerHTML: ''
    });

    const ctx = vm.createContext({
      console, JSON, Number, String, Boolean, Object, Array, Promise, Math,
      io: () => ({ on: () => {} }),
      KSK: { init: async () => {}, openConnect: () => {} },
      URLSearchParams: function () { return { get: () => null }; },
      location: { search: '' },
      localStorage: {
        _s: {},
        getItem(k) { return this._s[k] ?? null; },
        setItem(k, v) { this._s[k] = String(v); }
      },
      window: {
        addEventListener: () => {},
        kskElectron: {
          onShortcutTriggered: cb => { shortcutCb = cb; }
        }
      },
      document: {
        createElement: () => fakeEl(),
        createTextNode: () => fakeEl(),
        getElementById: id => inputs[id] || fakeEl(),
        querySelectorAll: () => [],
        querySelector: () => null,
        addEventListener: () => {}
      },
      fetch: async (url, opts) => {
        calls.push({ url, opts });
        if (url === '/api/perf-settings') {
          return { ok: true, json: async () => ({ tiktok: false, overlay: false, shortcuts: true, thumbs: false }) };
        }
        if (url === '/api/tiktok/settings') return { ok: true, json: async () => ({}) };
        if (url === '/api/tiktok/status') return { ok: true, json: async () => ({ connected: false }) };
        if (url === '/api/media') return { ok: true, json: async () => [] };
        if (url === '/api/stats') return { ok: true, json: async () => ({ totalTriggers: 0 }) };
        if (url === '/api/counters') return { ok: true, json: async () => [] };
        if (url === '/api/local-ip') return { ok: true, json: async () => ({ ip: '127.0.0.1', port: 3000 }) };
        return { ok: true, json: async () => ({ ok: true }) };
      },
      setTimeout: () => 1,
      clearTimeout: () => {}
    });

    vm.runInContext(src, ctx);
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));

    assert.equal(inputs['perf-tiktok'].checked, false);
    assert.equal(inputs['perf-overlay'].checked, false);
    assert.equal(inputs['perf-thumbs'].checked, false);
    assert.equal(inputs['perf-shortcuts'].checked, true);

    assert.ok(typeof shortcutCb === 'function');
    shortcutCb({ type: 'counter_inc', target: 'Kills.txt' });
    const opCall = calls.find(c => c.url === '/api/counters/Kills.txt/op');
    assert.ok(opCall, 'Expected atomic /op call for counter shortcut');
    assert.equal(opCall.opts.method, 'POST');
    assert.equal(opCall.opts.body, JSON.stringify({ op: 'inc' }));
  });
});

describe('Direct 1-click sidebar links for K/D Counter and About', () => {
  it('uses /?kd=1 and /?about=1 on non-dashboard pages and data-action on dashboard', async () => {
    for (const page of ['deck', 'customdeck', 'soundboard', 'tiktok', 'avatar']) {
      const h = createDomHarness({ hostname: '127.0.0.1' });
      await h.KSK.init(page);
      const items = h.sidebar.querySelectorAll('.ksk-nav-item');
      const kd = items.find(el => el.getAttribute('aria-label') === ID_LANG.nav_kd_counter);
      const about = items.find(el => el.getAttribute('aria-label') === ID_LANG.shell_about);
      assert.ok(kd, `Expected K/D link on ${page}`);
      assert.ok(about, `Expected About link on ${page}`);
      assert.equal(kd.getAttribute('href'), '/?kd=1', `Expected /?kd=1 on ${page}`);
      assert.equal(kd.getAttribute('data-action'), null);
      assert.equal(about.getAttribute('href'), '/?about=1', `Expected /?about=1 on ${page}`);
      assert.equal(about.getAttribute('data-action'), null);
    }

    const hd = createDomHarness({ hostname: '127.0.0.1' });
    await hd.KSK.init('dashboard');
    const dItems = hd.sidebar.querySelectorAll('.ksk-nav-item');
    const dKd = dItems.find(el => el.getAttribute('aria-label') === ID_LANG.nav_kd_counter);
    const dAbout = dItems.find(el => el.getAttribute('aria-label') === ID_LANG.shell_about);
    assert.equal(dKd.getAttribute('href'), '#');
    assert.equal(dKd.getAttribute('data-action'), 'openKDSetup');
    assert.equal(dAbout.getAttribute('href'), '#');
    assert.equal(dAbout.getAttribute('data-action'), 'openAbout');
  });

  it('auto-opens kd-modal, about-modal, and settings-modal via query params on dashboard', async () => {
    const src = fs.readFileSync(DASHBOARD_JS_PATH, 'utf8');
    const cases = [
      { search: '?kd=1', expectedModal: 'kd-modal' },
      { search: '?about=1', expectedModal: 'about-modal' },
      { search: '?settings=1', expectedModal: 'settings-modal' }
    ];

    for (const c of cases) {
      const opened = [];
      const replaced = [];
      const fakeEl = (id = '') => ({
        id,
        checked: true,
        style: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        querySelector: () => fakeEl(),
        querySelectorAll: () => [],
        addEventListener() {},
        setAttribute() {},
        appendChild() {},
        replaceChildren() {},
        showModal() { opened.push(id); },
        close() {},
        textContent: '',
        innerHTML: ''
      });
      const els = {
        'kd-modal': fakeEl('kd-modal'),
        'about-modal': fakeEl('about-modal'),
        'settings-modal': fakeEl('settings-modal')
      };

      const ctx = vm.createContext({
        console, JSON, Number, String, Boolean, Object, Array, Promise, Math, URLSearchParams,
        io: () => ({ on: () => {} }),
        KSK: { init: async () => {}, openConnect: () => {} },
        history: { replaceState: (s, t, u) => replaced.push(u) },
        location: { search: c.search },
        localStorage: { _s: {}, getItem(k) { return this._s[k] ?? null; }, setItem(k, v) { this._s[k] = String(v); } },
        window: { addEventListener: () => {} },
        document: {
          createElement: () => fakeEl(),
          createTextNode: () => fakeEl(),
          getElementById: id => els[id] || fakeEl(id),
          querySelectorAll: () => [],
          querySelector: () => null,
          addEventListener: () => {}
        },
        fetch: async (url) => {
          if (url === '/api/media' || url === '/api/counters') return { ok: true, json: async () => [] };
          if (url === '/api/local-ip') return { ok: true, json: async () => ({ ip: '127.0.0.1', port: 3000 }) };
          if (url === '/api/stats') return { ok: true, json: async () => ({ totalTriggers: 0 }) };
          return { ok: true, json: async () => ({}) };
        },
        setTimeout: () => 1,
        clearTimeout: () => {}
      });

      vm.runInContext(src, ctx);
      await new Promise(r => setImmediate(r));
      assert.deepEqual(opened, [c.expectedModal], `Expected ${c.expectedModal} to open for ${c.search}`);
      assert.deepEqual(replaced, ['/'], `Expected history.replaceState to '/' for ${c.search}`);
    }
  });

  it('guards Deck Settings modal sizing, toggle wiring, and grid selection CSS', () => {
    const componentsCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'components.css'), 'utf8');
    const deckHtml = fs.readFileSync(path.join(ROOT, 'public', 'deck.html'), 'utf8');
    const deckCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'deck.css'), 'utf8');
    const deckJs = fs.readFileSync(DECK_JS_PATH, 'utf8');

    const dialogBlock = componentsCss.match(/dialog\.modal\s*\{[\s\S]*?\}/);
    assert.ok(dialogBlock, 'Expected dialog.modal rule in components.css');
    assert.match(dialogBlock[0], /height:\s*fit-content\s*;/);
    assert.doesNotMatch(dialogBlock[0], /height:\s*auto\s*;/);

    const settingsModalHtml = deckHtml.match(/<dialog[^>]*id="settings-modal"[\s\S]*?<\/dialog>/);
    assert.ok(settingsModalHtml, 'Expected #settings-modal in deck.html');
    const toggleRows = settingsModalHtml[0].match(/<div[^>]*class="dk-toggle-row"[^>]*>/g) || [];
    assert.equal(toggleRows.length, 4, 'Expected 4 .dk-toggle-row controls in #settings-modal');
    for (const row of toggleRows) {
      assert.doesNotMatch(row, /\bonclick\s*=/i, `Inline onclick found on toggle row: ${row}`);
      assert.match(row, /\bdata-toggle-for="[^"]+"/);
    }

    const gszSelected = deckCss.match(/\.dk-gsz-cell\.selected\s*\{[\s\S]*?\}/);
    const gszHover = deckCss.match(/\.dk-gsz-cell\.hover\s*\{[\s\S]*?\}/);
    assert.ok(gszSelected, 'Expected .dk-gsz-cell.selected rule in deck.css');
    assert.ok(gszHover, 'Expected .dk-gsz-cell.hover rule in deck.css');
    assert.doesNotMatch(gszSelected[0], /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(gszHover[0], /#[0-9a-fA-F]{3,8}/);

    assert.match(deckJs, /function\s+flushSaveSettings\s*\(/);
    assert.match(deckJs, /await\s+loadSettingsFromServer\(\);\s*[\s\S]{0,120}updateToggle\(\);/);
    assert.match(deckJs, /deck-settings-updated[\s\S]{0,1500}updateToggle\(\)/);
    assert.match(deckJs, /e\.target\.closest\('label\.toggle'\)/);

    const shellCss = fs.readFileSync(SHELL_CSS_PATH, 'utf8');
    const dashboardCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'pages', 'dashboard.css'), 'utf8');
    assert.doesNotMatch(componentsCss, /backdrop-filter/i);
    assert.doesNotMatch(shellCss, /backdrop-filter/i);
    assert.doesNotMatch(dashboardCss, /backdrop-filter/i);

    const gszCell = deckCss.match(/\.dk-gsz-cell\s*\{[\s\S]*?\}/);
    assert.ok(gszCell, 'Expected .dk-gsz-cell rule in deck.css');
    assert.doesNotMatch(gszCell[0], /transition:\s*all/i);
  });
});
