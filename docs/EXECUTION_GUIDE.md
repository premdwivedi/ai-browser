# Smart Agent - Execution Guide

This guide explains how to set up and run Smart Agent with MCP integration.

## Prerequisites

1. **Python 3.11 or 3.12** (recommended)
2. **Browser Operator** - Download from [releases](https://github.com/BrowserOperator/browser-operator-core/releases)
3. **Node.js 18+** (for Browser Operator agent-server)
4. **Git** (to clone claude-post)
5. **uv** (for claude-post MCP server)

## Step 1: Set Up Claude-Post MCP Server

### 1.1 Install uv

```bash
# macOS/Linux
curl -LsSf https://astral.sh/uv/install.sh | sh
# Restart your terminal after installation

# Windows
# Download from: https://github.com/astral-sh/uv/releases
# Or use: powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

### 1.2 Clone and Set Up Claude-Post

```bash
# Clone the repository
git clone https://github.com/ZilongXue/claude-post.git
cd claude-post

# Create virtual environment
uv venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate

# Install dependencies
uv pip install -e .
```

### 1.3 Get Gmail App-Specific Password

1. **Enable 2-Step Verification:**
   - Go to: https://myaccount.google.com/security
   - Enable 2-Step Verification if not already enabled

2. **Generate App Password:**
   - Go to: https://myaccount.google.com/apppasswords
   - Select "Mail" and "Other (Custom name)"
   - Enter "Smart Agent" as the name
   - Copy the 16-character password (you'll need this)

## Step 2: Configure Environment Variables

### 2.1 Backend Configuration

```bash
# In the project root directory
cp env.example .env
```

Edit `.env` and set:

```env
# MCP Configuration
CLAUDE_POST_PATH=/absolute/path/to/claude-post
EMAIL_ADDRESS=your.email@gmail.com
EMAIL_PASSWORD=your-16-character-app-password
IMAP_SERVER=imap.gmail.com
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=587

# Other required settings
SECRET_KEY=your-secret-key-here
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
```

**Important:** Use the absolute path to claude-post (e.g., `C:/Users/YourName/claude-post` on Windows or `/home/username/claude-post` on Linux/Mac).

### 2.2 Browser Operator Setup

1. Download Browser Operator from [releases](https://github.com/BrowserOperator/browser-operator-core/releases)
2. Launch Browser Operator and configure your AI provider
3. See `docs/BROWSER_OPERATOR_SETUP.md` for detailed setup

## Step 3: Set Up Backend

### 3.1 Create Virtual Environment

```bash
cd backend

# Create venv
python -m venv venv

# Activate venv
# On Windows (CMD):
venv\Scripts\activate.bat
# On Windows (PowerShell):
venv\Scripts\Activate.ps1
# On Windows (Git Bash):
source venv/Scripts/activate
# On macOS/Linux:
source venv/bin/activate
```

### 3.2 Install Dependencies

```bash
# Install Python packages
pip install -r requirements.txt
```

### 3.3 Run Migrations

```bash
python manage.py migrate
```

### 3.4 Create Superuser (Optional)

```bash
python manage.py createsuperuser
```

## Step 4: Set Up Browser Operator

See `docs/BROWSER_OPERATOR_SETUP.md` for detailed Browser Operator setup instructions.

## Step 5: Running the Project

### Option A: Run Everything Separately (Recommended for Development)

**Terminal 1 - Backend:**
```bash
cd backend
source venv/bin/activate  # Or venv\Scripts\activate on Windows
python manage.py runserver
```

Backend will run on: http://localhost:8000

**Terminal 2 - Browser Operator Agent Server:**
```bash
cd ../browser-operator/agent-server/nodejs
npm start
```

This will:
- Start the agent-server on port 8081
- Connect to Browser Operator browser
- Enable workflow execution

### Option B: Quick Start Script (if available)

```bash
# From project root
./start.sh  # Linux/Mac
# or
start.bat   # Windows
```

## Step 6: Using the Application

### 6.1 Record a Workflow

1. **Open Browser Operator** browser
2. **Use Browser Operator's built-in recording** or API to record workflows
3. **Perform your workflow:**
   - Navigate to Gmail
   - Click "Compose"
   - Fill in recipient email (this will be detected as a variable)
   - Fill in subject (detected as variable)
   - Fill in body (detected as variable)
   - Click "Send"
4. **Workflows can be executed via API** or Browser Operator's UI
6. **Review the workflow** in the main window
7. **Click "Create Workflow"** to save it

### 6.2 Execute a Workflow

1. **Go to Workflows** page
2. **Select a workflow**
3. **Click "Run"** for single execution or **"Run Loop"** for batch execution
4. **For loops, provide variable data:**
   ```json
   [
     {
       "recipient_email": "user1@example.com",
       "email_subject": "Hello",
       "email_body": "This is a test email"
     },
     {
       "recipient_email": "user2@example.com",
       "email_subject": "Hello",
       "email_body": "This is another test email"
     }
   ]
   ```

### 6.3 Execution Modes

- **Dry Run**: Simulates execution without actually sending emails
- **Full Run**: Actually executes the workflow (sends emails via MCP)

## Troubleshooting

### MCP Server Not Found

**Error:** `Gmail MCP adapter not available`

**Solution:**
1. Check `CLAUDE_POST_PATH` in `.env` is correct (absolute path)
2. Verify claude-post is installed: `cd claude-post && uv pip list | grep claude`
3. Check email credentials are correct

### Email Authentication Failed

**Error:** `Failed to authenticate with Gmail`

**Solution:**
1. Verify you're using an **app-specific password**, not your regular Gmail password
2. Ensure 2-Step Verification is enabled
3. Check `EMAIL_ADDRESS` and `EMAIL_PASSWORD` in `.env`

### Backend Connection Error

**Error:** `ECONNREFUSED` or connection refused

**Solution:**
1. Ensure backend is running: `python manage.py runserver`
2. Check `API_URL` in `.env` matches backend URL
3. Verify no firewall is blocking port 8000

### Browser Operator Not Connecting

**Error:** Agent-server cannot connect to Browser Operator

**Solution:**
1. Check that Browser Operator browser is running
2. Verify at least one tab is open
3. Check agent-server status: `curl http://localhost:8081/status`
4. Restart agent-server: `cd ../browser-operator/agent-server/nodejs && npm start`

### Python Version Issues

**Error:** `Python version not supported`

**Solution:**
- Use Python 3.11 or 3.12 (not 3.14+)
- Create new venv with correct Python version:
  ```bash
  python3.12 -m venv venv
  source venv/bin/activate
  pip install -r requirements.txt
  ```

## Quick Test

To verify everything works:

1. **Start backend:** `cd backend && python manage.py runserver`
2. **Start Browser Operator agent-server:** `cd ../browser-operator/agent-server/nodejs && npm start`
3. **Record a simple Gmail workflow**
4. **Run it in dry_run mode** to verify MCP conversion works
5. **Run it in full_run mode** (with confirmation) to actually send an email

## Next Steps

- See `docs/MCP_INTEGRATION.md` for details on MCP architecture
- See `README.md` for general project information
- Check `docs/GMAIL_OAUTH_EXPLAINED.md` if you want to use OAuth (optional)

