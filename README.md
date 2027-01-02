# Stream Kit AIO

**Stream Kit AIO** adalah aplikasi streaming all-in-one **gratis dan berjalan lokal di Windows 10/11** — menggabungkan soundboard, meme overlay, integrasi TikTok Live, chat overlay in-game, K/D counter, hingga remote control dari HP dalam satu aplikasi.

> **Tidak perlu install Node.js atau buka terminal.** Download installer `.exe`, klik dua kali, install, langsung pakai.

[![Download v0.0.15](https://img.shields.io/badge/Download-v0.0.15%20(.exe)-2563eb?style=for-the-badge)](https://github.com/abyanarif/streaming-apps/releases/latest)

---

## Download & Install (Untuk Pemula)

1. Buka halaman [**Releases Terbaru**](https://github.com/abyanarif/streaming-apps/releases/latest).
2. Di bagian **Assets**, klik file installer berakhiran **`.exe`** (contoh: `Stream.Kit.AIO.Setup.0.0.15.exe` atau `Stream-Kit-AIO-Setup-0.0.15.exe`).
3. Klik dua kali file yang sudah diunduh.
   - Jika muncul peringatan **Windows SmartScreen** (*"Windows protected your PC"*), ini normal untuk aplikasi open-source yang belum memakai sertifikat code-signing berbayar. Klik **More info** lalu **Run anyway**.
4. Ikuti wizard instalasi (**Next → Next → Install**).
5. Buka **Stream Kit AIO** dari shortcut **Desktop** atau **Start Menu**.

> **Catatan upgrade dari v0.0.2 – v0.0.14:** Tutup aplikasi lama terlebih dahulu (klik kanan ikon di **system tray** pojok kanan bawah → **Keluar**) sebelum menjalankan installer v0.0.15. Seluruh data media dan pengaturanmu di `%APPDATA%\Stream Kit AIO` tetap aman.

---

## Yang Baru di v0.0.15

- **OBS Overlay Leaderboard Top Like & Top Gift (Terpisah & Gabungan)** —
  - URL bersih khusus OBS & LAN 2-PC: **`/obs-top-like`**, **`/obs-top-gift`**, dan **`/obs-leaderboard`** (berdampingan atau rotasi otomatis).
  - **8 tema** adaptasi dari chat overlay (`bersih`, `neon`, `tegas`, `radio`, `paketdata`, `retro`, `cozy`, `karcis`) dengan pengaturan independen per panel (tema, opasitas, ukuran teks, batas peringkat Top 3/5/10, judul, foto profil).
  - Deduplikasi **gift combo** berbasis delta `repeatCount` sehingga koin tidak pernah terhitung ganda, lengkap dengan aksi **Tes** dan **Reset** terpisah per panel.
- **Sistem Subathon Timer (`/obs-subathon`)** —
  - Tersedia di dalam **tab Donasi** dengan toggle **Aktifkan Subathon**, terhubung ke **Saweria**, **SociaBuzz**, dan **TikTok Gift (koin)** (anti-dobel combo).
  - **3 mode hitung kelipatan:** `Kelipatan penuh (floor)`, `Akumulasi sisa (celengan)`, dan `Proporsional (exact)`, lengkap dengan pengali bonus (`1x`, `1.5x`, `2x`), batas maks tambahan, dan kalkulator pratinjau langsung.
  - **Waktu awal kustom (Jam / Menit / Detik)** + tombol preset (`30 mnt`, `1 jam`, `2 jam`, `3 jam`) & tombol **Terapkan waktu awal**.
  - **Animasi penambahan di OBS** (floating `+MM:SS`, punch jam utama, count-up roll, toast donatur, 8 tema, peringatan `< 5 menit`), **sistem tes dua mode** (aman tanpa mengubah timer atau nyata), serta tombol reset **Hold-to-Confirm** (1,2 detik) + popup konfirmasi ganda.
  - Perbaikan label menjadi **Tema Subaton**.

---

## Perbaikan Patch v0.0.14

- **Perbaikan Modal & Grid Deck Settings** —
  - `dialog.modal` kini memakai `height: fit-content`, `backdrop-filter: blur(...)` pada modal/overlay/dropdown/backdrop dihapus untuk mengurangi beban GPU, dan kontras `--backdrop` disesuaikan.
  - Toggle di **Deck Settings** (`#settings-modal`) dipindah ke `data-toggle-for` dengan `flushSaveSettings()` saat modal ditutup agar perubahan langsung tersimpan tanpa race.
  - Sel grid ukuran Deck (`.dk-gsz-cell.selected` dan `.hover`) kini lebih kontras saat dipilih.
- **Dokumentasi Fitur LAN** — Menambahkan [docs/LAN_CONNECT.md](docs/LAN_CONNECT.md) yang menjelaskan mekanisme binding `0.0.0.0`, pemilihan adapter IP, QR/kode pairing 6 digit, allowlist, dan diagnostik LAN.

---

## Perbaikan Patch v0.0.13

- **Perbaikan Password OBS WebSocket (`********`)** — Kolom password di **Settings → OBS WebSocket (v5)** tidak lagi diisi string samaran literal `"********"` dari server. Kini menampilkan placeholder status + indikator hijau **Password tersimpan aman** dan tombol **Hapus** eksplisit sehingga panjang password tidak mengecil sendiri, ikon mata hanya menampilkan teks yang baru diketik, dan password lama tidak tertimpa saat mengubah Host/Port/Auto-Connect.
- **Perbaikan Mikrofon Lokal Avatar Studio (Auto-Simpan & Tetap Aktif Lintas Halaman)** —
  - Pilihan perangkat mikrofon (`#av-mic-device`) dan sumber suara kini langsung tersimpan otomatis tanpa perlu klik *Simpan pengaturan* dulu, tidak balik ke default saat mulai mendengarkan mic, dan langsung berpindah perangkat secara live ketika dropdown diganti.
  - Engine mikrofon lokal dipindah ke shell bersama (`KSK.avatarMic` di `ksk-ui.js`) dengan loop `setInterval` 40ms, pembatalan race (`_avMicSeq`), fallback resume `AudioContext` saat `suspended`, `autoplay-policy: no-user-gesture-required`, `backgroundThrottling: false`, serta tray keep-alive lintas halaman di `electron/main.js` agar animasi avatar tetap bereaksi ke suara saat pindah tab, pindah halaman menu, bermain game fullscreen, maupun minimize ke system tray.

---

## Yang Baru di v0.0.12

- **Reactive Avatar Studio (`/avatar` & `/obs-avatar.html`)** — Studio PNGTuber & avatar SVG berlapis terintegrasi penuh di dalam aplikasi:
  - **4 Template SVG Starter Siap Pakai** (`Gamer Hoodie Cozy`, `Gamer Hoodie Cowo`, `Kucing Gamer`, `Mascot Cat`) lengkap dengan **6 kustomisasi warna** (`--av-skin`, `--av-hair`, `--av-outfit`, `--av-accent`, `--av-eye`, `--av-outline`).
  - **8 Ekspresi Bawaan + Ekspresi Kustom PNG/WebP/GIF** — Buat tombol ekspresi sendiri (mode *Toggle* atau *Timed*), unggah hingga 4 slot gambar (`idle`, `talk`, `blink`, `shout`), atau cukup 1 gambar `idle` dengan animasi pantul otomatis.
  - **2 Sumber Deteksi Suara** — Pilih **OBS WebSocket (`InputVolumeMeters`, `+~5 MB`)** tanpa membuka perangkat mic ganda atau **Mikrofon Lokal (`+~15 MB`)** dengan Audio Meter Bar real-time, threshold `talk`/`shout`, hysteresis, `holdMs`, auto-blink, dan gerak ringan berbasis GPU.
  - **Reaksi Donasi, Gift & Super Chat Otomatis** — Hubungkan Saweria, SociaBuzz, YouTube Super Chat/Membership, serta TikTok Gift/Follow ke ekspresi avatar (highest-tier match, cooldown, dan antrean prioritas).
  - **Ukuran OBS Tetap (`512×512`) & Kontrol Stream Deck HP LAN** — Width/Height bisa langsung disalin agar avatar tidak terpotong di OBS, dilengkapi kartu `av:*` di Deck View dan tab virtual **Avatar** (`__avatar__`) di Focus Stream Deck Mode HP.
  - **Zero-Overhead Performance Mode** — Default mati (`avatar: false`, **`0 MB` RAM** saat tidak dipakai).
- **Generator Prompt Karakter AI & Import Template SVG Aman** —
  - Modal **Buat pakai AI** di `/avatar` menyediakan prompt siap salin 1-klik (Bahasa Indonesia & Inggris, tanpa API key, `0 MB` RAM) untuk **PNGTuber (1 Gambar)**, **PNGTuber (4 State)**, dan **SVG Berlapis** sesuai kontrak 7 layer Stream Kit AIO.
  - Fitur **Import SVG** & hapus template kustom (`avatar_templates/`, maks 512 KB, validasi 7 layer wajib) dengan sanitasi ketat server-side (menghapus `<script>`, `<foreignObject>`, `on*`, `@import`, `url()`, dan metadata `c2pa`) serta sinkron real-time ke `/obs-avatar.html` (termasuk 2-PC LAN via cookie `ksk_lan`).
- **Pengaturan Perangkat Audio Global (Input & Output)** — Pilih mikrofon default (lengkap dengan live mic test meter) dan speaker/headset (`setSinkId` + tombol tes suara) dari modal **Settings**, otomatis tersinkron ke monitor lokal Soundboard, preview Alert, dan mikrofon lokal Avatar Studio.
- **Perbaikan Salin URL OBS di Electron & Pengerasan Modal CSS** — Memperbaiki izin clipboard (`clipboard-sanitized-write`, `clipboard-write`) dan `speaker-selection` khusus loopback `mainWindow` di Electron (plus fallback `KSK.copyText`), serta mengeraskan `<dialog class="modal">` agar tidak kolaps dan footer modal prompt membungkus rapi di layar mobile `375px`.

---

## Yang Baru di v0.0.11

- **Pinned TikTok Gift Bar Otomatis Ikut Tema (27 Tema)** — Banner gift (`#gift-tray` / `.gift-banner`) di **OBS Chat Overlay** (`/obs-chat.html`) dan **Pratinjau Langsung** (`/live`) kini otomatis menyesuaikan bentuk, font, border, warna, badge combo (`xN`), badge koin, dan progress bar dengan ke-27 tema chat yang dipilih.
- **Tetap Menonjol & `0 MB` RAM Ekstra** — Seluruh penyesuaian menggunakan CSS custom properties (`--gb-*`) di `public/css/chat-themes.css`, tanpa `backdrop-filter`, tanpa beban RAM tambahan, dan **In-Game Chat Overlay** (`/overlay-chat.html`) tetap terkunci di gaya `Bersih` agar nyaman dibaca saat bermain game kompetitif.
- **Detail Khas per Tema** — Misalnya `Tegas` memakai label nama miring berbayang merah-pink, `Karcis` berlubang samping seperti tiket sobek, `Struk` berbingkai putus-putus monospace, `Tempel` bergaris kertas catatan, `Papan` berkapur hijau, `Jemuran` bergaris diagonal bertali, `Paket` dengan selotip merah & barcode, `Radio` bergaya siaran gelap dengan aksen pink-cyan, dan `Paket Data` bergaya terminal monospace.

---

## Yang Baru di v0.0.10

- **6 Tema Original OBS Chat Overlay (Total 27 Tema)** — Menambahkan tema pure-CSS original: **Struk** (struk kasir dengan pinggiran gerigi & barcode donasi), **Karcis** (tiket sobek berlubang samping), **Radio** (siaran radio gelap dengan gelombang suara & `ON AIR`), **Jemuran** (kartu menggantung dengan penjepit kayu & bintang follow), **Paket** (label pengiriman dengan barcode vertikal & selotip `FRAGILE`), dan **Paket Data** (terminal monospace `SYN → ACK` / `[PAYLOAD]`). Tetap `0 MB` RAM ekstra dan tanpa `backdrop-filter`.
- **Filter Kategori & Pratinjau Langsung** — Pemilih tema di `/live` kini menampilkan **Semua (27)** (`Karcis`, `Jemuran`, `Paket` di kategori **Lucu**; `Struk`, `Radio`, `Paket Data` di kategori **Berbingkai**).

---

## Yang Baru di v0.0.9

- **21 Tema OBS Chat Overlay (`public/css/chat-themes.css`)** — Ditambahkan 15 tema pure-CSS baru (`Awan`, `Jelly`, `Kucing`, `Kapur`, `Tempel`, `Renda`, `Rebel`, `Obrolan`, `Retro`, `Novel`, `Neon`, `Tegas`, `Memo`, `Papan`, `Oyen`) lengkap dengan filter kategori (**Simpel**, **Lucu**, **Berbingkai**), panggung **Pratinjau Langsung** (Gelap/Terang), `0 MB` RAM ekstra, dan tanpa `backdrop-filter`.
- **Pinned TikTok Gift Bar (`#gift-tray`)** — Gift TikTok kini tampil di bar khusus di atas chat (tidak lagi bercampur ke arus komentar) lengkap dengan penggabungan combo live (`xN`), badge koin, dan progress bar auto-hide. Riwayat gift lengkap tetap tersimpan di Panel Aktivitas `/live`.
- **In-Game Chat Overlay Simpel & Preset Ukuran OBS (`400×500`)** — Overlay in-game dikunci ke tampilan **Bersih** agar bebas distraksi saat bermain game kompetitif. Di tab **Overlay** (`/live`), tersedia preset ukuran Browser Source OBS (`360×480`, **`400×500 (Rekomendasi)`**, `480×560`, `360×640`) serta tombol **Salin URL OBS**.
- **Mode Hemat RAM (Tahap 1)** — Opsi baru **Matikan Akselerasi GPU** (`disableGpu`) dan **Tutup UI di Tray untuk Hemat RAM** (`unloadWindowOnTray`), serta menu tray **Buka UI di Browser** agar aplikasi lebih ringan saat idle.

---

## Yang Baru di v0.0.8

- **Pengaturan Suara Alert Terpusat (`Pengaturan Suara Alert`)** — Kartu baru di tab **Gift & Alert** (`/live`) dengan **Volume Master Alert (`0–100%`)**, switch **Mute Semua Alert**, toggle **Monitor Lokal di PC** (ikut mendengar suara alert langsung di aplikasi selain OBS `/obs.html`), serta tombol **Hentikan Suara** (menghentikan audio lokal dan `/stop-audio` di OBS secara instan).
- **Tersimpan Instan** — Perubahan Master Volume, Mute, dan Monitor Lokal langsung tersimpan otomatis tanpa harus menunggu klik *Simpan pengaturan*.
- **Volume Per-Alert (`0–100%`) & Tombol Tes/Preview Suara** — Slider volume terpisah dan tombol preview cepat (`Tes`) untuk **TikTok Follow**, **YouTube Super Chat**, **YouTube Membership**, serta **Donasi Saweria/SociaBuzz**. Volume efektif dihitung proporsional (`volumeAlert × masterVolume / 100`).
- **Pemutaran Suara pada Endpoint Tes** — `/api/tiktok/test-follow`, `/api/youtube/test-superchat`, `/api/youtube/test-membership`, dan `/api/donations/test` (mode `local_bridge` atau `playSound: true`) kini ikut memutar suara alert memakai pengaturan volume dan mute aktif.

---

## Yang Baru di v0.0.7

- **Integrasi Donasi Lokal (Saweria & SociaBuzz) dengan Kontrol RAM** — Tab baru **Donasi** di halaman **Live Stream** (`/live`) dengan 3 mode eksklusif per platform: **Mati (`0 MB`)**, **Overlay Resmi (`~60–90 MB`)**, dan **Integrasi Lokal (`~45–65 MB`)**. Default mati di **Performance Mode** (`donations: false`, `0 ms` startup overhead) dan 0 dependency npm baru.
- **Pilihan Tampilan Popup In-Game & Trigger Bertingkat** — Pada mode Integrasi Lokal, pilih **Hemat RAM — Menumpang Chat Overlay (`+0 MB`)**, **Window Popup Terpisah (`+35–50 MB`)**, atau **OBS & Trigger Saja (`+0 MB`)**. Mendukung aturan trigger nominal otomatis (soundboard/media atau aksi OBS WebSocket dengan pemilihan nominal tertinggi yang tidak cooldown).
- **Keamanan Sandbox & Perlindungan URL Overlay** — Window eksternal memakai sandbox ketat (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, allowlist domain HTTPS resmi, proteksi navigasi/redirect, dan mute otomatis pada hidden bridge). URL overlay disimpan terpisah di `donation_settings.json`, disamarkan (`********`), dikecualikan dari backup/restore dan LAN, serta ditulis secara atomik oleh satu proses (`server.js`) agar link tidak tertimpa saat simpan bersamaan.
- **Auto-Reload Link Saweria & SociaBuzz Saat Simpan** — Setiap kali menekan **Simpan pengaturan**, kedua link Saweria dan SociaBuzz otomatis dimuat ulang sehingga tidak perlu klik *Muat Ulang* manual lagi.
- **Sinkronisasi Donasi ke OBS Chat & In-Game Chat Overlay** — Pesan donasi Saweria/SociaBuzz kini tampil penuh di `/obs-chat.html` maupun `/overlay-chat.html` (seluruh 6 tema) saat memilih mode *Hemat RAM*, lengkap dengan badge platform, reconnect sync, dan perbaikan deteksi notifikasi langsung Saweria serta ukuran/scrollbar Overlay Resmi (`640×500`).
- **Timer Auto-Hide & Durasi Fade-Out Independen** — Atur apakah pesan chat di **OBS Chat Overlay** maupun **In-Game Chat Overlay** bertahan selamanya atau menghilang otomatis (`1–300` detik) dengan durasi fade-out yang bisa diatur (`0.1–5` detik).
- **Switch ON/OFF Real-Time untuk Overlay In-Game & Popup Donasi** — Tombol toggle **In-Game Chat Overlay** dan **Popup Donasi** kini berupa switch dengan badge **ON/OFF** yang tersinkronisasi real-time dengan status window Electron (termasuk lewat shortcut `Ctrl+Shift+O` dan `Ctrl+Shift+D`).

---

## Yang Baru di v0.0.6

- **Live Stream Terpadu (TikTok Live + YouTube Live)** — Menu & halaman **TikTok Live** diperbarui menjadi **Live Stream** (`/live`, tetap kompatibel dengan `/tiktok` dan `/tiktok.html`) dengan 1 tampilan terpadu berdampingan: cukup hubungkan TikTok saja, YouTube saja, atau keduanya sekaligus tanpa perlu ganti mode manual.
- **Koneksi YouTube Live Tanpa API Key (`lib/youtube-live.js`)** — Pure-JS tanpa dependency npm tambahan; cukup masukkan `@handle`, URL `/live`, atau `watch?v=...` untuk membaca chat, Super Chat, Membership, dan jumlah penonton secara real-time.
- **Unified Chat Overlay & Badge Platform Otomatis** — Chat TikTok + YouTube otomatis tergabung ke `/obs-chat.html`, `/overlay-chat.html`, dan `/obs-alerts.html` tanpa perlu menambah Browser Source OBS baru. Badge ikon TikTok/YouTube aktif otomatis saat kedua platform tersambung (atau bisa diatur manual).
- **Dukungan Penuh Emoji Chat YouTube** — Emoji Unicode standar (`😊`, `❤️`, dll.) dan emoji custom/bawaan YouTube (seperti `:hand-pink-waving:`) tampil rapi di panel Aktivitas, OBS Chat Overlay, maupun In-Game Overlay dengan allowlist CDN & CSP ketat.
- **Hemat Memori (Zero-Overhead Performance Mode)** — Engine YouTube (`youtube: false`) **default mati** di Performance Mode (0 MB & 0 ms saat startup) dengan tombol aktifkan 1-klik langsung di kartu YouTube dan teardown penuh saat dimatikan.
- **Shared Commands, Per-Platform Anti-Spam & Privasi Avatar** — `!command` dan anti-spam berjalan lintas TikTok & YouTube (terisolasi per `${platform}:${userId}`), foto profil YouTube default mati dengan allowlist CDN resmi YouTube (`yt3.ggpht.com`, `yt3.googleusercontent.com`), serta test otomatis baru `test/multistream.test.js`.

---

## Yang Baru di v0.0.5

- **Integrasi OBS WebSocket (v5) untuk OBS Studio 28+** — Hubungkan langsung ke OBS Studio dari menu **Settings → OBS WebSocket (v5)** untuk berpindah scene (dengan opsi transisi dan durasi), **Toggle Mute Input**, **Toggle Visibilitas Source**, serta **Simpan Replay Buffer** dari PC maupun HP.
- **Indikator Active Tally Dua Arah** — Kartu scene yang sedang tayang otomatis menyala dengan badge **LIVE** real-time, tersinkronisasi dua arah saat scene diubah dari Stream Kit AIO maupun langsung dari aplikasi OBS Studio.
- **Focus Stream Deck Mode (Tampilan Khusus HP / `?focus=1`)** — Saat `deck.html` dibuka dari HP (LAN) atau dengan `?focus=1`, antarmuka otomatis berubah menjadi mode fokus layar penuh tanpa sidebar/topbar desktop:
  - **Compact Tally Header** menampilkan status koneksi OBS, **Active Scene** live, tombol **Screen Wake Lock** (dengan fallback aman di HTTP LAN non-Secure Context), dan tombol **Fullscreen** (otomatis tersembunyi bila tidak didukung browser seperti iOS Safari).
  - **Quick OBS Scene Strip** horizontal ramah sentuhan (`min-height: 60px`), highlight **Active Tally**, dan getar ringan (`navigator.vibrate`).
  - **Grid Responsif & Bottom Tab Bar** otomatis menyesuaikan orientasi **Portrait (3 kolom)** dan **Landscape (5–6 kolom)** lengkap dengan tab virtual **OBS** di jangkauan satu ibu jari.
- **Hemat RAM & CPU (Zero-Memory Overhead)** — Fitur OBS WebSocket **default mati** di **Performance Mode** sehingga modul `obs-websocket-js` tidak dimuat saat startup. Saat toggle dimatikan atau koneksi diputus, timer auto-reconnect berhenti, seluruh event listener dilepas, koneksi diputus, dan endpoint aksi mengembalikan HTTP `503`.
- **Keamanan Kredensial & LAN** — Password OBS disimpan terpisah di `obs_ws_settings.json`, tidak ikut masuk backup/restore `.zip`, dan selalu di-mask menjadi `"********"` pada respons `GET`. Klien LAN hanya diizinkan mengakses `GET /api/obs-ws/state` (tanpa kredensial) dan `POST /api/obs-ws/action`, sedangkan konfigurasi admin tetap khusus PC (`loopback-only`).
- **Kompatibel Keyboard Shortcut & i18n** — Kartu OBS memakai ID `obs:` sehingga dapat dipasang hotkey global maupun lokal tanpa mengubah kontrak shortcut, dilengkapi terjemahan penuh Bahasa Indonesia & Inggris serta suite test otomatis `test/obs-websocket.test.js`.

---

## Perbaikan Patch v0.0.4

- **Navigasi 1-klik K/D · W/L Counter & Tentang** — Saat berada di halaman selain Dashboard (seperti **Deck View**, **Custom Deck**, **Soundboard**, atau **TikTok Live**), klik **K/D · W/L Counter** atau **Tentang** di sidebar kini langsung membuka modalnya dalam **1 klik** (sebelumnya hanya kembali ke Dashboard dulu).

---

## Yang Baru di v0.0.3

- **OBS Likes Overlay (`/obs-likes`)** — Menampilkan tap-tap like penonton di OBS secara rapi dengan batas 5 baris, akumulasi per penonton, antrean saat ramai, serta tombol tes yang terpisah dari statistik live.
- **Baris Penonton Baru Bergabung** — Satu baris tetap di panel Aktivitas, OBS chat overlay, dan overlay in-game (opsi bisa diaktifkan terpisah untuk masing-masing overlay).
- **Foto Profil Penonton Opsional** — Tiga toggle terpisah untuk OBS chat, overlay in-game, dan panel Aktivitas (**default mati** agar hemat RAM dan kuota). Hanya memuat gambar HTTPS dari CDN resmi TikTok; jika gagal atau dimatikan, huruf inisial tetap tampil.
- **Perbaikan Kontras Chat Overlay di Latar Putih** — Chat kini tetap tajam dan mudah dibaca di depan layar/game berwarna putih pada seluruh 6 tema (`bersih`, `gelembung`, `bubble`, `anime`, `pixel`, `cozy`). Slider **Opasitas** mengatur transparansi latar belakang saja agar teks tetap solid.
- **Perbaikan Overlay In-Game** — Mode edit (`Ctrl+Shift+P`) lebih mulus: tarik dari area mana pun untuk menggeser, sudut kanan bawah lebih besar untuk resize, dan posisi/ukuran tersimpan otomatis setelah restart.
- **Koneksi HP Lebih Stabil (Android & iPhone/iOS)** — Modal koneksi HP konsisten di semua halaman, pilihan adapter Wi-Fi, kode pairing **6 digit** (`/pair`) sebagai cadangan QR (mendukung iOS Safari & Add to Home Screen), serta panduan profil jaringan Private & Windows Firewall.
- **Startup Jauh Lebih Cepat & Ringan** — Cold start turun dari `> 21 detik` menjadi rata-rata **`~1,5 detik`** dengan layar loading segera, lazy-load modul berat, ukuran paket lebih ringkas (`84`–`86` file hasil install), serta **thumbnail video otomatis** memakai FFmpeg bawaan.

---

## Fitur Lengkap

| Fitur | Keterangan |
|---|---|
| **Custom Deck** | Upload gambar, GIF, video, dan audio; atur animasi, durasi, posisi, ukuran, crop, dan chroma key |
| **Deck View** | Panel tombol ala Stream Deck untuk memicu meme dan kontrol OBS dengan 1 klik |
| **OBS WebSocket (v5)** | Pindah scene OBS, opsi transisi, toggle mute input, toggle source, simpan replay buffer, dan Active Tally real-time dua arah (default mati di Performance Mode) |
| **Focus Stream Deck Mode** | Tampilan khusus HP layar penuh (otomatis di LAN atau `?focus=1`): Tally Header, Quick Scene Strip, grid 3/5–6 kolom, Bottom Tab Bar, Wake Lock, dan Fullscreen |
| **Soundboard** | Papan efek suara (SFX) dengan pengelompokan tab dan monitor lokal |
| **Live Stream (TikTok + YouTube)** | Multistream TikTok & YouTube tanpa API key, unified chat overlay (6 tema) dengan dukungan emoji, badge platform otomatis, gift/Super Chat/Membership/follow alert, chat commands (`!command`), panel Likes & Top 10 liker, baris bergabung, dan anti-spam per platform |
| **Foto Profil Chat (Opsional)** | Toggle terpisah untuk OBS, in-game, dan panel Aktivitas — default mati, hemat RAM |
| **Reactive Avatar Studio** | Avatar SVG berlapis & PNGTuber reaktif mic/donasi/gift, Generator Prompt AI, Import SVG aman, dan kontrol ekspresi dari Stream Deck HP LAN (default mati di Performance Mode) |
| **Pengaturan Perangkat Audio** | Pilih mikrofon input (live test meter) & speaker/headset output (`setSinkId` + tes suara) di modal Settings |
| **OBS Overlays** | Browser Source terpisah: Meme/Media, Chat, Likes, dan Alert (latar transparan) |
| **In-Game Chat Overlay** | Chat TikTok transparan di atas game tanpa monitor kedua (`Ctrl+Shift+O` tampil/sembunyi, `Ctrl+Shift+P` geser & ubah ukuran) |
| **K/D Counter** | Penghitung Kill/Death/Win/Loss yang otomatis menghasilkan file `.txt` untuk OBS |
| **Kontrol dari HP** | Buka Deck View & Soundboard dari HP Android/iOS melalui QR Code atau kode pairing 6 digit |
| **Keyboard Shortcut** | Picu meme, suara, dan counter langsung dari hotkey global Windows |
| **Performance Mode** | Matikan modul yang tidak dipakai untuk menghemat CPU dan RAM |
| **Backup & Restore** | Ekspor dan pulihkan media serta pengaturan dalam 1 file `.zip` |
| **Bahasa & Tema** | Mendukung Bahasa Indonesia / Inggris dan tampilan Dark / Light |

---

## Setup OBS Studio

Buka **OBS Studio** → tambah **Browser Source** (resolusi disarankan **1920 × 1080**) sesuai kebutuhan:

| Overlay | URL Browser Source |
|---|---|
| Meme / Media | `http://127.0.0.1:3000/obs.html` |
| Chat Overlay | `http://127.0.0.1:3000/obs-chat.html` |
| Likes Overlay | `http://127.0.0.1:3000/obs-likes` |
| Gift & Follow Alert | `http://127.0.0.1:3000/obs-alerts.html` |
| Avatar Reaktif (`512×512`) | `http://127.0.0.1:3000/obs-avatar.html` |

> URL bisa disalin langsung dari dalam aplikasi. Untuk PC streaming kedua di jaringan Wi-Fi/LAN yang sama, gunakan URL ber-token dari menu **Hubungkan ke HP / LAN**.

---

## Kontrol dari HP (Android & iPhone/iOS)

1. Pastikan HP dan PC terhubung ke **Wi-Fi yang sama** dan profil jaringan Windows disetel ke **Private** (bukan Public).
2. Di Stream Kit AIO, klik menu **Hubungkan ke HP** lalu aktifkan **Akses HP (LAN)**.
3. **Scan QR Code** dari kamera HP, atau buka alamat `/pair` yang tampil lalu masukkan **kode 6 digit** (cocok untuk iPhone **Add to Home Screen**).
4. Jika koneksi diblokir oleh firewall saat memakai file `.exe`, izinkan **Stream Kit AIO** **hanya pada profil Private** di Windows Firewall.

---

## Kebutuhan Sistem & Performa

- **Sistem Operasi:** Windows 10 / 11 (64-bit)
- **Waktu startup (hasil ukur pasca-R5):** `~1,1 – 1,7 detik` (rata-rata `~1,45 detik`) setelah restart Windows
- **Penggunaan RAM (Private Memory terukur):**
  - Idle (overlay mati): `~271 MiB`
  - Live ramai (`1.217` penonton) + overlay in-game + foto profil + bergabung aktif: `~376 MiB` (`~3,1%` CPU sistem)
- **Ukuran installer:** `~97 MiB`

Untuk menghemat resource di PC berspesifikasi rendah, buka **Settings → Performance Mode** dan biarkan toggle foto profil mati saat tidak diperlukan.

---

## Lisensi & Notis Pihak Ketiga

Aplikasi ini menyertakan binary **FFmpeg** (`ffmpeg-static`, lisensi **GPL-3.0-or-later**) untuk pembuatan thumbnail video otomatis secara lokal. Detail lengkap notis pihak ketiga disertakan bersama installer dalam file `THIRD_PARTY_NOTICES.txt` dan `FFMPEG-LICENSE.txt`.

---

## Untuk Developer

### Jalankan lewat `start.bat`
1. Install [Node.js LTS](https://nodejs.org/).
2. Clone/download repository ini, lalu double-click `start.bat`.

### Jalankan & Uji Manual via Terminal
```bash
npm install
npm start       # Menjalankan server lokal
npm run electron # Menjalankan aplikasi desktop Electron
npm test        # Menjalankan seluruh test suite
npm run build   # Build installer Windows (.exe) ke folder dist/
```

---

## Feedback, Saran & Lapor Bug

Punya ide fitur baru, masukan, atau menemukan bug? Kirim langsung lewat formulir berikut:

- [**Kirim Feedback, Saran & Laporan Bug**](https://tally.so/r/Z9lNKa)

*(Tombol ini juga tersedia langsung di sidebar, footer Dashboard, dan menu Tentang di dalam aplikasi.)*

---

## Credits

Based on [Kurohiko Stream Kit AIO](https://github.com/Kurohiko-id/Kurohiko-Stream-kit-AIO) by [Kurohiko](https://github.com/Kurohiko-id).
Developed by [abyanarif](https://github.com/abyanarif).
