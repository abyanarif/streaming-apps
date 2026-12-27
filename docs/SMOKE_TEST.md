# Smoke Test — Stream Kit AIO

Daftar lengkap seluruh fitur per halaman (termasuk `customdeck.html` yang belum tercantum di `APP_CONTEXT.md`) beserta langkah uji manual untuk memastikan tidak ada regresi selama proses redesign.

---

## Persiapan Uji (Wajib: Folder Data Sementara)

Jangan gunakan folder data asli project atau `%APPDATA%`. Jalankan server dengan folder sementara:

### PowerShell (mode standalone `npm start`)
```powershell
$tmp = New-Item -ItemType Directory -Path "$env:TEMP\ksk-smoke-$(Get-Random)"
$env:ELECTRON = "1"
$env:USER_DATA_DIR = $tmp.FullName
$env:ASSETS_DIR_OVERRIDE = Join-Path $tmp.FullName "assets"
npm start
```
Buka `http://127.0.0.1:3000`. Untuk menguji tampilan overlay secara bersamaan, buka `/obs.html`, `/obs-chat.html`, dan `/obs-alerts.html` di tab/jendela terpisah.

Setelah selesai: hentikan server (`Ctrl+C`) dan hapus folder sementara `$tmp`.

### Checklist File Sampel (di folder `$tmp\assets` atau lewat upload)
- 1 gambar (`.png` / `.jpg` / `.gif` / `.webp`)
- 1 video pendek (`.mp4` / `.webm`, opsional 1 video green screen untuk uji chroma key)
- 2 audio pendek (`.mp3` / `.wav` / `.ogg`, salah satunya untuk companion audio / follow alert)

---

## 0. Komponen Bersama — Sidebar, i18n & Topbar (`ksk-ui.js`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Buka/tutup sidebar | Klik tombol hamburger (burger) di topbar → klik area gelap (`#dmask`) atau tombol `✕` di sidebar | Sidebar terbuka halus dan tertutup kembali |
| Navigasi antar halaman | Klik tiap link: Dashboard (`/`), Custom Deck (`/customdeck.html`), Deck View (`/deck.html`), Soundboard (`/soundboard.html`), TikTok Live (`/tiktok.html`) | Halaman terbuka dan item menu aktif ter-highlight |
| Route shortcut server | Akses `/customdeck`, `/soundboard`, `/tiktok` tanpa `.html` | Masing-masing memuat halaman yang benar |
| Menu khusus Dashboard | Di `/`, cek muncul `Hubungkan ke HP` dan `K/D · W/L Counter` serta `About`; di halaman lain `K/D · W/L Counter` & `About` mengarah ke `/` | Sesuai halaman aktif |
| Ganti bahasa (`id` ↔ `en`) | Klik `🇮🇩 Indonesia` dan `🇬🇧 English` di bagian bawah sidebar lalu refresh | Label sidebar berubah dan tersimpan di `localStorage` (`ksk_lang`) |
| Status koneksi Socket.IO | Cek titik status di topbar saat server aktif, lalu matikan server sementara | Titik aktif/nonaktif sesuai status koneksi |

---

## 1. Dashboard — `public/index.html` (`/`)

### Statistik & Status
| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Total Memes, Storage Used, Total Trigger | Buka `/` dengan media sampel dan lakukan 1 trigger dari deck/customdeck | Angka file, ukuran (`KB`/`MB`), dan `Total Trigger` ter-update |
| Live URL chip & copy | Cek alamat `IP:3000` di topbar dan klik ikon copy | URL tersalin ke clipboard dan muncul toast |
| OBS URL dropdown | Klik tombol `OBS URL` di topbar → klik tiap item (`Meme Overlay`, `Chat Overlay`, `Gift & Follow Alerts`) → klik di luar dropdown | Dropdown tampil dengan 3 URL (`/obs.html`, `/obs-chat.html`, `/obs-alerts.html`), klik menyalin URL, klik di luar menutup dropdown |
| TikTok Quick Status panel | Buka `/` saat TikTok offline; ubah status via connect atau uji panel saat perf toggle TikTok OFF | Panel menampilkan status Offline/Live, tombol `Control Panel`, `Quick Connect`/`Disconnect`, dan tersembunyi saat TikTok dimatikan di Performance Mode |

### Navigasi Kartu & Modal
| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Mulai di Sini (Onboarding modal) | Klik tombol `Mulai di Sini` → baca daftar fitur → klik `✕` atau backdrop | Modal terbuka/tertutup menampilkan ringkasan 10 fitur |
| Tools Utama cards | Klik tiap kartu: Custom Deck, Deck View, Connect to Phone, Soundboard, TikTok Live | Navigasi atau modal sesuai kartu |
| Connect to Phone (QR modal) | Klik `Connect to Phone` → cek URL `/deck.html` → klik `Copy URL` → `Close` | Modal menampilkan URL LAN `/deck.html` dan tombol copy bekerja *(cek catatan bug QR di bawah)* |
| K/D · W/L Counter modal | Klik `K/D · W/L Counter` → coba submit nama kosong → buat counter `Ranked Solo` → klik copy path → klik buka folder (Electron) → hapus counter | Validasi nama kosong muncul, counter tersimpan di `counters.json` & `assets/text/Ranked_Solo.txt`, bisa dihapus dengan konfirmasi |
| Setup Shortcut modal | Klik `Setup Shortcut` → toggle ON/OFF shortcut → klik `LUNCURKAN DECK VIEW` → tutup `✕` | State `shortcuts_enabled` berubah, tersinkron lewat `BroadcastChannel('ksk')` dan Electron IPC bila tersedia |
| In-Game Chat Overlay card | Klik `In-Game Chat Overlay` di mode browser vs Electron | Di browser tampil toast informasi hanya mode Electron; di Electron men-toggle overlay |
| Setup Guide modal | Klik `Setup Guide` → klik tiap accordion (`TikTok Live`, `OBS Overlay`, `In-Game Chat Overlay`, `Soundboard`, `Chat Commands & Gift Triggers`) → klik URL contoh untuk copy | Tiap accordion expand/collapse dan URL tersalin |
| Best OBS Plugins card | Klik `Best OBS Plugins` | Saat ini menampilkan toast `Coming soon — Best OBS Plugins` |
| About modal | Klik `About` di support bar atau sidebar → tutup `✕` / backdrop | Modal credit & daftar fitur terbuka dan tertutup |

### Settings Modal
| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Folder Assets | Buka ikon gear di topbar → cek path saat ini → klik `Pilih Folder Baru` | Di browser menampilkan toast khusus Electron; di Electron membuka dialog pilih folder & menyimpan `config.json` |
| Backup (`.zip`) | Klik `⬇ Backup` | File `KSK-Backup-*.zip` terunduh berisi `config/`, `assets/`, `thumbs/` |
| Restore (`.zip`) | Klik `⬆ Restore` → pilih file backup `.zip` → konfirmasi | Server mengembalikan file config/assets/thumbs, status sukses muncul, halaman reload |
| Performance Mode toggles | Toggle `TikTok Live`, `In-Game Chat Overlay`, `Keyboard Shortcuts`, `Auto Thumbnails` | Estimasi RAM berubah, tersimpan di `localStorage` & `POST /api/perf-settings`, kartu TikTok/Overlay ikut nonaktif bila dimatikan |

---

## 2. Custom Deck — `public/customdeck.html` (`/customdeck.html`, `/customdeck`)

> Halaman ini tidak terdokumentasi di `APP_CONTEXT.md`, tetapi menjadi pusat upload dan konfigurasi seluruh media overlay.

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Topbar & navigasi | Klik `HOME`, `CUSTOM`, `DECK`, dropdown `OBS` (`Open Overlay`, `Copy OBS URL`), tombol `📱 PHONE` | Navigasi bekerja, tab OBS baru membuka `/obs.html`, QR modal HP menampilkan QR & URL `/deck.html` |
| Upload file (klik & drag-and-drop) | Klik upload zone pilih gambar/video/audio; lalu tarik file ke upload zone | File ter-upload via `POST /upload`, daftar media refresh, modal konfigurasi otomatis terbuka untuk file pertama |
| Pencarian & filter tipe | Ketik kata kunci di search box; klik `ALL`, `IMG`, `VID`, `AUD` | Grid dan counter jumlah file (`N files`) terfilter sesuai nama/displayName dan tipe |
| Card grid & status | Amati card belum dikonfigurasi (garis putus-putus + `tap to configure`), badge tipe (`IMAGE`/`VIDEO`/`AUDIO`), klik card untuk trigger | Event `show-media` terkirim ke `/obs.html`, badge `● LIVE` aktif pada card terakhir, toast muncul |
| Hapus file | Hover card → klik `✕` → batal dulu, lalu ulangi & konfirmasi | File di `assets/`, thumbnail di `thumbs/`, dan entri di `meta.json` terhapus |
| Edit modal — Display Name | Hover card → klik `⚙` → isi `Display Name` → `Save` | Label card berubah dan tersimpan di `meta.json` |
| Edit modal — Video Thumbnail picker | Buka modal file video → geser scrubber slider → `Use this frame` → `Save`; coba juga `Remove` | Frame tersimpan sebagai `thumbnailData` dan muncul di card & canvas preview |
| Edit modal — Audio Thumbnail | Buka modal file audio → uji mode `Text / Emoji` (maks 5 karakter) dan mode `Image` (upload + hapus) → `Save` | Thumbnail audio tampil di grid Custom Deck dan Deck View |
| Accordion: Animasi | Pilih `Appear` (9 opsi), `Disappear` (8 opsi), atur `Appear Speed`, `Disappear Speed`, `Durasi` (khusus gambar; tersembunyi untuk video) | Summary accordion ter-update; saat `Play`/trigger, animasi di `/obs.html` mengikuti nilai |
| Accordion: Posisi & Ukuran | Ubah W/H dengan `🔗` lock aspect ratio ON/OFF; klik `↺ reset`; drag kotak preview di canvas 1920×1080; resize lewat 8 handle (`nw/n/ne/e/se/s/sw/w`); klik 9 tombol snap (`tl`..`br`) | Koordinat `X/Y/W/H` berubah akurat, boleh di luar canvas saat geser bebas, summary ter-update |
| Crop Mode (di canvas posisi) | Klik ikon `✂` → geser handle crop (`n/e/s/w/nw/ne/se/sw`) → klik `✂` lagi → `Save` → trigger ke `/obs.html` | Preview dan output OBS terpotong sesuai `clip-path: inset(...)` |
| Accordion: Audio | Ubah slider `Volume` (0–100%); untuk gambar/video pilih `Play Sound Together` (companion audio) | Volume dan companion audio tersimpan; ikut berbunyi saat di-trigger di `/obs.html` |
| Accordion: Chroma Key | Untuk video green screen, aktifkan toggle → klik area warna pada preview video atau ubah color picker → atur `Sensitivity` dan `Edge Blend` → `Save` → trigger ke `/obs.html` | Warna key ter-pick, background hijau hilang pada canvas chroma di `/obs.html` |
| Play preview & Save/Cancel | Klik `▶ Play` tanpa menyimpan, lalu `Cancel`; ulangi dan klik `Save` | `Play` mengirim config saat ini ke `/obs.html`, `Save` menyimpan ke `POST /api/media/:filename/settings` |

---

## 3. Deck View — `public/deck.html` (`/deck.html`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Topbar & OBS dropdown | Cek tombol `HOME`, `CUSTOM`, `DECK`, dropdown `OBS` (`Open Overlay`, `Copy OBS URL`) | Navigasi dan salin URL `/obs.html` berjalan |
| Trigger media | Klik card gambar/video/audio | Mengirim `POST /trigger` beserta `settings` file; border `● LIVE` pindah ke card aktif |
| Pencarian | Ketik nama/displayName di kotak `Search...` | Grid terfilter |
| Edit Mode & Drag-and-drop | Klik `✏️` → bar merah `EDITOR MODE` muncul → seret card untuk ubah urutan di tab `All` dan di tab custom → klik `✓ DONE` | Urutan tersimpan di `deck_settings.json` (`globalOrder` / `tab.items`) dan tetap sama setelah reload |
| Tab custom (CRUD) | Klik `＋` → isi nama (maks 6 karakter, emoji boleh) → pilih counter opsional → pilih meme → `Save Tab`; masuk Edit Mode → klik `⚙` pada tab untuk edit → coba `Delete` | Tab muncul, bisa diubah, dan dihapus |
| Settings modal — Grid Size | Klik `⚙` → hover & klik ukuran grid (8×6 picker) | Kolom grid langsung berubah dan tersimpan di `deck_settings.json` |
| Settings modal — Hide "All" tab | Toggle `Hide "All" tab` ON/OFF | Tab `All` disembunyikan dan aktif berpindah ke tab custom pertama |
| Settings modal — Hide menu on mobile | Toggle ON lalu buka di layar ≤640px; tahan 3 detik di area kosong | Topbar/search/tombol tambah tab tersembunyi; long-press 3 detik membuka Settings |
| Settings modal — Shortcut toggles | Toggle `Tampilkan shortcut di card` dan `Aktifkan keyboard shortcut` | Label card berganti menjadi badge shortcut; visibilitas tombol `⌨` dan sinkronisasi shortcut ikut berubah |
| Shortcut Mode (card, tab, counter) | Aktifkan keyboard shortcut → klik `⌨` (bar biru `SHORTCUT MODE`) → klik ikon `⌨` di card → pilih modifier (`Ctrl`/`Alt`/`Shift`) + key (`A–Z`, `0–9`/`NumPad`, `F1–F24`) → uji peringatan bentrok → simpan | Shortcut tersimpan di `deck_settings.json`, menekan tombol memicu meme/tab/counter (`Ctrl+Shift` dll.) di browser dan via Electron `registerShortcuts` |
| Counter widget (tap, hold, reset) | Buka tab yang punya counter → tap singkat (+1) → tahan 3–5 detik (-1, bar amber) → tahan ≥5 detik (reset 0, bar merah) | Nilai file `assets/text/*.txt` berubah atomic lewat `POST /api/counters/:filename/op` dan sinkron lewat event `counter-updated` |
| Edit Counter (warna & shortcut) | Masuk Edit Mode atau Shortcut Mode → klik `⚙` pada counter → pilih preset warna atau custom hex → atur shortcut `+1`, `-1`, `Reset` → `Simpan` | Warna & shortcut counter tersimpan di `deck_settings.json` |
| Real-time sync multi-client | Buka `/deck.html` di 2 tab browser → ubah grid/tab/counter di tab 1 | Tab 2 ikut ter-update lewat `deck-settings-updated` dan `counter-updated` |
| Wake Lock | Buka di browser yang mendukung `navigator.wakeLock` lalu pindah tab dan kembali | Tidak error dan me-request ulang wake lock saat visible |

---

## 4. Soundboard — `public/soundboard.html` (`/soundboard.html`, `/soundboard`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Filter hanya file audio | Buka `/soundboard.html` saat `assets/` berisi gambar, video, dan audio | Hanya `.mp3`, `.wav`, `.ogg` yang muncul (atau empty state dengan tautan ke Custom Deck bila kosong) |
| Putar suara & Stop | Klik tombol suara; cek indikator animasi `playing`; klik `⏹ Stop` | Audio berbunyi lokal (bila Monitor ON) dan mengirim `POST /trigger`; `Stop` menghentikan audio lokal dan mengirim `POST /stop-audio` ke OBS |
| Global Volume slider | Geser slider volume 0–100% lalu putar suara | Volume akhir = `buttonVolume × globalVolume / 100`, tersimpan di `soundboard_settings.json` |
| Monitor toggle | Klik `Monitor` menjadi OFF lalu klik tombol suara | Audio tidak berbunyi lokal tetapi tetap mengirim `POST /trigger` ke OBS |
| Pencarian | Ketik nama/label di `Search sounds...` | Grid terfilter |
| Group Tabs (CRUD) | Klik `＋` → isi nama (maks 10 char) → pilih suara → `Save Group`; aktifkan `✏️` Edit Mode → klik `⚙` edit / `✕` hapus | Tab group tersimpan di `soundboard_settings.json` |
| Edit Sound button | Aktifkan `✏️` Edit Mode → klik `⚙` pada tombol → ubah Emoji/Icon, Label, Volume, Warna preset/custom → `Save` | Tampilan & volume tombol berubah dan tersimpan |
| Drag-and-drop reorder | Di Edit Mode, seret tombol suara ke posisi lain (baik di `All` maupun di dalam group) | Urutan tersimpan di `order` / `group.items` |
| Soundboard Settings (Grid Size) | Klik `⚙` → pilih ukuran di grid picker 8×6 | Jumlah kolom grid berubah dan tersimpan |
| Auto-refresh file baru | Upload audio baru dari tab `/customdeck.html` → tunggu ~5 detik | Tombol audio baru otomatis muncul di `/soundboard.html` |

---

## 5. TikTok Live — `public/tiktok.html` (`/tiktok.html`, `/tiktok`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Connect / Disconnect | Isi username → uji input kosong → klik `Connect` (akun sedang live untuk tes nyata; akun offline untuk tes error) → klik `Disconnect` | Error validasi/gagal koneksi muncul jelas; saat live pill berubah `LIVE` + jumlah viewers |
| Gift Triggers | Klik `+ Tambah Gift Mapping` → isi `Rose` & pilih target media → `Simpan Semua Settings` → hapus baris dengan `✕` → klik `▶ Test Gift Alert` | Mapping tersimpan di `tiktok_settings.json` (`gifts`); event `tiktok-gift` muncul di Event Log, `/obs-chat.html`, `/obs-alerts.html`, `/overlay-chat.html` |
| Follow Alert | Toggle aktif/nonaktif, pilih `Sound Alert`, ubah pesan berisi `{user}`, `Simpan Semua Settings`, klik `▶ Test Follow Alert` | Settings tersimpan; event `tiktok-follow-alert` muncul di `/obs-chat.html`, `/obs-alerts.html`, dan `/overlay-chat.html` *(lihat catatan baseline terkait Event Log)* |
| Chat Overlay settings & 6 Tema | Toggle `Tampilkan di OBS`, klik tiap tema (`Bersih`, `Gelembung`, `Bubble`, `Anime`, `Pixel`, `Cozy`), ubah `Max Pesan`, `Font Size`, `Opacity`, `Simpan Semua Settings`, klik `▶ Test Chat Message` | Event `tiktok-settings-updated` memperbarui `/obs-chat.html` dan `/overlay-chat.html` secara langsung; pesan tes tampil |
| Spam Guard | Toggle aktif/nonaktif, ubah `Cooldown (detik)` & `Max trigger / menit`, `Simpan Semua Settings` | Nilai tersimpan dalam `cooldownMs` & `maxPerMinute` |
| In-Game Chat Overlay controls | Klik `Toggle Overlay`, `Edit Mode`, ubah `Opacity` & `Font Size`, `Simpan Semua Settings` | Di browser menampilkan toast khusus Electron; di Electron memanggil IPC overlay dan mengirim `tiktok-settings-updated` |
| Collapsible cards | Klik header tiap card (`Gift Triggers`, `Follow Alert`, `Chat Overlay`, `Spam Guard`, `In-Game Chat Overlay`) | Body collapse/expand dan panah berputar |
| Event Log & Filter | Kirim test chat/gift → klik tab filter `Semua`, `Gift`, `Follow` → klik `Clear` | Log tersaring sesuai `data-type`, batas maks 200 item, status & viewers di footer ter-update |

---

## 6. OBS Meme/Media Overlay — `public/obs.html` (`/obs.html`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Latar transparan & skala stage 1920×1080 | Buka `/obs.html` di viewport kecil dan besar (atau OBS Browser Source 1920×1080) | Latar transparan, `#stage` tetap proporsional 16:9 terpusat |
| Tampil gambar + animasi + durasi | Trigger gambar dari `/customdeck.html` atau `POST /trigger` | Muncul sesuai `posX/posY/maxW/maxH`, animasi masuk/keluar sesuai, hilang setelah `duration` detik |
| Tampil video + onended | Trigger video dengan `duration: 0` | Video berputar sesuai volume dan otomatis hilang dengan animasi keluar saat selesai |
| Audio & Companion Audio | Trigger file audio dan gambar/video yang punya `companionAudio` | Audio berbunyi pada volume yang sesuai; `POST /stop-audio` menghentikan suara |
| Crop (`clip-path`) | Trigger gambar/video yang memiliki nilai crop > 0 | Bagian ter-crop tidak tampil |
| Chroma Key | Trigger video dengan `chromaKey: true` | Canvas memproses penghapusan warna sesuai `chromaColor`, `chromaSens`, `chromaBlend` tanpa glitch awal |
| Manual hide & Queue mode | Trigger gambar durasi 0 lalu `POST /hide`; uji trigger kedua dengan `queueMode: true` | `hide-media` menyembunyikan media; `queueMode` mengantrekan media kedua setelah media pertama keluar |

---

## 7. OBS Chat Overlay — `public/obs-chat.html` (`/obs-chat.html`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| 6 tema visual | Dari `/tiktok.html` pilih satu per satu: `bersih`, `gelembung`, `bubble`, `anime`, `pixel`, `cozy` lalu simpan | `data-theme` berubah real-time tanpa reload |
| Opacity, fontSize, maxMessages, enabled | Ubah nilai di `/tiktok.html` lalu kirim beberapa test chat | Tampilan langsung berubah, jumlah pesan tidak melebihi `maxMessages`; bila `enabled: false` pesan baru tidak ditambahkan |
| Event `tiktok-chat`, `tiktok-gift`, `tiktok-follow-alert` | Klik 3 tombol test di `/tiktok.html` | Pesan chat, gift (streak intermediate diabaikan), dan follow tampil dengan tag/warna sesuai tema |
| Escaping teks | Kirim chat simulasi berisi HTML/script (mis. `<b>uji</b>`) melalui Socket/API test | Teks `user` dan `comment` tampil sebagai teks polos, tidak mengeksekusi HTML |

---

## 8. OBS Alerts Overlay — `public/obs-alerts.html` (`/obs-alerts.html`)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Gift alert | Klik `Test Gift Alert` di `/tiktok.html` | Kotak alert border amber tampil di tengah layar selama ~5 detik lalu fade out |
| Follow alert | Klik `Test Follow Alert` di `/tiktok.html` | Kotak alert border hijau tampil menampilkan nama & pesan lalu fade out |
| Streak gift intermediate | Emit `tiktok-gift` dengan `repeatCount: 3, repeatEnd: false` | Alert belum muncul sampai `repeatEnd: true` |
| Alert beruntun | Kirim 2 alert dalam <5 detik | Perilaku saat ini: alert baru menggantikan alert lama (antrean belum diimplementasikan — sesuai catatan baseline) |

---

## 9. In-Game Chat Overlay — `public/overlay-chat.html` (`/overlay-chat.html`, Electron)

| Fitur | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| Toggle window (`Ctrl+Shift+O` / tray) | Di Electron, tekan `Ctrl+Shift+O` atau klik menu tray `Chat Overlay` | Window transparan always-on-top muncul/tutup; klik menembus ke jendela di belakangnya (click-through) |
| Edit mode (`Ctrl+Shift+P`) | Tekan `Ctrl+Shift+P` → seret header & resize sudut kanan bawah → tekan `Ctrl+Shift+P` lagi | Border kuning & badge edit muncul, window bisa digeser/resize; setelah keluar kembali click-through |
| Sinkron tema & setting | Ubah tema/opacity/fontSize di `/tiktok.html` → simpan | Overlay langsung menyesuaikan tema, opacity, font size |
| Event & header status | Kirim test chat/gift/follow dan pantau `tiktok-status`/`tiktok-viewers` | Header dot/teks berubah, pesan muncul (maks 30 baris hardcoded) |
| Perf toggle | Matikan `In-Game Chat Overlay` di Settings → restart Electron | Shortcut overlay dan pembukaan window overlay diblokir |

---

## 10. Server API, Backup/Restore & Electron Shell

| Area | Langkah Uji | Hasil Diharapkan |
|---|---|---|
| `GET /api/config`, `/api/local-ip`, `/api/stats`, `/api/media`, `/api/counters`, `/api/tiktok/status` | Akses dengan `curl` / `Invoke-RestMethod` saat server jalan di folder sementara | Semua mengembalikan JSON valid dengan status 200 |
| `POST /api/counters/:filename/op` | Buat counter → panggil `op: "inc"`, `"inc"`, `"dec"`, `"reset"` → coba `op: "invalid"` | Nilai berubah `0 → 1 → 2 → 1 → 0`, op invalid mengembalikan 400 |
| `POST /api/tiktok/connect` saat perf TikTok OFF | Set `perf_settings.json` `tiktok: false` → panggil connect | Diblokir server dengan pesan `TikTok Live dimatikan di Performance Settings` |
| Electron single instance & tray | Jalankan 2 instance Electron; cek tray menu (`Dashboard`, `Deck View`, `Shortcut ON/OFF`, `Chat Overlay`, `Lihat Log`, `Folder Data`, `Folder Counter`, `Quit`) | Instance ke-2 memfokuskan window pertama; seluruh menu tray bekerja |

---

## Catatan Ketidaksesuaian & Bug Baseline (Ditemukan Saat Audit Source)

Item di bawah **belum diubah** pada tahap ini dan dicatat agar penguji tidak salah mengira sebagai regresi redesign:

1. **`public/index.html` — `#feedback-modal` tidak ada:** `document.getElementById('feedback-modal').addEventListener(...)` melempar `TypeError` saat script dieksekusi karena elemen modal tidak ada di DOM, sehingga fungsi di bawahnya dalam tag `<script>` yang sama (`openCounterFolder`, `openSettings`, `doBackup`, `doRestore`, dll.) berisiko tidak terdaftar.
2. **`public/index.html` — Library QRCode tidak dimuat:** `openConnect()` memanggil `new QRCode(...)`, tetapi `<script>` `qrcode.min.js` tidak disertakan (berbeda dengan `customdeck.html` yang memuat dari CDN).
3. **`public/index.html` — Duplikasi & mismatch minor:** `copyCounterPath` didefinisikan dua kali; listener `tiktok-viewers` membaca `d.viewerCount` padahal server mengirim `{ count }`; `loadPerfUI()` hanya membaca `localStorage` bukan `/api/perf-settings`; Setup Guide masih menyebut 1 URL `/obs.html` untuk semua overlay; `openBestPlugins()` masih stub toast.
4. **`public/tiktok.html` vs `APP_CONTEXT.md` & `server.js`:** UI **Chat Commands** (`!command`) tidak ada di working tree `tiktok.html` saat ini (meski `S.commands` tetap dipertahankan saat save dan `server.js` tetap memproses `!command`). Selain itu `Test Follow Alert` meng-emit `tiktok-follow-alert` yang tidak didengarkan oleh Event Log di `tiktok.html` (hanya `tiktok-follow`), dan topbar `tiktok.html` belum memiliki dropdown URL OBS.
5. **`public/deck.html`:** `loadCounters()` mereferensikan variabel `selectedCounterVal` (seharusnya `selectedCounters`); `saveTab()` memanggil `Date.now()` dua kali saat membuat tab baru sehingga ID `tabShortcuts` bisa meleset 1 ms dari `tab.id`; `clearThumbCache()` tidak dipanggil dari UI; dropdown OBS hanya memuat `/obs.html`.
6. **`public/obs-alerts.html`:** Alert baru menggantikan alert lama (belum ada antrean/queue seperti target di `DESIGN.md`).
7. **`public/overlay-chat.html` & `electron/main.js`:** `loadOverlayBounds()`/`saveOverlayBounds()` membaca/menulis `tiktok_settings.json` di `path.dirname(require.main.filename)` bukan `USER_DATA`, sehingga berbeda lokasi dengan `server.js` di mode Electron. Batas `maxMsg` di `overlay-chat.html` masih hardcoded `30`.
8. **`electron/main.js` vs `server.js`:** Shortcut global di `index.html` meng-update counter lewat GET+POST `/value` (non-atomic), berbeda dengan `deck.html` yang memakai `/op`.
9. **`server.js`:** Event `play-sound` di `APP_CONTEXT.md` tidak ada (sebenarnya `show-media`). Deteksi `ffmpeg` memakai binary sistem (`execFileSync('ffmpeg', ...)`), belum memakai package `ffmpeg-static`. Route `/customdeck`, `/soundboard`, `/tiktok` memakai `__dirname`, bukan `APP_PATH`.
10. **`ksk-ui.js`:** Tombol bahasa nonaktif memakai `var(--s3)` yang tidak didefinisikan di `index.html` dan `tiktok.html`. Sebagian besar halaman belum memiliki atribut `data-i18n`, sehingga pergantian bahasa baru mengubah sidebar.
11. **`public/obs-chat.html` & `public/overlay-chat.html`:** Huruf inisial avatar (`initial`) belum di-escape saat disisipkan ke `innerHTML` (catatan penting untuk tahap keamanan).
12. **Dependensi eksternal CDN:** `index.html` memuat Tailwind CDN dan Google Fonts; `customdeck.html` memuat `qrcodejs` dari CDN; beberapa halaman lain memuat Google Fonts (perlu dilokalkan pada tahap redesign sesuai `DESIGN.md`).
