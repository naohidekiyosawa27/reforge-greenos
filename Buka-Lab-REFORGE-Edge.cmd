@echo off
setlocal
cd /d "%~dp0"
node -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)" >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 diperlukan agar lab dapat dijalankan.
  pause
  exit /b 1
)
node edge-lab\start.mjs --open
if errorlevel 1 pause
