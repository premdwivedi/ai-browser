@echo off
REM Browser Use Setup Script for Windows (CMD)
REM This script sets up Browser Use in the backend environment

echo 🚀 Setting up Browser Use for Smart Agent...
echo.

REM Check if we're in the backend directory
if not exist "manage.py" (
    echo ❌ Error: Please run this script from the backend directory
    exit /b 1
)

REM Check if uv is installed
where uv >nul 2>&1
if %errorlevel% neq 0 (
    echo 📦 Installing uv...
    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
    set PATH=%USERPROFILE%\.cargo\bin;%PATH%
)

echo ✅ uv is installed
echo.

REM Check Python version
python --version
echo.

REM Create/activate virtual environment
if not exist ".venv" (
    echo 📦 Creating virtual environment with Python 3.11...
    uv venv --python 3.11
)

echo 🔌 Activating virtual environment...
call .venv\Scripts\activate.bat

REM Install browser-use
echo 📦 Installing browser-use...
uv pip install browser-use
if %errorlevel% neq 0 (
    pip install browser-use
)

REM Install Chromium
echo 📦 Installing Chromium for Browser Use...
uvx browser-use install
if %errorlevel% neq 0 (
    echo ⚠️  uvx browser-use install failed, trying alternative method...
    python -m browser_use.install
)

echo.
echo ✅ Browser Use installation complete!
echo.
echo 📝 Next steps:
echo 1. Get your API key from: https://cloud.browser-use.com/new-api-key
echo 2. Add to .env file in project root:
echo    USE_BROWSER_USE=True
echo    BROWSER_USE_API_KEY=your-api-key-here
echo.
echo 3. Restart the backend server
echo.

pause


