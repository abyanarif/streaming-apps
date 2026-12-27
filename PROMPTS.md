# Prompt Bertahap: Keamanan + Redesign Stream Kit AIO

Untuk AI coding agent yang bisa membaca file dan menjalankan terminal (Claude Code, Cursor, dan sejenisnya).

**Cara pakai**
1. Taruh `DESIGN.md` dan `APP_CONTEXT.md` di root repo, lalu commit.
2. Jalankan satu prompt per sesi, urut. Lanjut hanya jika semua kriteria "Selesai jika" lolos, lalu commit.
3. Agent ini punya akses nyata ke sistem. Baca batasannya dan review diff sebelum commit.

Temuan keamanan berasal dari pembacaan kode commit `366fc50` dan `npm audit`; eksploitnya belum saya jalankan.

---

## Prompt 0: Persiapan

```
Baca APP_CONTEXT.md, DESIGN.md, dan seluruh source (kecuali node_modules, assets).
Jangan ubah kode aplikasi pada tahap ini.

1. Buat branch `redesign`.
2. Buat AGENTS.md berisi aturan untuk semua tahap:
   - Stack tetap Electron + Express + Socket.IO + Vanilla JS.
   - Nama API, event Socket.IO, dan format file settings dipertahankan,
     kecuali prompt keamanan secara eksplisit mengubah perilakunya.
   - Kerjakan hanya cakupan tahap ini. Tanya dulu sebelum menghapus file,
     menambah dependency, atau menaikkan versi mayor.
   - Uji dengan folder data sementara, jangan data asli pengguna.
   - Tutup tiap tahap dengan: file berubah, cara verifikasi, hasil verifikasi,
     dan hal yang belum bisa diuji. Jangan mengaku lolos tanpa menjalankannya.
3. Buat docs/SMOKE_TEST.md: daftar semua fitur per halaman (termasuk
   customdeck.html yang tidak ada di APP_CONTEXT.md) dengan langkah uji.

Selesai jika: kedua file ada, dan `npm start` berjalan tanpa error.
```

## Prompt 1: Celah kritis di server

```
Ikuti AGENTS.md. Perbaiki server.js. Tulis test (node:test) yang GAGAL dulu
untuk tiap celah, baru perbaiki.

1. Zip Slip di POST /api/restore: entry `assets/../..` dan `thumbs/../..`
   bisa menulis file di luar folder tujuan.
2. Path traversal di DELETE /api/media/:filename, GET /api/thumb/:filename,
   dan POST /api/media/:filename/settings (ada decodeURIComponent tambahan
   sehingga `%2F` lolos).
3. POST /upload menerima semua ekstensi (termasuk .html/.svg) yang lalu
   disajikan dari origin aplikasi lewat /assets, dan bisa menimpa file.

Solusi:
- Satu helper safeJoin(base, name) berbasis path.resolve, menolak hasil di
  luar base. Pakai di semua akses file dari input pengguna.
- Allowlist ekstensi (sama dengan /api/media), di-filter multer.
  File bernama sama diberi suffix, tidak ditimpa.
- /assets mengirim X-Content-Type-Options: nosniff dan hanya menyajikan
  ekstensi media serta .txt counter.
- Restore: validasi semua entry sebelum menulis, batasi jumlah file dan total
  ukuran hasil ekstrak, validasi JSON config.

Selesai jika: semua test lolos; upload, hapus, thumbnail, counter, backup,
dan restore normal tetap berfungsi.
```

## Prompt 2: Akses jaringan

```
Ikuti AGENTS.md. Saat ini server listen di 0.0.0.0 tanpa autentikasi:
siapa pun di WiFi yang sama bisa upload, hapus, restore, dan mengunduh backup.
Website yang dibuka di browser juga bisa mengirim request ke localhost (CSRF).

Tulis dulu rencana singkat dan tunggu persetujuan saya. Kebutuhannya:
- Default listen 127.0.0.1.
- "Akses dari HP / PC lain" adalah toggle di Settings, default mati.
- Saat aktif, klien non-loopback wajib token acak (crypto) yang dibawa QR,
  lalu disimpan sebagai cookie HttpOnly SameSite=Strict. Berlaku untuk HTTP
  dan handshake Socket.IO. Sediakan "Cabut akses".
- backup, restore, delete, upload, dan ubah config hanya dari loopback.
- Validasi header Host (cegah DNS rebinding) serta Origin/Sec-Fetch-Site
  (cegah CSRF), termasuk pada GET /trigger, /hide, /stop-audio dan
  WebSocket.
- Request lokal tanpa header Origin (Stream Deck, OBS) tetap diterima.

Selesai jika: test membuktikan request lintas origin dan klien LAN tanpa token
ditolak (403), sedangkan OBS, Stream Deck, dan HP ber-token tetap jalan.
```

## Prompt 3: Frontend, Electron, dependency

```
Ikuti AGENTS.md.

1. XSS: chat TikTok sudah di-escape, pertahankan. Audit innerHTML dan atribut
   onclick="..('${nama}')" di index, soundboard, deck, customdeck. Nama file
   atau counter hasil restore bisa menyusup. Ganti dengan createElement,
   textContent, dan addEventListener.
2. electron/main.js:
   - will-navigate memakai startsWith, sehingga http://127.0.0.1.evil.com
     lolos. Bandingkan new URL(url).origin.
   - openExternal hanya untuk http/https.
   - sandbox: true; validasi input semua IPC. assetsDir hanya boleh berasal
     dari dialog pilih folder, bukan dari objek save-config renderer.
3. Bug: load/saveOverlayBounds memakai folder require.main, bukan userData,
   sehingga posisi overlay tidak tersimpan di file yang dibaca server.
4. Ganti Tailwind CDN, Google Fonts, dan qrcodejs CDN dengan aset lokal.
   Tambahkan Content-Security-Policy (boleh bertahap; inline script dicatat
   untuk dibersihkan saat redesign).
5. Jalankan `npm audit fix` tanpa --force. Laporkan sisanya, termasuk usulan
   upgrade Electron 28 (sudah end-of-life), lalu tunggu persetujuan.

Selesai jika: nama `x'"><img src=x onerror=alert(1)>` tampil sebagai teks,
SMOKE_TEST lolos, dan build Windows berhasil.
```

## Prompt 4: Fondasi desain

```
Ikuti AGENTS.md dan DESIGN.md bagian 2, 9, 10.
Buat tokens.css, base.css, components.css, font dan ikon Lucide lokal, serta
public/styleguide.html yang menampilkan semua komponen bagian 4 beserta
state-nya (hover, fokus, disabled, loading) dalam dark dan light.
Jangan ubah halaman lain.

Selesai jika: styleguide tampil tanpa internet, bisa dipakai dengan keyboard,
dan tidak ada hex di luar tokens.css. Berhenti agar saya review tampilannya.
```

## Prompt 5: Shell

```
Ikuti AGENTS.md dan DESIGN.md bagian 1, 3, 7.
Rombak sidebar dan topbar di ksk-ui.js: rail melengkung, status On Air dari
event tiktok-status, dropdown OBS, toggle tema tersimpan, responsif.
Pertahankan i18n id/en dan warna backgroundColor window Electron sesuai tema.

Selesai jika: semua halaman memakai shell baru, rapi di 800/900/1440px, dan
status berubah saat connect/disconnect.
```

## Prompt 6 sampai 9: Halaman (satu per sesi)

Salin template ini, ganti `[HALAMAN]` dan `[CATATAN]`.

```
Ikuti AGENTS.md dan DESIGN.md (bagian 4, 5, 6).
Redesign hanya public/[HALAMAN] memakai komponen dari Prompt 4.
Pindahkan CSS dan JS inline ke file terpisah. Hapus emoji sebagai ikon UI
(emoji pilihan pengguna pada tombol tetap ada).
Catatan: [CATATAN]

Sebelum mengubah, daftar semua fitur dan handler di halaman ini.
Selesai jika: setiap item daftar itu masih berfungsi, state kosong/loading/
error ada, bisa lewat keyboard, console bersih.
```

| No | Halaman | Catatan |
|---|---|---|
| 6 | soundboard.html | Drag reorder, group, edit, volume, stop semua |
| 7 | tiktok.html | Tab, trigger berbentuk kalimat, event log maks 100 baris |
| 8 | index.html | "Siap live", checklist awal, modal Settings, counter, shortcut |
| 9a | deck.html | Mode Edit/Pakai, nyaman disentuh di HP |
| 9b | customdeck.html | Cek dulu apakah masih dipakai; laporkan sebelum redesign |

## Prompt 10: Overlay

```
Ikuti AGENTS.md dan DESIGN.md bagian 8.
Rapikan obs.html, obs-chat.html, obs-alerts.html, overlay-chat.html.
Pertahankan URL dan 6 tema (pastikan setiap tema benar-benar diterapkan di
chat OBS dan in-game). Latar transparan, tanpa backdrop-filter, alert antre,
render teks dengan textContent.

Selesai jika: endpoint test-chat, test-gift, test-follow tampil benar; 10 alert
beruntun tidak bertumpuk; semua tema terbaca di latar terang dan gelap.
```

## Prompt 11: QA akhir

```
Ikuti AGENTS.md. Jangan menambah fitur.
Jalankan semua test dan docs/SMOKE_TEST.md. Periksa kontras, keyboard,
lebar 800/900/1440px, mode offline, Performance Mode, dan build installer.
Buat tabel: item, lolos/gagal/belum diuji, bukti. Perbaiki yang gagal satu
per satu. Untuk yang butuh OBS atau live TikTok asli, tulis langkah uji
manual untuk saya.
```

## Jika ada yang rusak

```
Di halaman [X], saat saya [langkah], seharusnya [harapan] tetapi [kenyataan].
Error console/terminal: [tempel].
Reproduksi dulu, jelaskan akar masalahnya, perbaiki seminimal mungkin, lalu
tunjukkan bukti bahwa sudah teratasi. Jangan ubah hal lain.
```
