@echo off
title MastiBase Computer Server (Local Disk Edition)
setlocal enabledelayedexpansion

REM Look for node.exe in current folder, nodejs subfolder, and standard C:\ paths
set "PATH=%~dp0;%~dp0nodejs;C:\nodejs;C:\Program Files\nodejs;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo [MastiBase] node.exe nahi mila. C:\nodejs mein check kar rahe hain...
  if exist "C:\nodejs\node.exe" (
    set "PATH=C:\nodejs;%PATH%"
  ) else (
    echo.
    echo [ERROR] Node.js nahi mila! 
    echo Kripya Alex313031 node-legacy ZIP ki files ishi folder me rakhein.
    echo.
    pause
    exit /b 1
  )
)

REM Allow Node.js builds to bypass platform OS version check on Windows 7 SP1
set NODE_SKIP_PLATFORM_CHECK=1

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
  echo [MastiBase] Pehli baar setup ho raha hai (npm install)... thoda wait karein...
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
