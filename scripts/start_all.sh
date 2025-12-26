#!/bin/bash

# Start everything: Backend + Browser Operator + Agent Server
# This mimics the old Electron auto-launch behavior

set -e

echo "🚀 Starting Smart Agent..."

# Detect OS
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "win32" || -n "$WINDIR" ]]; then
    IS_WINDOWS=true
    PYTHON_CMD="python"
    VENV_ACTIVATE=".venv/Scripts/activate"
else
    IS_WINDOWS=false
    PYTHON_CMD="python3"
    VENV_ACTIVATE=".venv/bin/activate"
fi

# Get script directory
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_DIR="$( cd "$SCRIPT_DIR/.." && pwd )"

cd "$PROJECT_DIR"

# Step 1: Start Smart Agent Browser (Built-in with AI UI)
echo ""
echo "🌐 Step 1: Launching Smart Agent Browser..."
cd "$PROJECT_DIR/electron"

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "📦 Installing Electron dependencies..."
    npm install
fi

# Start Electron browser in background
npm start &
BROWSER_PID=$!
echo "✅ Smart Agent Browser starting (PID: $BROWSER_PID)"

# Wait a bit for browser to start
sleep 3

# Step 2: Start Backend
echo ""
echo "🐍 Step 2: Starting Backend..."
cd "$PROJECT_DIR/backend"

# Activate virtual environment
if [ -f "$VENV_ACTIVATE" ]; then
    source "$VENV_ACTIVATE"
else
    echo "⚠️  Virtual environment not found. Creating one..."
    $PYTHON_CMD -m venv .venv
    source "$VENV_ACTIVATE"
    pip install -r requirements.txt
fi


# Run migrations if needed
echo "🔄 Running migrations..."
$PYTHON_CMD manage.py migrate --noinput

# Start Django server
echo ""
echo "✅ Starting Django server on http://localhost:8000"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🎉 Smart Agent is running!"
echo ""
echo "Backend:     http://localhost:8000"
echo "Browser:     Smart Agent Browser (Electron)"
echo ""
echo "Press Ctrl+C to stop all services"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Trap Ctrl+C to cleanup
trap "echo ''; echo '🛑 Stopping services...'; exit" INT TERM

# Start Django (foreground)
$PYTHON_CMD manage.py runserver

