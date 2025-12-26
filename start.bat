@echo off
REM Quick start script - Launches everything automatically
REM Similar to the old Electron npm start behavior

echo 🚀 Starting Smart Agent (Backend + Browser Operator + Agent Server)...
echo.

REM Set environment variable to auto-launch Browser Operator
set AUTO_START_BROWSER_OPERATOR=true

REM Start everything using the start_all script
call scripts\start_all.bat


