# Stream Kit AIO

**Stream Kit AIO** adalah aplikasi streaming all-in-one **gratis dan berjalan lokal di Windows 10/11** — menggabungkan soundboard, meme overlay, integrasi TikTok Live, chat overlay in-game, K/D counter, hingga remote control dari HP dalam satu aplikasi.

> **Tidak perlu install Node.js atau buka terminal.** Download installer `.exe`, klik dua kali, install, langsung pakai.

[![Download v0.0.4](https://img.shields.io/badge/Download-v0.0.4%20(.exe)-2563eb?style=for-the-badge)](https://github.com/abyanarif/streaming-apps/releases/latest)

---

## Download & Install (Untuk Pemula)

1. Buka halaman [**Releases Terbaru**](https://github.com/abyanarif/streaming-apps/releases/latest).
2. Di bagian **Assets**, klik file installer berakhiran **`.exe`** (contoh: `Stream.Kit.AIO.Setup.0.0.4.exe` atau `Stream-Kit-AIO-Setup-0.0.4.exe`).
3. Klik dua kali file yang sudah diunduh.
   - Jika muncul peringatan **Windows SmartScreen** (*"Windows protected your PC"*), ini normal untuk aplikasi open-source yang belum memakai sertifikat code-signing berbayar. Klik **More info** lalu **Run anyway**.
4. Ikuti wizard instalasi (**Next → Next → Install**).
5. Buka **Stream Kit AIO** dari shortcut **Desktop** atau **Start Menu**.

> **Catatan upgrade dari v0.0.2 / v0.0.3:** Tutup aplikasi lama terlebih dahulu (klik kanan ikon di **system tray** pojok kanan bawah → **Keluar**) sebelum menjalankan installer v0.0.4. Seluruh data media dan pengaturanmu di `%APPDATA%\Stream Kit AIO` tetap aman.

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
| **Deck View** | Panel tombol ala Stream Deck untuk memicu meme ke OBS dengan 1 klik |
| **Soundboard** | Papan efek suara (SFX) dengan pengelompokan tab dan monitor lokal |
| **TikTok Live** | Chat overlay (6 tema), gift trigger, follow alert, chat commands (`!command`), panel Likes & Top 10 liker, baris bergabung, dan anti-spam |
| **Foto Profil Chat (Opsional)** | Toggle terpisah untuk OBS, in-game, dan panel Aktivitas — default mati, hemat RAM |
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
