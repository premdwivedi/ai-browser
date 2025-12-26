# Smart Agent Browser

A modern, AI-powered browser built with Electron, featuring a UI similar to Browser Operator Core.

## Features

### 🎨 Modern UI
- **Dark Theme**: Professional dark interface
- **Sidebar Panels**: AI Chat, Workflows, and Files
- **Visual Feedback**: Real-time action indicators
- **Responsive Layout**: Adapts to window size

### 🤖 AI Assistant
- **Natural Language Commands**: Type commands like "write a test email with test subject and send it to pr"
- **Chat Interface**: Conversational AI interaction
- **Gemini Integration**: Powered by Google's Gemini API
- **Visual Intelligence**: See actions being performed in real-time

### 📋 Workflow Management
- **Record Workflows**: Capture browser actions
- **Execute Workflows**: Run saved workflows
- **Workflow List**: Manage multiple workflows

### 📁 File Browser
- **Generated Files**: View files created by workflows
- **File Management**: Navigate and manage documents

### ⚙️ Settings
- **API Key Configuration**: Set your Gemini API key
- **Backend Connection**: Configure backend URL
- **Connection Status**: Real-time backend connection indicator

## Installation

```bash
cd electron
npm install
```

## Running

### Development
```bash
npm start
```

### Production
The browser auto-starts when you run:
```bash
./start.sh  # or start.bat on Windows
```

## Configuration

### Option 1: Environment Variable (Recommended)

Set your API key in environment variables:

**OpenAI (Default):**
```bash
export OPENAI_API_KEY=sk-your-key-here
```

**Gemini:**
```bash
export GEMINI_API_KEY=your-key-here
```

The browser will automatically detect and use the API key from environment.

### Option 2: Settings UI

1. Click the ⚙️ Settings button
2. Select AI Provider (OpenAI or Gemini)
3. Enter your API key
4. Get OpenAI key from: https://platform.openai.com/api-keys
5. Get Gemini key from: https://makersuite.google.com/app/apikey

2. **Backend URL**:
   - Default: `http://localhost:8000`
   - Change in Settings if needed

## Usage

### AI Chat
1. Click the 🤖 button to open AI Chat panel
2. Type a natural language command
3. Watch as the browser executes the actions
4. See visual feedback on the page

### Example Commands
- "write a test email with test subject and send it to pr"
- "navigate to google.com and search for python"
- "click the login button"
- "fill in the form with name John and email john@example.com"

### Workflows
1. Click 📋 to open Workflows panel
2. Click 🔴 Record to start recording
3. Perform actions in the browser
4. Click ⏹️ Stop to save the workflow
5. Click ▶️ Execute to run saved workflows

### Files
1. Click 📁 to open Files panel
2. View generated files from workflows
3. Click refresh to reload file list

## Architecture

- **Main Process** (`main.js`): Electron main process, handles browser view and IPC
- **Renderer** (`renderer.js`): UI logic and user interactions
- **Preload** (`preload.js`): Secure bridge between main and renderer
- **AI Assistant** (`ai-assistant.js`): Natural language to actions conversion

## Integration

The browser integrates with:
- **Django Backend**: HTTP API for workflow management
- **Gemini API**: AI-powered command interpretation
- **Electron BrowserView**: Web content rendering

## Development

### Project Structure
```
electron/
├── main.js           # Main Electron process
├── preload.js        # IPC bridge
├── renderer.js       # UI logic
├── ai-assistant.js   # AI command processing
├── index.html        # UI structure
├── styles.css        # Styling
└── package.json      # Dependencies
```

### Adding Features

1. **New Panel**: Add to `index.html`, create panel div, add toggle button
2. **New IPC Handler**: Add to `main.js` and `preload.js`
3. **UI Logic**: Add to `renderer.js`

## Troubleshooting

### Browser Not Starting
- Check Node.js is installed: `node --version`
- Reinstall dependencies: `npm install`
- Check Electron version: `npm list electron`

### AI Commands Not Working
- Verify API key is set in Settings
- Check API key is valid
- Check network connection

### Backend Connection Issues
- Verify backend is running on `http://localhost:8000`
- Check backend health endpoint: `curl http://localhost:8000/api/health/`
- Update backend URL in Settings if needed

