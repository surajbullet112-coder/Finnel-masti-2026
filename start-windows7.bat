@echo off
title MastiBase Computer Server (Local Disk Edition)
setlocal enabledelayedexpansion

set "PATH=%~dp0;%~dp0nodejs;C:\nodejs;C:\Program Files\nodejs;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js computer me install nahi hai!
  echo Windows 7 ke liye VxKex + Node.js ya Node-Legacy Win7 ZIP use karein.
  pause
  exit /b 1
)

set NODE_SKIP_PLATFORM_CHECK=1

node -v >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Ye node.exe aapke Windows 7 par nahi chal pa raha hai!
  pause
  exit /b 1
)

if "%PORT%"=="" set PORT=3000
if "%HOST%"=="" set HOST=0.0.0.0
if "%MASTIBASE_STORAGE_MODE%"=="" set MASTIBASE_STORAGE_MODE=local

if not exist "%~dp0.env" (
  if exist "%~dp0.env.example" copy /Y "%~dp0.env.example" "%~dp0.env" >nul
)

if "%MASTIBASE_DATA_DIR%"=="" set "MASTIBASE_DATA_DIR=%~dp0mastibase-data"
if not exist "%MASTIBASE_DATA_DIR%\uploads" mkdir "%MASTIBASE_DATA_DIR%\uploads"
if not exist "%MASTIBASE_DATA_DIR%\state" mkdir "%MASTIBASE_DATA_DIR%\state"

if not exist "%~dp0node_modules\vite\bin\vite.js" (
  echo [MastiBase] Pehli baar setup ho raha hai...
  pushd "%~dp0"
  call npm install --legacy-peer-deps --maxsockets 3 --fetch-retries 5 --no-audit --no-fund
  if errorlevel 1 (
    echo [MastiBase] npm cache saaf karke dubara koshish kar rahe hain...
    call npm cache clean --force >nul 2>nul
    if exist "%~dp0node_modules" rmdir /s /q "%~dp0node_modules" >nul 2>nul
    call npm install --legacy-peer-deps --maxsockets 3 --fetch-retries 5 --no-audit --no-fund
  )
  popd
  if errorlevel 1 (
    echo [ERROR] npm install fail ho gaya.
    pause
    exit /b 1
  )
)

if not exist "%~dp0.output\server\index.mjs" (
  pushd "%~dp0"
  call npm run build:node
  popd
)

echo =======================================================
echo  Browser me kholein: http://localhost:%PORT%
echo  Disk Data Folder  : %MASTIBASE_DATA_DIR%
echo =======================================================
pushd "%~dp0"
node "%~dp0start-server.mjs"
popd
pause
