@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PRWorker - Update dari GitHub
cd /d "%~dp0"

:: Cari otomatis lokasi standar Git & Node.js bila PATH Windows belum memuatnya
for %%D in ("%ProgramFiles%\Git\cmd" "%ProgramFiles(x86)%\Git\cmd" "%LOCALAPPDATA%\Programs\Git\cmd" "%ProgramFiles%\Git\bin" "%LOCALAPPDATA%\Programs\Git\bin") do (
    if exist "%%~D\git.exe" set "PATH=%%~D;!PATH!"
)
for %%D in ("%ProgramFiles%\nodejs" "%LOCALAPPDATA%\Programs\nodejs") do (
    if exist "%%~D\node.exe" set "PATH=%%~D;!PATH!"
)

echo ========================================================
echo   PRWorker - Update Terbaru dari GitHub
echo ========================================================
echo   ^(Data lokal .env, database dev.db, dan cookie IG aman^)
echo.

:: Cek Git
where git >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Git belum terpasang. Pasang dulu dari https://git-scm.com/downloads
    pause
    exit /b 1
)

:: 1. Tarik update dari GitHub
echo [1/4] Menarik kode terbaru ^(git pull origin main^)...
git pull origin main
if errorlevel 1 goto :error
echo.

:: Cek apakah Multi-Acc terpasang di mesin ini
if not exist "%~dp0multi-acc\node_modules" (
    echo [INFO] Multi-Acc tidak terpasang ^(mode Single-Acc saja^).
    echo        Melewati instalasi dependencies Node.js / Prisma.
    echo.
    echo ========================================================
    echo   UPDATE SINGLE-ACC SELESAI!
    echo ========================================================
    echo   Buka edge://extensions lalu klik Reload pada Auto Task.
    echo   ^(Jika nanti ingin pasang Multi-Acc, jalankan setup.bat pilih [2]^)
    echo.
    pause
    exit /b 0
)

where node >nul 2>&1
if errorlevel 1 (
    echo [PERINGATAN] Node.js tidak ditemukan, update Multi-Acc dilewati.
    echo              Update Single-Acc sudah selesai ^(tinggal Reload di edge://extensions^).
    pause
    exit /b 0
)

:: 2. Update dependencies multi-acc
cd /d "%~dp0multi-acc"
echo [2/4] Memperbarui dependencies multi-acc ^(npm install^)...
call npm install
if errorlevel 1 goto :error
echo.

:: 3. Generate Prisma Client
echo [3/4] Memperbarui Prisma Client...
call npm run generate --workspace=apps/backend
if errorlevel 1 goto :error
echo.

:: 4. Jalankan migrasi database jika ada perubahan skema
echo [4/4] Memeriksa migrasi database...
call npm run migrate
if errorlevel 1 goto :error
echo.

echo ========================================================
echo   UPDATE SELESAI!
echo ========================================================
echo   - Single-Acc : Buka edge://extensions lalu klik Reload pada Auto Task.
echo   - Multi-Acc  : Jalankan start.bat untuk menyalakan kembali Auto Task Multi-Acc.
echo.
pause
exit /b 0

:error
echo.
echo [GAGAL] Update terhenti karena ada error di atas.
echo Jika muncul konflik git, pastikan tidak ada edit manual di mesin runner.
pause
exit /b 1
