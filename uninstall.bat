@echo off
setlocal EnableExtensions EnableDelayedExpansion
title PRWorker - Uninstall
cd /d "%~dp0"
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

echo ========================================================
echo   PRWorker - Menu Uninstall
echo ========================================================
echo   Lokasi folder: %ROOT_DIR%
echo.
echo   [1] Uninstall BOT saja
echo       - Hapus dependencies ^(node_modules^), build ^(dist^),
echo         database ^(dev.db^), .env, profil/cookie IG ^(data^),
echo         shortcut Startup, dan opsi hapus folder PRWorker.
echo       - Node.js ^& Git TETAP terpasang.
echo.
echo   [2] Uninstall FULL ^(Bot + Node.js + Git + cache npm^)
echo       - Semua penghapusan di Opsi [1]
echo       - Uninstall Node.js LTS ^& Git dari Windows
echo       - Hapus cache npm lokal.
echo.
echo   [3] Batal / Keluar
echo ========================================================
echo.
set /p "CHOICE=Pilih opsi (1/2/3): "

if "%CHOICE%"=="1" goto :confirm
if "%CHOICE%"=="2" goto :confirm
echo Dibatalkan. Tidak ada file yang dihapus.
pause
exit /b 0

:confirm
echo.
if "%CHOICE%"=="1" (
    echo [KONFIRMASI] Anda memilih: Uninstall BOT SAJA ^(Node.js ^& Git tetap ada^).
) else (
    echo [KONFIRMASI] Anda memilih: Uninstall FULL ^(Bot + Node.js + Git + cache npm^).
)
echo Pastikan jendela start.bat sudah ditutup dulu!
set /p "SURE=Ketik YA untuk melanjutkan penghapusan: "
if /I not "%SURE%"=="YA" (
    echo Dibatalkan. Tidak ada file yang dihapus.
    pause
    exit /b 0
)

set /p "DEL_ROOT=Hapus seluruh folder PRWorker sekalian setelah selesai? (Y/N): "

echo.
echo [1/4] Menghentikan proses bot ^(node.exe^) jika masih berjalan...
taskkill /F /IM node.exe >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/4] Menghapus data runtime, database, cookie, dan dependencies multi-acc...
for %%D in (
    "%ROOT_DIR%\multi-acc\node_modules"
    "%ROOT_DIR%\multi-acc\data"
    "%ROOT_DIR%\multi-acc\apps\backend\dist"
    "%ROOT_DIR%\multi-acc\apps\frontend\dist"
    "%ROOT_DIR%\multi-acc\apps\worker\dist"
    "%ROOT_DIR%\multi-acc\packages\shared\dist"
) do (
    if exist "%%~D" (
        echo      Menghapus %%~D
        rmdir /s /q "%%~D" 2>nul
    )
)

for %%F in (
    "%ROOT_DIR%\multi-acc\apps\backend\.env"
    "%ROOT_DIR%\multi-acc\apps\worker\.env"
    "%ROOT_DIR%\multi-acc\apps\backend\prisma\dev.db"
    "%ROOT_DIR%\multi-acc\apps\backend\prisma\dev.db-journal"
    "%ROOT_DIR%\multi-acc\apps\backend\prisma\dev.db-wal"
    "%ROOT_DIR%\multi-acc\apps\backend\prisma\dev.db-shm"
) do (
    if exist "%%~F" (
        echo      Menghapus %%~F
        del /f /q "%%~F" 2>nul
    )
)

echo [3/4] Menghapus shortcut Startup Windows ^(jika ada^)...
for %%S in (
    "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\start.bat.lnk"
    "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\PRWorker.lnk"
    "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Auto Task.lnk"
) do (
    if exist "%%~S" (
        echo      Menghapus %%~S
        del /f /q "%%~S" 2>nul
    )
)

if "%CHOICE%"=="2" (
    echo [4/4] Uninstall FULL: menghapus cache npm, Node.js, dan Git...
    if exist "%APPDATA%\npm-cache" rmdir /s /q "%APPDATA%\npm-cache" 2>nul
    if exist "%LOCALAPPDATA%\npm-cache" rmdir /s /q "%LOCALAPPDATA%\npm-cache" 2>nul
    if exist "%APPDATA%\npm" rmdir /s /q "%APPDATA%\npm" 2>nul

    where winget >nul 2>&1
    if not errorlevel 1 (
        echo      Menghapus Node.js lewat winget ^(klik Yes jika muncul UAC^)...
        winget uninstall --id OpenJS.NodeJS.LTS --silent >nul 2>&1
        winget uninstall --id OpenJS.NodeJS --silent >nul 2>&1
        echo      Menghapus Git lewat winget ^(klik Yes jika muncul UAC^)...
        winget uninstall --id Git.Git --silent >nul 2>&1
    ) else (
        echo [INFO] winget tidak tersedia. Hapus Node.js ^& Git lewat Settings ^> Apps ^> Installed apps.
    )
) else (
    echo [4/4] Mode Bot Saja: Node.js ^& Git dipertahankan.
)

echo.
echo ========================================================
echo   UNINSTALL SELESAI!
echo ========================================================
echo   Catatan untuk ekstensi browser ^(single-acc^):
echo   Buka edge://extensions lalu klik Remove pada "Auto Task".
echo.

if /I "%DEL_ROOT%"=="Y" (
    echo Folder %ROOT_DIR% akan dihapus otomatis dalam 2 detik...
    cd /d "%TEMP%"
    start /b "" cmd /c "timeout /t 2 /nobreak >nul & rmdir /s /q \"%ROOT_DIR%\""
    exit /b 0
)

pause
exit /b 0
