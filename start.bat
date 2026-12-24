@echo off
title Stream Kit AIO
color 0B
echo.
echo  ========================================
echo    Stream Kit AIO - Starting...
echo  ========================================
echo.

:: Check Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo  [ERROR] Node.js belum terinstall!
    echo.
    echo  Download Node.js di: https://nodejs.org/
    echo  Install dulu, lalu jalankan file ini lagi.
    echo.
    pause
    exit /b
)

echo  [OK] Node.js ditemukan:
node -v
echo.

:: Install dependencies if needed
if not exist "node_modules\" (
    echo  [*] Menginstall dependencies... (pertama kali saja)
    echo     Mohon tunggu, ini bisa butuh 1-3 menit...
    echo.
    call npm install
    if %errorlevel% neq 0 (
        color 0C
        echo.
        echo  [ERROR] Gagal install dependencies!
        echo  Pastikan koneksi internet aktif.
        pause
        exit /b
    )
    echo.
    echo  [OK] Dependencies berhasil diinstall!
    echo.
)

:: Get local IP for display
echo  [*] Menjalankan Stream Kit AIO...
echo.
echo  ========================================
echo    Buka browser dan akses:
echo    http://localhost:3000
echo  ========================================
echo.
echo  Tekan Ctrl+C untuk menghentikan server.
echo.

:: Start server
node server.js
