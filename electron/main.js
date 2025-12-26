const { app, BrowserWindow, BrowserView, ipcMain } = require('electron');
const path = require('path');
const http = require('http');
const https = require('https');
const fs = require('fs');

// Helper function to check backend health using Node's http/https
async function checkBackendHealth(backendUrl = 'http://localhost:8000') {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(backendUrl);
    const client = urlObj.protocol === 'https:' ? https : http;
    // Ensure we don't double up on /api/ - backendUrl should be base URL
    const baseUrl = backendUrl.replace(/\/api\/?$/, ''); // Remove trailing /api if present
    const healthUrl = `${baseUrl}/api/health/`;

    const req = client.get(healthUrl, { timeout: 3000 }, (res) => {
      const isOk = res.statusCode >= 200 && res.statusCode < 300;
      resolve(isOk);
    });

    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.setTimeout(3000);
  });
}
const AIAssistant = require('./ai-assistant');
const TabManager = require('./tab-manager');
const BrowserUseClient = require('./browser-use-client');

// Load environment variables from .env file if it exists
function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8');
    envContent.split('\n').forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
        const [key, ...valueParts] = trimmed.split('=');
        const value = valueParts.join('=').trim().replace(/^["']|["']$/g, '');
        if (key && value) {
          process.env[key] = value;
        }
      }
    });
    console.log('Loaded environment variables from .env file');
  }
}

// Load .env before anything else
loadEnvFile();

// Enable remote debugging for browser-use integration
// This allows browser-use to connect to Electron's browser via CDP
const REMOTE_DEBUGGING_PORT = 9222; // Default Chrome DevTools Protocol port
app.commandLine.appendSwitch('remote-debugging-port', REMOTE_DEBUGGING_PORT.toString());
console.log(`🔌 Remote debugging enabled on port ${REMOTE_DEBUGGING_PORT} for browser-use integration`);

// Stealth Mode Configuration
// Apply stealth techniques similar to puppeteer-extra-plugin-stealth
const stealthEnabled = process.env.ELECTRON_STEALTH_ENABLED !== 'false';
if (stealthEnabled) {
  // Remove automation indicators
  app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');

  // Spoof user agent (use a real Chrome user agent)
  const userAgent = process.env.ELECTRON_USER_AGENT ||
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  app.commandLine.appendSwitch('user-agent', userAgent);

  // Additional stealth flags
  app.commandLine.appendSwitch('disable-dev-shm-usage');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-setuid-sandbox');
  app.commandLine.appendSwitch('disable-web-security'); // Only if needed, use with caution
  app.commandLine.appendSwitch('disable-features', 'IsolateOrigins,site-per-process');

  console.log('🥷 Stealth mode enabled - Anti-detection techniques applied');
} else {
  console.log('🔓 Stealth mode disabled');
}

let mainWindow = null;
let loadingWindow = null; // Loading window shown while backend starts
let browserView = null; // Keep for backward compatibility
let tabManager = null; // New tab manager
let aiAssistant = null;
let browserUseClient = null; // Browser Use client
let isRecordingActive = false;
let recordedEvents = []; // Store events across page navigations
let setupTabListenersFn = null; // Store setupTabListeners function reference

// Check if running in dev mode
const isDevMode = process.argv.includes('--dev') || process.env.NODE_ENV === 'development' || !app.isPackaged;

// Function to check if backend is ready (using helper function above)

// Backend readiness flag
let backendReadyFlag = false;

// IPC handler for backend readiness (from loading window) - register early so it's available
ipcMain.handle('backend-ready', async () => {
  console.log('✅ Backend ready signal received from loading window');
  backendReadyFlag = true;
  // Don't close the loading window here - let the main process handle it
  return { success: true };
});

// Function to create loading window
function createLoadingWindow() {
  loadingWindow = new BrowserWindow({
    width: 600,
    height: 500,
    frame: false,
    transparent: false,
    backgroundColor: '#0a0e27',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      devTools: false // Disable DevTools for loading window
    },
    resizable: false,
    center: true,
    show: false
  });

  // Load loading page
  loadingWindow.loadFile(path.join(__dirname, 'loading', 'index.html'));

  // Show window when ready
  loadingWindow.once('ready-to-show', () => {
    loadingWindow.show();
  });

  return loadingWindow;
}

// Function to wait for backend to be ready
async function waitForBackend(backendUrl = 'http://localhost:8000', maxAttempts = 60) {
  console.log('⏳ Waiting for backend to be ready...');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Check both the flag (set by loading window) and direct health check
    const isReady = backendReadyFlag || await checkBackendHealth(backendUrl);

    if (isReady) {
      console.log('✅ Backend is ready!');
      return true;
    }

    if (attempt % 10 === 0) {
      console.log(`⏳ Backend check attempt ${attempt}/${maxAttempts}...`);
    }

    // Wait 5 seconds before next check
    await new Promise(resolve => setTimeout(resolve, 5000));
  }

  console.warn('⚠️ Backend health check timeout after', maxAttempts, 'attempts');
  return false;
}

// Helper function to inject recorder script (module-level for IPC handlers)
async function injectRecorderScript(browserView) {
  if (!browserView || !browserView.webContents) return;

  try {
    const recorderScriptPath = path.join(__dirname, 'recorder-inject.js');
    const recorderScript = fs.readFileSync(recorderScriptPath, 'utf8');

    await browserView.webContents.executeJavaScript(`
      (function() {
        ${recorderScript}
        return true;
      })()
    `);
  } catch (error) {
    console.error('Error injecting recorder script:', error);
  }
}

// Helper function to inject stealth script (module-level for IPC handlers)
async function injectStealthScript(browserView) {
  if (!browserView || !browserView.webContents) return;

  // Check if stealth mode is enabled (default: true)
  const stealthEnabled = process.env.ELECTRON_STEALTH_ENABLED !== 'false';
  if (!stealthEnabled) {
    console.log('🔓 Stealth mode is disabled');
    return;
  }

  try {
    const stealthScriptPath = path.join(__dirname, 'stealth-inject.js');
    const stealthScript = fs.readFileSync(stealthScriptPath, 'utf8');

    // Inject before page scripts run (inject at DOMContentLoaded or earlier)
    await browserView.webContents.executeJavaScript(`
      (function() {
        ${stealthScript}
        return true;
      })()
    `);

    console.log('✅ Stealth plugin injected successfully');
  } catch (error) {
    console.error('Error injecting stealth script:', error);
  }
}

// Helper function to get active browser view (module-level for IPC handlers)
function getActiveBrowserView() {
  if (tabManager) {
    const activeTab = tabManager.getActiveTab();
    if (activeTab && activeTab.browserView) {
      return activeTab.browserView;
    }
  }
  return browserView; // Fallback for backward compatibility
}

function createWindow() {
  // Create the main window
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      devTools: isDevMode // Enable DevTools in dev mode
    },
    titleBarStyle: 'default',
    show: false
  });

  // Open DevTools only if explicitly requested via --dev flag
  // Don't open automatically based on NODE_ENV or packaging status
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
    console.log('🔧 Dev mode enabled - DevTools opened for main window');
  }

  // Load the UI
  mainWindow.loadFile('index.html');

  // Show window when ready
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();

    // Create a default browser tab IMMEDIATELY when window is ready
    // This ensures the tab exists before any automation requests come in
    // The default tab with about:blank is safe and won't trigger security watchdog issues
    // Environment info sent to renderer
    // (Default tab is created at the end of createWindow)

    // Send environment info to renderer
    mainWindow.webContents.send('env-info', {
      hasOpenAI: !!process.env.OPENAI_API_KEY,
      hasGemini: !!process.env.GEMINI_API_KEY,
      defaultProvider: process.env.OPENAI_API_KEY ? 'openai' : (process.env.GEMINI_API_KEY ? 'gemini' : 'openai')
    });
  });

  // Create tab manager (replaces single browserView)
  tabManager = new TabManager(mainWindow);

  // Initialize Browser Use client
  const backendUrl = process.env.BACKEND_URL || process.env.API_URL || 'http://localhost:8000';
  browserUseClient = new BrowserUseClient(backendUrl || 'http://localhost:8000');

  // IPC handler to get CDP endpoint for browser-use integration
  ipcMain.handle('browser-use:get-cdp-endpoint', async () => {
    if (!tabManager) {
      return { success: false, error: 'Tab manager not initialized' };
    }

    // CRITICAL: Ensure a default tab exists before returning CDP endpoint
    // This prevents browser-use from seeing the main window's file:// URL tab
    // which would trigger the security watchdog
    let activeTab = tabManager.getActiveTab();

    if (!activeTab || tabManager.getAllTabs().length === 0) {
      console.log('⚠️ No active tab found, creating default tab for browser-use...');
      try {
        await tabManager.createTab('about:blank', true, setupTabListenersFn);
        activeTab = tabManager.getActiveTab();
        console.log('✅ Default tab created successfully');
      } catch (err) {
        console.error('❌ Failed to create default tab:', err);
        return { success: false, error: 'Failed to create default tab: ' + err.message };
      }
    }

    if (!activeTab) {
      return { success: false, error: 'No active tab available' };
    }

    try {
      // Enable CDP debugging if not already enabled
      try {
        activeTab.browserView.webContents.debugger.attach('1.3');
      } catch (err) {
        // Already attached or error
        if (!err.message.includes('already attached')) {
          console.warn('Failed to attach debugger:', err.message);
        }
      }

      // Return HTTP base URL instead of WebSocket URL
      // This allows browser-use to create its own tabs with proper allowed_domains
      // Browser-use will query /json/version and create tabs as needed
      const cdpHttpUrl = `http://localhost:${REMOTE_DEBUGGING_PORT}`;

      return {
        success: true,
        endpoint: cdpHttpUrl,
        tabId: activeTab.tabId,
        webContentsId: activeTab.browserView.webContents.id,
        note: 'HTTP base URL - browser-use will create its own tabs'
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });

  // Helper function to set up tab listeners
  setupTabListenersFn = function (tab) {
    // Set up network logging for the tab
    if (isDevMode) {
      tab.browserView.webContents.on('did-finish-load', () => {
        console.log('✅ Browser view loaded:', tab.browserView.webContents.getURL());
      });

      tab.browserView.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
        console.error('❌ Browser view failed to load:', errorCode, errorDescription);
      });

      // Log console messages from browser view - only errors and warnings, not info
      tab.browserView.webContents.on('console-message', (event, level, message) => {
        // Only log warnings (1) and errors (2), skip info (0)
        if (level > 0) {
          const levelIcon = level === 1 ? '⚠️' : '❌';
          console.log(`${levelIcon} [BrowserView]`, message);
        }
      });

      // Log network requests - only log localhost/backend requests, not external sites
      const filter = { urls: ['http://localhost/*', 'http://127.0.0.1/*'] };

      tab.browserView.webContents.session.webRequest.onBeforeRequest(filter, (details, callback) => {
        console.log('🌐 Request:', details.method, details.url);
        callback({});
      });

      tab.browserView.webContents.session.webRequest.onCompleted(filter, (details) => {
        console.log('✅ Response:', details.statusCode, details.url);
      });

      tab.browserView.webContents.session.webRequest.onErrorOccurred(filter, (details) => {
        console.error('❌ Request error:', details.error, details.url);
      });
    }

    // Inject recorder script on page load
    // IMPORTANT: We inject AFTER collecting events from previous page
    // The did-finish-load event fires AFTER navigation completes, so events from previous page
    // should already be collected by will-navigate or did-start-loading handlers
    // Inject stealth script as early as possible (DOM ready)
    tab.browserView.webContents.once('dom-ready', async () => {
      await injectStealthScript(tab.browserView);
    });

    tab.browserView.webContents.on('did-finish-load', async () => {
      // First, try one more time to collect any remaining events from the old page
      // (in case they weren't collected earlier - this is a safety net)
      if (isRecordingActive) {
        try {
          // The old page context might still be briefly accessible
          const remainingEvents = await tab.browserView.webContents.executeJavaScript(`
            (function() {
              if (window.__workflowRecorder && window.__workflowRecorder.isRecording()) {
                const events = window.__workflowRecorder.getEvents();
                console.log('[Recorder] Final collection attempt, got', events.length, 'events');
                return events;
              }
              return [];
            })()
          `).catch(() => {
            // Old page context is gone, that's expected
            return [];
          });

          if (remainingEvents && remainingEvents.length > 0) {
            // Merge with accumulated events
            const newEvents = remainingEvents.filter(e => {
              const exists = recordedEvents.some(existing => {
                const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
                const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
                const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');
                return timeMatch && typeMatch && selectorMatch;
              });
              return !exists;
            });

            if (newEvents.length > 0) {
              recordedEvents = [...recordedEvents, ...newEvents];
            }
          }
        } catch (err) {
          // Expected - old page context is destroyed
        }
      }

      await injectRecorderScript(tab.browserView);

      // Inject stealth script (anti-detection)
      await injectStealthScript(tab.browserView);

      // If recording is active, start it again and record navigation to new page
      if (isRecordingActive) {
        try {
          // Wait a bit for page to fully load
          await new Promise(resolve => setTimeout(resolve, 200));

          await tab.browserView.webContents.executeJavaScript(`
            (function() {
              if (window.__workflowRecorder && !window.__workflowRecorder.isRecording()) {
                window.__workflowRecorder.start();
                // Record navigation to new page
                if (window.__workflowRecorder) {
                  window.__workflowRecorder.recordNavigation();
                }
              }
              return true;
            })()
          `);
        } catch (error) {
          console.error('Error restarting recording:', error);
        }
      }
    });

    async function collectEventsBeforeNavigation(reason = 'navigation') {
      if (!isRecordingActive || tabManager.getActiveTab()?.tabId !== tab.tabId) {
        return;
      }

      try {
        let collectedEvents = [];
        let attempts = 0;
        const maxAttempts = 5;

        while (attempts < maxAttempts) {
          try {
            const result = await tab.browserView.webContents.executeJavaScript(`
              (function() {
                if (window.__workflowRecorder && window.__workflowRecorder.isRecording()) {
                  return window.__workflowRecorder.getEvents();
                }
                return [];
              })()
            `);

            if (result && Array.isArray(result)) {
              if (result.length > collectedEvents.length) {
                collectedEvents = result;
              }
            }
          } catch (err) {
            // Ignore errors during collection attempts
          }

          attempts++;
          if (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 100));
          }
        }

        if (collectedEvents && collectedEvents.length > 0) {
          const newEvents = collectedEvents.filter(e => {
            const exists = recordedEvents.some(existing => {
              const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
              const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
              const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');
              return timeMatch && typeMatch && selectorMatch;
            });
            return !exists;
          });

          if (newEvents.length > 0) {
            recordedEvents = [...recordedEvents, ...newEvents];
          }
        }
      } catch (err) {
        // Ignore collection errors
      }
    }

    tab.browserView.webContents.on('will-navigate', async (event, url) => {
      const activeBrowserView = getActiveBrowserView();
      if (activeBrowserView && activeBrowserView.webContents && tabManager.getActiveTab()?.tabId === tab.tabId && isRecordingActive) {
        try {
          const immediateEvents = await activeBrowserView.webContents.executeJavaScript(`
            (function() {
              if (window.__workflowRecorder && window.__workflowRecorder.isRecording()) {
                return window.__workflowRecorder.getEvents();
              }
              return [];
            })()
          `).catch(() => []);

          if (immediateEvents && immediateEvents.length > 0) {
            const newEvents = immediateEvents.filter(e => {
              const exists = recordedEvents.some(existing => {
                const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
                const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
                const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');
                return timeMatch && typeMatch && selectorMatch;
              });
              return !exists;
            });

            if (newEvents.length > 0) {
              recordedEvents = [...recordedEvents, ...newEvents];
            }
          }
        } catch (err) {
          // Ignore immediate collection errors
        }
      }

      await collectEventsBeforeNavigation('will-navigate to ' + url);
    });

    tab.browserView.webContents.on('did-start-loading', async () => {
      await collectEventsBeforeNavigation('page load/reload');
      if (tabManager.getActiveTab()?.tabId === tab.tabId) {
        mainWindow.webContents.send('loading-state', true);
      }
    });

    tab.browserView.webContents.on('did-navigate', (event, url) => {
      if (tabManager.getActiveTab()?.tabId === tab.tabId) {
        mainWindow.webContents.send('url-changed', url);
      }
    });

    tab.browserView.webContents.on('did-navigate-in-page', (event, url) => {
      if (tabManager.getActiveTab()?.tabId === tab.tabId) {
        mainWindow.webContents.send('url-changed', url);
      }
    });

    // Handle page title
    tab.browserView.webContents.on('page-title-updated', (event, title) => {
      if (tabManager.getActiveTab()?.tabId === tab.tabId) {
        mainWindow.webContents.send('title-changed', title);
      }
    });

    // Handle loading state

    tab.browserView.webContents.on('did-stop-loading', () => {
      if (tabManager.getActiveTab()?.tabId === tab.tabId) {
        mainWindow.webContents.send('loading-state', false);
      }
    });
  }

  // Create initial tab for backward compatibility
  tabManager.createTab('https://www.google.com', true, setupTabListenersFn).then(tab => {
    browserView = tab.browserView; // Keep reference for backward compatibility
    if (isDevMode) {
      console.log('🌐 Network request logging enabled (localhost only)');
    }
  });

  // Handle window resize
  mainWindow.on('resize', () => {
    if (tabManager) {
      tabManager.handleResize();
    } else {
      updateBrowserViewBounds(); // Fallback for old code
    }
  });

  // Note: injectRecorderScript and getActiveBrowserView are defined at module level

  // Enhanced logging in dev mode
  if (isDevMode) {
    // Log console messages from renderer
    mainWindow.webContents.on('console-message', (event, level, message) => {
      const levelIcon = level === 0 ? 'ℹ️' : level === 1 ? '⚠️' : '❌';
      console.log(`${levelIcon} [Renderer]`, message);
    });

    // Log IPC calls (will be added per handler)
    console.log('📡 IPC handlers registered - monitor DevTools console for IPC logs');
  }

  // Tab listeners are now set up via the setupTabListeners callback in createTab
}

function updateBrowserViewBounds() {
  if (!mainWindow || !browserView) return;

  const bounds = mainWindow.getBounds();
  const topBarHeight = 50; // Height of top navigation bar
  const statusBarHeight = 28; // Height of status bar
  const sidebarWidth = 350; // Width of sidebar

  browserView.setBounds({
    x: sidebarWidth,
    y: topBarHeight,
    width: bounds.width - sidebarWidth,
    height: bounds.height - topBarHeight - statusBarHeight
  });
}

function hideBrowserView() {
  if (!mainWindow || !browserView) return;
  // Hide browser view by moving it off-screen
  browserView.setBounds({
    x: -10000,
    y: -10000,
    width: 1,
    height: 1
  });
}

function showBrowserView() {
  if (!mainWindow || !browserView) return;
  // Show browser view by restoring bounds
  updateBrowserViewBounds();
}

// IPC handlers
ipcMain.handle('navigate', (event, url) => {
  if (browserView && browserView.webContents) {
    browserView.webContents.loadURL(url);
    return { success: true };
  }
  return { success: false, error: 'Browser not initialized' };
});

ipcMain.handle('go-back', () => {
  if (browserView && browserView.webContents) {
    browserView.webContents.goBack();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('go-forward', () => {
  if (browserView && browserView.webContents) {
    browserView.webContents.goForward();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('reload', () => {
  if (browserView && browserView.webContents) {
    browserView.webContents.reload();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('get-url', () => {
  if (tabManager) {
    const activeTab = tabManager.getActiveTab();
    if (activeTab) {
      return { url: activeTab.url };
    }
  }
  if (browserView && browserView.webContents) {
    return { url: browserView.webContents.getURL() };
  }
  return { url: '' };
});

// ==================== Tab Management IPC Handlers ====================

ipcMain.handle('tabs:create', async (event, url = 'about:blank') => {
  if (!tabManager) {
    return { success: false, error: 'Tab manager not initialized' };
  }
  try {
    // Use stored setupTabListeners function if available
    const tab = await tabManager.createTab(url, true, setupTabListenersFn);
    return { success: true, tab: { tabId: tab.tabId, url: tab.url, title: tab.title } };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('tabs:close', async (event, tabId) => {
  if (!tabManager) {
    return { success: false, error: 'Tab manager not initialized' };
  }
  try {
    const result = tabManager.closeTab(tabId);
    return { success: result };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('tabs:switch', async (event, tabId) => {
  if (!tabManager) {
    return { success: false, error: 'Tab manager not initialized' };
  }
  try {
    const result = tabManager.setActiveTab(tabId);
    return { success: result };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('tabs:list', () => {
  if (!tabManager) {
    return { success: false, tabs: [] };
  }
  return { success: true, tabs: tabManager.getAllTabs(), activeTabId: tabManager.activeTabId };
});

ipcMain.handle('tabs:navigate', async (event, tabId, url) => {
  if (!tabManager) {
    return { success: false, error: 'Tab manager not initialized' };
  }
  try {
    if (tabId) {
      // Navigate specific tab
      const tab = tabManager.tabs.get(tabId);
      if (tab) {
        await tab.browserView.webContents.loadURL(url);
        return { success: true };
      }
      return { success: false, error: 'Tab not found' };
    } else {
      // Navigate active tab
      const result = await tabManager.navigateTo(url);
      return { success: result };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

async function executeBrowserAction(action) {
  // Use tab manager if available, otherwise fallback to browserView
  let activeBrowserView = null;
  if (tabManager) {
    const activeTab = tabManager.getActiveTab();
    if (activeTab) {
      activeBrowserView = activeTab.browserView;
    }
  }

  // Fallback to old browserView for backward compatibility
  if (!activeBrowserView) {
    activeBrowserView = browserView;
  }

  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: false, error: 'Browser not initialized' };
  }

  try {
    const { type, selector, text, url } = action;

    switch (type) {
      case 'newtab':
        // Open a new tab with the specified URL
        if (!url) {
          return { success: false, error: 'Newtab action missing URL' };
        }
        if (tabManager) {
          // Find setupTabListeners function from closure
          // We'll pass it as a parameter - need to get it from the createWindow scope
          // For now, create tab and set up listeners manually
          const newTab = await tabManager.createTab(url, true, (tab) => {
            // Set up listeners for the new tab (same as initial tab)
            if (tab.browserView && tab.browserView.webContents) {
              tab.browserView.webContents.on('did-finish-load', async () => {
                await injectRecorderScript(tab.browserView);
                await injectStealthScript(tab.browserView);

                if (isRecordingActive) {
                  try {
                    await tab.browserView.webContents.executeJavaScript(`
                      (function() {
                        if (window.__workflowRecorder && !window.__workflowRecorder.isRecording()) {
                          window.__workflowRecorder.start();
                          // Record navigation to new page
                          if (window.__workflowRecorder) {
                            window.__workflowRecorder.recordNavigation();
                          }
                        }
                        return true;
                      })()
                    `);
                  } catch (error) {
                    console.error('Error restarting recording:', error);
                  }
                }
              });

              // Collect events before page context is destroyed
              async function collectEventsBeforeNavigationNewTab(reason = 'navigation') {
                if (!isRecordingActive || tabManager.getActiveTab()?.tabId !== tab.tabId) {
                  return;
                }

                try {
                  // Try multiple times to ensure we get all events (navigation can be very fast)
                  let collectedEvents = [];
                  let attempts = 0;
                  const maxAttempts = 3;

                  while (attempts < maxAttempts) {
                    const result = await tab.browserView.webContents.executeJavaScript(`
                      (function() {
                        if (window.__workflowRecorder && window.__workflowRecorder.isRecording()) {
                          const events = window.__workflowRecorder.getEvents();
                          console.log('[Recorder] Collecting', events.length, 'events before', '${reason}', '(attempt ${attempts + 1})');
                          return events;
                        }
                        return [];
                      })()
                    `);

                    if (result && Array.isArray(result) && result.length > collectedEvents.length) {
                      collectedEvents = result;
                    }

                    attempts++;
                    if (attempts < maxAttempts) {
                      await new Promise(resolve => setTimeout(resolve, 50));
                    }
                  }

                  if (collectedEvents && collectedEvents.length > 0) {

                    // Filter out events we've already collected (more lenient matching)
                    const newEvents = collectedEvents.filter(e => {
                      // Check if this event already exists in recordedEvents
                      const exists = recordedEvents.some(existing => {
                        // Match by timestamp (within 100ms) and type and selector
                        const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
                        const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
                        const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');

                        // Only consider it a duplicate if all three match closely
                        return timeMatch && typeMatch && selectorMatch;
                      });

                      return !exists;
                    });

                    if (newEvents.length > 0) {
                      recordedEvents = [...recordedEvents, ...newEvents];
                    }
                  }
                } catch (err) {
                  // Ignore collection errors
                }
              }

              tab.browserView.webContents.on('will-navigate', async (event, navUrl) => {
                await collectEventsBeforeNavigationNewTab('will-navigate to ' + navUrl);
              });

              // Handle reload and other navigations - combined with loading state
              tab.browserView.webContents.on('did-start-loading', async () => {
                await collectEventsBeforeNavigationNewTab('page load/reload');
                if (tabManager.getActiveTab()?.tabId === tab.tabId) {
                  mainWindow.webContents.send('loading-state', true);
                }
              });

              tab.browserView.webContents.on('did-navigate', (event, navUrl) => {
                if (tabManager.getActiveTab()?.tabId === tab.tabId) {
                  mainWindow.webContents.send('url-changed', navUrl);
                }
              });

              tab.browserView.webContents.on('did-navigate-in-page', (event, navUrl) => {
                if (tabManager.getActiveTab()?.tabId === tab.tabId) {
                  mainWindow.webContents.send('url-changed', navUrl);
                }
              });

              tab.browserView.webContents.on('page-title-updated', (event, title) => {
                if (tabManager.getActiveTab()?.tabId === tab.tabId) {
                  mainWindow.webContents.send('title-changed', title);
                }
              });

              tab.browserView.webContents.on('did-stop-loading', () => {
                if (tabManager.getActiveTab()?.tabId === tab.tabId) {
                  mainWindow.webContents.send('loading-state', false);
                }
              });
            }
          });
          return { success: true, tabId: newTab.tabId };
        }
        return { success: false, error: 'Tab manager not available' };

      case 'switchtab':
        // Switch to a tab by index (1-based) or "next"/"previous"
        if (!tabManager) {
          return { success: false, error: 'Tab manager not available' };
        }
        const allTabs = tabManager.getAllTabs();
        if (allTabs.length === 0) {
          return { success: false, error: 'No tabs available' };
        }

        let targetTabId = null;
        if (text === 'next') {
          const currentIndex = allTabs.findIndex(t => t.tabId === tabManager.activeTabId);
          const nextIndex = (currentIndex + 1) % allTabs.length;
          targetTabId = allTabs[nextIndex].tabId;
        } else if (text === 'previous' || text === 'prev') {
          const currentIndex = allTabs.findIndex(t => t.tabId === tabManager.activeTabId);
          const prevIndex = (currentIndex - 1 + allTabs.length) % allTabs.length;
          targetTabId = allTabs[prevIndex].tabId;
        } else {
          const tabIndex = parseInt(text || '1') - 1; // Convert to 0-based
          if (tabIndex >= 0 && tabIndex < allTabs.length) {
            targetTabId = allTabs[tabIndex].tabId;
          }
        }

        if (targetTabId) {
          tabManager.setActiveTab(targetTabId);
          return { success: true, tabId: targetTabId };
        }
        return { success: false, error: 'Invalid tab index or identifier' };

      case 'closetab':
        // Close the current tab
        if (!tabManager) {
          return { success: false, error: 'Tab manager not available' };
        }
        const activeTab = tabManager.getActiveTab();
        if (!activeTab) {
          return { success: false, error: 'No active tab to close' };
        }
        const closed = tabManager.closeTab(activeTab.tabId);
        return { success: closed };

      case 'navigate':
        if (!url) {
          return { success: false, error: 'Navigate action missing URL' };
        }
        activeBrowserView.webContents.loadURL(url);
        return { success: true };

      case 'click':
        if (!selector) {
          return { success: false, error: 'Click action missing selector' };
        }

        // Escape selector for JavaScript string
        const escapedSelector = selector.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/`/g, '\\`').replace(/\n/g, '\\n');

        try {
          // Wait a bit for page to be ready
          await new Promise(resolve => setTimeout(resolve, 200));

          const clickResult = await activeBrowserView.webContents.executeJavaScript(`
          (() => {
              try {
                const selector = ${JSON.stringify(selector)};
            
            // Try multiple selector strategies
                let element = null;
                
                // Try direct querySelector first
                try {
                  if (selector && selector.trim()) {
                    element = document.querySelector(selector);
                  }
                } catch (e) {
                  // Silently fail and try other methods
                }
            
            // If not found, try by aria-label
                if (!element && selector && selector.includes('aria-label')) {
                  try {
                    const labelMatch = selector.match(/aria-label[^=]*=["']([^"']+)["']/);
              if (labelMatch) {
                      const searchLabel = labelMatch[1].toLowerCase();
                      const allWithAriaLabel = document.querySelectorAll('[aria-label]');
                      for (let i = 0; i < allWithAriaLabel.length; i++) {
                        const el = allWithAriaLabel[i];
                        const attr = (el.getAttribute('aria-label') || '').toLowerCase();
                        if (attr.includes(searchLabel)) {
                          element = el;
                          break;
                        }
                      }
                    }
                  } catch (e) {
                    // Silently fail
              }
            }
            
                // Try by text content (common for Gmail buttons)
            if (!element) {
                  try {
                    const searchText = selector.toLowerCase();
                    if (searchText.includes('compose') || searchText.includes('send')) {
                      const allButtons = document.querySelectorAll('div[role="button"], button, a[role="button"]');
                      for (let i = 0; i < allButtons.length; i++) {
                        const btn = allButtons[i];
                        const label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.textContent || '')).toLowerCase();
                        if (searchText.includes('compose') && label.includes('compose')) {
                          element = btn;
                          break;
                        } else if (searchText.includes('send') && label.includes('send') && !label.includes('schedule')) {
                          // For Send button, make sure it's not "Schedule send"
                          element = btn;
                          break;
                        }
                      }
                    }
                  } catch (e) {
                    // Silently fail
                  }
                }
                
                // Special handling for Gmail Send button - try multiple strategies
                if (!element && selector && selector.includes('Send')) {
                  try {
                    // Strategy 1: Direct aria-label match in compose dialog
                    const dialog = document.querySelector('[role="dialog"]');
                    if (dialog) {
                      const sendButtons = dialog.querySelectorAll('div[role="button"]');
                      for (let btn of sendButtons) {
                        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
                        if (label.includes('send') && !label.includes('schedule')) {
                          const style = window.getComputedStyle(btn);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            element = btn;
                            break;
                          }
                        }
                      }
                    }
                    
                    // Strategy 2: Look for Send button in compose dialog toolbar
                    if (!element && dialog) {
                      const toolbar = dialog.querySelector('[role="toolbar"]') || dialog;
                      const buttons = toolbar.querySelectorAll('div[role="button"]');
                      for (let btn of buttons) {
                        const label = (btn.getAttribute('aria-label') || '').toLowerCase();
                        if (label.includes('send') && !label.includes('schedule')) {
                          element = btn;
                          break;
                        }
                      }
                    }
                  } catch (e) {
                    // Silently fail
                  }
                }
                
                if (element && element instanceof Element && element.isConnected) {
                  // Scroll element into view first
                  try {
                    element.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
                  } catch (e) {
                    // Ignore scroll errors
                  }
                  
                  // Return a promise that waits before clicking
                  return new Promise((resolve) => {
                    setTimeout(() => {
                      try {
                        // Check element is still connected
                        if (!element.isConnected) {
                          return resolve({ success: false, error: 'Element no longer in DOM' });
                        }
                        
                        // Focus first
                        try {
              element.focus();
                        } catch (e) {
                          // Ignore focus errors
                        }
                        
                        // Use native click() method which is safer for Gmail
                        // This prevents interference with Gmail's event handlers that might reference dragEvent
                        if (typeof element.click === 'function') {
                          // Native click is most compatible
              element.click();
                        } else {
                          // Fallback: create and dispatch click event
                          const rect = element.getBoundingClientRect();
                          const clickEvent = new MouseEvent('click', {
                            bubbles: true,
                            cancelable: true,
                            view: window,
                            buttons: 1,
                            clientX: rect.left + rect.width / 2,
                            clientY: rect.top + rect.height / 2
                          });
                          element.dispatchEvent(clickEvent);
            }
                        
                        resolve({ success: true, found: true });
                      } catch (e) {
                        resolve({ success: false, error: 'Click failed: ' + e.message });
                      }
                    }, 150); // Wait for scroll to complete
                  });
                }
                return { success: false, found: false, error: 'Element not found' };
              } catch (error) {
                return { success: false, error: error.message, stack: error.stack };
              }
          })()
          `, true); // true = returnPromiseValue

          // The result should be an object with success/error properties
          if (clickResult && typeof clickResult === 'object') {
            if (clickResult.success) {
              // If this is a Compose button click in Gmail, wait longer for compose dialog to load
              const isGmailCompose = selector && (
                selector.includes('Compose') ||
                selector.includes('compose') ||
                (selector.includes('aria-label') && selector.toLowerCase().includes('compose'))
              );

              if (isGmailCompose) {
                // Wait for Gmail compose dialog to fully load
                await new Promise(resolve => setTimeout(resolve, 1500));

                // Verify compose dialog is actually visible and ready
                const dialogReady = await activeBrowserView.webContents.executeJavaScript(`
                  (() => {
                    const dialog = document.querySelector('[role="dialog"]');
                    if (!dialog) return false;
                    const style = window.getComputedStyle(dialog);
                    const isVisible = style.display !== 'none' && style.visibility !== 'hidden';
                    // Also check if dialog has inputs (means it's fully loaded)
                    const hasInputs = dialog.querySelectorAll('input, [contenteditable="true"]').length > 0;
                    return isVisible && hasInputs;
                  })()
                `);

                if (!dialogReady) {
                  // Wait a bit more and check again
                  await new Promise(resolve => setTimeout(resolve, 1000));
                }
              } else {
                // Wait a bit for other clicks to process
                await new Promise(resolve => setTimeout(resolve, 300));
              }
              return { success: true };
            }
            return { success: false, error: clickResult.error || 'Click failed - element not found' };
          }

          // Fallback for boolean return
          return { success: !!clickResult };
        } catch (error) {
          return { success: false, error: `Click script error: ${error.message}` };
        }

      case 'type':
        if (!text) {
          return { success: false, error: 'Type action missing text' };
        }

        try {
          // Wait a bit for page/elements to be ready (especially for Gmail compose)
          await new Promise(resolve => setTimeout(resolve, 500));

          // Use JSON.stringify to safely escape all special characters
          // Log what we're typing for debugging
          if (isDevMode) {
            console.log(`⌨️  Typing action:`);
            console.log(`   Selector: ${selector}`);
            console.log(`   Text: "${text}"`);
            console.log(`   Text length: ${text?.length || 0}`);
          }

          const typeResult = await activeBrowserView.webContents.executeJavaScript(`
            (async () => {
              try {
                const selector = ${JSON.stringify(selector)};
                const text = ${JSON.stringify(text)};
                
                // Debug log (only in verbose mode)
                // console.log('[Type Action] Selector:', selector);
                // console.log('[Type Action] Text to type:', text);
            
            // Try multiple selector strategies
                let element = null;
                
                // Helper function to try multiple selectors (comma-separated)
                const trySelectors = (selectors) => {
                  if (!selectors) return null;
                  // Split by comma and try each selector
                  const selectorList = selectors.split(',').map(s => s.trim()).filter(s => s);
                  for (const sel of selectorList) {
                    try {
                      const found = document.querySelector(sel);
                      if (found) return found;
                    } catch (e) {
                      // Continue to next selector
                    }
                  }
                  return null;
                };
                
                // Try direct querySelector first (handles comma-separated selectors)
                try {
                  element = document.querySelector(selector);
                } catch (e) {
                  console.warn('Direct selector failed:', e);
                }
                
                // If not found, try each selector individually (for comma-separated)
                if (!element && selector && selector.includes(',')) {
                  element = trySelectors(selector);
                }
            
            // If not found, try by aria-label
                if (!element && selector && selector.includes('aria-label')) {
                  try {
                    // Extract aria-label value from selector
                    const labelMatch = selector.match(/aria-label[^=]*=["']([^"']+)["']/);
              if (labelMatch) {
                      const searchLabel = labelMatch[1];
                element = Array.from(document.querySelectorAll('[aria-label]')).find(
                        el => {
                          const attr = el.getAttribute('aria-label');
                          return attr && attr.toLowerCase().includes(searchLabel.toLowerCase());
                        }
                      );
                    }
                  } catch (e) {
                    console.warn('Aria-label search failed:', e);
                  }
                }
                
                // Try finding focused element if selector suggests it
                if (!element && (selector.includes('focused') || selector.includes(':focus'))) {
                  element = document.activeElement;
                }
                
                // Gmail-specific: Try to find To field in compose window (trigger earlier)
                // Check if this looks like a Gmail To field action
                const isGmailToField = selector && (
                  selector.includes("input[name='to']") || 
                  selector.includes('input[name="to"]') ||
                  selector.includes("input[aria-label*='To']") ||
                  selector.includes('input[aria-label*="To"]') ||
                  (selector.includes('to') && selector.includes('input')) ||
                  (selector.includes('To') && selector.includes('input'))
                );
                
                // Gmail-specific: Try to find Subject field in compose window
                // Check if this looks like a Gmail Subject field action
                const isGmailSubjectField = selector && (
                  selector.includes("input[name='subjectbox']") || 
                  selector.includes('input[name="subjectbox"]') ||
                  selector.includes("input[name='subject']") ||
                  selector.includes('input[name="subject"]') ||
                  selector.includes("input[aria-label*='Subject']") ||
                  selector.includes('input[aria-label*="Subject"]') ||
                  selector.includes("input[placeholder*='Subject']") ||
                  selector.includes('input[placeholder*="Subject"]') ||
                  (selector.includes('subject') && selector.includes('input'))
                );
                
                if (!element && isGmailToField) {
                  // Wait longer for Gmail compose dialog to fully load and initialize
                  await new Promise(resolve => setTimeout(resolve, 1500));
                  
                  try {
                    // Try to find compose dialog - wait for it if not immediately available
                    let composeDialog = document.querySelector('[role="dialog"]');
                    let retries = 0;
                    while (!composeDialog && retries < 10) {
                      await new Promise(resolve => setTimeout(resolve, 500));
                      composeDialog = document.querySelector('[role="dialog"]');
                      retries++;
                    }
                    
                    // Wait for dialog to be fully interactive and have inputs
                    if (composeDialog) {
                      let inputsReady = false;
                      let readyRetries = 0;
                      while (!inputsReady && readyRetries < 10) {
                        await new Promise(resolve => setTimeout(resolve, 300));
                        const inputs = composeDialog.querySelectorAll('input, [contenteditable="true"]');
                        const style = window.getComputedStyle(composeDialog);
                        inputsReady = inputs.length > 0 && 
                                     style.display !== 'none' && 
                                     style.visibility !== 'hidden';
                        readyRetries++;
                      }
                    }
                    
                    if (composeDialog) {
                      // Debug logging disabled - uncomment for troubleshooting
                      // console.log('[Gmail To Field] Found compose dialog, searching for To field...');
                      
                      // Gmail To field is in a people chip component
                      // Method 1: Look for input with aria-label containing "To" or "Recipient" (case insensitive)
                      const toInputs = composeDialog.querySelectorAll('input');
                      for (let inp of toInputs) {
                        const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                        if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            element = inp;
                            // console.log('[Gmail To Field] Found via aria-label:', inp.getAttribute('aria-label'));
                            break;
                          }
                        }
                      }
                      
                      // Method 2: Look for people chip container and find input inside
                      if (!element) {
                        const peopleChipContainers = composeDialog.querySelectorAll('[aria-label], [role]');
                        for (let container of peopleChipContainers) {
                          const ariaLabel = (container.getAttribute('aria-label') || '').toLowerCase();
                          if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                            // console.log('[Gmail To Field] Found people chip container:', container.getAttribute('aria-label'));
                            // Find input or contentEditable inside
                            element = container.querySelector('input[type="text"], input:not([type="hidden"]), [contenteditable="true"]');
                            if (element) {
                              // console.log('[Gmail To Field] Found input inside people chip container');
                              break;
                            }
                            // Also try direct children
                            for (let child of container.children) {
                              if (child.tagName === 'INPUT' || child.contentEditable === 'true') {
                                const style = window.getComputedStyle(child);
                                if (style.display !== 'none' && style.visibility !== 'hidden') {
                                  element = child;
                                  // console.log('[Gmail To Field] Found input as direct child of container');
                                  break;
                                }
                              }
                            }
                            if (element) break;
                          }
                        }
                      }
                      
                      // Method 3: Look for contentEditable divs with "To" in aria-label
                          if (!element) {
                        const contentEditables = composeDialog.querySelectorAll('[contenteditable="true"]');
                        for (let ce of contentEditables) {
                          const ariaLabel = (ce.getAttribute('aria-label') || '').toLowerCase();
                          if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                            const style = window.getComputedStyle(ce);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = ce;
                              // console.log('[Gmail To Field] Found contentEditable with To label:', ce.getAttribute('aria-label'));
                              break;
                            }
                          }
                        }
                      }
                      
                      // Method 4: Look for first text input in compose dialog (usually To field)
                      if (!element) {
                        const allInputs = composeDialog.querySelectorAll('input[type="text"], input:not([type="hidden"]), [contenteditable="true"]');
                        // Skip hidden inputs and get the first visible one
                        for (let i = 0; i < allInputs.length; i++) {
                          const inp = allInputs[i];
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            // Additional check: make sure it's not the subject or body field
                            const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                            const name = (inp.getAttribute('name') || '').toLowerCase();
                            const placeholder = (inp.getAttribute('placeholder') || '').toLowerCase();
                            if (!ariaLabel.includes('subject') && 
                                !ariaLabel.includes('message') &&
                                !ariaLabel.includes('body') &&
                                !name.includes('subject') &&
                                !placeholder.includes('subject')) {
                            element = inp;
                              // console.log('[Gmail To Field] Found first visible input (not subject/body):', ariaLabel || name || placeholder);
                            break;
                          }
                        }
                      }
                      }
                      
                      // Method 5: Try finding by tabindex (To field usually has a positive tabindex)
                      if (!element) {
                        const tabIndexInputs = composeDialog.querySelectorAll('input[tabindex], [contenteditable="true"][tabindex]');
                        for (let inp of tabIndexInputs) {
                          const tabIndex = parseInt(inp.getAttribute('tabindex') || '0');
                          if (tabIndex > 0) {
                            const style = window.getComputedStyle(inp);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = inp;
                              // console.log('[Gmail To Field] Found via tabindex:', tabIndex);
                              break;
                            }
                          }
                        }
                      }
                      
                      // Method 6: Last resort - find any focusable input that's not subject/body
                      if (!element) {
                        const allFocusable = composeDialog.querySelectorAll('input, [contenteditable="true"], textarea');
                        for (let inp of allFocusable) {
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                            const name = (inp.getAttribute('name') || '').toLowerCase();
                            // Skip if it's clearly subject or body
                            if (!ariaLabel.includes('subject') && 
                                !ariaLabel.includes('message') &&
                                !ariaLabel.includes('body') &&
                                !name.includes('subject') &&
                                !name.includes('subjectbox')) {
                              element = inp;
                              // console.log('[Gmail To Field] Found via last resort method:', ariaLabel || name || inp.tagName);
                              break;
                            }
                          }
                        }
                      }
                    } else {
                      console.warn('[Gmail To Field] Compose dialog not found after waiting');
                    }
                  } catch (e) {
                    console.warn('Gmail To field search failed:', e);
                  }
                }
                
                // For Gmail To field specifically - wait and retry if not found
                if (!element && isGmailToField) {
                  // Wait longer for Gmail compose to fully load
                  // console.log('[Gmail To Field] Element not found, waiting and retrying...');
                  await new Promise(resolve => setTimeout(resolve, 1500));
                  
                  // Try again with all strategies
                  try {
                    const composeDialog = document.querySelector('[role="dialog"]');
                    if (composeDialog) {
                      // console.log('[Gmail To Field] Retry: Found compose dialog, trying all strategies again...');
                      
                      // Strategy 1: Inputs with To/Recipient in aria-label
                      const toInputs = composeDialog.querySelectorAll('input');
                      for (let inp of toInputs) {
                        const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                        if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            element = inp;
                            // console.log('[Gmail To Field] Retry: Found via aria-label:', inp.getAttribute('aria-label'));
                            break;
                          }
                        }
                      }
                      
                      // Strategy 2: People chip containers
                      if (!element) {
                        const peopleChipContainers = composeDialog.querySelectorAll('[aria-label], [role]');
                        for (let container of peopleChipContainers) {
                          const ariaLabel = (container.getAttribute('aria-label') || '').toLowerCase();
                          if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                            element = container.querySelector('input[type="text"], input:not([type="hidden"]), [contenteditable="true"]');
                            if (element) {
                              // console.log('[Gmail To Field] Retry: Found in people chip container');
                              break;
                            }
                            // Try direct children
                            for (let child of container.children) {
                              if (child.tagName === 'INPUT' || child.contentEditable === 'true') {
                                const style = window.getComputedStyle(child);
                                if (style.display !== 'none' && style.visibility !== 'hidden') {
                                  element = child;
                                  break;
                                }
                              }
                            }
                            if (element) break;
                          }
                        }
                      }
                      
                      // Strategy 3: ContentEditable with To label
                      if (!element) {
                        const contentEditables = composeDialog.querySelectorAll('[contenteditable="true"]');
                        for (let ce of contentEditables) {
                          const ariaLabel = (ce.getAttribute('aria-label') || '').toLowerCase();
                          if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                            const style = window.getComputedStyle(ce);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = ce;
                              // console.log('[Gmail To Field] Retry: Found contentEditable:', ce.getAttribute('aria-label'));
                              break;
                            }
                          }
                        }
                      }
                      
                      // Strategy 4: First visible input that's not subject/body
                      if (!element) {
                        const allFields = composeDialog.querySelectorAll('input[type="text"], input:not([type="hidden"]), textarea, [contenteditable="true"]');
                        for (let i = 0; i < allFields.length; i++) {
                          const field = allFields[i];
                          const style = window.getComputedStyle(field);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            const ariaLabel = (field.getAttribute('aria-label') || '').toLowerCase();
                            const name = (field.getAttribute('name') || '').toLowerCase();
                            const placeholder = (field.getAttribute('placeholder') || '').toLowerCase();
                            if (!ariaLabel.includes('subject') && 
                                !ariaLabel.includes('message') &&
                                !ariaLabel.includes('body') &&
                                !name.includes('subject') &&
                                !placeholder.includes('subject')) {
                            element = field;
                              // console.log('[Gmail To Field] Retry: Found first visible field:', ariaLabel || name || placeholder);
                            break;
                          }
                        }
                      }
                      }
                      
                      // Strategy 5: By tabindex
                      if (!element) {
                        const tabIndexInputs = composeDialog.querySelectorAll('input[tabindex], [contenteditable="true"][tabindex]');
                        for (let inp of tabIndexInputs) {
                          const tabIndex = parseInt(inp.getAttribute('tabindex') || '0');
                          if (tabIndex > 0) {
                            const style = window.getComputedStyle(inp);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = inp;
                              // console.log('[Gmail To Field] Retry: Found via tabindex:', tabIndex);
                              break;
                            }
                          }
                        }
                      }
                      
                      // Strategy 6: Last resort - any focusable element
                      if (!element) {
                        const allFocusable = composeDialog.querySelectorAll('input, [contenteditable="true"], textarea');
                        for (let inp of allFocusable) {
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                            const name = (inp.getAttribute('name') || '').toLowerCase();
                            if (!ariaLabel.includes('subject') && 
                                !ariaLabel.includes('message') &&
                                !ariaLabel.includes('body') &&
                                !name.includes('subject') &&
                                !name.includes('subjectbox')) {
                              element = inp;
                              // console.log('[Gmail To Field] Retry: Found via last resort:', ariaLabel || name || inp.tagName);
                              break;
                            }
                          }
                        }
                      }
                    } else {
                      console.warn('[Gmail To Field] Retry: Compose dialog not found');
                    }
                  } catch (e) {
                    console.warn('Gmail To field retry failed:', e);
                  }
                }
                
                // Gmail-specific: Try to find Subject field in compose window
                if (!element && isGmailSubjectField) {
                  // Wait a bit for Gmail compose dialog to fully load
                  await new Promise(resolve => setTimeout(resolve, 500));
                  
                  try {
                    // Try to find compose dialog - wait for it if not immediately available
                    let composeDialog = document.querySelector('[role="dialog"]');
                    let retries = 0;
                    while (!composeDialog && retries < 5) {
                      await new Promise(resolve => setTimeout(resolve, 300));
                      composeDialog = document.querySelector('[role="dialog"]');
                      retries++;
                    }
                    
                    if (composeDialog) {
                      // console.log('[Gmail Subject Field] Found compose dialog, searching for Subject field...');
                      
                      // Method 1: Look for input with name="subjectbox" (Gmail's standard)
                      element = composeDialog.querySelector('input[name="subjectbox"]');
                      
                      // Method 2: Look for input with aria-label containing "Subject"
                      if (!element) {
                        const subjectInputs = composeDialog.querySelectorAll('input');
                        for (let inp of subjectInputs) {
                          const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                          const name = (inp.getAttribute('name') || '').toLowerCase();
                          const placeholder = (inp.getAttribute('placeholder') || '').toLowerCase();
                          if (ariaLabel.includes('subject') || name.includes('subject') || placeholder.includes('subject')) {
                            const style = window.getComputedStyle(inp);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = inp;
                              // console.log('[Gmail Subject Field] Found via aria-label/name:', ariaLabel || name || placeholder);
                              break;
                            }
                          }
                        }
                      }
                      
                      // Method 3: Look for input after To field (subject is usually the second input)
                      if (!element) {
                        const allInputs = composeDialog.querySelectorAll('input[type="text"], input:not([type="hidden"])');
                        let foundToField = false;
                        for (let i = 0; i < allInputs.length; i++) {
                          const inp = allInputs[i];
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                            // If we found the To field, the next input is likely the subject
                            if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                              foundToField = true;
                            } else if (foundToField) {
                              // This is the input after To field, likely subject
                              element = inp;
                              // console.log('[Gmail Subject Field] Found as input after To field');
                              break;
                            }
                          }
                        }
                      }
                      
                      // Method 4: Look for input with placeholder containing "Subject"
                      if (!element) {
                        element = composeDialog.querySelector('input[placeholder*="Subject"], input[placeholder*="subject"]');
                        if (element) {
                          // console.log('[Gmail Subject Field] Found via placeholder');
                        }
                      }
                    } else {
                      console.warn('[Gmail Subject Field] Compose dialog not found after waiting');
                    }
                  } catch (e) {
                    console.warn('Gmail Subject field search failed:', e);
                  }
                }
                
                // Retry for Subject field if not found
                if (!element && isGmailSubjectField) {
                  // console.log('[Gmail Subject Field] Element not found, waiting and retrying...');
                  await new Promise(resolve => setTimeout(resolve, 1000));
                  
                  try {
                    const composeDialog = document.querySelector('[role="dialog"]');
                    if (composeDialog) {
                      // console.log('[Gmail Subject Field] Retry: Found compose dialog, trying again...');
                      
                      // Try all strategies again
                      element = composeDialog.querySelector('input[name="subjectbox"]');
                      
                      if (!element) {
                        const subjectInputs = composeDialog.querySelectorAll('input');
                        for (let inp of subjectInputs) {
                          const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                          const name = (inp.getAttribute('name') || '').toLowerCase();
                          if (ariaLabel.includes('subject') || name.includes('subject')) {
                            const style = window.getComputedStyle(inp);
                            if (style.display !== 'none' && style.visibility !== 'hidden') {
                              element = inp;
                              // console.log('[Gmail Subject Field] Retry: Found via aria-label/name:', ariaLabel || name);
                              break;
                            }
                          }
                        }
                      }
                      
                      // Try finding as second input after To field
                      if (!element) {
                        const allInputs = composeDialog.querySelectorAll('input[type="text"], input:not([type="hidden"])');
                        let foundToField = false;
                        for (let i = 0; i < allInputs.length; i++) {
                          const inp = allInputs[i];
                          const style = window.getComputedStyle(inp);
                          if (style.display !== 'none' && style.visibility !== 'hidden') {
                            const ariaLabel = (inp.getAttribute('aria-label') || '').toLowerCase();
                            if (ariaLabel.includes('to') || ariaLabel.includes('recipient')) {
                              foundToField = true;
                            } else if (foundToField) {
                              element = inp;
                              // console.log('[Gmail Subject Field] Retry: Found as input after To field');
                              break;
                            }
                          }
                        }
                      }
                    }
                  } catch (e) {
                    console.warn('Gmail Subject field retry failed:', e);
                  }
                }
                
                // Try finding first input/textarea if no specific selector
                if (!element && (!selector || selector.trim() === '')) {
                  element = document.querySelector('input[type="text"], input[type="email"], textarea, [contenteditable="true"]');
                }
                
                // Final fallback: find any focusable input in compose dialog (Gmail)
                if (!element && isGmailToField) {
                  try {
                    const composeDialog = document.querySelector('[role="dialog"]');
                    if (composeDialog) {
                      // Wait one more time for any delayed rendering
                      await new Promise(resolve => setTimeout(resolve, 1000));
                      
                      // Try all possible input types
                      const allFields = composeDialog.querySelectorAll('input, textarea, [contenteditable="true"], [role="textbox"]');
                      for (let field of allFields) {
                        const style = window.getComputedStyle(field);
                        const rect = field.getBoundingClientRect();
                        // Check if element is actually visible and has size
                        if (style.display !== 'none' && 
                            style.visibility !== 'hidden' &&
                            rect.width > 0 && 
                            rect.height > 0) {
                          // Skip if it's clearly subject or body
                          const ariaLabel = (field.getAttribute('aria-label') || '').toLowerCase();
                          const name = (field.getAttribute('name') || '').toLowerCase();
                          const placeholder = (field.getAttribute('placeholder') || '').toLowerCase();
                          if (!ariaLabel.includes('subject') && 
                              !ariaLabel.includes('message') &&
                              !ariaLabel.includes('body') &&
                              !name.includes('subject') &&
                              !name.includes('subjectbox') &&
                              !placeholder.includes('subject')) {
                            element = field;
                            break;
                          }
                        }
                      }
                      // If still nothing, use the first field that's not subject/body (even if we're not sure)
                      if (!element) {
                        for (let field of allFields) {
                          const style = window.getComputedStyle(field);
                          const rect = field.getBoundingClientRect();
                          if (style.display !== 'none' && 
                              style.visibility !== 'hidden' &&
                              rect.width > 0 && 
                              rect.height > 0) {
                            const ariaLabel = (field.getAttribute('aria-label') || '').toLowerCase();
                            const name = (field.getAttribute('name') || '').toLowerCase();
                            // Only skip if we're CERTAIN it's subject/body
                            if (!name.includes('subjectbox') && !name.includes('subject')) {
                              element = field;
                              break;
                            }
                          }
                        }
                      }
                    }
                  } catch (e) {
                    console.warn('[Gmail To Field] Final fallback failed:', e);
                  }
                }
                
                if (element && element instanceof Element) {
                  // Focus first - important for Gmail
                  try {
                    element.focus();
                    // Wait a bit for focus to take effect
                    await new Promise(resolve => setTimeout(resolve, 100));
                  } catch (e) {
                    // Ignore focus errors but continue
                  }
                  
                  // Check if element is contentEditable (more robust check)
                  const isContentEditable = element.isContentEditable || 
                                           element.contentEditable === 'true' || 
                                           element.contentEditable === true ||
                                           element.getAttribute('contenteditable') === 'true' ||
                                           element.getAttribute('contenteditable') === '';
                  
                  // Check if this is a Gmail people chip input (needs special handling) - define outside if block
                  const isGmailPeopleChip = (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') &&
                                             element.closest('[role="dialog"]') && 
                                             (element.getAttribute('aria-label')?.toLowerCase().includes('to') ||
                                              element.getAttribute('aria-label')?.toLowerCase().includes('recipient'));
                  
              // Handle different input types
              if (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA') {
                    try {
                      
                      if (isGmailPeopleChip) {
                        // For Gmail people chip: Need to trigger autocomplete flow
                        // Gmail requires typing, then pressing Enter/Tab to confirm email as a chip
                        element.value = '';
                        element.focus();
                        await new Promise(resolve => setTimeout(resolve, 100));
                        
                        // Set the full value at once
                        element.value = text;
                        
                        // Debug: Verify the value was set correctly
                        // console.log('[Gmail To Field] Value set to:', element.value);
                        // console.log('[Gmail To Field] Expected:', text);
                        
                        // Dispatch input event (Gmail listens to this)
                        element.dispatchEvent(new InputEvent('input', { 
                          bubbles: true, 
                          cancelable: true,
                          inputType: 'insertText',
                          data: text
                        }));
                        
                        // Wait for Gmail autocomplete to process
                        await new Promise(resolve => setTimeout(resolve, 300));
                        
                        // Trigger keydown/keyup for Enter to confirm email as chip
                        // This is crucial - Gmail needs Enter to convert email to chip
                        element.dispatchEvent(new KeyboardEvent('keydown', { 
                          bubbles: true, 
                          cancelable: true, 
                          key: 'Enter',
                          code: 'Enter',
                          keyCode: 13,
                          which: 13
                        }));
                        
                        element.dispatchEvent(new KeyboardEvent('keypress', { 
                          bubbles: true, 
                          cancelable: true, 
                          key: 'Enter',
                          code: 'Enter',
                          keyCode: 13,
                          which: 13
                        }));
                        
                        element.dispatchEvent(new KeyboardEvent('keyup', { 
                          bubbles: true, 
                          cancelable: true, 
                          key: 'Enter',
                          code: 'Enter',
                          keyCode: 13
                        }));
                        
                        // Wait for Gmail to process the chip creation
                        await new Promise(resolve => setTimeout(resolve, 200));
                        
                        // Dispatch change event
                        element.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
                      } else {
                        // For regular inputs: Set value directly (simpler and faster)
                        element.value = text;
                        element.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                        element.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
                      }
                      
                    } catch (e) {
                      return { success: false, error: 'Failed to set input value: ' + e.message };
                    }
                  } else if (isContentEditable) {
                // ContentEditable div (like Gmail compose body)
                    try {
                      // Clear existing content
                      element.textContent = '';
                      element.innerText = '';
                      element.focus();
                      await new Promise(resolve => setTimeout(resolve, 50));
                      
                      // For contentEditable, use InputEvent with data property
                      // This is more reliable than character-by-character for contentEditable
                      const inputEvent = new InputEvent('beforeinput', { 
                        bubbles: true, 
                        cancelable: true, 
                        inputType: 'insertText',
                        data: text
                      });
                      element.dispatchEvent(inputEvent);
                      
                      // Set the text content
                      element.textContent = text;
                      element.innerText = text;
                      
                      // Dispatch input event
                      const inputEvent2 = new InputEvent('input', { 
                        bubbles: true, 
                        cancelable: true, 
                        inputType: 'insertText',
                        data: text
                      });
                      element.dispatchEvent(inputEvent2);
                      
                      // Composition events for better compatibility
                      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
                      element.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: text }));
                      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: text }));
                      
                    } catch (e) {
                      return { success: false, error: 'Failed to set contentEditable value: ' + e.message };
                    }
              } else {
                    // Try setting value anyway - might be a custom input component
                    try {
                      // Check if element has value property
                      if ('value' in element && typeof element.value !== 'undefined') {
                element.value = text;
                        element.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                        element.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
                      } else if ('textContent' in element) {
                        // Try setting textContent as fallback
                        element.textContent = text;
                        element.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
                      } else {
                        return { success: false, error: 'Element is not an input or contentEditable. Tag: ' + element.tagName + ', ContentEditable: ' + isContentEditable };
                      }
                    } catch (e) {
                      return { success: false, error: 'Failed to set value: ' + e.message };
                    }
                  }
                  
                  // For Gmail To field, verify email was added as chip
                  if (isGmailPeopleChip) {
                    // Wait for Gmail to process
                    await new Promise(resolve => setTimeout(resolve, 300));
                    
                    // Check if email was added as chip (Gmail creates chips after Enter)
                    try {
                      const composeDialog = element.closest('[role="dialog"]');
                      if (composeDialog) {
                        // Look for email chip (Gmail uses specific classes/attributes)
                        const chips = composeDialog.querySelectorAll('[data-email], [data-hovercard-id], .vN');
                        const hasEmailChip = Array.from(chips).some(chip => {
                          const chipEmail = chip.getAttribute('data-email') || 
                                           chip.getAttribute('data-hovercard-id') ||
                                           chip.textContent || '';
                          return chipEmail.toLowerCase().includes(text.toLowerCase().split('@')[0]);
                        });
                        
                        // If no chip found, try pressing Enter again
                        if (!hasEmailChip) {
                          console.warn('Gmail To field: Email chip not found, retrying...');
                          element.focus();
                          element.value = text;
                          element.dispatchEvent(new InputEvent('input', { 
                            bubbles: true, 
                            cancelable: true,
                            inputType: 'insertText',
                            data: text
                          }));
                          
                          await new Promise(resolve => setTimeout(resolve, 200));
                          
                          // Press Enter again
                          element.dispatchEvent(new KeyboardEvent('keydown', { 
                            bubbles: true, 
                            cancelable: true, 
                            key: 'Enter',
                            code: 'Enter',
                            keyCode: 13
                          }));
                          element.dispatchEvent(new KeyboardEvent('keypress', { 
                            bubbles: true, 
                            cancelable: true, 
                            key: 'Enter',
                            code: 'Enter',
                            keyCode: 13
                          }));
                          element.dispatchEvent(new KeyboardEvent('keyup', { 
                            bubbles: true, 
                            cancelable: true, 
                            key: 'Enter',
                            code: 'Enter',
                            keyCode: 13
                          }));
                          
                          await new Promise(resolve => setTimeout(resolve, 300));
                        }
                      }
                    } catch (e) {
                      console.warn('Gmail chip verification failed:', e);
                      // Continue anyway - might still work
                    }
                  }
                  
                  return { success: true, found: true };
                }
                return { success: false, found: false, error: 'Input element not found' };
              } catch (error) {
                return { success: false, error: error.message, stack: error.stack };
              }
            })()
          `, true); // true = returnPromiseValue

          if (typeResult && typeof typeResult === 'object') {
            if (typeResult.success) {
              return { success: true };
            }
            return { success: false, error: typeResult.error || 'Type failed - element not found' };
          }

          // Fallback for boolean return
          return { success: !!typeResult };
        } catch (error) {
          return { success: false, error: `Type script error: ${error.message}` };
        }

      case 'wait':
        await new Promise(resolve => setTimeout(resolve, action.duration || 1000));
        return { success: true };

      case 'scroll':
        await browserView.webContents.executeJavaScript(`
          window.scrollBy(0, ${action.delta || 100});
        `);
        return { success: true };

      default:
        return { success: false, error: `Unknown action type: ${type}` };
    }
  } catch (error) {
    console.error('executeBrowserAction error:', error);
    return {
      success: false,
      error: error.message,
      stack: error.stack
    };
  }
}

ipcMain.handle('execute-action', async (event, action) => {
  return await executeBrowserAction(action);
});

ipcMain.handle('get-page-info', async () => {
  if (!browserView || !browserView.webContents) {
    return { success: false, error: 'Browser not initialized' };
  }

  try {
    const url = browserView.webContents.getURL();
    const title = browserView.webContents.getTitle();

    const screenshot = await browserView.webContents.capturePage();
    const screenshotDataUrl = screenshot.toDataURL();

    const pageContent = await browserView.webContents.executeJavaScript(`
      (() => {
        try {
          const href = window.location.href || '';
          let validUrl = '';
          if (href && href !== 'about:blank' && href !== 'chrome-error://chromewebdata/') {
            try {
              new URL(href);
              validUrl = href;
            } catch (e) {
              validUrl = '';
            }
          }
          return {
            html: document.documentElement ? document.documentElement.outerHTML : '',
            text: document.body ? document.body.innerText : '',
            url: validUrl
          };
        } catch (e) {
          return {
            html: '',
            text: '',
            url: ''
          };
        }
      })()
    `);

    return {
      success: true,
      url,
      title,
      screenshot: screenshotDataUrl,
      content: pageContent
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('execute-command', async (event, command, workflowContext = null) => {
  // Use tab manager if available
  let activeBrowserView = null;
  if (tabManager) {
    const activeTab = tabManager.getActiveTab();
    if (activeTab) {
      activeBrowserView = activeTab.browserView;
    }
  }
  if (!activeBrowserView) {
    activeBrowserView = browserView;
  }

  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: false, error: 'Browser not initialized' };
  }

  if (isDevMode) {
    console.log('🎯 Execute Command:', command);
    if (workflowContext) {
      console.log('📋 Workflow Context:', {
        name: workflowContext.name,
        steps: workflowContext.steps?.length || 0
      });
    }
  }

  try {
    // Initialize AI Assistant if not already done
    if (!aiAssistant) {
      // Auto-detect provider from environment (OpenAI has priority)
      aiAssistant = new AIAssistant();
      const logMsg = `AI Assistant initialized with provider: ${aiAssistant.provider}, API key: ${aiAssistant.apiKey ? '***' + aiAssistant.apiKey.slice(-4) : 'not set'}`;
      console.log(logMsg);
      if (isDevMode) {
        console.log('🤖 AI Provider:', aiAssistant.provider);
      }
    }

    // Get current page info for context with intelligent analysis
    const pageInfo = await activeBrowserView.webContents.executeJavaScript(`
      (() => {
        try {
          const url = window.location.href || '';
          // Validate URL before returning
          if (url && url !== 'about:blank' && url !== 'chrome-error://chromewebdata/') {
            // Analyze page state for Gmail
            const isGmail = url.includes('mail.google.com');
            const hasComposeDialog = !!document.querySelector('[role="dialog"]');
            const composeDialogReady = hasComposeDialog ? (() => {
              const dialog = document.querySelector('[role="dialog"]');
              const inputs = dialog.querySelectorAll('input, [contenteditable="true"]');
              return inputs.length > 0;
            })() : false;
            
            return {
              url: url,
              title: document.title || '',
              content: {
                text: document.body ? document.body.innerText.substring(0, 2000) : ''
              },
              analysis: {
                isGmail: isGmail,
                hasComposeDialog: hasComposeDialog,
                composeDialogReady: composeDialogReady,
                pageState: hasComposeDialog ? 'compose_open' : (isGmail ? 'gmail_loaded' : 'unknown')
              }
            };
          }
          return {
            url: '',
            title: document.title || '',
            content: {
              text: document.body ? document.body.innerText.substring(0, 2000) : ''
            },
            analysis: {
              isGmail: false,
              hasComposeDialog: false,
              composeDialogReady: false,
              pageState: 'unknown'
            }
          };
        } catch (e) {
          return {
            url: '',
            title: '',
            content: { text: '' },
            analysis: {
              isGmail: false,
              hasComposeDialog: false,
              composeDialogReady: false,
              pageState: 'error'
            }
          };
        }
      })()
    `);

    // Generate actions from command with workflow context and page analysis
    const result = await aiAssistant.executeCommand(command, pageInfo, workflowContext);

    if (!result.success) {
      return result;
    }

    // Execute actions sequentially
    const executionResults = [];
    if (isDevMode) {
      console.log(`📝 Generated ${result.actions.length} actions:`);
      result.actions.forEach((action, idx) => {
        console.log(`  ${idx + 1}. ${action.type} - ${action.description || action.selector || action.url || ''}`);
      });
    }

    for (let i = 0; i < result.actions.length; i++) {
      const action = result.actions[i];
      const logMsg = `Executing action ${i + 1}/${result.actions.length}: ${action.description || action.type}`;
      console.log(logMsg);
      if (isDevMode) {
        console.log('  Action details:', {
          type: action.type,
          selector: action.selector,
          url: action.url,
          text: action.text ? (action.text.substring(0, 50) + (action.text.length > 50 ? '...' : '')) : undefined
        });
      }

      // Fix action type if AI generated wrong type (e.g., "click" for "type" actions)
      if (action.type === 'click' && action.text && !action.url && !action.selector?.includes('button') && !action.selector?.includes('Send')) {
        // If it has text but type is click, it should be type
        action.type = 'type';
        if (isDevMode) {
          console.log(`⚠️ Fixed action ${i + 1} type: click -> type (has text: ${action.text.substring(0, 30)})`);
        }
      }

      const actionResult = await executeBrowserAction(action);

      // Verify action success by checking page state (for critical actions)
      let verified = true;
      if (actionResult.success && (action.type === 'click' || action.type === 'type')) {
        // For Gmail compose actions, verify the dialog is ready
        if (action.type === 'click' && action.selector && action.selector.includes('Compose')) {
          await new Promise(resolve => setTimeout(resolve, 500));
          const dialogReady = await activeBrowserView.webContents.executeJavaScript(`
            (() => {
              const dialog = document.querySelector('[role="dialog"]');
              if (!dialog) return false;
              const style = window.getComputedStyle(dialog);
              const isVisible = style.display !== 'none' && style.visibility !== 'hidden';
              const hasInputs = dialog.querySelectorAll('input, [contenteditable="true"]').length > 0;
              return isVisible && hasInputs;
            })()
          `);
          if (!dialogReady) {
            console.log('⚠️ Compose dialog not ready, waiting longer...');
            await new Promise(resolve => setTimeout(resolve, 1500));
            verified = dialogReady;
          }
        }

        // For Gmail Send button, verify email was actually sent
        if (action.type === 'click' && action.selector && action.selector.includes('Send')) {
          // Wait a moment for the click to register
          await new Promise(resolve => setTimeout(resolve, 500));

          // First verify prerequisites before sending
          const preSendCheck = await activeBrowserView.webContents.executeJavaScript(`
            (() => {
              const dialog = document.querySelector('[role="dialog"]');
              if (!dialog) return { hasDialog: false, hasRecipient: false, hasSubject: false, hasBody: false };
              
              // Check for recipient (must be a chip or have value)
              const toInput = dialog.querySelector('input[aria-label*="To"], input[aria-label*="to"]');
              const recipientChips = dialog.querySelectorAll('[data-email], [data-hovercard-id], .vN, [role="listbox"] [role="option"]');
              const hasRecipient = recipientChips.length > 0 || (toInput && toInput.value.trim().length > 0);
              
              // Check for subject
              const subjectInput = dialog.querySelector('input[name="subjectbox"], input[aria-label*="Subject"]');
              const hasSubject = subjectInput && subjectInput.value.trim().length > 0;
              
              // Check for body
              const bodyInput = dialog.querySelector('div[contenteditable="true"][aria-label*="Message"]');
              const hasBody = bodyInput && (bodyInput.textContent || bodyInput.innerText || '').trim().length > 0;
              
              // Check if Send button exists and is enabled
              const sendButtons = dialog.querySelectorAll('div[role="button"]');
              let sendButton = null;
              for (let btn of sendButtons) {
                const label = (btn.getAttribute('aria-label') || '').toLowerCase();
                if (label.includes('send') && !label.includes('schedule')) {
                  const style = window.getComputedStyle(btn);
                  if (style.display !== 'none' && style.visibility !== 'hidden') {
                    sendButton = btn;
                    break;
                  }
                }
              }
              
              return {
                hasDialog: true,
                hasRecipient: hasRecipient,
                hasSubject: hasSubject,
                hasBody: hasBody,
                sendButtonFound: sendButton !== null,
                sendButtonEnabled: sendButton && !sendButton.hasAttribute('disabled') && !sendButton.classList.contains('disabled')
              };
            })()
          `);

          if (!preSendCheck.hasDialog) {
            console.log('⚠️ Compose dialog not found - cannot verify send');
          } else if (!preSendCheck.hasRecipient) {
            console.log('⚠️ No recipient found - email cannot be sent without recipient');
            console.log('   Tip: Make sure the email address was typed and converted to a chip (press Enter after typing)');
          } else if (!preSendCheck.sendButtonFound) {
            console.log('⚠️ Send button not found in compose dialog');
          } else if (!preSendCheck.sendButtonEnabled) {
            console.log('⚠️ Send button is disabled - check if all required fields are filled');
          } else {
            // All prerequisites met, wait for email to be sent
            await new Promise(resolve => setTimeout(resolve, 4000));
            const emailSent = await activeBrowserView.webContents.executeJavaScript(`
              (() => {
                // Check if compose dialog is gone (email was sent)
                const dialog = document.querySelector('[role="dialog"]');
                const dialogGone = !dialog || window.getComputedStyle(dialog).display === 'none' || 
                                   window.getComputedStyle(dialog).visibility === 'hidden';
                
                // Check if URL changed to sent folder or compose parameter removed
                const url = window.location.href;
                const isSentPage = url.includes('#sent');
                const composeRemoved = !url.includes('compose=');
                
                // Check for "Message sent" notification
                const sentNotification = document.querySelector('[role="alert"]') || 
                                        document.querySelector('[aria-live]');
                const hasSentMessage = sentNotification && 
                                      (sentNotification.textContent || '').toLowerCase().includes('sent');
                
                return dialogGone || isSentPage || (composeRemoved && hasSentMessage);
              })()
            `);
            if (emailSent) {
              console.log('✅ Email sent successfully');
            } else {
              console.log('⚠️ Email may not have been sent - compose dialog still visible');
              console.log('   This could mean:');
              console.log('   1. Gmail is still processing the send');
              console.log('   2. There was a validation error');
              console.log('   3. The Send button click did not register');
            }
          }
        }
      }

      executionResults.push({
        action: action,
        result: actionResult,
        verified: verified
      });

      // If action failed, try AI-based element detection
      if (!actionResult.success && (action.type === 'click' || action.type === 'type')) {
        console.log(`Action ${i + 1} failed, trying AI-based element detection...`);

        try {
          // Get page DOM structure for AI analysis
          const pageStructure = await browserView.webContents.executeJavaScript(`
            (() => {
              try {
                // Extract relevant page structure for element detection
                const extractElementInfo = (el, maxDepth = 2, currentDepth = 0) => {
                  if (currentDepth > maxDepth) return null;
                  
                  const info = {
                    tag: el.tagName.toLowerCase(),
                    id: el.id || null,
                    class: Array.from(el.classList || []).slice(0, 5).join(' '),
                    ariaLabel: el.getAttribute('aria-label') || null,
                    name: el.getAttribute('name') || null,
                    type: el.getAttribute('type') || null,
                    placeholder: el.getAttribute('placeholder') || null,
                    role: el.getAttribute('role') || null,
                    textContent: (el.textContent || '').substring(0, 50).trim(),
                    visible: window.getComputedStyle(el).display !== 'none' && window.getComputedStyle(el).visibility !== 'hidden'
                  };
                  
                  // Only include relevant elements
                  if (info.visible && (
                    info.tag === 'input' || info.tag === 'textarea' || info.tag === 'button' ||
                    info.ariaLabel || info.role === 'button' || info.contentEditable ||
                    el.getAttribute('contenteditable') === 'true'
                  )) {
                    return info;
                  }
                  
                  return null;
                };
                
                const relevantElements = [];
                
                // Find all input elements
                document.querySelectorAll('input, textarea, button, [role="button"], [contenteditable="true"], [aria-label]').forEach(el => {
                  const info = extractElementInfo(el);
                  if (info) {
                    relevantElements.push(info);
                  }
                });
                
                // Get page context
                const composeDialog = document.querySelector('[role="dialog"]');
                const dialogElements = composeDialog ? Array.from(composeDialog.querySelectorAll('input, textarea, [contenteditable="true"], [aria-label], [role="button"]')).map(el => extractElementInfo(el)).filter(Boolean) : [];
                
                // Validate URL before including
                let validUrl = '';
                try {
                  const href = window.location.href || '';
                  if (href && href !== 'about:blank' && href !== 'chrome-error://chromewebdata/') {
                    try {
                      new URL(href);
                      validUrl = href;
                    } catch (e) {
                      validUrl = '';
                    }
                  }
                } catch (e) {
                  validUrl = '';
                }
                
                return {
                  url: validUrl,
                  title: document.title || '',
                  hasComposeDialog: !!composeDialog,
                  allRelevantElements: relevantElements.slice(0, 30), // Limit to 30 elements
                  dialogElements: dialogElements.slice(0, 20), // Limit to 20 elements in dialog
                  actionDescription: ${JSON.stringify(action.description || action.type)}
                };
              } catch (e) {
                return { error: e.message };
              }
            })()
          `);

          if (pageStructure && !pageStructure.error) {
            // Use AI to find the correct selector
            const aiSelector = await aiAssistant.findElementSelector(
              action.type,
              action.description || action.type,
              pageStructure,
              action.selector // Original selector that failed
            );

            if (aiSelector && aiSelector.selector) {
              console.log(`AI suggested selector: ${aiSelector.selector}`);

              // Retry with AI-suggested selector
              const retryAction = { ...action, selector: aiSelector.selector };
              const retryResult = await executeBrowserAction(retryAction);

              if (retryResult.success) {
                console.log(`✅ Action succeeded with AI-suggested selector!`);
                executionResults[executionResults.length - 1] = {
                  action: retryAction,
                  result: retryResult
                };
                // Continue to next action
                continue;
              }
            }
          }
        } catch (aiError) {
          console.warn('AI element detection failed:', aiError);
          // Fall through to original error handling
        }
      }

      // If action failed (and AI retry didn't work), stop execution
      if (!actionResult.success) {
        // Log more details about the failed action
        console.error(`Action ${i + 1} failed:`, {
          type: action.type,
          selector: action.selector,
          text: action.text ? action.text.substring(0, 50) : undefined,
          url: action.url,
          error: actionResult.error,
          action: action
        });

        // Get page info for debugging
        try {
          const currentUrl = browserView.webContents.getURL();
          console.error(`Current page URL: ${currentUrl}`);
        } catch (e) {
          console.error('Could not get current URL:', e);
        }

        return {
          success: false,
          error: `Action ${i + 1} (${action.type}) failed: ${actionResult.error || 'Script execution error. Check renderer console for details.'}`,
          executed: executionResults,
          failedAction: action
        };
      }

      // Wait between actions (except for wait actions)
      if (action.type !== 'wait' && i < result.actions.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }

    return {
      success: true,
      command: command,
      actionsExecuted: result.actions.length,
      results: executionResults
    };
  } catch (error) {
    console.error('execute-command error:', error);
    return {
      success: false,
      error: error.message,
      stack: error.stack
    };
  }
});

ipcMain.handle('update-api-key', (event, apiKey, provider = 'openai') => {
  const actualProvider = provider || (process.env.OPENAI_API_KEY ? 'openai' : 'gemini');
  if (!aiAssistant) {
    aiAssistant = new AIAssistant(apiKey, actualProvider);
  } else {
    aiAssistant.apiKey = apiKey;
    aiAssistant.provider = actualProvider;
  }
  return { success: true };
});

// Recording handlers
ipcMain.handle('start-recording', async () => {
  const activeBrowserView = getActiveBrowserView();
  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: false, error: 'Browser not initialized' };
  }

  try {
    // Clear accumulated events when starting a new recording
    recordedEvents = [];

    // Ensure recorder script is injected
    await injectRecorderScript(activeBrowserView);
    await injectStealthScript(activeBrowserView);

    // Wait a bit for script to initialize
    await new Promise(resolve => setTimeout(resolve, 100));

    const result = await activeBrowserView.webContents.executeJavaScript(`
      (function() {
        if (window.__workflowRecorder) {
          const started = window.__workflowRecorder.start();
          return { success: true, started: started };
        }
        return { success: false, error: 'Recorder not initialized' };
      })()
    `);

    if (result && result.success !== false) {
      isRecordingActive = true;
      return { success: true };
    } else {
      isRecordingActive = false;
      const errorMsg = result?.error || 'Failed to start recorder';
      return { success: false, error: errorMsg };
    }
  } catch (error) {
    isRecordingActive = false;
    console.error('[Main] Error in start-recording:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('stop-recording', async () => {
  const activeBrowserView = getActiveBrowserView();
  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: false, error: 'Browser not initialized', events: [] };
  }

  try {
    // Get events from current page before stopping
    let currentPageEvents = [];
    try {
      const result = await activeBrowserView.webContents.executeJavaScript(`
        (function() {
          if (window.__workflowRecorder) {
            const events = window.__workflowRecorder.getEvents();
            window.__workflowRecorder.stop();
            return events;
          }
          return [];
        })()
      `);
      currentPageEvents = result || [];
    } catch (err) {
      // Ignore errors getting events
    }

    // Merge current page events with accumulated events (avoid duplicates)
    const finalEvents = [...recordedEvents];
    if (currentPageEvents && currentPageEvents.length > 0) {
      // Add current page events that aren't duplicates
      currentPageEvents.forEach(e => {
        const exists = finalEvents.some(existing => {
          const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
          const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
          const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');
          return timeMatch && typeMatch && selectorMatch;
        });
        if (!exists) {
          finalEvents.push(e);
        }
      });
    }

    isRecordingActive = false;
    const allEvents = finalEvents;
    recordedEvents = [];

    return { success: true, events: allEvents };
  } catch (error) {
    isRecordingActive = false;
    console.error('[Main] Error in stop-recording:', error);
    const allEvents = [...recordedEvents];
    recordedEvents = [];
    return { success: false, error: error.message, events: allEvents };
  }
});

ipcMain.handle('get-recording-events', async () => {
  const activeBrowserView = getActiveBrowserView();
  if (!activeBrowserView || !activeBrowserView.webContents) {
    // Return accumulated events even if browser view is not available
    return { success: true, events: [...recordedEvents] };
  }

  try {
    // Get events from current page
    const currentPageEvents = await activeBrowserView.webContents.executeJavaScript(`
      (function() {
        if (window.__workflowRecorder) {
          return window.__workflowRecorder.getEvents();
        }
        return [];
      })()
    `) || [];

    // Merge with accumulated events
    const allEvents = [...recordedEvents, ...currentPageEvents];

    return { success: true, events: allEvents };
  } catch (error) {
    // Return accumulated events even on error
    return { success: true, events: [...recordedEvents] };
  }
});

ipcMain.handle('collect-recording-events', async () => {
  if (!isRecordingActive) {
    return { success: true };
  }

  const activeBrowserView = getActiveBrowserView();
  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: true };
  }

  try {
    const currentPageEvents = await activeBrowserView.webContents.executeJavaScript(`
      (function() {
        if (window.__workflowRecorder && window.__workflowRecorder.isRecording()) {
          return window.__workflowRecorder.getEvents();
        }
        return [];
      })()
    `) || [];

    if (currentPageEvents && currentPageEvents.length > 0) {
      const newEvents = currentPageEvents.filter(e => {
        const exists = recordedEvents.some(existing => {
          const timeMatch = Math.abs((existing.timestamp || 0) - (e.timestamp || 0)) < 100;
          const typeMatch = (existing.type || existing.eventType) === (e.type || e.eventType);
          const selectorMatch = (existing.selector || existing.selectorHint || '') === (e.selector || e.selectorHint || '');
          return timeMatch && typeMatch && selectorMatch;
        });
        return !exists;
      });

      if (newEvents.length > 0) {
        recordedEvents = [...recordedEvents, ...newEvents];
      }
    }

    return { success: true };
  } catch (error) {
    return { success: true };
  }
});

ipcMain.handle('is-recording', async () => {
  const activeBrowserView = getActiveBrowserView();
  if (!activeBrowserView || !activeBrowserView.webContents) {
    return { success: false, isRecording: false };
  }

  try {
    const isRecording = await activeBrowserView.webContents.executeJavaScript(`
      (function() {
        if (window.__workflowRecorder) {
          return window.__workflowRecorder.isRecording();
        }
        return false;
      })()
    `);

    return { success: true, isRecording: isRecording || false };
  } catch (error) {
    return { success: false, isRecording: false };
  }
});

// Modal visibility handlers - hide/show BrowserView
ipcMain.handle('show-modal', () => {
  hideBrowserView();
  return { success: true };
});

ipcMain.handle('hide-modal', () => {
  showBrowserView();
  return { success: true };
});

// Browser Use operations
ipcMain.handle('browser-use:status', async () => {
  if (!browserUseClient) {
    return { available: false, configured: false, error: 'Browser Use client not initialized' };
  }
  try {
    const status = await browserUseClient.getStatus();
    return status;
  } catch (error) {
    return { available: false, configured: false, error: error.message };
  }
});

ipcMain.handle('browser-use:execute-task', async (event, task, initialUrl, options = {}) => {
  if (!browserUseClient) {
    return { success: false, error: 'Browser Use client not initialized' };
  }

  // Validate task parameter
  if (!task || typeof task !== 'string' || !task.trim()) {
    console.error('[Browser Use] Invalid task parameter:', { task, type: typeof task, isUndefined: task === undefined, isNull: task === null });
    return { success: false, error: 'Task description is required and must be a non-empty string' };
  }

  try {
    console.log('[Browser Use] Executing task:', { task: task.substring(0, 100), initialUrl, hasOptions: !!options });
    // Extract LLM config from options if provided (passed from renderer)
    const llmConfig = options.llmConfig || {};
    const executeOptions = {
      ...options,
      llmProvider: llmConfig.provider,
      llmModel: llmConfig.model,
      llmApiKey: llmConfig.apiKey
    };
    // Remove llmConfig from options to avoid sending it twice
    delete executeOptions.llmConfig;

    // Use streaming if requested
    if (options.useStreaming) {
      // Return a promise that resolves when streaming completes
      return new Promise((resolve, reject) => {
        const onEvent = (eventData) => {
          // Send event to renderer process
          event.sender.send('browser-use:stream-event', eventData);
        };

        browserUseClient.executeTaskStream(task, initialUrl, executeOptions, onEvent)
          .then(result => resolve(result))
          .catch(error => reject(error));
      });
    } else {
      const result = await browserUseClient.executeTask(task, initialUrl, executeOptions);
      return result;
    }
  } catch (error) {
    console.error('[Browser Use] Execution error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('browser-use:execute-task-stream', async (event, task, initialUrl, options = {}) => {
  if (!browserUseClient) {
    return { success: false, error: 'Browser Use client not initialized' };
  }

  // Validate task parameter
  if (!task || typeof task !== 'string' || !task.trim()) {
    console.error('[Browser Use] Invalid task parameter for streaming:', { task, type: typeof task, isUndefined: task === undefined, isNull: task === null });
    return { success: false, error: 'Task description is required and must be a non-empty string' };
  }

  try {
    console.log('[Browser Use] Executing task with streaming:', { task: task.substring(0, 100), initialUrl, hasOptions: !!options });
    const llmConfig = options.llmConfig || {};
    const executeOptions = {
      ...options,
      llmProvider: llmConfig.provider,
      llmModel: llmConfig.model,
      llmApiKey: llmConfig.apiKey
    };
    delete executeOptions.llmConfig;

    const result = await browserUseClient.executeTaskStream(task, initialUrl, executeOptions, (eventData) => {
      // Forward each event to the renderer process
      event.sender.send('browser-use:stream-event', eventData);
    });
    return result;
  } catch (error) {
    console.error('[Browser Use] Streaming execution error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('browser-use:execute-workflow', async (event, workflowId, options = {}) => {
  if (!browserUseClient) {
    return { success: false, error: 'Browser Use client not initialized' };
  }
  try {
    const result = await browserUseClient.executeWorkflow(workflowId, options);
    return result;
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Workflow operations
ipcMain.handle('get-workflow', async (event, workflowId) => {
  try {
    const http = require('http');
    const https = require('https');
    const { URL } = require('url');

    const backendUrl = process.env.BACKEND_URL || 'http://localhost:8000';
    const url = new URL(`${backendUrl}/api/workflows/${workflowId}/`);
    const client = url.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
      const options = {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname,
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        }
      };

      const req = client.request(options, (res) => {
        let data = '';

        res.on('data', (chunk) => {
          data += chunk.toString();
        });

        res.on('end', () => {
          try {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              const workflow = JSON.parse(data);
              resolve({ success: true, workflow: workflow });
            } else {
              resolve({ success: false, error: `Failed to load workflow: ${res.statusMessage || res.statusCode}` });
            }
          } catch (error) {
            resolve({ success: false, error: `Failed to parse workflow: ${error.message}` });
          }
        });
      });

      req.on('error', (error) => {
        resolve({ success: false, error: error.message });
      });

      req.end();
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// HTTP server for backend communication (CDP endpoint, etc.)
let httpServer = null;
const HTTP_SERVER_PORT = 3001;

function startHttpServer() {
  if (httpServer) {
    return; // Already started
  }

  httpServer = http.createServer((req, res) => {
    // Enable CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    // Handle CDP endpoint request
    if (req.url === '/api/browser-use/get-cdp-endpoint' && req.method === 'GET') {
      (async () => {
        try {
          if (!tabManager) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'Tab manager not initialized' }));
            return;
          }

          const activeTab = tabManager.getActiveTab();
          if (!activeTab) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'No active tab' }));
            return;
          }

          // Enable CDP debugging if not already enabled
          try {
            activeTab.browserView.webContents.debugger.attach('1.3');
          } catch (err) {
            if (!err.message.includes('already attached')) {
              console.warn('Failed to attach debugger:', err.message);
            }
          }

          // Get the CDP WebSocket URL from remote debugging port
          // We need to query the remote debugging endpoint to get the actual WebSocket URL
          const webContentsId = activeTab.browserView.webContents.id;

          // Return HTTP base URL instead of querying for WebSocket
          // This allows browser-use to create its own tabs with proper allowed_domains configuration
          // Browser-level WebSocket sees all tabs (including file:// UI), causing security watchdog issues
          const cdpHttpUrl = `http://localhost:${REMOTE_DEBUGGING_PORT}`;

          console.log(`✅ Returning CDP HTTP base URL: ${cdpHttpUrl}`);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            endpoint: cdpHttpUrl,
            tabId: activeTab.tabId,
            webContentsId: webContentsId,
            type: 'http_base',
            note: 'HTTP base URL - browser-use will create its own tabs with allowed_domains'
          }));
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: error.message }));
        }
      })();
      return;
    }

    // Health check
    if (req.url === '/status' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: 'electron-browser' }));
      return;
    }

    // 404 for other routes
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  httpServer.listen(HTTP_SERVER_PORT, '127.0.0.1', () => {
    console.log(`🌐 Electron HTTP server started on port ${HTTP_SERVER_PORT}`);
  });

  httpServer.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.warn(`⚠️ Port ${HTTP_SERVER_PORT} is already in use, HTTP server not started`);
    } else {
      console.error('❌ HTTP server error:', error);
    }
  });
}

// App lifecycle
app.whenReady().then(async () => {
  // Show loading window first
  createLoadingWindow();
  startHttpServer();

  // Wait for backend to be ready
  const backendUrl = process.env.BACKEND_URL || process.env.API_URL || 'http://localhost:8000';
  const backendReady = await waitForBackend(backendUrl);

  // Create main window BEFORE closing loading window to prevent app quit
  createWindow();

  // Wait a moment for main window to be ready, then close loading window
  await new Promise(resolve => setTimeout(resolve, 500));

  // Close loading window after main window is created
  if (loadingWindow && !loadingWindow.isDestroyed()) {
    loadingWindow.close();
    loadingWindow = null;
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // Don't quit if we're still waiting for backend or if loading window is the only window
  // (main window should be created before loading window closes)
  if (process.platform !== 'darwin') {
    // Only quit if main window is also closed (not just loading window)
    if (!mainWindow || mainWindow.isDestroyed()) {
      // Close HTTP server
      if (httpServer) {
        httpServer.close();
        httpServer = null;
      }
      app.quit();
    }
  }
});

app.on('before-quit', () => {
  // Close HTTP server before quitting
  if (httpServer) {
    httpServer.close();
    httpServer = null;
  }
});

