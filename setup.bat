@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PRWorker - Instalasi Awal (Setup)
cd /d "%~dp0"

:: Cari otomatis lokasi standar Git & Node.js bila PATH Windows belum memuatnya
for %%D in ("%ProgramFiles%\Git\cmd" "%ProgramFiles(x86)%\Git\cmd" "%LOCALAPPDATA%\Programs\Git\cmd" "%ProgramFiles%\Git\bin" "%LOCALAPPDATA%\Programs\Git\bin") do (
    if exist "%%~D\git.exe" set "PATH=%%~D;!PATH!"
)
for %%D in ("%ProgramFiles%\nodejs" "%LOCALAPPDATA%\Programs\nodejs") do (
    if exist "%%~D\node.exe" set "PATH=%%~D;!PATH!"
)

echo ========================================================
echo   PRWorker - Persiapan ^& Instalasi Awal ^(1x di awal^)
echo ========================================================
echo.
echo Pilih mode instalasi yang diinginkan:
echo.
echo   [1] Single-Acc saja   ^(Ekstensi Auto Task Edge/Chrome^)
echo       - Ringan, TANPA instal Node.js / npm / database.
echo.
echo   [2] Keduanya          ^(Single-Acc + Multi-Acc API Worker^)
echo       - Instal Node.js LTS ^(jika belum^), dependencies, .env, ^& SQLite.
echo.
echo   [0] Batal / Keluar
echo.
set /p MODE="Masukkan pilihan [1 / 2 / 0]: "

if "%MODE%"=="1" goto :setup_single
if "%MODE%"=="2" goto :setup_both
if "%MODE%"=="0" exit /b 0

echo.
echo [ERROR] Pilihan tidak valid. Jalankan ulang setup.bat dan pilih 1, 2, atau 0.
pause
exit /b 1

:: ========================================================
:: MODE 1: SINGLE-ACC SAJA (TANPA NODE.JS)
:: ========================================================
:setup_single
echo.
echo ========================================================
echo   Mode: Instalasi Single-Acc Saja ^(Ekstensi Browser^)
echo ========================================================
echo.

if not exist "%~dp0single-acc\manifest.json" (
    echo [ERROR] Folder single-acc\manifest.json tidak ditemukan!
    pause
    exit /b 1
)

echo [1/2] Memeriksa kelengkapan file ekstensi single-acc...
for %%F in (manifest.json sw.js pr.js platforms.js popup.html popup.js) do (
    if not exist "%~dp0single-acc\%%F" (
        echo [ERROR] File single-acc\%%F tidak ditemukan!
        pause
        exit /b 1
    )
)
echo      OK - Semua file ekstensi Auto Task lengkap.
echo.

echo [2/2] Memeriksa Git ^(opsional, untuk update.bat^)...
where git >nul 2>&1
if errorlevel 1 (
    echo      [INFO] Git belum terpasang ^(opsional, hanya perlu jika ingin pakai update.bat^).
    echo             Unduh di: https://git-scm.com/downloads
) else (
    for /f "tokens=*" %%g in ('git --version') do echo      OK - %%g
)
echo.

:: Salin path folder single-acc ke clipboard agar tinggal paste saat Load unpacked
set "SINGLE_DIR=%~dp0single-acc"
<nul set /p="%SINGLE_DIR%" | clip >nul 2>&1

echo ========================================================
echo   SINGLE-ACC SIAP DIPASANG!
echo ========================================================
echo.
echo Folder ekstensi ^(sudah otomatis disalin ke clipboard^):
echo   %SINGLE_DIR%
echo.
echo Langkah pasang di Microsoft Edge / Google Chrome:
echo   1. Buka  edge://extensions  ^(atau chrome://extensions^)
echo   2. Nyalakan "Developer mode" ^(Mode pengembang^)
echo   3. Klik "Load unpacked" ^(Muat yang belum dikemas^)
echo   4. Paste alamat folder di atas ^(Ctrl+V^) lalu klik Select Folder
echo   5. Login PR.Social, IG, TikTok, X, ^& SoundCloud di browser yang sama
echo.
set /p OPEN_EDGE="Buka halaman edge://extensions sekarang? (Y/N): "
if /I "!OPEN_EDGE!"=="Y" (
    start "" msedge "edge://extensions" >nul 2>&1
)
echo.
pause
exit /b 0

:: ========================================================
:: MODE 2: KEDUANYA (SINGLE-ACC + MULTI-ACC)
:: ========================================================
:setup_both
echo.
echo ========================================================
echo   Mode: Instalasi Lengkap ^(Single-Acc + Multi-Acc^)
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
            echo ^(pilih opsi [2]^) supaya PATH Node.js terbaca oleh Windows.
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

echo [2/5] Memasang dependencies multi-acc ^(npm install^)...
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
echo   INSTALASI LENGKAP SELESAI!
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
