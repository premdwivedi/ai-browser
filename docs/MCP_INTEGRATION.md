# MCP (Model Context Protocol) Integration

Smart Agent uses MCP (Model Context Protocol) servers to execute workflows instead of UI automation. This provides more reliable, API-based execution.

## Architecture

- **Recording**: User actions are still recorded in the Electron app (clicks, navigation, focus events)
- **Execution**: Recorded actions are converted to MCP operations and executed via MCP servers
- **No UI Automation**: No Playwright, PyAutoGUI, or browser automation during execution

## Current Integrations

### Gmail (Claude-Post)

We use the [claude-post](https://github.com/ZilongXue/claude-post) MCP server for Gmail operations.

#### Setup

1. **Clone claude-post:**
   ```bash
   git clone https://github.com/ZilongXue/claude-post.git
   cd claude-post
   ```

2. **Install uv** (if not already installed):
   ```bash
   # macOS/Linux
   curl -LsSf https://astral.sh/uv/install.sh | sh
   
   # Windows
   # Download from: https://github.com/astral-sh/uv/releases
   ```

3. **Configure environment variables** in your `.env` file:
   ```env
   CLAUDE_POST_PATH=/path/to/claude-post
   EMAIL_ADDRESS=your.email@gmail.com
   EMAIL_PASSWORD=your-app-specific-password
   IMAP_SERVER=imap.gmail.com
   SMTP_SERVER=smtp.gmail.com
   SMTP_PORT=587
   ```

4. **Get Gmail App-Specific Password:**
   - Enable 2-Step Verification: https://myaccount.google.com/security
   - Generate App Password: https://myaccount.google.com/apppasswords
   - Use the 16-character password (not your regular Gmail password)

#### How It Works

1. **Recording**: User records a Gmail workflow (compose email, fill fields, send)
2. **Variable Detection**: System detects email fields (recipient, subject, body) as variables
3. **MCP Conversion**: Workflow steps are converted to `send_email` MCP operations
4. **Execution**: MCP server executes the email send operation via SMTP

## Workflow Execution Flow

```
User Records Workflow
    ↓
Actions Captured (clicks, navigation, focus)
    ↓
Variables Identified (recipient_email, email_subject, email_body)
    ↓
MCP Operations Generated (send_email with parameters)
    ↓
MCP Server Executes Operation
    ↓
Result Logged
```

## Adding New MCP Servers

To add support for a new service:

1. **Create MCP Adapter** in `backend/automation/adapters/mcp/`:
   ```python
   from automation.adapters.base import BaseAdapter
   from automation.mcp_client import MCPClientManager
   
   class MyServiceMCPAdapter(BaseAdapter):
       def __init__(self):
           # Initialize MCP client
           pass
       
       def my_operation(self, **kwargs):
           # Call MCP tool
           pass
   ```

2. **Register in Workflow Executor** (`backend/workflow_engine/mcp_workflow_executor.py`):
   - Add operation conversion logic
   - Add execution logic

3. **Update Action Converter** (`backend/workflow_engine/mcp_action_converter.py`):
   - Add semantic detection for your service
   - Add operation inference logic

## Benefits of MCP Approach

- ✅ **More Reliable**: API-based execution, no browser automation
- ✅ **Faster**: Direct API calls instead of UI interactions
- ✅ **Scalable**: Can handle high-volume operations
- ✅ **Maintainable**: Less brittle than UI automation
- ✅ **Extensible**: Easy to add new MCP servers

## Limitations

- ⚠️ **Service-Specific**: Each service needs its own MCP server
- ⚠️ **Setup Required**: MCP servers must be configured and running
- ⚠️ **Recording Only**: UI automation is only used for recording, not execution


