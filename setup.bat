@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PRWorker - Instalasi Awal (Setup)
cd /d "%~dp0"

echo ========================================================
echo   PRWorker - Persiapan & Instalasi Awal (1x di awal)
echo ========================================================
echo.

:: Peringatan jika folder berada di dalam OneDrive
echo %~dp0 | findstr /I "OneDrive" >nul
if not errorlevel 1 (
    echo [PERINGATAN] Folder PRWorker terdeteksi berada di dalam OneDrive!
    echo Sinkronisasi OneDrive sering mengunci database SQLite ^(error EPERM^).
    echo Disarankan pindahkan ke folder luar seperti C:\PRWorker sebelum lanjut.
    echo.
    pause
)

:: 1. Cek Node.js
echo [1/5] Memeriksa Node.js...
where node >nul 2>&1
if errorlevel 1 (
    echo [BELUM TERPASANG] Node.js tidak ditemukan di PC ini.
    where winget >nul 2>&1
    if not errorlevel 1 (
        set /p INST_NODE="Pasang Node.js LTS otomatis lewat winget sekarang? (Y/N): "
        if /I "!INST_NODE!"=="Y" (
            echo Mengunduh dan memasang Node.js LTS...
            winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
            echo.
            echo Node.js selesai dipasang. TUTUP jendela ini lalu jalankan setup.bat sekali lagi
            echo supaya PATH Node.js terbaca oleh Windows.
            pause
            exit /b 0
        )
    )
    echo Silakan pasang Node.js LTS ^(v20+^) dari https://nodejs.org lalu jalankan setup.bat lagi.
    pause
    exit /b 1
)

for /f "delims=v." %%a in ('node -v') do set "NODE_MAJOR=%%a"
for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo      OK - Node.js !NODE_VER! terdeteksi.
if !NODE_MAJOR! LSS 20 (
    echo [PERINGATAN] Versi Node.js kurang dari v20. Disarankan update ke Node.js LTS v20+.
    echo.
)

:: 2. Cek Git (opsional tapi dibutuhkan untuk update.bat)
where git >nul 2>&1
if errorlevel 1 (
    echo [INFO] Git belum terpasang ^(dibutuhkan nanti untuk update.bat^).
    echo        Unduh di: https://git-scm.com/downloads
) else (
    for /f "tokens=*" %%g in ('git --version') do echo      OK - %%g
)
echo.

:: 3. Install dependencies multi-acc
if not exist "%~dp0multi-acc\package.json" (
    echo [ERROR] Folder multi-acc\package.json tidak ditemukan!
    pause
    exit /b 1
)

cd /d "%~dp0multi-acc"

echo [2/5] Memasang dependencies ^(npm install^)...
call npm install
if errorlevel 1 goto :error
echo.

:: 4. Siapkan file .env backend (tanpa menimpa yang sudah ada)
echo [3/5] Menyiapkan konfigurasi apps\backend\.env...
if not exist "apps\backend\.env" (
    copy ".env.example" "apps\backend\.env" >nul
    if errorlevel 1 goto :error
    echo      OK - File apps\backend\.env berhasil dibuat dari .env.example.
) else (
    echo      OK - File apps\backend\.env sudah ada ^(tidak ditimpa^).
)
echo.

:: 5. Generate Prisma Client & Migrate SQLite
echo [4/5] Menyiapkan Prisma Client ^(generate^)...
call npm run generate --workspace=apps/backend
if errorlevel 1 goto :error
echo.

echo [5/5] Menyiapkan database SQLite ^(migrate^)...
call npm run migrate
if errorlevel 1 goto :error
echo.

echo ========================================================
echo   INSTALASI AWAL SELESAI!
echo ========================================================
echo.
echo Langkah berikutnya:
echo   1. Multi-Acc  : Klik 2x start.bat lalu buka http://localhost:5173
echo                   - API Manager : tempel API key prsa_..., Simulator Mock = OFF
echo                   - Akun IG     : tautkan akun IG publik ^& login browser
echo                   - Layanan     : Sinkronisasi layanan ^& Mulai bot
echo   2. Single-Acc : Buka edge://extensions ^> nyalakan Developer Mode
echo                   ^> Load unpacked ^> pilih folder:
echo                   %~dp0single-acc
echo.
pause
exit /b 0

:error
echo.
echo [GAGAL] Terjadi error pada proses instalasi di atas.
echo Pastikan koneksi internet stabil dan folder tidak berada di dalam OneDrive.
pause
exit /b 1
