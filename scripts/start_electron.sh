#!/bin/bash

# Script to start Electron browser
# This is the built-in browser for Smart Agent

echo "🚀 Starting Smart Agent Electron Browser..."

cd electron

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "📦 Installing Electron dependencies..."
    npm install
fi

# Start Electron
echo "✅ Launching Electron browser..."
# Use direct path to electron binary for better Windows compatibility
# Suppress ICU error by redirecting stderr (common Windows/Git Bash issue)
if [ -f "node_modules/electron/dist/electron.exe" ]; then
    # Windows: use electron.exe directly
    node_modules/electron/dist/electron.exe . 2>/dev/null
elif [ -f "node_modules/.bin/electron.cmd" ]; then
    node_modules/.bin/electron.cmd . 2>/dev/null
elif [ -f "node_modules/.bin/electron" ]; then
    # Unix-like: use electron from .bin
    node_modules/.bin/electron .
else
    # Fallback to npm start
    npm start 2>/dev/null
fi


