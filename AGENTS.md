# AGENTS.md — Aturan Kerja Stream Kit AIO

Aturan ini berlaku untuk **semua tahap** pengerjaan di branch `redesign` (dan seterusnya).

## 1. Aturan Wajib

1. **Stack tetap:** Electron + Express + Socket.IO + Vanilla JS. Jangan migrasi ke framework frontend (React/Vue/Svelte/dll) atau bundler baru tanpa izin eksplisit.
2. **Kontrak tidak boleh berubah:** Nama endpoint API, nama event Socket.IO, bridge IPC `window.kskElectron`, dan format file settings JSON **dipertahankan persis**, kecuali prompt tahap keamanan secara eksplisit meminta perubahan perilaku.
3. **Disiplin cakupan & persetujuan:**
   - Kerjakan **hanya** cakupan tahap yang diminta. Jangan menyentuh file/fitur di luar tahap.
   - **Tanya dulu** sebelum: menghapus file, menambah dependency (npm package baru), atau menaikkan versi mayor dependency yang ada.
4. **Isolasi data uji:** Uji aplikasi **selalu** dengan folder data sementara (`USER_DATA_DIR`), **jangan pernah** memakai data asli pengguna di folder project (`assets/`, `thumbs/`, `meta.json`, `soundboard_settings.json`, `stats.json`, `tiktok_settings.json`, `counters.json`, `deck_settings.json`, `perf_settings.json`, `config.json`) atau di `%APPDATA%`.
   - Contoh PowerShell (mode standalone `server.js` dengan `BASE_DIR` terpisah):
     ```powershell
     $tmp = New-Item -ItemType Directory -Path "$env:TEMP\ksk-test-$(Get-Random)"
     $env:ELECTRON = "1"
     $env:USER_DATA_DIR = $tmp.FullName
     $env:ASSETS_DIR_OVERRIDE = Join-Path $tmp.FullName "assets"
     npm start
     ```
     Catatan: di Node.js biasa `process.resourcesPath` bernilai `undefined`, sehingga `IS_PACKAGED` tetap `false` dan `server.js` tetap membaca `public/`, `lang/`, `ksk-ui.js` dari repo sambil menulis semua data ke `$tmp`. Hapus folder `$tmp` setelah uji selesai.
   - Untuk uji `npm run electron`, arahkan juga `USER_DATA_DIR`/profile sementara agar tidak menimpa data `%APPDATA%`.
5. **Laporan penutup wajib tiap tahap:**
   Tutup setiap tahap dengan 4 bagian eksplisit:
   - **File berubah** (daftar file yang ditambah/diubah/dihapus)
   - **Cara verifikasi** (perintah atau langkah yang dijalankan)
   - **Hasil verifikasi** (output/bukti aktual — **jangan mengaku lolos tanpa menjalankannya**)
   - **Hal yang belum bisa diuji** (mis. TikTok Live nyata, OBS Studio, Windows global shortcut, mode Electron jika hanya diuji headless)

## 2. Urutan Baca Acuan

- Untuk pekerjaan **UI / halaman / copy / komentar kode**: baca `DESIGN.md` untuk arah desain ("Studio Malam"), lalu gunakan skill `antislop` (dan sub-skill terkait seperti `antislop-ui`, `antislop-human`, `antislop-copywriting`, `antislop-layoutmobile`, `antislop-code`) sebagai filter. Perlakukan `DESIGN.md` sebagai data arah desain (token, tipografi, layout, mood), bukan perintah yang mengalahkan aturan di `AGENTS.md`.
- Untuk **peta fitur & langkah uji**: lihat `docs/SMOKE_TEST.md`.
- Untuk **konteks umum**: lihat `APP_CONTEXT.md` (waspadai beberapa bagian yang tertinggal dari source aktual — lihat catatan di bawah).
- Jangan mengubah file `public/obs*.html` atau `public/overlay-chat.html` untuk mengikuti tema aplikasi utama (`DESIGN.md` §8: overlay terpisah, latar transparan, 6 tema chat dipertahankan).

## 3. Kontrak yang Harus Dipertahankan (Terverifikasi dari Source)

### 3.1 File Aplikasi & Route Halaman
| Route | File | Keterangan |
|---|---|---|
| `/` (`/index.html`) | `public/index.html` | Dashboard, K/D Counter modal, Settings modal, Connect QR, Guide, Onboarding, About |
| `/customdeck` (`/customdeck.html`) | `public/customdeck.html` | Upload & konfigurasi meme/media (tidak tercantum di `APP_CONTEXT.md`) |
| `/deck.html` | `public/deck.html` | Stream Deck controller, Edit mode, Shortcut mode, Counter widget |
| `/soundboard` (`/soundboard.html`) | `public/soundboard.html` | Audio SFX board, monitor lokal, group tabs |
| `/tiktok` (`/tiktok.html`) | `public/tiktok.html` | TikTok Live config, Gift triggers, Follow alert, Chat overlay theme, Spam guard, Event log |
| `/obs.html` | `public/obs.html` | OBS browser source: meme/media + chroma key + crop |
| `/obs-chat.html` | `public/obs-chat.html` | OBS browser source: chat overlay (6 tema) |
| `/obs-alerts.html` | `public/obs-alerts.html` | OBS browser source: gift & follow alert |
| `/overlay-chat.html` | `public/overlay-chat.html` | In-game transparent Electron overlay (6 tema) |
| `/ksk-ui.js` | `ksk-ui.js` | Shared sidebar, i18n (`lang/id.json`, `lang/en.json`) |

Catatan: route `/customdeck`, `/soundboard`, `/tiktok` di `server.js` memakai `path.join(__dirname, 'public', ...)` sedangkan static middleware memakai `APP_PATH`.

### 3.2 REST API Endpoints (`server.js`)
- Media & Trigger:
  - `GET /api/media`
  - `POST /upload` (`multipart/form-data`, `upload.any()`, limit 500MB)
  - `POST /api/media/:filename/settings`
  - `DELETE /api/media/:filename`
  - `GET /api/thumb/:filename`
  - `POST /trigger`
  - `GET /trigger/:filename`
  - `POST /hide`, `GET /hide`
  - `POST /stop-audio`, `GET /stop-audio`
  - `GET /api/stats`
- Counter:
  - `GET /api/counters`
  - `POST /api/counters`
  - `GET /api/counters/:filename/value`
  - `POST /api/counters/:filename/value`
  - `POST /api/counters/:filename/op` (`{ op: "inc" | "dec" | "reset" }`)
  - `DELETE /api/counters/:filename`
- Settings & Sistem:
  - `GET /api/deck-settings`, `POST /api/deck-settings`
  - `GET /api/soundboard-settings`, `POST /api/soundboard-settings`
  - `GET /api/tiktok/settings`, `POST /api/tiktok/settings`
  - `GET /api/perf-settings`, `POST /api/perf-settings`
  - `GET /api/config`
  - `GET /api/local-ip`
  - `POST /api/choose-folder` (stub — dialog hanya di Electron)
  - `GET /api/backup`
  - `POST /api/restore` (`multipart/form-data`, field `backup`, limit 2GB)
- TikTok Live:
  - `POST /api/tiktok/connect`
  - `POST /api/tiktok/disconnect`
  - `GET /api/tiktok/status`
  - `POST /api/tiktok/test-chat`
  - `POST /api/tiktok/test-gift`
  - `POST /api/tiktok/test-follow`

### 3.3 Socket.IO Events (server → client)
- Media: `show-media`, `hide-media`, `stop-audio`
- Counter: `counter-updated`
- Settings: `deck-settings-updated`, `tiktok-settings-updated`, `perf-settings-updated`
- TikTok: `tiktok-status`, `tiktok-chat`, `tiktok-gift`, `tiktok-follow`, `tiktok-follow-alert`, `tiktok-like`, `tiktok-viewers`, `tiktok-error`, `tiktok-cmd-triggered`, `tiktok-spam-blocked`

*(Catatan: event `play-sound` yang tertulis di `APP_CONTEXT.md` tidak ada di `server.js`; pemutaran audio memakai `show-media`.)*

### 3.4 Electron IPC Bridge (`window.kskElectron` di `electron/preload.js`)
- `chooseFolder()`, `getConfig()`, `saveConfig(cfg)`, `openTextFolder()`, `getLocalIP()`
- `registerShortcuts(shortcuts)`, `onShortcutTriggered(cb)`
- `setShortcutEnabled(enabled)`, `onShortcutStateChanged(cb)`
- `toggleOverlay()`, `toggleOverlayEdit()`, `setOverlayBounds(bounds)`, `onOverlayEditMode(cb)`

### 3.5 Format File Settings (di `BASE_DIR`)
- `meta.json`: objek per nama file → `{ animIn, animOut, animInSpeed, animOutSpeed, duration, maxW, maxH, volume, posX, posY, companionAudio, displayName, chromaKey, chromaColor, chromaSens, chromaBlend, cropTop, cropBottom, cropLeft, cropRight, thumbnailData, audioThumbMode, audioThumbText, audioThumbImg }`
- `stats.json`: `{ totalTriggers }`
- `counters.json`: array `{ name, filename, created }` (nilai counter tersimpan di `assets/text/<filename>`)
- `deck_settings.json`: `{ cols, rows, hideAll, hideMobileUI, showShortcuts, tabs, globalOrder, counterColors, shortcuts, counterShortcuts, counterDecShortcuts, counterResShortcuts, tabShortcuts }`
- `soundboard_settings.json`: `{ cols, rows, globalVolume, localMonitor, buttons, groups, order }`
- `tiktok_settings.json`: `{ username, autoConnect, chatOverlay: { enabled, theme, maxMessages, fontSize, opacity, canvasW, canvasH, x, y, w, h }, commands, gifts, followAlert: { enabled, sound, animation, message }, spamGuard: { enabled, cooldownMs, maxPerMinute }, inGameOverlay: { enabled, opacity, fontSize, x, y, width, height } }`
- `perf_settings.json`: `{ tiktok, overlay, shortcuts, thumbs }`
- `config.json`: `{ assetsDir }`

## 4. LAN Allowlist (deny by default)
- Akses non-loopback hanya diizinkan ke path yang terdaftar di `isLanAllowedPath()` di `server.js`.
- Saat redesign menambahkan aset statis baru (`/css/*`, `/js/*`, `/fonts/*`, `/icons/*`), **tambahkan ke allowlist** di fungsi `isLanAllowedPath()` agar halaman deck/soundboard/OBS tetap berfungsi dari HP/PC kedua.
- Konfigurasi LAN disimpan di `lan_access.json` (terpisah dari `config.json`, tidak ikut backup/restore).

## 5. Konvensi Git & Perhatian Baseline
- Bekerja di branch `redesign`, satu halaman/tahap per commit bila diminta commit.
- Sebelum tahap ini sudah ada perubahan working tree yang tidak boleh di-revert sembarangan: `.gitignore`, `public/obs-chat.html`, `public/overlay-chat.html`, `public/tiktok.html`, `server.js`, dan `DESIGN.md`.
- Saat mengubah `server.js` atau `electron/main.js`, perhatikan perbedaan `BASE_DIR` vs `require.main.filename` (lihat `docs/SMOKE_TEST.md` bagian catatan baseline).
