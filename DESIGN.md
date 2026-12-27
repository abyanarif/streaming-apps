# Stream Kit AIO — Design System

Dokumen ini adalah acuan tunggal UI. Jika kode dan dokumen berbeda, perbaiki salah satunya, jangan biarkan keduanya.

## 1. Arah desain: "Studio Malam"

**Pengguna:** streamer TikTok Live, sering non-teknis, melirik aplikasi sekilas sambil bermain game atau bicara ke penonton.

**Tugas utama UI:** (1) menunjukkan apakah sedang tersambung, (2) memutar suara/meme secepat mungkin, (3) mengatur trigger tanpa bingung.

| Diambil dari inspo | Penerapan |
|---|---|
| Dark navy + glow biru (G.Take) | Tema default, glow hanya pada elemen aktif |
| Rail navigasi melengkung (Smart, notes app) | Sidebar dengan tab aktif yang menyatu ke konten |
| Kartu bertingkat dan lapang | Satu panel utama + panel pendukung yang lebih tenang |
| Light mode indigo (Smart) | Tema terang opsional dengan token yang sama |

**Elemen khas: On Air.** Saat tersambung ke TikTok Live, garis tepi atas aplikasi, status di topbar, dan penanda menu TikTok berubah ke warna `--live`. Saat tidak tersambung, semuanya tenang. Ini satu-satunya "efek besar" di aplikasi.

### Prinsip
1. Status selalu terlihat, di semua halaman.
2. Aksi live maksimal 1 klik; pengaturan boleh lebih dalam.
3. Hierarki dibedakan lewat ukuran dan permukaan, bukan banyak warna.
4. Ringan: aplikasi ini berjalan bersamaan dengan game dan OBS.

### Larangan (penyebab kesan "AI slop")
- Emoji sebagai ikon. Pakai satu set ikon: **Lucide**, stroke 1.75.
- Gradient ungu-pink, teks gradient, glow di semua kartu.
- Grid kartu identik untuk semua isi.
- Label ALL CAPS kecil di atas setiap judul.
- Animasi fade-in saat halaman dibuka.
- Ilustrasi 3D atau banner sapaan yang memakan ruang kerja.

## 2. Design tokens

Simpan di `public/css/tokens.css`. Komponen dilarang memakai hex langsung.

```css
:root {
  color-scheme: dark;
  --bg: #0B0E1F;
  --surface-1: #121631;   /* sidebar, panel */
  --surface-2: #1A1F40;   /* kartu, input */
  --surface-3: #242B55;   /* hover, popover */
  --line: #2C3360;
  --line-control: #5D669B; /* tepi input */

  --text: #F1F3FF;
  --text-muted: #9AA2CC;

  --primary: #4F5DE8;
  --primary-hover: #4350D6;
  --on-primary: #FFFFFF;
  --accent-text: #9DA8FF;  /* link, ikon aktif */

  --live: #FF4D6D;
  --on-live: #1A050A;
  --success: #3DD6A0;
  --warning: #FFC457;
  --danger: #FF7A70;

  --glow: 0 8px 32px rgb(79 93 232 / .35);
  --shadow-pop: 0 16px 48px rgb(3 5 18 / .55);

  --r-sm: 8px;   /* input, chip */
  --r-md: 14px;  /* kartu, pad */
  --r-lg: 24px;  /* shell, modal */
  --r-pill: 999px;

  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px;
  --s-5: 24px; --s-6: 32px; --s-7: 48px;

  --font: "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif;
  --ease: cubic-bezier(.2, .8, .2, 1);
}

:root[data-theme="light"] {
  color-scheme: light;
  --bg: #EEF0F8;
  --surface-1: #FFFFFF;
  --surface-2: #F7F8FD;
  --surface-3: #E6E9F8;
  --line: #DADEEF;
  --line-control: #7F86AD;
  --text: #171B35;
  --text-muted: #555C7D;
  --accent-text: #3A46C4;
  --live: #D6204A;
  --on-live: #FFFFFF;
  --success: #0B7A55;
  --warning: #8A5A00;
  --danger: #C0352B;
  --glow: 0 8px 24px rgb(79 93 232 / .22);
  --shadow-pop: 0 16px 40px rgb(30 36 90 / .18);
}
```

### Tipografi
Plus Jakarta Sans, **disimpan lokal** (`public/fonts/`, woff2) agar tetap jalan tanpa internet.

| Peran | Ukuran / line-height | Weight |
|---|---|---|
| Judul halaman | 28 / 36 | 700 |
| Judul panel | 18 / 26 | 600 |
| Body, tombol | 14 / 20 | 400 / 600 |
| Keterangan | 12 / 16 | 500 |

Angka yang berubah (viewers, play count) memakai `font-variant-numeric: tabular-nums`. Semua teks sentence case.

## 3. Layout

```
┌────────┬────────────────────────────────────────────────┐
│ Logo   │ Judul halaman     [● Live · 128] [OBS ▾] [⚙]  │ 64px
│        ├──────────────────────────────┬─────────────────┤
│ Home   │                              │ Panel kanan     │
│ Sound  │ Area kerja utama             │ (aktivitas /    │
│ TikTok │                              │  inspector)     │
│ Deck   │                              │ 320px           │
│ Bantuan│                              │                 │
└────────┴──────────────────────────────┴─────────────────┘
  220px
```

| Lebar window | Perilaku |
|---|---|
| ≥ 1200px | 3 kolom |
| 900–1199px | Sidebar jadi rail 72px (ikon + tooltip) |
| < 900px | Panel kanan turun ke bawah konten |

- Padding konten `--s-5`, jarak antar panel `--s-4`.
- Konten rata kiri. Hanya panel yang scroll, shell tetap.
- Menu aktif: latar `--bg`, sudut kiri `--r-pill`, menyatu dengan area konten.

## 4. Komponen

### Tombol
| Varian | Pemakaian |
|---|---|
| Primary (pill, `--primary`, `--glow`) | Satu per layar: "Sambungkan", "Upload file" |
| Secondary (`--surface-2`, border `--line`) | Aksi lain |
| Ghost | Ikon di toolbar |
| Danger | Hapus, putuskan |

Tinggi 40px (compact 32px). Label berupa kata kerja: "Simpan trigger", bukan "OK". Tombol loading tetap selebar semula.

```css
.btn {
  height: 40px; padding: 0 var(--s-4);
  border: 1px solid transparent; border-radius: var(--r-pill);
  font: 600 14px/20px var(--font); cursor: pointer;
  transition: background-color 120ms var(--ease), transform 120ms var(--ease);
}
.btn-primary { background: var(--primary); color: var(--on-primary); box-shadow: var(--glow); }
.btn-primary:hover { background: var(--primary-hover); }
.btn:active { transform: scale(.97); }
.btn:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }
:focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }
```

### Sound pad (komponen terpenting)
- Grid `repeat(auto-fill, minmax(148px, 1fr))`.
- Isi: thumbnail 4:3, nama (maks 2 baris), badge tipe, shortcut.
- Klik = putar. Menu `⋯` = ganti nama, tag, hapus. Menu juga muncul saat fokus keyboard.
- Saat diputar: border `--primary`, glow, progress bar di bawah.
- Tanpa thumbnail (Performance Mode): ikon tipe di atas `--surface-3`.

### Status koneksi
| State | Tampilan | Teks |
|---|---|---|
| Offline | Titik abu | "Belum tersambung" |
| Menyambung | Spinner | "Menyambungkan…" |
| Live | Pill `--live` | "Live · 128 penonton" |
| Gagal | Titik `--danger` | "Gagal tersambung" + penyebab |
| Dimatikan | Ikon mati | "TikTok dimatikan di Performance Mode" |

Warna selalu disertai teks atau ikon.

### Event feed
Satu baris per event: ikon tipe, nama user, isi, waktu. Gift diberi latar tipis, follow dan chat polos. Gift combo memperbarui baris yang sama sampai `repeatEnd`. Simpan maksimal 100 baris di DOM. Jika pengguna scroll ke atas, hentikan auto-scroll dan tampilkan "Lihat event terbaru".

**Keamanan:** nama user dan komentar adalah input tidak tepercaya. Render dengan `textContent`, jangan `innerHTML`.

```js
function eventRow({ user, comment }) {
  const li = document.createElement('li');
  li.className = 'event';
  const name = document.createElement('strong');
  name.textContent = user;
  const body = document.createElement('span');
  body.textContent = comment;
  li.append(name, body);
  return li;
}
```

### Form, modal, toast
- Label di atas input, bantuan di bawah, error menjelaskan cara memperbaiki.
- Toggle untuk efek langsung; tombol "Simpan" untuk form. Jangan dicampur dalam satu form.
- Modal maks 560px, tutup dengan `Esc`, fokus kembali ke pemicu. Gunakan `<dialog>`.
- Toast kanan bawah, 4 detik; error menetap sampai ditutup.
- Aksi hapus: dialog konfirmasi yang menyebut nama file.

## 5. Halaman

**Dashboard (`index.html`)**
1. Panel utama "Siap live": username + tombol Sambungkan. Saat live berubah jadi penonton, durasi, jumlah gift (dihitung di client).
2. Checklist pertama kali: tambah suara → isi username → salin URL OBS → tes alert. Hilang setelah selesai.
3. Suara favorit (maks 8 pad).
4. Panel kanan: aktivitas terbaru.

**Soundboard**: toolbar (cari, filter Audio/Video/Gambar, tag, Upload) + grid pad. Drag and drop ke seluruh area. Tombol "Stop semua" selalu terlihat (shortcut `Esc` bila tidak ada modal).

**TikTok Live**: tab `Koneksi`, `Trigger gift`, `Perintah chat`, `Tampilan overlay`, `Anti-spam`. Kolom kanan: event log. Trigger ditulis sebagai kalimat: "Saat gift **Rose** diterima → putar **airhorn.mp3**" dengan tombol Tes per baris.

**Stream Deck**: grid tombol persegi di tengah, inspector di kanan. Mode "Edit" dan "Pakai" terpisah agar tidak salah tekan saat live.

**Settings**: modal dengan navigasi kiri (Tampilan, Performance, Bahasa, About). Performance Mode menampilkan estimasi RAM per toggle.

**OBS dropdown**: tiga baris (Meme, Chat, Alerts), masing-masing dengan URL, ukuran source yang disarankan, tombol "Salin". Setelah diklik menjadi "Tersalin".

## 6. Empty, loading, error

| Kondisi | Teks | Aksi |
|---|---|---|
| Belum ada media | "Belum ada suara. Tarik file ke sini." | Upload file |
| Pencarian kosong | "Tidak ada yang cocok dengan “{kata}”." | Hapus pencarian |
| Feed kosong | "Event muncul di sini saat kamu live." | Kirim event tes |
| Connect gagal | "Tidak bisa tersambung. Pastikan akun sedang live dan username benar." | Coba lagi |
| Server putus | Banner: "Server lokal terputus. Menyambungkan ulang…" | Otomatis |

Loading: skeleton hanya bila lebih dari 300 ms.

## 7. Motion dan performa
- Durasi 120 ms (hover/tekan), 220 ms (panel/modal). Animasikan hanya `transform` dan `opacity`.
- `backdrop-filter` hanya untuk modal dan dropdown. Dilarang di overlay in-game dan OBS.
- Jangan ada animasi looping di UI utama.
- Hormati preferensi sistem:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
```

## 8. Overlay (OBS dan in-game)
- **Terpisah dari tema aplikasi.** Muat CSS sendiri, latar transparan.
- Enam tema chat (Bersih, Gelembung, Bubble, Anime, Pixel, Cozy) dipertahankan.
- Teks minimal 16px dan selalu punya latar atau text-shadow agar terbaca di atas game.
- Alert: masuk 250 ms, tahan 4 detik, keluar 200 ms, diantrekan (tidak bertumpuk).
- Halaman "Tampilan overlay" memberi preview langsung dengan data contoh.

## 9. Aksesibilitas dan bahasa
- Kontras teks minimal 4.5:1, komponen 3:1. Verifikasi setiap kombinasi baru.
- Semua aksi bisa lewat keyboard; tombol ikon wajib `aria-label`.
- Target klik minimal 32×32px.
- Semua string lewat i18n di `ksk-ui.js`. Sapaan "kamu", kalimat pendek.
- Teks bahasa Inggris bisa berbeda panjang: jangan kunci lebar tombol.

## 10. Struktur file dan urutan pengerjaan

```
public/
  css/ tokens.css  base.css  components.css  pages/*.css
  fonts/
  icons/          (SVG Lucide, lokal)
  js/ components/ toast.js  dialog.js  event-feed.js
```

Vanilla JS tetap cukup. Migrasi ke framework belum sebanding dengan biayanya.

1. `tokens.css`, `base.css`, font lokal.
2. Shell di `ksk-ui.js` (sidebar, topbar, status On Air).
3. Komponen dasar.
4. Soundboard → TikTok → Dashboard → Deck → Settings.
5. Light mode, i18n, audit keyboard dan kontras.

Kerjakan satu halaman per commit. Jangan mengubah API, event Socket.IO, atau format file settings saat redesign.

## Checklist selesai per halaman
- [ ] Tidak ada hex atau emoji ikon di komponen
- [ ] State kosong, loading, error tersedia
- [ ] Bisa dipakai dengan keyboard
- [ ] Rapi di 900px dan 1440px
- [ ] Dark dan light terbaca
- [ ] Fitur lama tetap berfungsi
