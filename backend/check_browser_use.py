#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
Quick script to check Browser Use installation and configuration.
Run this from the backend directory.
"""
import os
import sys

print("Checking Browser Use Setup...")
print("=" * 50)

# Check Python version
python_version = sys.version_info
print(f"Python version: {python_version.major}.{python_version.minor}.{python_version.micro}")

if python_version.major == 3 and python_version.minor >= 11:
    print("[OK] Python version is compatible (3.11+)")
else:
    print("[WARN] Python version may not be fully compatible (Browser Use recommends 3.11-3.13)")
print()

# Check if browser-use is installed
print("Checking browser-use installation...")
try:
    from browser_use import Agent, Browser, ChatBrowserUse
    print("[OK] browser-use package is installed")
    
    # Try to get version if available
    try:
        import browser_use
        if hasattr(browser_use, '__version__'):
            print(f"   Version: {browser_use.__version__}")
    except:
        pass
except ImportError as e:
    print(f"[ERROR] browser-use package is NOT installed")
    print(f"   Error: {e}")
    print()
    print("   To install:")
    print("   pip install browser-use")
    print("   OR")
    print("   uv pip install browser-use")
    sys.exit(1)
print()

# Check environment variables
print("Checking environment configuration...")
env_file = os.path.join(os.path.dirname(os.path.dirname(__file__)), '.env')
if os.path.exists(env_file):
    print(f"[OK] .env file found: {env_file}")
    
    with open(env_file, 'r', encoding='utf-8') as f:
        env_content = f.read()
        
    use_browser_use = 'USE_BROWSER_USE=True' in env_content or 'USE_BROWSER_USE=TRUE' in env_content
    has_api_key = 'BROWSER_USE_API_KEY=' in env_content and 'BROWSER_USE_API_KEY=\n' not in env_content and 'BROWSER_USE_API_KEY=\r\n' not in env_content
    
    if use_browser_use:
        print("[OK] USE_BROWSER_USE is set to True")
    else:
        print("[ERROR] USE_BROWSER_USE is not set to True")
        print("   Add to .env: USE_BROWSER_USE=True")
    
    if has_api_key:
        # Don't show the actual key
        api_key_line = [line for line in env_content.split('\n') if 'BROWSER_USE_API_KEY=' in line and not line.strip().startswith('#')]
        if api_key_line and len(api_key_line[0].split('=')[1].strip()) > 0:
            print("[OK] BROWSER_USE_API_KEY is set")
        else:
            print("[ERROR] BROWSER_USE_API_KEY is empty")
            print("   Get your API key from: https://cloud.browser-use.com/new-api-key")
    else:
        print("[ERROR] BROWSER_USE_API_KEY is not set")
        print("   Get your API key from: https://cloud.browser-use.com/new-api-key")
        print("   Add to .env: BROWSER_USE_API_KEY=your-api-key-here")
else:
    print(f"[WARN] .env file not found at: {env_file}")
    print("   Create .env file from env.example")
print()

# Check if Chromium is installed
print("Checking Chromium installation...")
try:
    from browser_use.browser.browser import get_chromium_path
    chromium_path = get_chromium_path()
    if chromium_path and os.path.exists(chromium_path):
        print(f"[OK] Chromium found at: {chromium_path}")
    else:
        print("[WARN] Chromium not found")
        print("   Run: uvx browser-use install")
        print("   OR: python -m browser_use.install")
except Exception as e:
    print(f"[WARN] Could not verify Chromium installation: {e}")
    print("   Run: uvx browser-use install")
print()

# Test Browser Use runner
print("Testing Browser Use runner...")
try:
    from automation.browser_use_runner import get_browser_use_runner
    runner = get_browser_use_runner()
    if runner:
        print("[OK] Browser Use runner is available")
        print(f"   Model: {runner.model_name}")
    else:
        print("[ERROR] Browser Use runner is NOT available")
        print("   Check:")
        print("   1. USE_BROWSER_USE=True in .env")
        print("   2. BROWSER_USE_API_KEY is set in .env")
        print("   3. Restart Django server after changing .env")
except Exception as e:
    print(f"[ERROR] Error testing runner: {e}")
print()

print("=" * 50)
print("Setup check complete!")
print()
print("If all checks pass, Browser Use should work.")
print("If not, follow the setup guide in QUICK_START_BROWSER_USE.md")

