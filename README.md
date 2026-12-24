# Stream Kit AIO

All-in-one streaming toolkit — meme overlay, soundboard, TikTok Live integration, dan banyak lagi.

## Download & Install

### Cara 1: Download .exe (Recommended — Plug & Play)

1. Buka halaman [**Releases**](../../releases)
2. Download file `Stream.Kit.AIO.Setup.x.x.x.exe`
3. Install seperti biasa (Next > Next > Install)
4. Buka aplikasi **Stream Kit AIO** dari desktop
5. Selesai!

> Tidak perlu install Node.js atau buka terminal. Tinggal download, install, pakai.

### Cara 2: Double-click start.bat (Untuk yang download source code)

1. Install [Node.js](https://nodejs.org/) (download yang LTS)
2. Download/clone repo ini
3. Double-click file **`start.bat`**
4. Tunggu sebentar, browser akan terbuka otomatis
5. Selesai!

> `start.bat` akan otomatis install dependencies di pertama kali dan langsung menjalankan app.

### Cara 3: Manual via Terminal (Untuk developer)

```bash
npm install
npm start
```

## Fitur

| Fitur | Keterangan |
|---|---|
| **Custom Deck** | Upload meme, atur animasi, posisi, dan ukuran overlay |
| **Deck View** | Trigger meme langsung ke OBS dengan 1 klik |
| **Soundboard** | Audio SFX board — klik langsung bunyi |
| **TikTok Live** | Chat overlay, gift trigger, follow alert, chat commands |
| **In-Game Chat Overlay** | Chat TikTok transparan di atas game (tanpa monitor kedua) |
| **OBS Overlay** | Browser Source dengan drag-and-drop positioning |
| **K/D Counter** | Kill/Death/Win/Loss tracker (output .txt untuk OBS) |
| **Phone Remote** | Kontrol deck dari HP via WiFi |
| **Keyboard Shortcut** | Trigger meme/counter dari keyboard |
| **Performance Mode** | Matikan fitur yang tidak dipakai untuk hemat RAM |
| **Backup & Restore** | Simpan/pulihkan semua data ke .zip |

## Setup OBS

1. Buka **OBS Studio** > tambah **Browser Source**
2. Masukkan URL: `http://localhost:3000/obs.html`
3. Set resolusi **1920 x 1080**
4. Done — semua meme, chat, dan alert muncul otomatis

## Laptop Kentang?

App ini cukup ringan (~150-350MB RAM). Buka **Settings > Performance Mode** untuk matikan fitur yang tidak dipakai dan hemat resource.

## Credits

Based on [Kurohiko Stream Kit AIO](https://github.com/Kurohiko-id/Kurohiko-Stream-kit-AIO) by [Kurohiko](https://github.com/Kurohiko-id).  
Developed by [abyanarif](https://github.com/abyanarif).
