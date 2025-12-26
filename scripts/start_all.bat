@echo off
REM Start everything: Backend + Browser Operator + Agent Server
REM This mimics the old Electron auto-launch behavior

echo 🚀 Starting Smart Agent...

REM Get script directory
set SCRIPT_DIR=%~dp0
set PROJECT_DIR=%SCRIPT_DIR%..

cd /d "%PROJECT_DIR%"

REM Step 1: Start Smart Agent Browser (Built-in with AI UI)
echo.
echo 🌐 Step 1: Launching Smart Agent Browser...
cd /d "%PROJECT_DIR%\electron"

REM Check if node_modules exists
if not exist "node_modules" (
    echo 📦 Installing Electron dependencies...
    call npm install
)

REM Start Electron browser in background
start "Smart Agent Browser" cmd /k "npm start"
echo ✅ Smart Agent Browser starting

REM Wait a bit for browser to start
timeout /t 3 /nobreak >nul

REM Step 2: Start Agent Server
echo.
echo 🔌 Step 2: Starting Agent Server...
cd /d "%PROJECT_DIR%\..\browser-operator\agent-server\nodejs"

REM Check if node_modules exists
if not exist "node_modules" (
    echo 📦 Installing agent-server dependencies...
    call npm install
)

REM Start agent-server in new window
start "Browser Operator Agent Server" cmd /k "npm start"
echo ✅ Agent Server starting in new window
echo    WebSocket: ws://localhost:8080
echo    HTTP API: http://localhost:8081

REM Wait a bit for agent-server to start
timeout /t 2 /nobreak >nul

REM Step 3: Start Backend
echo.
echo 🐍 Step 3: Starting Backend...
cd /d "%PROJECT_DIR%\backend"

REM Activate virtual environment
if exist "venv\Scripts\activate.bat" (
    call venv\Scripts\activate.bat
) else (
    echo ⚠️  Virtual environment not found. Creating one...
    python -m venv venv
    call venv\Scripts\activate.bat
    pip install -r requirements.txt
)

REM Run migrations if needed
echo 🔄 Running migrations...
python manage.py migrate --noinput

REM Start Django server
echo.
echo ✅ Starting Django server on http://localhost:8000
echo.
echo ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
echo 🎉 Smart Agent is running!
echo.
echo Backend:     http://localhost:8000
echo Browser:     Smart Agent Browser (Electron)
echo.
echo Press Ctrl+C to stop
echo ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
echo.

python manage.py runserver

