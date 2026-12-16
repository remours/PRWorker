@echo off
setlocal EnableExtensions
title PRWorker - Multi-Acc Studio
cd /d "%~dp0multi-acc"

if not exist "node_modules" (
    echo [INFO] Dependencies belum terpasang. Jalankan setup.bat terlebih dahulu!
    pause
    exit /b 1
)

if not exist "apps\backend\.env" (
    echo [INFO] File apps\backend\.env belum ada. Jalankan setup.bat terlebih dahulu!
    pause
    exit /b 1
)

echo ========================================================
echo   PRWorker - Menyalakan Multi-Acc Studio
echo   Dashboard : http://localhost:5173
echo   Tekan Ctrl + C lalu Y untuk menghentikan bot dengan aman.
echo ========================================================
echo.

call npm run dev
if errorlevel 1 (
    echo.
    echo [INFO] Studio berhenti dengan kode error %errorlevel%.
    pause
)
