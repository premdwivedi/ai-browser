#!/bin/bash
# Browser Use Setup Script for Windows (Git Bash)
# This script sets up Browser Use in the backend environment

set -e

echo "🚀 Setting up Browser Use for Smart Agent..."
echo ""

# Check if we're in the backend directory
if [ ! -f "manage.py" ]; then
    echo "❌ Error: Please run this script from the backend directory"
    exit 1
fi

# Check if uv is installed
if ! command -v uv &> /dev/null; then
    echo "📦 Installing uv..."
    curl -LsSf https://astral.sh/uv/install.sh | sh
    export PATH="$HOME/.cargo/bin:$PATH"
fi

echo "✅ uv is installed"
echo ""

# Check Python version
PYTHON_VERSION=$(python --version 2>&1 | awk '{print $2}' | cut -d. -f1,2)
echo "📋 Python version: $PYTHON_VERSION"

# Create/activate virtual environment
if [ ! -d ".venv" ]; then
    echo "📦 Creating virtual environment with Python 3.11..."
    uv venv --python 3.11
fi

echo "🔌 Activating virtual environment..."
source .venv/Scripts/activate 2>/dev/null || source .venv/bin/activate 2>/dev/null || {
    echo "⚠️  Could not activate .venv, using system Python"
}

# Install browser-use
echo "📦 Installing browser-use..."
uv pip install browser-use || pip install browser-use

# Install Chromium
echo "📦 Installing Chromium for Browser Use..."
uvx browser-use install || {
    echo "⚠️  uvx browser-use install failed, trying alternative method..."
    python -m browser_use.install || echo "⚠️  Alternative install method also failed"
}

echo ""
echo "✅ Browser Use installation complete!"
echo ""
echo "📝 Next steps:"
echo "1. Get your API key from: https://cloud.browser-use.com/new-api-key"
echo "2. Add to .env file in project root:"
echo "   USE_BROWSER_USE=True"
echo "   BROWSER_USE_API_KEY=your-api-key-here"
echo ""
echo "3. Restart the backend server"
echo ""


