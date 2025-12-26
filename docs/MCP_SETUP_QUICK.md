# Quick MCP Setup Guide

## Issue: "claude-post not found" Warning

If you see this warning in your backend logs:
```
WARNING gmail_adapter claude-post not found. Set CLAUDE_POST_PATH environment variable.
```

Follow these steps:

## Step 1: Clone Claude-Post

```bash
# Navigate to a directory where you want to store claude-post
# For example, next to your Smart-agent project:
cd ..
git clone https://github.com/ZilongXue/claude-post.git
cd claude-post

# Install dependencies
uv venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
uv pip install -e .
```

**Note the full path** where you cloned claude-post. For example:
- Windows: `C:\Users\YourName\claude-post`
- Mac/Linux: `/Users/YourName/claude-post` or `/home/username/claude-post`

## Step 2: Get Gmail App-Specific Password

1. **Enable 2-Step Verification:**
   - Go to: https://myaccount.google.com/security
   - Enable 2-Step Verification if not already enabled

2. **Generate App Password:**
   - Go to: https://myaccount.google.com/apppasswords
   - Select "Mail" and "Other (Custom name)"
   - Enter "Smart Agent" as the name
   - Copy the 16-character password (looks like: `abcd efgh ijkl mnop`)

## Step 3: Update .env File

Edit the `.env` file in your Smart-agent project root:

```env
# Use the FULL ABSOLUTE PATH to claude-post
# Windows example:
CLAUDE_POST_PATH=C:\Users\YourName\claude-post

# Mac/Linux example:
# CLAUDE_POST_PATH=/Users/YourName/claude-post

# Your Gmail credentials
EMAIL_ADDRESS=your.email@gmail.com
EMAIL_PASSWORD=abcdefghijklmnop  # The 16-character app password (no spaces)
IMAP_SERVER=imap.gmail.com
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=587
```

**Important:**
- Use **absolute paths** (full path from root)
- On Windows, use forward slashes `/` or escaped backslashes `\\`
- Remove spaces from the app password (it's 16 characters without spaces)

## Step 4: Restart Backend

After updating `.env`, restart your Django server:

```bash
# Stop the server (Ctrl+C)
# Then restart:
cd backend
source venv/bin/activate  # Windows: venv\Scripts\activate
python manage.py runserver
```

## Step 5: Verify

Check the backend logs. You should see:
```
INFO Gmail MCP server (claude-post) initialized successfully
```

Instead of:
```
WARNING claude-post not found
```

## Troubleshooting

### Path Not Found

**Error:** `claude-post not found` even after setting path

**Solution:**
1. Verify the path is correct:
   ```bash
   # Windows
   dir C:\Users\YourName\claude-post
   
   # Mac/Linux
   ls /Users/YourName/claude-post
   ```

2. Check that `src/email_client` exists:
   ```bash
   # Should exist:
   claude-post/src/email_client/__init__.py
   ```

3. Use forward slashes in Windows paths:
   ```env
   # Good:
   CLAUDE_POST_PATH=C:/Users/YourName/claude-post
   
   # Also works:
   CLAUDE_POST_PATH=C:\\Users\\YourName\\claude-post
   ```

### Email Authentication Failed

**Error:** `Email credentials not configured`

**Solution:**
1. Verify `EMAIL_ADDRESS` and `EMAIL_PASSWORD` are set in `.env`
2. Make sure you're using an **app-specific password**, not your regular Gmail password
3. Remove any spaces from the app password

### uv Not Found

**Error:** `uv: command not found`

**Solution:**
1. Install uv:
   ```bash
   # Mac/Linux
   curl -LsSf https://astral.sh/uv/install.sh | sh
   
   # Windows
   # Download from: https://github.com/astral-sh/uv/releases
   ```

2. Restart your terminal after installation

## Testing

Once configured, test by running a workflow in `dry_run` mode. You should see MCP operations being generated instead of UI automation steps.


