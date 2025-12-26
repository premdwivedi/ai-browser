# Smart Agent - AI-Driven Workflow Automation

A full-stack application that learns workflows from user demonstrations and automates them using AI, computer vision, and API integrations.

## Overview

Smart Agent allows users to:
1. **Record workflows** using Browser Operator (AI browser with multi-agent capabilities)
2. **Automatically infer** workflow steps from DOM events
3. **Detect variables** from user input (email addresses, subjects, body text)
4. **Execute workflows** via Browser Operator, MCP servers, or Playwright
5. **Run in loops** for batch operations (e.g., send emails to multiple recipients)

## Architecture

- **Backend**: Django + Django REST Framework
- **Browser**: Smart Agent Browser (Electron) - Built-in AI browser with full UI and integration
- **Execution**: Smart Agent Browser (primary), MCP servers, Playwright, or PyAutoGUI
- **Gmail Integration**: Claude-Post MCP server (https://github.com/ZilongXue/claude-post)
- **AI Integration**: Smart Agent Browser supports multiple AI providers (OpenRouter, OpenAI, Groq, LiteLLM)

## Example: Email Automation

Here is an example of the AI agent automatically navigating to Gmail and sending an email.

![Email Automation Example](/assets/email%20automation.mp4)


## Quick Start

### Prerequisites

- **Python 3.11 or 3.12** (recommended)
- **Node.js 18+** (for Smart Agent Browser)
- **Git** (to clone claude-post MCP server)
- **uv** (for claude-post - install: `curl -LsSf https://astral.sh/uv/install.sh | sh`)
- **Gmail account** with 2-Step Verification enabled (for app-specific password)

### Environment Setup

1. **Clone Claude-Post MCP Server:**
   ```bash
   git clone https://github.com/ZilongXue/claude-post.git
   cd claude-post
   uv venv
   source .venv/bin/activate  # On Windows: .venv\Scripts\activate
   uv pip install -e .
   cd ..
   ```

2. **Get Gmail App-Specific Password:**
   - Enable 2-Step Verification: https://myaccount.google.com/security
   - Generate App Password: https://myaccount.google.com/apppasswords
   - Copy the 16-character password

3. **Create `.env` file from template:**
   ```bash
   cp env.example .env
   ```

4. **Update `.env` with your configuration:**
   ```env
   CLAUDE_POST_PATH=/absolute/path/to/claude-post
   EMAIL_ADDRESS=your.email@gmail.com
   EMAIL_PASSWORD=your-16-character-app-password
   ```

**Important:** See `docs/BROWSER_OPERATOR_SETUP.md` for Browser Operator setup and `docs/EXECUTION_GUIDE.md` for detailed setup instructions.

### Backend Setup

```bash
cd backend

# Create virtual environment
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Note: No need to install Playwright - we use MCP servers for execution

# Run migrations
python manage.py migrate

# Create superuser (optional)
python manage.py createsuperuser

# Start server
python manage.py runserver
```

### Smart Agent Browser (Electron) Setup

1. **Navigate to directory**:
   ```bash
   cd electron
   ```
2. **Install Dependencies**:
   ```bash
   npm install
   ```
3. **Start Browser**:
   ```bash
   npm start
   ```

Note: Configured AI Provider settings can be accessed directly within the Electron app UI.

### Running Everything

#### Option 1: Auto-Start (Recommended - Like Old Electron)

**One command starts everything:**
```bash
# Windows
start.bat

# macOS/Linux
bash start.sh
# OR
./start.sh
```

This will automatically:
- ✅ Launch Smart Agent Browser (built-in Electron browser with AI UI)
- ✅ Start Django backend

#### Option 2: Manual Start (2 Terminals)

**Terminal 1 - Backend:**
```bash
cd backend
source venv/Scripts/activate  # Windows Git Bash
python manage.py runserver
```

**Terminal 2 - Smart Agent Browser (Electron):**
```bash
cd electron
npm start
```

**Note**: The Electron app serves as both the browser and the agent interface.

**Quick Start**: See `QUICK_START.md` for step-by-step instructions.

**Installing Browser Operator**: If auto-launch fails, see `docs/INSTALL_BROWSER_OPERATOR.md` for detailed installation instructions.

## Recording Workflows

### Using Browser Operator

1. Start Browser Operator browser
2. Start agent-server: `cd ../browser-operator/agent-server/nodejs && npm start`
3. Use Browser Operator's built-in recording capabilities
4. Workflows can be executed via the API or Browser Operator's UI

See `docs/BROWSER_OPERATOR_SETUP.md` for detailed instructions.

## Workflow Execution

### Dry Run (Simulation)

Test workflows without side effects:

```bash
POST /api/workflows/{id}/run/
{
  "run_mode": "dry_run"
}
```

### Full Run

Execute workflow with real actions:

```bash
POST /api/workflows/{id}/run/
{
  "run_mode": "full_run",
  "confirm_destructive": true
}
```

### Loop Execution

Run workflow multiple times with different variables:

```bash
POST /api/workflows/{id}/run_loop/
{
  "variable_data": [
    {"recipient_email": "user1@example.com", "email_subject": "Hello 1"},
    {"recipient_email": "user2@example.com", "email_subject": "Hello 2"}
  ],
  "run_mode": "full_run"
}
```

## Gmail Integration

### Setup OAuth2

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project
3. Enable Gmail API
4. Create OAuth 2.0 credentials
5. Add redirect URI: `http://localhost:8000/api/integrations/gmail/callback/`
6. Add credentials to `.env`:
   ```
   GOOGLE_CLIENT_ID=your_client_id
   GOOGLE_CLIENT_SECRET=your_client_secret
   ```

### Connect Gmail

1. Navigate to Integrations page
2. Click "Connect Gmail"
3. Authorize application
4. Gmail adapter now available for workflows

### Sandbox Mode

By default, Gmail adapter runs in sandbox mode (simulates sends). To use real API:
- Connect OAuth in Integrations
- Set `sandbox_mode=False` in adapter initialization

## Tesseract OCR Installation

### macOS
```bash
brew install tesseract
```

### Windows
1. Download installer from [GitHub](https://github.com/UB-Mannheim/tesseract/wiki)
2. Install to default location
3. Add to PATH or set `TESSDATA_PREFIX` environment variable

### Linux
```bash
sudo apt-get install tesseract-ocr
```

## Testing

### Run All Tests
```bash
cd backend
pytest
```

### Run Specific Test Suite
```bash
pytest tests/test_recording_analyzer.py
pytest tests/test_playwright_runner.py
pytest tests/test_integration.py
```

### Test Coverage
```bash
pytest --cov=. --cov-report=html
```

## API Endpoints

### Recordings
- `POST /api/recordings/finish/` - Upload recording artifacts
- `GET /api/recordings/{id}/` - Get recording details
- `GET /api/recordings/{id}/status/` - Get recording status

### Workflows
- `GET /api/workflows/` - List workflows
- `POST /api/workflows/` - Create workflow
- `GET /api/workflows/{id}/` - Get workflow
- `PUT /api/workflows/{id}/` - Update workflow
- `POST /api/workflows/{id}/run/` - Execute workflow
- `GET /api/workflows/{id}/runs/` - Get run history
- `GET /api/workflows/{id}/variables/` - Get variable definitions
- `POST /api/workflows/{id}/run_loop/` - Execute in loop

### Integrations
- `POST /api/integrations/gmail/connect/` - Start OAuth flow
- `GET /api/integrations/gmail/callback/` - OAuth callback

## Privacy & Security

### Data Redaction

By default, sensitive fields are automatically redacted:
- Password fields
- API keys
- Credit card numbers
- SSNs
- Tokens

To disable redaction (for testing):
```javascript
# Privacy settings can be configured in Browser Operator settings
```

### Consent

Users must explicitly consent before:
- Recording sessions
- Uploading data to backend
- Executing destructive actions

### Terms of Service Warning

⚠️ **Important**: Automating actions on third-party platforms may violate their Terms of Service. Users are warned before:
- Bulk operations on LinkedIn
- Automated posting/messaging
- High-frequency API calls

## Configuration

### Backend Settings

Edit `backend/smart_agent/settings.py`:

```python
# Video Analysis
VIDEO_FPS = 2  # Frames per second
VIDEO_CONFIDENCE_THRESHOLD = 0.6  # Minimum confidence

# Media
MEDIA_ROOT = os.path.join(BASE_DIR, 'media')
MEDIA_URL = '/media/'
```

### Browser Operator Settings

Configure in Browser Operator:
- Settings → Select AI provider → Enter credentials → Choose model → Save
- See `docs/BROWSER_OPERATOR_SETUP.md` for details

## Troubleshooting

### Browser Operator Not Working

1. Check that Browser Operator browser is running
2. Verify agent-server is running: `curl http://localhost:8081/status`
3. Check that at least one browser tab is open
4. Verify AI provider is configured in Browser Operator settings

### Playwright Not Found

```bash
cd backend
playwright install chromium
```

### Tesseract Not Found

Set environment variable:
```bash
export TESSDATA_PREFIX=/usr/share/tesseract-ocr/4.00/tessdata
```

### Gmail OAuth Failing

1. Verify redirect URI matches exactly
2. Check credentials in `.env`
3. Ensure OAuth consent screen is configured

## Alternative: Playwright-Only Recording

If Browser Operator is not suitable, see `docs/PLAYWRIGHT_ALTERNATIVE.md` for a Playwright-based recording approach.

## Development

### Project Structure

```
smart-agent/
├── backend/           # Django backend
│   ├── api/          # API views, models, serializers
│   ├── automation/    # Automation runners & adapters
│   ├── video_analysis/# Video & event analysis
│   ├── workflow_engine/# Workflow execution
│   └── tests/        # Test suite
├── electron/          # Smart Agent Browser (Electron App)
│   ├── main.js       # Main process
│   ├── renderer.js   # Renderer process
│   └── index.html    # Main UI
└── docs/             # Documentation
```

## License

MIT

## Contributing

See CONTRIBUTING.md for guidelines.
