const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Navigation
  navigate: (url) => ipcRenderer.invoke('navigate', url),
  goBack: () => ipcRenderer.invoke('go-back'),
  goForward: () => ipcRenderer.invoke('go-forward'),
  reload: () => ipcRenderer.invoke('reload'),
  getUrl: () => ipcRenderer.invoke('get-url'),

  // Actions
  executeAction: (action) => ipcRenderer.invoke('execute-action', action),
  getPageInfo: () => ipcRenderer.invoke('get-page-info'),

  // AI Assistant
  executeCommand: (command, workflowContext) => ipcRenderer.invoke('execute-command', command, workflowContext),
  updateApiKey: (apiKey, provider) => ipcRenderer.invoke('update-api-key', apiKey, provider),
  
  // Workflow operations
  getWorkflow: (workflowId) => ipcRenderer.invoke('get-workflow', workflowId),

  // Browser Use operations
  browserUseStatus: () => ipcRenderer.invoke('browser-use:status'),
  browserUseExecuteTask: (task, initialUrl, options) => ipcRenderer.invoke('browser-use:execute-task', task, initialUrl, options),
  browserUseExecuteTaskStream: (task, initialUrl, options) => ipcRenderer.invoke('browser-use:execute-task-stream', task, initialUrl, options),
  browserUseExecuteWorkflow: (workflowId, options) => ipcRenderer.invoke('browser-use:execute-workflow', workflowId, options),
  
  // Browser Use streaming events
  onBrowserUseStreamEvent: (callback) => {
    ipcRenderer.on('browser-use:stream-event', (event, data) => callback(data));
  },
  removeBrowserUseStreamListener: () => {
    ipcRenderer.removeAllListeners('browser-use:stream-event');
  },

  // Recording
  startRecording: () => ipcRenderer.invoke('start-recording'),
  stopRecording: () => ipcRenderer.invoke('stop-recording'),
  getRecordingEvents: () => ipcRenderer.invoke('get-recording-events'),
  collectRecordingEvents: () => ipcRenderer.invoke('collect-recording-events'),
  isRecording: () => ipcRenderer.invoke('is-recording'),

  // Modal visibility
  showModal: () => ipcRenderer.invoke('show-modal'),
  hideModal: () => ipcRenderer.invoke('hide-modal'),

  // Tab management
  createTab: (url) => ipcRenderer.invoke('tabs:create', url),
  closeTab: (tabId) => ipcRenderer.invoke('tabs:close', tabId),
  switchTab: (tabId) => ipcRenderer.invoke('tabs:switch', tabId),
  listTabs: () => ipcRenderer.invoke('tabs:list'),

  // Events
  onUrlChanged: (callback) => {
    ipcRenderer.on('url-changed', (event, url) => callback(url));
  },
  onTitleChanged: (callback) => {
    ipcRenderer.on('title-changed', (event, title) => callback(title));
  },
  onLoadingState: (callback) => {
    ipcRenderer.on('loading-state', (event, loading) => callback(loading));
  },
  onEnvInfo: (callback) => {
    ipcRenderer.on('env-info', (event, info) => callback(info));
  },
  onTabUpdated: (callback) => {
    ipcRenderer.on('tab-updated', (event, data) => callback(data));
  },

  // Backend readiness
  backendReady: () => ipcRenderer.invoke('backend-ready')
});

