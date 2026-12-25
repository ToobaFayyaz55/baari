@echo off
setlocal
cd /d "%~dp0"
title Baari: deploy to Sepolia

rem Opens a page that deploys the contracts. MetaMask signs; no private key is typed or stored here.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Get version 22 or newer from https://nodejs.org
  goto end
)

if not exist "node_modules" (
  echo Installing packages. This is needed only the first time and can take a few minutes.
  call npm ci
  if errorlevel 1 goto end
)

echo If the page opens in a browser without MetaMask, copy this address into the one that has it:
echo   http://127.0.0.1:5173/#/deploy
echo Keep this window open until you have copied the addresses.
echo.
call npm run deploy:sepolia

:end
pause
