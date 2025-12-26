const { BrowserView } = require('electron');

class TabManager {
  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    this.tabs = new Map(); // Map<tabId, TabInfo>
    this.activeTabId = null;
    this.nextTabId = 1;
    this.isDevMode = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
  }

  /**
   * Create a new tab
   * @param {string} url - URL to load in the new tab
   * @param {boolean} setActive - Whether to set this tab as active (default: true)
   * @param {Function} onTabCreated - Optional callback when tab is created (for setting up listeners)
   * @returns {Promise<TabInfo>}
   */
  async createTab(url = 'about:blank', setActive = true, onTabCreated = null) {
    const tabId = `tab-${this.nextTabId++}`;
    
    // Create browser view for this tab
    const browserView = new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        devTools: this.isDevMode,
        // Enable remote debugging for browser-use integration
        enableRemoteModule: false
      }
    });

    // Enable CDP debugging for browser-use to connect
    try {
      browserView.webContents.debugger.attach('1.3');
      console.log(`✅ CDP debugging enabled for tab ${tabId}`);
    } catch (err) {
      console.warn(`⚠️ Failed to enable CDP debugging for tab ${tabId}:`, err.message);
    }

    // Open DevTools in dev mode
    if (this.isDevMode) {
      browserView.webContents.openDevTools();
    }

    // Set up event listeners
    browserView.webContents.on('did-finish-load', () => {
      this.updateTabInfo(tabId, { url: browserView.webContents.getURL() });
      this.notifyTabUpdate(tabId);
    });

    browserView.webContents.on('page-title-updated', (event, title) => {
      this.updateTabInfo(tabId, { title });
      this.notifyTabUpdate(tabId);
    });

    browserView.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      console.error(`❌ Tab ${tabId} failed to load:`, errorCode, errorDescription);
    });

    // Load the URL
    await browserView.webContents.loadURL(url);

    // Create tab info
    const tabInfo = {
      tabId,
      url: browserView.webContents.getURL(),
      title: 'New Tab',
      browserView,
      createdAt: Date.now()
    };

    this.tabs.set(tabId, tabInfo);

    // Call the callback if provided (for setting up additional listeners)
    if (onTabCreated && typeof onTabCreated === 'function') {
      onTabCreated(tabInfo);
    }

    // Set as active if requested
    if (setActive) {
      this.setActiveTab(tabId);
    } else {
      // Hide the tab if not active
      browserView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    }

    // Notify renderer about new tab
    this.notifyTabUpdate(tabId);

    console.log(`✅ Tab created: ${tabId} (${url})`);
    return tabInfo;
  }

  /**
   * Close a tab
   * @param {string} tabId - ID of the tab to close
   * @returns {boolean} Success status
   */
  closeTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      console.warn(`⚠️ Tab not found: ${tabId}`);
      return false;
    }

    // Destroy the browser view
    if (tab.browserView) {
      tab.browserView.webContents.destroy();
    }

    // Remove from tabs map
    this.tabs.delete(tabId);

    // If this was the active tab, switch to another tab
    if (this.activeTabId === tabId) {
      const remainingTabs = Array.from(this.tabs.keys());
      if (remainingTabs.length > 0) {
        // Switch to the last tab, or first if no last tab
        this.setActiveTab(remainingTabs[remainingTabs.length - 1]);
      } else {
        // No tabs left, create a new one
        this.activeTabId = null;
        this.createTab('https://www.google.com', true);
      }
    }

    // Notify renderer about tab update
    this.notifyTabUpdate(null);

    console.log(`✅ Tab closed: ${tabId}`);
    return true;
  }

  /**
   * Set the active tab
   * @param {string} tabId - ID of the tab to activate
   * @returns {boolean} Success status
   */
  setActiveTab(tabId) {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      console.warn(`⚠️ Tab not found: ${tabId}`);
      return false;
    }

    // Hide all tabs
    this.tabs.forEach((t, id) => {
      if (id !== tabId && t.browserView) {
        t.browserView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
      }
    });

    // Show and set active tab
    this.activeTabId = tabId;
    this.mainWindow.setBrowserView(tab.browserView);
    this.handleResize();

    // Notify renderer about tab update
    this.notifyTabUpdate(tabId);

    console.log(`✅ Tab activated: ${tabId}`);
    return true;
  }

  /**
   * Get the active tab
   * @returns {TabInfo|null}
   */
  getActiveTab() {
    if (!this.activeTabId) return null;
    return this.tabs.get(this.activeTabId) || null;
  }

  /**
   * Get all tabs
   * @returns {Array<TabInfo>}
   */
  getAllTabs() {
    return Array.from(this.tabs.values()).map(tab => ({
      tabId: tab.tabId,
      url: tab.url,
      title: tab.title
    }));
  }

  /**
   * Navigate active tab to a URL
   * @param {string} url - URL to navigate to
   * @returns {boolean} Success status
   */
  async navigateTo(url) {
    const activeTab = this.getActiveTab();
    if (!activeTab) {
      console.warn('⚠️ No active tab to navigate');
      return false;
    }

    await activeTab.browserView.webContents.loadURL(url);
    return true;
  }

  /**
   * Update tab info
   * @param {string} tabId - Tab ID
   * @param {Object} updates - Updates to apply
   */
  updateTabInfo(tabId, updates) {
    const tab = this.tabs.get(tabId);
    if (tab) {
      Object.assign(tab, updates);
    }
  }

  /**
   * Handle window resize - update all tab bounds
   */
  handleResize() {
    if (!this.mainWindow) return;

    const activeTab = this.getActiveTab();
    if (!activeTab || !activeTab.browserView) return;

    const bounds = this.mainWindow.getBounds();
    const topBarHeight = 50;
    const tabsBarHeight = 36; // Height of tabs bar
    const statusBarHeight = 28;
    const sidebarWidth = 350;

    activeTab.browserView.setBounds({
      x: sidebarWidth,
      y: topBarHeight + tabsBarHeight,
      width: bounds.width - sidebarWidth,
      height: bounds.height - topBarHeight - tabsBarHeight - statusBarHeight
    });
  }

  /**
   * Notify renderer about tab updates (for UI)
   */
  notifyTabUpdate(tabId) {
    if (this.mainWindow && this.mainWindow.webContents) {
      this.mainWindow.webContents.send('tab-updated', {
        tabId,
        tabs: this.getAllTabs(),
        activeTabId: this.activeTabId
      });
    }
  }

  /**
   * Get browser view for a tab (for backward compatibility)
   * @param {string} tabId - Tab ID (optional, uses active tab if not provided)
   * @returns {BrowserView|null}
   */
  getBrowserView(tabId = null) {
    const targetTabId = tabId || this.activeTabId;
    if (!targetTabId) return null;
    
    const tab = this.tabs.get(targetTabId);
    return tab ? tab.browserView : null;
  }

  /**
   * Get CDP WebSocket URL for active tab (for browser-use integration)
   * @returns {Promise<string|null>} CDP WebSocket URL or null if not available
   */
  async getCDPEndpoint(tabId = null) {
    const targetTabId = tabId || this.activeTabId;
    if (!targetTabId) return null;
    
    const tab = this.tabs.get(targetTabId);
    if (!tab || !tab.browserView) return null;

    try {
      // Electron doesn't expose CDP WebSocket URL directly, but we can use the debugger API
      // For browser-use, we need to pass the webContents directly or use a different approach
      // Since browser-use expects a CDP endpoint, we'll need to use Electron's internal CDP
      // The debugger is already attached, so we can return a special identifier
      // that the backend can use to identify this browser instance
      
      // Return a unique identifier for this browser instance
      // The backend will need to handle this differently
      return `electron://${targetTabId}`;
    } catch (error) {
      console.error(`Failed to get CDP endpoint for tab ${targetTabId}:`, error);
      return null;
    }
  }
}

module.exports = TabManager;

