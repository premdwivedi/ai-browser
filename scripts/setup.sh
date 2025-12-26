#!/bin/bash

# Smart Agent Setup Script

set -e

echo "🚀 Setting up Smart Agent..."

# Detect OS
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "win32" || -n "$WINDIR" ]]; then
    IS_WINDOWS=true
    PYTHON_CMD="python"
    VENV_ACTIVATE="venv/Scripts/activate"
else
    IS_WINDOWS=false
    PYTHON_CMD="python3"
    VENV_ACTIVATE="venv/bin/activate"
fi

# Check Python version
echo "Checking Python version..."
$PYTHON_CMD --version || python --version || { echo "❌ Python 3 not found"; exit 1; }

# Check Node.js version
echo "Checking Node.js version..."
node --version || { echo "❌ Node.js not found"; exit 1; }

# Setup backend
echo "📦 Setting up backend..."
cd backend

# Create virtual environment
if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    $PYTHON_CMD -m venv venv
fi

# Activate virtual environment
source $VENV_ACTIVATE

# Install dependencies
echo "Installing Python dependencies..."
pip install --upgrade pip
pip install -r requirements.txt

# Check for Tesseract
echo "Checking for Tesseract OCR..."
tesseract --version || echo "⚠️  Tesseract not found. Please install it: https://github.com/tesseract-ocr/tesseract"

# Run migrations
echo "Running database migrations..."
python manage.py migrate

# Create .env if it doesn't exist
if [ ! -f ".env" ]; then
    echo "Creating .env file..."
    cat > .env << EOF
SECRET_KEY=$(python -c 'from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())')
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
VIDEO_FPS=2
VIDEO_CONFIDENCE_THRESHOLD=0.6
PYAUTOGUI_FAILSAFE=True
ENCRYPTION_KEY=$(python -c 'import secrets; print(secrets.token_urlsafe(32))')
EOF
    echo "✅ Created .env file"
fi

cd ..

# Setup frontend
echo "📦 Setting up frontend..."
cd frontend

# Install dependencies
echo "Installing Node dependencies..."
npm install

# Create .env if it doesn't exist
if [ ! -f ".env" ]; then
    echo "Creating frontend .env file..."
    echo "REACT_APP_API_URL=http://localhost:8000/api" > .env
    echo "✅ Created frontend .env file"
fi

cd ..

echo "✅ Setup complete!"
echo ""
echo "To start the backend:"
echo "  cd backend"
if [ "$IS_WINDOWS" = true ]; then
    echo "  source venv/Scripts/activate"
else
    echo "  source venv/bin/activate"
fi
echo "  python manage.py runserver"
echo ""
echo "To start the frontend:"
echo "  cd frontend"
echo "  npm start"
echo ""
echo "Backend will run on http://localhost:8000"
echo "Frontend will run on http://localhost:3000"

