@echo off
title MastiBase Computer Server (Local Disk Edition)
setlocal enabledelayedexpansion

REM Include current folder and C:\nodejs so portable Node.js ZIPs work immediately
set "PATH=%~dp0;%~dp0nodejs;C:\nodejs;C:\Program Files\nodejs;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js computer me install nahi hai!
  echo Windows 7 ke liye VxKex + Node.js ya Node-Legacy Win7 ZIP use karein.
  pause
  exit /b 1
)

REM Allow Node.js builds to bypass platform OS version check on Windows 7 SP1
set NODE_SKIP_PLATFORM_CHECK=1

node -v >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERROR] Ye node.exe aapke Windows 7 par nahi chal pa raha hai!
  echo Agar "GetSystemTimePreciseAsFileTime / KERNEL32.dll" error aaya hai:
  echo   1^) VxKex install karein: https://github.com/i486/VxKex/releases
  echo      Phir node.exe par Right-Click ^> Properties ^> VxKex ^> Enable karein.
  echo   2^) YA Node-Legacy Win7 ZIP use karein: https://github.com/Alex313031/node-legacy/releases
  echo.
  pause
  exit /b 1
)

if "%PORT%"=="" set PORT=3000
if "%HOST%"=="" set HOST=0.0.0.0
if "%MASTIBASE_STORAGE_MODE%"=="" set MASTIBASE_STORAGE_MODE=local

REM Auto-create .env from .env.example on first launch
if not exist "%~dp0.env" (
  if exist "%~dp0.env.example" (
    copy /Y "%~dp0.env.example" "%~dp0.env" >nul
  )
)

REM Store all uploaded videos, images, audio, and database state directly on local Windows disk
if "%MASTIBASE_DATA_DIR%"=="" (
  set "MASTIBASE_DATA_DIR=%~dp0mastibase-data"
)

if not exist "%MASTIBASE_DATA_DIR%\uploads" mkdir "%MASTIBASE_DATA_DIR%\uploads"
if not exist "%MASTIBASE_DATA_DIR%\state" mkdir "%MASTIBASE_DATA_DIR%\state"

REM Auto-install dependencies on first run
if not exist "%~dp0node_modules" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] npm nahi mila! Node.js ZIP ki saari files ^(node_modules + npm.cmd^) is folder me extract karein.
    pause
    exit /b 1
  )
  echo [MastiBase] Pehli baar setup ho raha hai ^(npm install^)... thoda wait karein...
  pushd "%~dp0"
  call npm install --no-audit --no-fund
  popd
  if errorlevel 1 (
    echo [ERROR] npm install fail ho gaya. Internet check karein aur dubara chalayein.
    pause
    exit /b 1
  )
)

if not exist "%~dp0.output\server\index.mjs" (
  echo [MastiBase] Computer disk server build ho raha hai...
  pushd "%~dp0"
  call npm run build:node
  popd
  if errorlevel 1 (
    echo [MastiBase] Build fail hua. Dev server se start kar rahe hain...
  )
)

echo =======================================================
echo  MastiBase Server Chal Raha Hai!
echo  Browser me kholein: http://localhost:%PORT%
echo  Disk Data Folder  : %MASTIBASE_DATA_DIR%
echo =======================================================
pushd "%~dp0"
node "%~dp0start-server.mjs"
popd
pause
