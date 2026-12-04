@echo off
cd /d "%~dp0"
start "" /b powershell -NoProfile -Command "Start-Sleep 2; Start-Process 'http://localhost:5173'"
node server.mjs
pause
