@echo off
setlocal
cd /d "%~dp0"
title Baari

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Get version 22 or newer from https://nodejs.org
  goto fail
)

if not exist "node_modules" (
  echo Installing packages. This is needed only the first time and can take a few minutes.
  call npm ci
  if errorlevel 1 goto fail
)

echo Starting a local blockchain in a second window. Close that window to stop it.
start "Baari local blockchain" cmd /k "npm run chain"
timeout /t 12 /nobreak >nul

echo Adding sample committees.
call npm run seed
if errorlevel 1 (
  echo [ERROR] Close any old "Baari local blockchain" window, then run this file again.
  goto fail
)

echo.
echo The app opens in your browser. Press Ctrl+C here to stop it.
call npm run dev -- --open
goto end

:fail
echo.
echo The app did not start. See the message above.

:end
pause
