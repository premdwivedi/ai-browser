# Browser Use Setup Guide

Browser Use is an AI agent that autonomously interacts with the web. It takes natural language tasks, navigates web pages using Chromium via CDP, processes HTML, and repeatedly queries a language model to decide the next action—until the task is completed.

## Prerequisites

- Python 3.11 or higher
- Git Bash terminal (for Windows)
- `uv` package manager (recommended over pip)

## Installation Steps

### 1. Install uv

If you don't have `uv` installed, follow the installation guide for Windows:

```bash
# Using PowerShell (run as Administrator)
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"

# Or using Git Bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

For more details, see: [Installing uv on Windows](https://github.com/astral-sh/uv#installation)

### 2. Create Virtual Environment

Navigate to the `backend` directory and create a virtual environment:

```bash
cd backend
uv venv --python 3.11
```

### 3. Activate Virtual Environment

**On Windows (Git Bash):**
```bash
source .venv/Scripts/activate
```

**On Windows (PowerShell):**
```powershell
.venv\Scripts\Activate.ps1
```

**On Windows (CMD):**
```cmd
.venv\Scripts\activate.bat
```

### 4. Install Dependencies

Install all project dependencies including Browser Use:

```bash
uv sync
```

Or if using pip (not recommended):
```bash
pip install -r requirements.txt
```

### 5. Install Browser Use Chromium

Browser Use requires Chromium to be installed:

```bash
uvx browser-use install
```

This will download and install Chromium in the appropriate location.

### 6. Get API Key

1. Visit [Browser Use Cloud](https://cloud.browser-use.com/new-api-key)
2. Sign up or log in
3. Get your API key (you'll receive $10 of free credits)
4. Copy the API key

### 7. Configure Environment

1. Copy `env.example` to `.env` in the project root (if not already done):
   ```bash
   cp env.example .env
   ```

2. Edit `.env` and add your Browser Use configuration:
   ```bash
   # Enable Browser Use
   USE_BROWSER_USE=True
   
   # Add your API key
   BROWSER_USE_API_KEY=your-api-key-here
   
   # Recommended: Use ChatBrowserUse model (fastest + lowest cost)
   BROWSER_USE_MODEL=ChatBrowserUse
   
   # Optional: Use cloud browser for better performance
   BROWSER_USE_USE_CLOUD=True
   ```

## Configuration Options

### Model Selection

**Recommended: ChatBrowserUse**
- Optimized specifically for browser automation
- Fastest execution speed
- Lowest token cost
- Highest accuracy for browser tasks

**Other Options:**
- `ChatOpenAI` - Use OpenAI models (requires `OPENAI_API_KEY`)
- `ChatGoogle` - Use Google Gemini (requires `GOOGLE_API_KEY`)
- `ChatAnthropic` - Use Claude (requires `ANTHROPIC_API_KEY`)

See [Supported Models](https://docs.browser-use.com/customize/agent/supported-models) for complete list.

### Cloud Browser (Recommended for Production)

Enable cloud browser for:
- ✅ Bypass captchas and bot detection
- ✅ Lower latency (browser runs in cloud)
- ✅ Better performance
- ✅ Authentication handling via profile sync

Set in `.env`:
```bash
BROWSER_USE_USE_CLOUD=True
```

### Browser Settings

Control browser appearance and behavior:

```bash
# Headless mode (True/False/None for auto-detect)
BROWSER_USE_HEADLESS=None

# Window size
BROWSER_USE_WINDOW_WIDTH=1920
BROWSER_USE_WINDOW_HEIGHT=1080
```

## Usage in Smart Agent

Once configured, Browser Use will automatically be used for workflow execution when:

1. `USE_BROWSER_USE=True` in `.env`
2. `BROWSER_USE_API_KEY` is set
3. Workflow contains UI automation steps (click, type, navigate, etc.)

The system will prioritize Browser Use over other automation methods (Browser Operator, Electron, Playwright) when available.

## Testing Your Setup

Create a simple test script to verify Browser Use is working:

```python
# backend/test_browser_use.py
import asyncio
import os
from dotenv import load_dotenv
from browser_use import Agent, ChatBrowserUse

load_dotenv()

async def main():
    llm = ChatBrowserUse()
    task = "Go to https://example.com and find the main heading"
    agent = Agent(task=task, llm=llm)
    history = await agent.run()
    
    print(f"Task completed: {history.is_done()}")
    print(f"Visited URLs: {history.urls()}")
    print(f"Final result: {history.final_result()}")

if __name__ == "__main__":
    asyncio.run(main())
```

Run it:
```bash
cd backend
python test_browser_use.py
```

## Troubleshooting

### "ModuleNotFoundError: No module named 'browser_use'"

Make sure you've:
1. Activated the virtual environment
2. Run `uv sync` or `pip install -r requirements.txt`
3. Verified installation: `pip list | grep browser-use`

### "Chromium not found"

Run:
```bash
uvx browser-use install
```

### "API key not found"

1. Check `.env` file exists in project root
2. Verify `BROWSER_USE_API_KEY` is set (no quotes needed)
3. Restart Django server after changing `.env`

### "Connection timeout" or "Browser failed to start"

- Check if Chromium is installed: `uvx browser-use install`
- Try setting `BROWSER_USE_USE_CLOUD=True` for cloud browser
- Verify firewall isn't blocking connections

### Windows-specific Issues

**Git Bash path issues:**
- Use forward slashes: `source .venv/Scripts/activate`
- Or use PowerShell/CMD for activation

**Permission errors:**
- Run terminal as Administrator if needed
- Check antivirus isn't blocking Chromium

## Performance Tips

1. **Use ChatBrowserUse model** - Best performance for browser automation
2. **Enable cloud browser** - `BROWSER_USE_USE_CLOUD=True` for production
3. **Optimize tasks** - Be specific in task descriptions (see [Agent Prompting Guide](https://docs.browser-use.com/customize/agent/prompting))
4. **Use flash mode** - For simple tasks, enable `flash_mode=True` in Agent for faster execution

## Additional Resources

- [Browser Use Documentation](https://docs.browser-use.com/)
- [Browser Use GitHub](https://github.com/browser-use/browser-use)
- [Supported Models](https://docs.browser-use.com/customize/agent/supported-models)
- [Agent Prompting Guide](https://docs.browser-use.com/customize/agent/prompting)
- [Going to Production](https://docs.browser-use.com/production)

## Next Steps

After setup, Browser Use will be automatically integrated into your workflow execution. You can:

1. Record workflows using the Electron recorder
2. Execute workflows - Browser Use will handle UI automation steps
3. Monitor execution logs in Django admin or API responses

For advanced usage, see the [Browser Use Runner documentation](../backend/automation/browser_use_runner.py).


