@echo off
setlocal
title LearnBase

cd /d "%~dp0"

set "NODE_EXE=node"
if exist "%~dp0LearnBase.exe" set "NODE_EXE=%~dp0LearnBase.exe"

if not exist "%~dp0LearnBase.exe" (
  where node >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Node.js not found. Please install Node.js 20 or higher: https://nodejs.org/
    pause
    exit /b 1
  )
)

if not exist "%~dp0node_modules\next\dist\bin\next" (
  echo [1/2] Installing dependencies, please wait...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Please check your network and try again.
    pause
    exit /b 1
  )
)

if not exist "%~dp0.next\BUILD_ID" (
  echo [2/2] Building production bundle, please wait...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed. See the output above.
    pause
    exit /b 1
  )
)

"%NODE_EXE%" "%~dp0launcher.mjs"
if errorlevel 1 pause
