const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kskElectron', {
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (cfg) => ipcRenderer.invoke('save-config', cfg),
  openTextFolder: () => ipcRenderer.send('open-text-folder'),
  getLocalIP: () => ipcRenderer.invoke('get-local-ip'),

  // ── GLOBAL SHORTCUT ──
  registerShortcuts: (shortcuts) => ipcRenderer.send('register-shortcuts', shortcuts),
  onShortcutTriggered: (callback) => ipcRenderer.on('shortcut-triggered', (event, action) => callback(action)),

  // ── SHORTCUT TOGGLE SYNC ──
  setShortcutEnabled: (enabled) => ipcRenderer.send('set-shortcut-enabled', enabled),
  onShortcutStateChanged: (cb) => ipcRenderer.on('shortcut-state-changed', (e, enabled) => cb(enabled)),

  // ── TIKTOK OVERLAY ──
  toggleOverlay: () => ipcRenderer.send('toggle-overlay'),
  toggleOverlayEdit: () => ipcRenderer.send('toggle-overlay-edit'),
  setOverlayBounds: (bounds) => ipcRenderer.send('set-overlay-bounds', bounds),
  onOverlayEditMode: (cb) => ipcRenderer.on('overlay-edit-mode', (e, editing) => cb(editing)),

  // ── DONATION OVERLAY ──
  toggleDonationOverlay: () => ipcRenderer.send('toggle-donation-overlay'),
  toggleDonationOverlayEdit: () => ipcRenderer.send('toggle-donation-overlay-edit'),
  setDonationOverlayBounds: (bounds) => ipcRenderer.send('set-donation-overlay-bounds', bounds),
  onDonationOverlayEditMode: (cb) => ipcRenderer.on('donation-overlay-edit-mode', (e, editing) => cb(editing)),

  // ── OVERLAY STATE SYNC ──
  getOverlayStates: () => ipcRenderer.invoke('get-overlay-states'),
  onOverlayStateChanged: (cb) => ipcRenderer.on('overlay-state-changed', (e, state) => cb(state)),
});