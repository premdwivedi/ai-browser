// Smart Agent Browser - Modern UI with AI Features
// Similar to Browser Operator Core UI

// UI Elements
const backBtn = document.getElementById('back-btn');
const forwardBtn = document.getElementById('forward-btn');
const reloadBtn = document.getElementById('reload-btn');
const urlInput = document.getElementById('url-input');
const statusText = document.getElementById('status-text');
const connectionStatus = document.getElementById('connection-status');

// Panel toggles
const aiChatToggle = document.getElementById('ai-chat-toggle');
const workflowToggle = document.getElementById('workflow-toggle');
const filesToggle = document.getElementById('files-toggle');
const settingsBtn = document.getElementById('settings-btn');

// Panels
const sidebar = document.getElementById('sidebar');
const aiChatPanel = document.getElementById('ai-chat-panel');
const workflowPanel = document.getElementById('workflow-panel');
const filesPanel = document.getElementById('files-panel');

// AI Chat
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendChatBtn = document.getElementById('send-chat');
const clearChatBtn = document.getElementById('clear-chat');

// Conversation Sidebar (Chat History)
const conversationSidebar = document.getElementById('conversation-sidebar');
const conversationSidebarBackdrop = document.getElementById('conversation-sidebar-backdrop');
const chatMenuToggle = document.getElementById('chat-menu-toggle');
const sidebarToggleBtn = document.getElementById('sidebar-toggle');
const newChatBtn = document.getElementById('new-chat-btn');
const newConversationBtn = document.getElementById('new-conversation-btn');
const conversationList = document.getElementById('conversation-list');

// Workflow
const workflowList = document.getElementById('workflow-list');
const newWorkflowBtn = document.getElementById('new-workflow');
const recordWorkflowBtn = document.getElementById('record-workflow');
const executeWorkflowBtn = document.getElementById('execute-workflow');

// Files
const fileList = document.getElementById('file-list');
const refreshFilesBtn = document.getElementById('refresh-files');

// Settings
const settingsModal = document.getElementById('settings-modal');
const closeSettingsBtn = document.getElementById('close-settings');
const backendUrlInput = document.getElementById('backend-url-input');
const browserUseStatus = document.getElementById('browser-use-status');
const saveSettingsBtn = document.getElementById('save-settings');
const browserUseLlmSettings = document.getElementById('browser-use-llm-settings');
const browserUseLlmProvider = document.getElementById('browser-use-llm-provider');
const browserUseLlmModel = document.getElementById('browser-use-llm-model');
const browserUseApiKey = document.getElementById('browser-use-api-key');

// Workflow Name Modal
const workflowNameModal = document.getElementById('workflow-name-modal');
const workflowNameInput = document.getElementById('workflow-name-input');
const workflowDescriptionInput = document.getElementById('workflow-description-input');
const closeWorkflowNameBtn = document.getElementById('close-workflow-name');
const cancelWorkflowSaveBtn = document.getElementById('cancel-workflow-save');
const confirmWorkflowSaveBtn = document.getElementById('confirm-workflow-save');

// Visual overlay
const visualOverlay = document.getElementById('visual-overlay');
const loadingOverlay = document.getElementById('loading-overlay');
const actionStatusIndicator = document.getElementById('action-status-indicator');
const actionStatusTitle = actionStatusIndicator?.querySelector('.action-status-title');
const actionStatusDetail = actionStatusIndicator?.querySelector('.action-status-detail');

// Tabs
const tabsContainer = document.getElementById('tabs-container');
const newTabBtn = document.getElementById('new-tab-btn');

// State
let currentPanel = 'ai-chat';
let tabs = [];
let activeTabId = null;
let isRecording = false;
let workflows = [];
let files = [];
let pendingWorkflowEvents = null; // Store events while waiting for user input
let recordingCheckInterval = null; // Interval for checking recording events
let recordedActionsCount = 0; // Counter for recorded actions
let selectedWorkflow = null; // Currently selected workflow
let selectedWorkflowDetails = null; // Full workflow details including steps
let browserUseAvailable = false; // Browser Use availability status
let useBrowserUse = false; // User preference for Browser Use
let backendReady = false; // Backend readiness status

// Conversation state (Chat History)
let currentConversationId = null; // Current active conversation ID
let conversations = []; // List of all conversations
let currentConversation = null; // Full conversation object with messages

// Initialize
// Retry Browser Use availability check periodically until backend is ready
let browserUseCheckInterval = null;

function startBrowserUseAvailabilityCheck() {
    // Check immediately
    checkBrowserUseAvailability();

    // Then check every 5 seconds until available or max 12 attempts (1 minute)
    let attempts = 0;
    const maxAttempts = 12;

    browserUseCheckInterval = setInterval(async () => {
        attempts++;
        if (browserUseAvailable || attempts >= maxAttempts) {
            if (browserUseCheckInterval) {
                clearInterval(browserUseCheckInterval);
                browserUseCheckInterval = null;
            }
            if (attempts >= maxAttempts && !browserUseAvailable) {
                console.log('Browser Use availability check stopped after', maxAttempts, 'attempts');
            }
            return;
        }
        await checkBrowserUseAvailability();
    }, 5000); // Check every 5 seconds
}

document.addEventListener('DOMContentLoaded', async () => {
    initializeUI();
    loadSettings();

    // Wait for backend to be ready before making any API calls
    await waitForBackendReady();

    backendReady = true;
    checkBackendConnection();
    // Start checking Browser Use availability (will retry until backend is ready)
    startBrowserUseAvailabilityCheck();
    // Check backend connection every 30 seconds (less frequent)
    setInterval(checkBackendConnection, 30000);

    // Load conversations after backend is ready
    loadConversations();
});

// Function to wait for backend to be ready
async function waitForBackendReady() {
    let backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
    // Ensure we don't double up on /api/ - backendUrl should be base URL
    backendUrl = backendUrl.replace(/\/api\/?$/, ''); // Remove trailing /api if present
    const maxAttempts = 12; // 1 minute max (5 second intervals)
    let attempts = 0;

    while (attempts < maxAttempts) {
        try {
            // Use AbortController for timeout if available
            let controller = null;
            let timeoutId = null;

            if (typeof AbortController !== 'undefined') {
                controller = new AbortController();
                timeoutId = setTimeout(() => controller.abort(), 3000);
            }

            const fetchOptions = { method: 'GET' };
            if (controller) {
                fetchOptions.signal = controller.signal;
            }

            const response = await fetch(`${backendUrl}/api/health/`, fetchOptions);

            if (timeoutId) {
                clearTimeout(timeoutId);
            }

            if (response.ok) {
                console.log('✅ Backend is ready');
                return true;
            }
        } catch (error) {
            // Backend not ready yet
            if (error.name !== 'AbortError') {
                // Only log non-timeout errors occasionally
                if (attempts % 5 === 0) {
                    console.log(`⏳ Waiting for backend... (attempt ${attempts + 1}/${maxAttempts})`);
                }
            }
        }

        attempts++;
        if (attempts < maxAttempts) {
            await new Promise(resolve => setTimeout(resolve, 5000));
        }
    }

    console.warn('⚠️ Backend health check timeout, continuing anyway...');
    return false;
}

function initializeUI() {
    // Panel toggles
    aiChatToggle.addEventListener('click', () => switchPanel('ai-chat'));
    workflowToggle.addEventListener('click', () => switchPanel('workflow'));
    filesToggle.addEventListener('click', () => switchPanel('files'));
    settingsBtn.addEventListener('click', () => openSettings());

    // Tab management
    newTabBtn.addEventListener('click', () => createNewTab());

    // Listen to tab updates from main process
    window.electronAPI.onTabUpdated((data) => {
        tabs = data.tabs || [];
        activeTabId = data.activeTabId;
        renderTabs();
    });

    // Initialize tabs
    setTimeout(async () => {
        try {
            const urlData = await window.electronAPI.getUrl();
            if (urlData && urlData.url && urlInput) {
                urlInput.value = urlData.url;
            }
        } catch (e) { console.error("URL Init error", e); }
    }, 500);
    loadTabs();

    // Navigation
    backBtn.addEventListener('click', () => window.electronAPI.goBack());
    forwardBtn.addEventListener('click', () => window.electronAPI.goForward());
    reloadBtn.addEventListener('click', () => window.electronAPI.reload());

    // URL input
    urlInput.addEventListener('keypress', async (e) => {
        if (e.key === 'Enter') {
            await navigateToUrl(urlInput.value.trim());
        }
    });

    // AI Chat
    sendChatBtn.addEventListener('click', sendChatMessage);
    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendChatMessage();
        }
    });
    clearChatBtn.addEventListener('click', clearChat);

    // Conversation Sidebar (Chat History)
    if (chatMenuToggle) {
        chatMenuToggle.addEventListener('click', toggleConversationSidebar);
    }
    if (sidebarToggleBtn) {
        sidebarToggleBtn.addEventListener('click', toggleConversationSidebar);
    }
    if (newChatBtn) {
        newChatBtn.addEventListener('click', createNewConversation);
    }
    if (newConversationBtn) {
        newConversationBtn.addEventListener('click', createNewConversation);
    }

    // Backdrop click to close sidebar
    if (conversationSidebarBackdrop) {
        conversationSidebarBackdrop.addEventListener('click', toggleConversationSidebar);
    }

    // Restore sidebar state (starts collapsed)
    restoreSidebarState();

    // Workflow
    newWorkflowBtn.addEventListener('click', createWorkflow);
    recordWorkflowBtn.addEventListener('click', toggleRecording);
    executeWorkflowBtn.addEventListener('click', executeSelectedWorkflow);

    // Files
    refreshFilesBtn.addEventListener('click', refreshFiles);

    // Settings
    closeSettingsBtn.addEventListener('click', closeSettings);
    saveSettingsBtn.addEventListener('click', saveSettings);
    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) closeSettings();
    });

    // Workflow Name Modal
    closeWorkflowNameBtn.addEventListener('click', closeWorkflowNameModal);
    cancelWorkflowSaveBtn.addEventListener('click', cancelWorkflowSave);

    // Add click handler for save button with debug
    confirmWorkflowSaveBtn.addEventListener('click', function (e) {
        console.log('Save Workflow button clicked in modal!');
        addChatMessage('system', '🔍 Debug: Save Workflow button in modal was clicked!');
        e.preventDefault();
        e.stopPropagation();
        confirmWorkflowSave().catch(err => {
            console.error('Error in confirmWorkflowSave:', err);
            addChatMessage('system', `❌ Error: ${err.message}`);
        });
    });

    workflowNameModal.addEventListener('click', (e) => {
        if (e.target === workflowNameModal) closeWorkflowNameModal();
    });

    // Allow Enter key to save workflow
    workflowNameInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addChatMessage('system', '🔍 Debug: Enter key pressed in workflow name input!');
            confirmWorkflowSave().catch(err => {
                console.error('Error in confirmWorkflowSave:', err);
                addChatMessage('system', `❌ Error: ${err.message}`);
            });
        }
    });

    // Listen to browser events
    window.electronAPI.onUrlChanged((url) => {
        urlInput.value = url;
        statusText.textContent = url;
    });

    window.electronAPI.onTitleChanged((title) => {
        document.title = `${title} - Smart Agent Browser`;
        statusText.textContent = title || 'Ready';
    });

    window.electronAPI.onLoadingState((loading) => {
        if (loading) {
            loadingOverlay.classList.add('active');
        } else {
            loadingOverlay.classList.remove('active');
        }
    });

    // Listen to environment info (for future use if needed)
    window.electronAPI.onEnvInfo((envInfo) => {
        // Environment info is available but we don't need to set AI provider anymore
        // Browser Use settings are handled separately
    });

    // Load workflows on startup
    loadWorkflows();

    // Don't add welcome message here - it will be added when conversation is loaded or created
}

function switchPanel(panel) {
    currentPanel = panel;

    // Update active states
    aiChatToggle.classList.toggle('active', panel === 'ai-chat');
    workflowToggle.classList.toggle('active', panel === 'workflow');
    filesToggle.classList.toggle('active', panel === 'files');

    // Show/hide panels
    aiChatPanel.classList.toggle('active', panel === 'ai-chat');
    workflowPanel.classList.toggle('active', panel === 'workflow');
    filesPanel.classList.toggle('active', panel === 'files');

    // Load data when panel is switched
    if (panel === 'workflow') {
        loadWorkflows();
    } else if (panel === 'files') {
        refreshFiles();
    } else if (panel === 'ai-chat') {
        // Load conversations when switching to AI chat panel
        if (backendReady && conversations.length === 0) {
            loadConversations();
        }
    }
}

async function navigateToUrl(input) {
    let url = input;

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
        if (url.includes('.') && !url.includes(' ')) {
            url = 'https://' + url;
        } else {
            url = 'https://www.google.com/search?q=' + encodeURIComponent(url);
        }
    }

    statusText.textContent = `Navigating to ${url}...`;
    await window.electronAPI.navigate(url);
}

async function sendChatMessage() {
    const message = chatInput.value.trim();
    if (!message) return;

    // Add user message
    addChatMessage('user', message);
    chatInput.value = '';
    sendChatBtn.disabled = true;

    // Show thinking indicator
    const thinkingId = addChatMessage('assistant', 'Thinking...');

    // Show action status indicator
    if (actionStatusIndicator && actionStatusTitle && actionStatusDetail) {
        actionStatusTitle.textContent = 'Processing command...';
        actionStatusDetail.textContent = 'Analyzing request and planning actions';
        actionStatusIndicator.classList.add('visible');
    }

    // Check if workflow is selected and provide context
    let workflowContext = null;
    if (selectedWorkflow && selectedWorkflowDetails) {
        workflowContext = {
            id: selectedWorkflow.id,
            name: selectedWorkflow.name,
            description: selectedWorkflow.description,
            steps: selectedWorkflowDetails.workflow_json?.steps || [],
            workflow_json: selectedWorkflowDetails.workflow_json || {}
        };
        addChatMessage('system', `🔍 Using workflow "${selectedWorkflow.name}" as reference for task execution.`);
        if (actionStatusDetail) {
            actionStatusDetail.textContent = `Using workflow: ${selectedWorkflow.name}`;
        }
    }

    try {
        // Re-check Browser Use availability before executing (backend might not have been ready on startup)
        if (!browserUseAvailable) {
            console.log('Re-checking Browser Use availability...');
            await checkBrowserUseAvailability();
        }

        // Use Browser Use if available and enabled
        if (browserUseAvailable && useBrowserUse) {
            // Validate message before sending
            if (!message || typeof message !== 'string' || !message.trim()) {
                console.error('[Renderer] Invalid message for Browser Use:', { message, type: typeof message });
                addChatMessage('assistant', '❌ Error: Task description is required and must be a non-empty string.');
                const thinkingMsg = document.getElementById(`msg-${thinkingId}`);
                if (thinkingMsg) thinkingMsg.remove();
                sendChatBtn.disabled = false;
                return;
            }

            // Ensure we have a conversation
            if (!currentConversationId) {
                await createNewConversation();
                if (!currentConversationId) {
                    addChatMessage('system', '❌ Failed to create conversation. Please try again.');
                    const thinkingMsg = document.getElementById(`msg-${thinkingId}`);
                    if (thinkingMsg) thinkingMsg.remove();
                    sendChatBtn.disabled = false;
                    return;
                }
            }

            // Get current URL from active tab
            const urlResult = await window.electronAPI.getUrl();
            const currentUrl = urlResult.url || null;

            console.log('[Renderer] Calling Browser Use with:', {
                message: message.substring(0, 50) + '...',
                currentUrl,
                conversationId: currentConversationId,
                messageLength: message.length
            });

            addChatMessage('system', '🤖 Using Browser Use AI agent for task execution...');
            if (actionStatusDetail) {
                actionStatusDetail.textContent = 'Executing with Browser Use AI agent';
            }

            // Clear previous agent feedback
            clearAgentFeedback();

            // Show initial status
            if (actionStatusTitle) {
                actionStatusTitle.textContent = 'AI Agent Working...';
            }
            if (actionStatusDetail) {
                actionStatusDetail.textContent = 'Initializing task';
            }

            // Get LLM configuration from localStorage
            const llmProvider = localStorage.getItem('browser_use_llm_provider') || 'ChatBrowserUse';
            const llmModel = localStorage.getItem('browser_use_llm_model') || 'gpt-4o-mini';
            const llmApiKey = localStorage.getItem('browser_use_api_key') || '';

            // Remove thinking message and start streaming
            const thinkingMsg = document.getElementById(`msg-${thinkingId}`);
            if (thinkingMsg) thinkingMsg.remove();

            // Clear any previous streaming messages
            clearAgentFeedback();

            // Set up stream event listener for real-time updates
            let currentStep = 0;
            let streamListener = null;

            // Listen for stream events
            streamListener = (eventData) => {
                console.log('[Renderer] Browser Use stream event:', eventData);

                if (eventData.type === 'start' || eventData.type === 'task_start') {
                    if (actionStatusTitle) {
                        actionStatusTitle.textContent = 'AI Agent Working...';
                    }
                    if (actionStatusDetail) {
                        actionStatusDetail.textContent = 'Starting task...';
                    }
                    appendToStreamingMessage('🤖 Starting browser automation task...');
                }
                else if (eventData.type === 'step_start') {
                    currentStep = eventData.step_number || 0;
                    if (actionStatusDetail) {
                        actionStatusDetail.textContent = `Step ${currentStep}...`;
                    }
                    appendToStreamingMessage(`\n📍 **Step ${currentStep}**`);
                }
                else if (eventData.type === 'action') {
                    const action = eventData.action || eventData.action_type || 'Action';
                    const actionText = eventData.action_text || eventData.details || eventData.message || '';

                    if (actionStatusDetail) {
                        const cleanText = parseActionText(actionText);
                        actionStatusDetail.textContent = `${action}: ${cleanText.substring(0, 50)}${cleanText.length > 50 ? '...' : ''}`;
                    }

                    // Update streaming message with formatted action
                    updateStreamingMessage(action, actionText);
                }
                else if (eventData.type === 'goal') {
                    const goalText = eventData.goal || eventData.details || '';
                    if (goalText) {
                        if (actionStatusDetail) {
                            actionStatusDetail.textContent = `Goal: ${goalText.substring(0, 60)}${goalText.length > 60 ? '...' : ''}`;
                        }
                        appendToStreamingMessage(`\n🎯 **Next Goal:** ${goalText}`);
                    }
                }
                else if (eventData.type === 'evaluation') {
                    const status = eventData.status || 'running';
                    const evalText = eventData.evaluation || eventData.details || '';
                    const statusIcon = status === 'success' ? '✅' : status === 'warning' ? '⚠️' : '❓';

                    if (evalText) {
                        if (actionStatusDetail) {
                            actionStatusDetail.textContent = `${statusIcon} ${evalText.substring(0, 60)}${evalText.length > 60 ? '...' : ''}`;
                        }
                        appendToStreamingMessage(`\n${statusIcon} **Evaluation:** ${evalText}`);
                    }
                }
                else if (eventData.type === 'memory') {
                    const memoryText = eventData.details || '';
                    if (memoryText) {
                        appendToStreamingMessage(`\n🧠 **Memory:** ${memoryText}`);
                    }
                }
                else if (eventData.type === 'log' && eventData.message) {
                    // Only show important log messages
                    const cleanMessage = stripAnsiCodes(eventData.message);
                    if (cleanMessage.length > 0 && !cleanMessage.includes('done:') && !cleanMessage.includes('success:')) {
                        appendToStreamingMessage(`\n${cleanMessage}`);
                    }
                }
                else if (eventData.type === 'task_complete' || eventData.type === 'complete') {
                    if (actionStatusTitle) {
                        actionStatusTitle.textContent = 'Task completed';
                    }
                    if (actionStatusDetail) {
                        actionStatusDetail.textContent = 'Finalizing...';
                    }
                    appendToStreamingMessage('\n\n✅ **Task completed successfully!**', true);
                }
                else if (eventData.type === 'error') {
                    const errorText = eventData.message || eventData.error || 'Unknown error';
                    appendToStreamingMessage(`\n\n❌ **Error:** ${errorText}`, true);
                    if (actionStatusTitle && actionStatusDetail) {
                        actionStatusTitle.textContent = 'Error';
                        actionStatusDetail.textContent = errorText;
                    }
                }
            };

            window.electronAPI.onBrowserUseStreamEvent(streamListener);

            // Use streaming API with conversation_id
            const result = await window.electronAPI.browserUseExecuteTaskStream(message.trim(), currentUrl, {
                maxSteps: 100,
                conversation_id: currentConversationId, // Pass conversation_id for chat history
                llmConfig: {
                    provider: llmProvider,
                    model: llmModel,
                    apiKey: llmApiKey
                }
            });

            // Remove stream listener
            if (streamListener) {
                window.electronAPI.removeBrowserUseStreamListener();
            }

            // Finalize streaming message with result summary
            if (result && result.success) {
                let summary = `\n\n---\n**Summary:** ${result.steps_taken || 0} steps executed`;

                if (result.urls && result.urls.length > 0) {
                    summary += `\n**URLs visited:** ${result.urls.length}`;
                }

                if (result.extracted_content && result.extracted_content.length > 0) {
                    summary += `\n**Content extracted:** ${result.extracted_content.length} items`;
                }

                finalizeStreamingMessage(summary);

                if (actionStatusTitle) {
                    actionStatusTitle.textContent = 'Task completed';
                }
                if (actionStatusDetail) {
                    actionStatusDetail.textContent = `${result.steps_taken || 0} steps executed`;
                }

                // Hide status after success
                setTimeout(() => {
                    hideActionStatus();
                }, 3000);

                // Reload conversation to get saved messages
                if (currentConversationId) {
                    await loadConversation(currentConversationId);
                }
            } else {
                const errorMsg = result?.error || 'Execution failed';
                finalizeStreamingMessage(`\n\n❌ **Execution failed:** ${errorMsg}`);

                if (actionStatusTitle && actionStatusDetail) {
                    actionStatusTitle.textContent = 'Error';
                    actionStatusDetail.textContent = errorMsg;
                    actionStatusIndicator.classList.add('visible');

                    setTimeout(() => {
                        hideActionStatus();
                    }, 3000);
                }
            }
            return;
        }

        // Fall back to regular AI Assistant execution
        const result = await window.electronAPI.executeCommand(message, workflowContext);

        // Remove thinking message
        const thinkingMsg = document.getElementById(`msg-${thinkingId}`);
        if (thinkingMsg) thinkingMsg.remove();

        if (result.success) {
            // Update status to show execution
            if (actionStatusTitle) {
                actionStatusTitle.textContent = 'Executing actions...';
            }

            addChatMessage('assistant', `✅ Command executed successfully!\n\nActions performed: ${result.actionsExecuted}\n\n${result.results.map((r, i) => `${i + 1}. ${r.action.description || r.action.type}`).join('\n')}`);

            // Show enhanced visual feedback with animations
            showActionFeedback(result.results);
        } else {
            addChatMessage('assistant', `❌ Error: ${result.error}`);

            // Update status to show error
            if (actionStatusTitle && actionStatusDetail) {
                actionStatusTitle.textContent = 'Error';
                actionStatusDetail.textContent = result.error || 'An error occurred';
                actionStatusIndicator.classList.add('visible');

                // Hide after showing error
                setTimeout(() => {
                    hideActionStatus();
                }, 3000);
            }

            // Show error indicator
            if (visualOverlay) {
                const errorIndicator = document.createElement('div');
                errorIndicator.className = 'action-indicator error';
                errorIndicator.style.left = '50%';
                errorIndicator.style.top = '50%';
                visualOverlay.appendChild(errorIndicator);
                setTimeout(() => {
                    errorIndicator.style.animation = 'fadeOut 0.3s ease-out';
                    setTimeout(() => errorIndicator.remove(), 300);
                }, 1000);
            }
        }
    } catch (error) {
        const thinkingMsg = document.getElementById(`msg-${thinkingId}`);
        if (thinkingMsg) thinkingMsg.remove();

        addChatMessage('assistant', `❌ Error: ${error.message}`);

        // Show error in status indicator
        if (actionStatusTitle && actionStatusDetail) {
            actionStatusTitle.textContent = 'Error';
            actionStatusDetail.textContent = error.message;
            actionStatusIndicator.classList.add('visible');

            setTimeout(() => {
                hideActionStatus();
            }, 3000);
        }
    } finally {
        sendChatBtn.disabled = false;
        chatInput.focus();
    }
}

// Format browser-use result for display
function formatBrowserUseResult(result) {
    let formatted = '✅ **Task completed successfully!**\n\n';

    // Format the main result
    if (result.result) {
        formatted += '## Result\n\n';
        // Check if result is already formatted text or needs formatting
        const resultText = typeof result.result === 'string' ? result.result : JSON.stringify(result.result, null, 2);
        formatted += resultText + '\n\n';
    }

    // Show step-by-step information
    if (result.steps_info && result.steps_info.length > 0) {
        formatted += '## Steps Executed\n\n';
        result.steps_info.forEach((step, index) => {
            const actionIcon = getActionIcon(step.action);
            formatted += `${index + 1}. ${actionIcon} **${step.action || 'Action'}**\n`;
        });
        formatted += '\n';
    } else if (result.action_names && result.action_names.length > 0) {
        formatted += '## Steps Executed\n\n';
        result.action_names.forEach((action, index) => {
            const actionIcon = getActionIcon(action);
            formatted += `${index + 1}. ${actionIcon} **${action}**\n`;
        });
        formatted += '\n';
    }

    // Show URLs visited
    if (result.urls && result.urls.length > 0) {
        formatted += '## URLs Visited\n\n';
        result.urls.forEach((url, index) => {
            formatted += `${index + 1}. ${url}\n`;
        });
        formatted += '\n';
    }

    // Show extracted content if available
    if (result.extracted_content && result.extracted_content.length > 0) {
        formatted += '## Extracted Content\n\n';
        result.extracted_content.forEach((content, index) => {
            formatted += `${index + 1}. ${content}\n\n`;
        });
    }

    // Summary
    formatted += `\n---\n**Summary:** ${result.steps_taken || 0} steps executed`;

    return formatted;
}

// Strip ANSI color codes from text
function stripAnsiCodes(text) {
    if (!text) return '';
    // Remove ANSI escape sequences
    return text.replace(/\u001b\[[0-9;]*m/g, '');
}

// Parse action text to extract clean, readable content
function parseActionText(actionText) {
    if (!actionText) return '';

    // Strip ANSI codes first
    let cleanText = stripAnsiCodes(actionText);

    // Try to extract JSON-like structures
    try {
        // Look for JSON objects in the text
        const jsonMatch = cleanText.match(/\{[^}]*"text"[^}]*\}/);
        if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.text) {
                cleanText = parsed.text;
            }
        }
    } catch (e) {
        // If parsing fails, continue with cleaned text
    }

    // Extract meaningful text after keywords
    if (cleanText.includes('text:')) {
        const textMatch = cleanText.match(/text:\s*(.+?)(?:\n|$|success:|files_to_display:)/s);
        if (textMatch && textMatch[1]) {
            cleanText = textMatch[1].trim();
        }
    }

    // Clean up common patterns
    cleanText = cleanText
        .replace(/done:\s*/gi, '')
        .replace(/success:\s*True/gi, '')
        .replace(/files_to_display:\s*None/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    return cleanText || actionText;
}

// Get icon for action type
function getActionIcon(action) {
    if (!action) return '⚡';
    const actionLower = action.toLowerCase();
    if (actionLower.includes('navigate') || actionLower.includes('url')) return '🔗';
    if (actionLower.includes('click')) return '👆';
    if (actionLower.includes('type') || actionLower.includes('input') || actionLower.includes('fill')) return '⌨️';
    if (actionLower.includes('scroll')) return '📜';
    if (actionLower.includes('screenshot') || actionLower.includes('capture')) return '📸';
    if (actionLower.includes('wait')) return '⏳';
    if (actionLower.includes('done') || actionLower.includes('complete')) return '✅';
    if (actionLower.includes('evaluate') || actionLower.includes('eval')) return '🧠';
    if (actionLower.includes('memory')) return '💭';
    return '⚡';
}

// Create or get streaming message element for chat-like display
let currentStreamingMessageId = null;
let currentStreamingMessageElement = null;

function getOrCreateStreamingMessage() {
    if (currentStreamingMessageElement && document.getElementById(currentStreamingMessageId)) {
        return currentStreamingMessageElement;
    }

    // Remove old streaming message if exists
    if (currentStreamingMessageId) {
        const oldMsg = document.getElementById(currentStreamingMessageId);
        if (oldMsg) oldMsg.remove();
    }

    // Create new streaming message
    currentStreamingMessageId = `stream-msg-${Date.now()}`;
    currentStreamingMessageElement = document.createElement('div');
    currentStreamingMessageElement.id = currentStreamingMessageId;
    currentStreamingMessageElement.className = 'chat-message assistant streaming';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'streaming-content';
    currentStreamingMessageElement.appendChild(contentDiv);

    chatMessages.appendChild(currentStreamingMessageElement);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    return currentStreamingMessageElement;
}

// Append text to streaming message with typing effect
function appendToStreamingMessage(text, isComplete = false) {
    const messageEl = getOrCreateStreamingMessage();
    const contentDiv = messageEl.querySelector('.streaming-content');

    if (!contentDiv) return;

    // Clean the text
    const cleanText = parseActionText(text);

    // Get current raw text (stored in data attribute or textContent)
    let currentText = contentDiv.dataset.rawText || contentDiv.textContent || '';

    // Append text
    if (currentText) {
        currentText += '\n' + cleanText;
    } else {
        currentText = cleanText;
    }

    // Store raw text in data attribute
    contentDiv.dataset.rawText = currentText;

    // Apply markdown formatting
    let html = currentText
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/## (.*?)(\n|$)/g, '<h2>$1</h2>')
        .replace(/### (.*?)(\n|$)/g, '<h3>$1</h3>')
        .replace(/---/g, '<hr>')
        .replace(/\n/g, '<br>');

    contentDiv.innerHTML = html;

    // Remove streaming class when complete
    if (isComplete) {
        messageEl.classList.remove('streaming');
        currentStreamingMessageId = null;
        currentStreamingMessageElement = null;
    }

    // Auto-scroll
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Update streaming message with formatted action
function updateStreamingMessage(action, actionText, status = 'running') {
    const messageEl = getOrCreateStreamingMessage();
    const contentDiv = messageEl.querySelector('.streaming-content');

    if (!contentDiv) return;

    const icon = getActionIcon(action);
    const cleanText = parseActionText(actionText);

    // Format the message
    let formattedText = '';
    if (action && action !== 'unknown') {
        formattedText = `${icon} **${action.charAt(0).toUpperCase() + action.slice(1)}**: ${cleanText}`;
    } else {
        formattedText = cleanText;
    }

    // Get current raw text
    let currentText = contentDiv.dataset.rawText || contentDiv.textContent || '';

    // Append or update
    if (currentText) {
        currentText += '\n\n' + formattedText;
    } else {
        currentText = formattedText;
    }

    // Store raw text
    contentDiv.dataset.rawText = currentText;

    // Apply markdown formatting
    let html = currentText
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/## (.*?)(\n|$)/g, '<h2>$1</h2>')
        .replace(/### (.*?)(\n|$)/g, '<h3>$1</h3>')
        .replace(/---/g, '<hr>')
        .replace(/\n/g, '<br>');

    contentDiv.innerHTML = html;

    // Auto-scroll
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Finalize streaming message
function finalizeStreamingMessage(finalText = '') {
    const messageEl = getOrCreateStreamingMessage();
    const contentDiv = messageEl.querySelector('.streaming-content');

    if (finalText && contentDiv) {
        const cleanText = parseActionText(finalText);
        let currentText = contentDiv.dataset.rawText || contentDiv.textContent || '';

        if (currentText) {
            currentText += '\n\n' + cleanText;
        } else {
            currentText = cleanText;
        }

        // Store raw text
        contentDiv.dataset.rawText = currentText;

        // Apply markdown formatting
        let html = currentText
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/## (.*?)(\n|$)/g, '<h2>$1</h2>')
            .replace(/### (.*?)(\n|$)/g, '<h3>$1</h3>')
            .replace(/---/g, '<hr>')
            .replace(/\n/g, '<br>');

        contentDiv.innerHTML = html;
    }

    if (messageEl) {
        messageEl.classList.remove('streaming');
    }

    currentStreamingMessageId = null;
    currentStreamingMessageElement = null;
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Clear agent feedback (legacy support)
function clearAgentFeedback() {
    if (currentStreamingMessageId) {
        const msg = document.getElementById(currentStreamingMessageId);
        if (msg) msg.remove();
    }
    currentStreamingMessageId = null;
    currentStreamingMessageElement = null;
}

function addChatMessage(type, text) {
    const messageId = Date.now();
    const messageDiv = document.createElement('div');
    messageDiv.id = `msg-${messageId}`;
    messageDiv.className = `chat-message ${type}`;

    // For assistant messages, support basic markdown-like formatting
    if (type === 'assistant' && text.includes('**') || text.includes('##') || text.includes('---')) {
        // Simple markdown parsing for structured results
        let html = text
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/## (.*?)(\n|$)/g, '<h2>$1</h2>')
            .replace(/### (.*?)(\n|$)/g, '<h3>$1</h3>')
            .replace(/---/g, '<hr>')
            .replace(/\n/g, '<br>');
        messageDiv.innerHTML = html;
    } else {
        messageDiv.textContent = text;
    }

    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    return messageId;
}

// Store original console methods before overriding
const originalConsoleLog = console.log.bind(console);
const originalConsoleError = console.error.bind(console);
const originalConsoleWarn = console.warn.bind(console);

// Override console methods to also show important messages in chat
console.log = function (...args) {
    originalConsoleLog.apply(console, args);
    // Show important debug messages in chat (avoid recursion)
    const message = String(args.join(' '));
    if (message.includes('stopRecordingAndSave:') ||
        message.includes('confirmWorkflowSave:') ||
        message.includes('openWorkflowNameModal:') ||
        message.includes('Saving workflow:') ||
        message.includes('Workflow save response:') ||
        message.includes('Modal') ||
        message.includes('Events received:') ||
        message.includes('Events stored')) {
        // Only add to chat if not already shown (check last 5 messages)
        const existingMessages = Array.from(chatMessages.children).slice(-5);
        const alreadyShown = existingMessages.some(msg => msg.textContent.includes(message.substring(0, 50)));
        if (!alreadyShown) {
            const truncated = message.length > 200 ? message.substring(0, 197) + '...' : message;
            addChatMessage('system', `🔍 Debug: ${truncated}`);
        }
    }
};

console.error = function (...args) {
    originalConsoleError.apply(console, args);
    // Always show errors in chat
    const message = String(args.join(' '));
    const truncated = message.length > 300 ? message.substring(0, 297) + '...' : message;
    addChatMessage('system', `❌ Console Error: ${truncated}`);
};

console.warn = function (...args) {
    originalConsoleWarn.apply(console, args);
    // Show warnings in chat
    const message = String(args.join(' '));
    if (message.includes('workflow') || message.includes('save') || message.includes('recording') || message.includes('Modal')) {
        const truncated = message.length > 200 ? message.substring(0, 197) + '...' : message;
        addChatMessage('system', `⚠️ Warning: ${truncated}`);
    }
};

function clearChat() {
    chatMessages.innerHTML = '';
    addChatMessage('system', 'Chat cleared. Ready for new commands.');
}

// Action feedback system
let currentActionQueue = [];
let isProcessingActions = false;

function showActionFeedback(results) {
    if (!results || results.length === 0) return;

    // Clear previous indicators
    visualOverlay.innerHTML = '';

    // Queue actions for sequential display
    currentActionQueue = results;
    isProcessingActions = true;

    // Show progress bar
    showProgressBar();

    // Process actions sequentially with animations
    processActionQueue(0);
}

function showProgressBar() {
    // Remove existing progress bar
    const existing = document.querySelector('.action-progress');
    if (existing) existing.remove();

    const progress = document.createElement('div');
    progress.className = 'action-progress';
    const progressBar = document.createElement('div');
    progressBar.className = 'action-progress-bar';
    progress.appendChild(progressBar);
    document.body.appendChild(progress);

    // Animate progress
    setTimeout(() => {
        const totalActions = currentActionQueue.length;
        let completed = 0;

        const updateProgress = () => {
            completed++;
            const percent = (completed / totalActions) * 100;
            progressBar.style.width = `${percent}%`;

            if (completed < totalActions) {
                setTimeout(updateProgress, 300);
            } else {
                setTimeout(() => {
                    progress.style.opacity = '0';
                    progress.style.transition = 'opacity 0.3s';
                    setTimeout(() => progress.remove(), 300);
                }, 500);
            }
        };

        updateProgress();
    }, 100);
}

function processActionQueue(index) {
    if (index >= currentActionQueue.length) {
        // All actions completed
        hideActionStatus();
        isProcessingActions = false;
        return;
    }

    const result = currentActionQueue[index];
    const action = result.action;

    // Show action status
    showActionStatus(action, index + 1, currentActionQueue.length);

    // Show visual indicator based on action type
    setTimeout(() => {
        showActionIndicator(action, result);

        // Move to next action after animation
        setTimeout(() => {
            processActionQueue(index + 1);
        }, getActionDuration(action.type));
    }, 100);
}

function showActionStatus(action, currentIndex, totalActions) {
    if (!actionStatusIndicator || !actionStatusTitle || !actionStatusDetail) return;

    const actionType = action.type || 'action';
    const actionName = getActionName(actionType);
    const actionDescription = getActionDescription(action);

    actionStatusTitle.textContent = `${actionName} (${currentIndex}/${totalActions})`;
    actionStatusDetail.textContent = actionDescription;

    // Show indicator
    actionStatusIndicator.classList.add('visible');
}

function hideActionStatus() {
    if (!actionStatusIndicator) return;
    actionStatusIndicator.classList.remove('visible');
}

function getActionName(type) {
    const names = {
        'click': 'Clicking',
        'type': 'Typing',
        'navigate': 'Navigating',
        'wait': 'Waiting',
        'scroll': 'Scrolling',
        'select': 'Selecting',
        'hover': 'Hovering',
        'screenshot': 'Capturing',
        'extract': 'Extracting'
    };
    return names[type] || 'Processing';
}

function getActionDescription(action) {
    if (action.description) {
        return action.description;
    }

    switch (action.type) {
        case 'click':
            return action.selector ? `Clicking on element` : 'Clicking';
        case 'type':
            const text = action.text || action.value || '';
            return text.length > 30 ? `Typing: ${text.substring(0, 30)}...` : `Typing: ${text}`;
        case 'navigate':
            return action.url ? `Navigating to ${new URL(action.url).hostname}` : 'Navigating';
        case 'wait':
            return `Waiting ${action.duration || 1000}ms`;
        case 'scroll':
            return 'Scrolling page';
        default:
            return `Executing ${action.type} action`;
    }
}

function showActionIndicator(action, result) {
    if (!visualOverlay) return;

    const indicator = document.createElement('div');
    indicator.className = `action-indicator ${action.type}`;

    // Position based on action type
    if (action.type === 'click' && action.selector) {
        // Try to position at element (if coordinates available)
        if (result.coordinates) {
            indicator.style.left = `${result.coordinates.x}px`;
            indicator.style.top = `${result.coordinates.y}px`;
        } else {
            // Center of viewport
            indicator.style.left = '50%';
            indicator.style.top = '50%';
        }
    } else if (action.type === 'type') {
        if (result.coordinates) {
            indicator.style.left = `${result.coordinates.x}px`;
            indicator.style.top = `${result.coordinates.y}px`;
        } else {
            indicator.style.left = '50%';
            indicator.style.top = '40%';
        }
    } else if (action.type === 'navigate') {
        indicator.style.left = '0';
        indicator.style.top = '0';
        indicator.style.width = '100%';
    } else {
        indicator.style.left = '50%';
        indicator.style.top = '50%';
    }

    // Add success/error indicator
    if (result.success === false) {
        indicator.classList.add('error');
    } else if (action.type !== 'navigate' && action.type !== 'wait') {
        // Show success indicator after animation
        setTimeout(() => {
            const success = document.createElement('div');
            success.className = 'action-indicator success';
            success.style.left = indicator.style.left;
            success.style.top = indicator.style.top;
            visualOverlay.appendChild(success);

            setTimeout(() => {
                success.style.animation = 'fadeOut 0.3s ease-out';
                setTimeout(() => success.remove(), 300);
            }, 600);
        }, getActionDuration(action.type) - 200);
    }

    visualOverlay.appendChild(indicator);

    // Remove indicator after animation
    setTimeout(() => {
        indicator.style.animation = 'fadeOut 0.3s ease-out';
        setTimeout(() => indicator.remove(), 300);
    }, getActionDuration(action.type));
}

function getActionDuration(type) {
    const durations = {
        'click': 1000,
        'type': 800,
        'navigate': 1500,
        'wait': 500,
        'scroll': 1000,
        'select': 800,
        'hover': 600,
        'screenshot': 1200,
        'extract': 1000
    };
    return durations[type] || 1000;
}

// Enhanced action feedback with real-time updates
function showActionProgress(action, progress) {
    if (!actionStatusIndicator || !actionStatusDetail) return;

    const progressText = progress ? ` (${Math.round(progress * 100)}%)` : '';
    const currentText = actionStatusDetail.textContent;
    if (!currentText.includes('%')) {
        actionStatusDetail.textContent = currentText + progressText;
    } else {
        actionStatusDetail.textContent = currentText.replace(/\s*\(\d+%\)/, progressText);
    }
}

// Create new workflow - starts recording
async function createWorkflow() {
    if (isRecording) {
        // If already recording, stop and save
        await stopRecordingAndSave();
    } else {
        // Start new recording
        await startRecording();
    }
}

async function startRecording() {
    try {
        // Start recording in browser view
        const result = await window.electronAPI.startRecording();

        if (result.success) {
            isRecording = true;
            recordedActionsCount = 0;
            recordWorkflowBtn.classList.add('recording');
            recordWorkflowBtn.textContent = '❌ Cancel';
            recordWorkflowBtn.title = 'Cancel recording and discard';
            newWorkflowBtn.textContent = '💾 Save Workflow';
            newWorkflowBtn.title = 'Stop recording and save workflow';

            // Clear any previous recording display
            updateRecordingDisplay(0);

            // Start checking for new events periodically
            startRecordingMonitor();

            addChatMessage('system', '🔴 Recording started! Perform actions in the browser on the right. Click "Save Workflow" when done.');
        } else {
            addChatMessage('system', `❌ Failed to start recording: ${result.error}`);
        }
    } catch (error) {
        addChatMessage('system', `❌ Error starting recording: ${error.message}`);
    }
}

function startRecordingMonitor() {
    if (recordingCheckInterval) {
        clearInterval(recordingCheckInterval);
    }

    recordingCheckInterval = setInterval(async () => {
        if (!isRecording) {
            stopRecordingMonitor();
            return;
        }

        try {
            await window.electronAPI.collectRecordingEvents();

            const result = await window.electronAPI.getRecordingEvents();
            if (result.success && Array.isArray(result.events)) {
                const newCount = result.events.length;
                if (newCount !== recordedActionsCount) {
                    recordedActionsCount = newCount;
                    updateRecordingDisplay(newCount);
                }
            }
        } catch (error) {
            // Ignore monitor errors
        }
    }, 200);
}

function stopRecordingMonitor() {
    if (recordingCheckInterval) {
        clearInterval(recordingCheckInterval);
        recordingCheckInterval = null;
    }
}

function updateRecordingDisplay(actionCount) {
    // Update the workflow panel header to show recording status
    const workflowPanel = document.getElementById('workflow-panel');
    if (!workflowPanel) return;

    let recordingIndicator = workflowPanel.querySelector('.recording-indicator');
    if (!recordingIndicator) {
        recordingIndicator = document.createElement('div');
        recordingIndicator.className = 'recording-indicator';
        const panelHeader = workflowPanel.querySelector('.panel-header');
        if (panelHeader) {
            panelHeader.appendChild(recordingIndicator);
        }
    }

    if (isRecording) {
        recordingIndicator.innerHTML = `
            <div class="recording-pulse"></div>
            <span class="recording-text">Recording: ${actionCount} action${actionCount !== 1 ? 's' : ''} recorded</span>
        `;
        recordingIndicator.style.display = 'flex';
    } else {
        recordingIndicator.style.display = 'none';
    }
}

async function stopRecordingAndSave() {
    if (!isRecording) {
        console.log('stopRecordingAndSave: Not recording, returning');
        return;
    }

    try {
        console.log('stopRecordingAndSave: Starting...');
        // Stop monitoring
        stopRecordingMonitor();

        // Show loading state
        newWorkflowBtn.textContent = '⏳ Stopping...';
        newWorkflowBtn.disabled = true;

        // Get recorded events
        console.log('stopRecordingAndSave: Stopping recording...');
        const result = await window.electronAPI.stopRecording();

        console.log('stopRecordingAndSave: Stop result:', result);

        if (!result.success) {
            addChatMessage('system', `❌ Failed to stop recording: ${result.error}`);
            isRecording = false;
            recordWorkflowBtn.classList.remove('recording');
            recordWorkflowBtn.textContent = '🔴 Record';
            recordWorkflowBtn.title = 'Start recording workflow';
            newWorkflowBtn.textContent = '➕';
            newWorkflowBtn.title = 'New Workflow';
            newWorkflowBtn.disabled = false;
            updateRecordingDisplay(0);
            return;
        }

        const events = result.events || [];
        console.log('stopRecordingAndSave: Events received:', events.length);

        // Log event breakdown for debugging
        if (events.length > 0) {
            const eventTypes = events.reduce((acc, e) => {
                const type = e.type || e.eventType || 'unknown';
                acc[type] = (acc[type] || 0) + 1;
                return acc;
            }, {});
            console.log('stopRecordingAndSave: Event breakdown:', eventTypes);
            console.log('stopRecordingAndSave: First 5 events:', events.slice(0, 5).map(e => ({
                type: e.type || e.eventType,
                selector: e.selector || e.selectorHint || 'none',
                url: e.url
            })));
        }

        if (events.length === 0) {
            addChatMessage('system', '⚠️ No actions were recorded. Please perform some actions in the browser.');
            isRecording = false;
            recordWorkflowBtn.classList.remove('recording');
            recordWorkflowBtn.textContent = '🔴 Record';
            recordWorkflowBtn.title = 'Start recording workflow';
            newWorkflowBtn.textContent = '➕';
            newWorkflowBtn.title = 'New Workflow';
            newWorkflowBtn.disabled = false;
            updateRecordingDisplay(0);
            return;
        }

        // Store events and show modal for workflow name
        pendingWorkflowEvents = events;
        console.log('stopRecordingAndSave: Events stored, opening modal...');

        // Reset recording state UI but keep events
        isRecording = false;
        recordedActionsCount = 0;
        recordWorkflowBtn.classList.remove('recording');
        recordWorkflowBtn.textContent = '🔴 Record';
        recordWorkflowBtn.title = 'Start recording workflow';
        newWorkflowBtn.textContent = '➕';
        newWorkflowBtn.title = 'New Workflow';
        newWorkflowBtn.disabled = false;
        updateRecordingDisplay(0);

        // Show workflow name modal
        addChatMessage('system', `✅ Recording stopped! ${events.length} action${events.length !== 1 ? 's' : ''} recorded. Please enter workflow name and click "Save Workflow".`);
        addChatMessage('system', `🔍 Debug: Stopping recording... ${events.length} events captured. Opening save dialog...`);

        // Wait a bit to ensure UI is updated
        await new Promise(resolve => setTimeout(resolve, 100));

        openWorkflowNameModal(events);

        // Verify modal opened
        setTimeout(() => {
            if (!workflowNameModal.classList.contains('active')) {
                console.error('Modal did not open!');
                addChatMessage('system', '❌ Error: Save workflow dialog did not open. Please try again.');
            } else {
                console.log('Modal opened successfully');
                addChatMessage('system', '✅ Save workflow dialog opened. Enter workflow name and click "Save Workflow".');
            }
        }, 200);

    } catch (error) {
        addChatMessage('system', `❌ Error saving workflow: ${error.message}`);
        console.error('Error in stopRecordingAndSave:', error);
        console.error('Error stack:', error.stack);
        isRecording = false;
        recordedActionsCount = 0;
        recordWorkflowBtn.classList.remove('recording');
        recordWorkflowBtn.textContent = '🔴 Record';
        recordWorkflowBtn.title = 'Start recording workflow';
        newWorkflowBtn.textContent = '➕';
        newWorkflowBtn.title = 'New Workflow';
        newWorkflowBtn.disabled = false;
        updateRecordingDisplay(0);
        stopRecordingMonitor();
    }
}

async function toggleRecording() {
    if (isRecording) {
        // Stop recording and discard without saving
        try {
            // Stop recording in browser view
            await window.electronAPI.stopRecording();

            // Reset recording state
            isRecording = false;
            recordedActionsCount = 0;
            pendingWorkflowEvents = null;

            // Update UI
            recordWorkflowBtn.classList.remove('recording');
            recordWorkflowBtn.textContent = '🔴 Record';
            recordWorkflowBtn.title = 'Start recording workflow';
            newWorkflowBtn.textContent = '➕';
            newWorkflowBtn.title = 'New Workflow';
            updateRecordingDisplay(0);

            addChatMessage('system', '⏹️ Recording stopped and discarded.');
        } catch (error) {
            console.error('Error stopping recording:', error);
            addChatMessage('system', `❌ Error stopping recording: ${error.message}`);
        }
    } else {
        // Start recording
        await createWorkflow();
    }
}

async function loadWorkflows() {
    if (!backendReady) {
        console.log('⏳ Backend not ready yet, skipping workflow load');
        return;
    }

    try {
        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const response = await fetch(`${backendUrl}/api/workflows/`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        if (response.ok) {
            const data = await response.json();

            // Handle paginated response (Django REST Framework) or direct array
            if (Array.isArray(data)) {
                // Direct array response (no pagination)
                workflows = data;
            } else if (data && Array.isArray(data.results)) {
                // Paginated response with 'results' property
                workflows = data.results;
            } else {
                // Fallback: ensure workflows is always an array
                workflows = [];
                console.warn('Unexpected API response format:', data);
            }

            displayWorkflows();
        } else {
            workflowList.innerHTML = '<div class="empty-state">Failed to load workflows.</div>';
            workflows = []; // Reset to empty array on error
        }
    } catch (error) {
        console.error('Error loading workflows:', error);
        workflowList.innerHTML = `<div class="empty-state">Error: ${error.message}</div>`;
        workflows = []; // Reset to empty array on error
    }
}

function displayWorkflows() {
    // Ensure workflows is always an array before calling .map()
    if (!Array.isArray(workflows)) {
        console.warn('workflows is not an array:', workflows);
        workflows = [];
    }

    if (workflows.length === 0) {
        workflowList.innerHTML = '<div class="empty-state">No workflows yet. Click "➕" to create one.</div>';
        return;
    }

    workflowList.innerHTML = workflows.map(workflow => {
        const isSelected = selectedWorkflow && selectedWorkflow.id === workflow.id;
        return `
        <div class="workflow-item ${isSelected ? 'active' : ''}" data-id="${workflow.id}">
            <div class="workflow-name">${escapeHtml(workflow.name)}</div>
            <div class="workflow-description">${escapeHtml(workflow.description || '')}</div>
            <div class="workflow-meta">
                ${workflow.created_at ? new Date(workflow.created_at).toLocaleDateString() : ''}
                ${isSelected ? '<span style="color: #007acc; font-weight: 600;">✓ Selected</span>' : ''}
            </div>
        </div>
        `;
    }).join('');

    // Add click handlers
    workflowList.querySelectorAll('.workflow-item').forEach(item => {
        item.addEventListener('click', async () => {
            const workflowId = parseInt(item.dataset.id);
            await selectWorkflow(workflowId);
        });
    });
}

async function selectWorkflow(workflowId) {
    try {
        console.log('Selecting workflow:', workflowId);

        // Find workflow in list
        const workflow = workflows.find(w => w.id === workflowId);
        if (!workflow) {
            addChatMessage('system', `❌ Workflow not found: ${workflowId}`);
            return;
        }

        // Load full workflow details from backend
        if (!backendReady) {
            console.log('⏳ Backend not ready yet, cannot load workflow details');
            return;
        }

        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const response = await fetch(`${backendUrl}/api/workflows/${workflowId}/`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        if (response.ok) {
            const workflowDetails = await response.json();
            selectedWorkflow = workflow;
            selectedWorkflowDetails = workflowDetails;

            // Update UI
            displayWorkflows(); // Re-render to show selected state
            addChatMessage('system', `✅ Workflow "${workflow.name}" selected. You can now ask me to perform tasks using this workflow.`);
            addChatMessage('system', `📋 Workflow has ${workflowDetails.workflow_json?.steps?.length || 0} steps.`);
        } else {
            // Fallback to basic workflow if details can't be loaded
            selectedWorkflow = workflow;
            selectedWorkflowDetails = { ...workflow, workflow_json: {} };
            displayWorkflows();
            addChatMessage('system', `✅ Workflow "${workflow.name}" selected (limited details).`);
        }
    } catch (error) {
        console.error('Error selecting workflow:', error);
        addChatMessage('system', `❌ Error selecting workflow: ${error.message}`);
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

async function executeSelectedWorkflow() {
    if (!selectedWorkflow || !selectedWorkflowDetails) {
        addChatMessage('system', '⚠️ Please select a workflow first. Click on a workflow in the list to select it.');
        return;
    }

    try {
        addChatMessage('system', `▶️ Executing workflow "${selectedWorkflow.name}"...`);

        // Use Browser Use if available and enabled
        if (browserUseAvailable && useBrowserUse) {
            addChatMessage('system', '🤖 Using Browser Use AI agent for workflow execution...');

            const result = await window.electronAPI.browserUseExecuteWorkflow(selectedWorkflow.id, {
                runMode: 'full_run',
                confirmDestructive: true
            });

            if (result.success) {
                addChatMessage('system', `✅ Workflow "${selectedWorkflow.name}" executed successfully using Browser Use!`);
                if (result.log && result.log.length > 0) {
                    const logSummary = result.log.map((log, i) =>
                        `${i + 1}. ${log.step_type || 'step'}: ${log.result || 'completed'}`
                    ).join('\n');
                    addChatMessage('system', `Execution log:\n${logSummary}`);
                }
            } else {
                addChatMessage('system', `❌ Browser Use execution failed: ${result.error || 'Unknown error'}`);
            }
            return;
        }

        // Fall back to regular workflow execution
        if (!backendReady) {
            addChatMessage('system', '⏳ Backend is not ready yet. Please wait...');
            return;
        }

        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const response = await fetch(`${backendUrl}/api/workflows/${selectedWorkflow.id}/run/`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                run_mode: 'full_run',
                confirm_destructive: true,
                use_browser_use: false // Explicitly disable if not using Browser Use
            })
        });

        if (response.ok) {
            const result = await response.json();
            addChatMessage('system', `✅ Workflow "${selectedWorkflow.name}" executed successfully!`);
        } else {
            const errorData = await response.json().catch(() => ({ error: response.statusText }));
            addChatMessage('system', `❌ Failed to execute workflow: ${errorData.error || response.statusText}`);
        }
    } catch (error) {
        addChatMessage('system', `❌ Error executing workflow: ${error.message}`);
    }
}

async function checkBrowserUseAvailability() {
    try {
        const status = await window.electronAPI.browserUseStatus();
        const wasAvailable = browserUseAvailable;
        browserUseAvailable = status.available && status.configured;

        // Load user preference from localStorage
        const useBrowserUsePref = localStorage.getItem('use_browser_use');
        if (useBrowserUsePref !== null) {
            useBrowserUse = useBrowserUsePref === 'true' && browserUseAvailable;
        } else {
            // Enable Browser Use by default if available
            useBrowserUse = browserUseAvailable;
        }

        if (browserUseAvailable) {
            // Only show message if it just became available (not on every check)
            if (!wasAvailable) {
                // Get the model from user settings, not backend status
                const selectedModel = localStorage.getItem('browser_use_llm_model') || 'gpt-4o-mini';
                addChatMessage('system', `🤖 AI Agent is available! Model: ${selectedModel}`);
            }
            console.log('AI Agent is available:', status);
        } else {
            console.log('AI Agent not available. Check your settings if llm provider and keys are correct:', status.message || status.error);
        }

        // Update UI
        updateBrowserUseStatus();
        // Browser Use is always enabled when available (no checkbox needed)
    } catch (error) {
        console.error('Failed to check Browser Use availability:', error);
        browserUseAvailable = false;
        updateBrowserUseStatus();
    }
}

async function refreshFiles() {
    // TODO: Load files from backend
    fileList.innerHTML = '<div class="empty-state">No files generated yet.</div>';
}

async function openSettings() {
    // Hide BrowserView so modal appears on top
    try {
        await window.electronAPI.showModal();
        console.log('BrowserView hidden for settings modal');
    } catch (error) {
        console.error('Error hiding BrowserView:', error);
    }

    // Show modal - force it to be visible
    settingsModal.classList.add('active');
    settingsModal.style.display = 'flex';
    settingsModal.style.zIndex = '999999';
    settingsModal.style.pointerEvents = 'auto';

    // Disable pointer events on everything except modal
    document.body.style.overflow = 'hidden'; // Prevent scrolling when modal is open

    loadSettings();
}

async function closeSettings() {
    // Show BrowserView again
    try {
        await window.electronAPI.hideModal();
        console.log('BrowserView shown after settings modal close');
    } catch (error) {
        console.error('Error showing BrowserView:', error);
    }

    settingsModal.classList.remove('active');
    settingsModal.style.display = 'none';
    settingsModal.style.zIndex = '';
    settingsModal.style.pointerEvents = '';

    // Re-enable scrolling
    document.body.style.overflow = '';
}

async function loadSettings() {
    // Load from localStorage
    const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';

    // Load Browser Use LLM settings - default to latest model (GPT-5.1 if available, otherwise gpt-4o-mini)
    const browserUseLlmProviderValue = localStorage.getItem('browser_use_llm_provider') || 'ChatBrowserUse';
    const browserUseLlmModelValue = localStorage.getItem('browser_use_llm_model') || 'gpt-5.1';
    const browserUseApiKeyValue = localStorage.getItem('browser_use_api_key') || '';

    backendUrlInput.value = backendUrl;

    // Browser Use is enabled by default when available
    useBrowserUse = browserUseAvailable;

    // Load Browser Use LLM settings from backend if available; fallback to localStorage
    try {
        const apiBase = (backendUrl || '').replace(/\/api\/?$/, '');
        const resp = await fetch(`${apiBase}/api/llm-settings/`);
        if (resp.ok) {
            const settings = await resp.json();
            if (browserUseLlmProvider && settings.provider) {
                browserUseLlmProvider.value = settings.provider;
            }
            // Update models for selected provider before setting model value
            updateBrowserUseModelOptions();
            if (browserUseLlmModel && settings.model_name) {
                browserUseLlmModel.value = settings.model_name;
            }
            if (browserUseApiKey && settings.api_key) {
                browserUseApiKey.value = settings.api_key;
            }
        } else {
            // Fallback to localStorage values
            if (browserUseLlmProvider) {
                browserUseLlmProvider.value = browserUseLlmProviderValue;
            }
            updateBrowserUseModelOptions();
            if (browserUseLlmModel) {
                browserUseLlmModel.value = browserUseLlmModelValue;
            }
            if (browserUseApiKey) {
                browserUseApiKey.value = browserUseApiKeyValue;
            }
        }
    } catch (err) {
        console.warn('Failed to load LLM settings from backend, using local values:', err);
        if (browserUseLlmProvider) {
            browserUseLlmProvider.value = browserUseLlmProviderValue;
        }
        updateBrowserUseModelOptions();
        if (browserUseLlmModel) {
            browserUseLlmModel.value = browserUseLlmModelValue;
        }
        if (browserUseApiKey) {
            browserUseApiKey.value = browserUseApiKeyValue;
        }
    }

    // Show LLM settings block and status
    updateBrowserUseLlmSettingsVisibility();
    updateBrowserUseStatus();
}

function updateBrowserUseStatus() {
    if (!browserUseStatus) return;

    if (browserUseAvailable) {
        browserUseStatus.textContent = '✅ AI Agent is available and configured';
        browserUseStatus.style.color = '#4CAF50';
        useBrowserUse = true; // Always enabled when available
    } else {
        browserUseStatus.textContent = '❌ Browser Use is not available. Configure in backend .env file.';
        browserUseStatus.style.color = '#f44336';
        useBrowserUse = false;
    }
}

async function saveSettings() {
    const backendUrl = backendUrlInput.value.trim();

    // Get Browser Use LLM settings
    const browserUseLlmProviderValue = browserUseLlmProvider ? browserUseLlmProvider.value : 'ChatBrowserUse';
    const browserUseLlmModelValue = browserUseLlmModel ? browserUseLlmModel.value : 'gpt-5.1';
    const browserUseApiKeyValue = browserUseApiKey ? browserUseApiKey.value.trim() : '';

    localStorage.setItem('backend_url', backendUrl);
    localStorage.setItem('use_browser_use', 'true'); // Always enabled when available

    // Save Browser Use LLM settings
    localStorage.setItem('browser_use_llm_provider', browserUseLlmProviderValue);
    localStorage.setItem('browser_use_llm_model', browserUseLlmModelValue);
    localStorage.setItem('browser_use_api_key', browserUseApiKeyValue);

    // Update Browser Use preference (always enabled when available)
    useBrowserUse = browserUseAvailable;

    // Update API key in Electron if provided (for Browser Use)
    if (browserUseApiKeyValue) {
        // Determine provider from Browser Use LLM provider
        let provider = 'openai'; // default
        if (browserUseLlmProviderValue === 'ChatGoogle') {
            provider = 'gemini';
        } else if (browserUseLlmProviderValue === 'ChatAnthropic') {
            provider = 'anthropic';
        } else if (browserUseLlmProviderValue === 'ChatOpenAI' || browserUseLlmProviderValue === 'ChatBrowserUse') {
            provider = 'openai';
        }
        await window.electronAPI.updateApiKey(browserUseApiKeyValue, provider);
    }

    // Persist LLM settings to backend so automation uses the correct key/provider/model
    try {
        const apiBase = backendUrl.replace(/\/api\/?$/, '');
        const resp = await fetch(`${apiBase}/api/llm-settings/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                provider: browserUseLlmProviderValue,
                model_name: browserUseLlmModelValue,
                api_key: browserUseApiKeyValue
            })
        });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({}));
            addChatMessage('system', `❌ Failed to save LLM settings to backend: ${err.error || resp.statusText}`);
        }
    } catch (err) {
        addChatMessage('system', `❌ Error saving LLM settings to backend: ${err.message}`);
    }

    const llmMsg = ` [LLM: ${browserUseLlmProviderValue}/${browserUseLlmModelValue}]`;
    addChatMessage('system', `Settings saved! AI Agent configured${llmMsg}`);
    closeSettings();
}

function updateBrowserUseModelOptions() {
    if (!browserUseLlmProvider || !browserUseLlmModel) return;

    const provider = browserUseLlmProvider.value;
    const currentModel = browserUseLlmModel.value;

    // Clear existing options
    browserUseLlmModel.innerHTML = '';

    // Add options based on provider
    if (provider === 'ChatOpenAI') {
        const models = [
            { value: 'gpt-5.1', label: 'gpt-5.1 (Latest - Most Advanced)' },
            { value: 'gpt-5', label: 'gpt-5 (Latest - Advanced)' },
            { value: 'gpt-4o-2024-11-20', label: 'gpt-4o (Latest - Best Quality)' },
            { value: 'gpt-4o-mini-2024-11-20', label: 'gpt-4o-mini (Latest - Recommended, Fast & Cost-effective)' },
            { value: 'gpt-4o', label: 'gpt-4o (Best Quality)' },
            { value: 'gpt-4o-mini', label: 'gpt-4o-mini (Recommended - Fast, Cost-effective)' },
            { value: 'o1-preview', label: 'o1-preview (Latest Reasoning Model - Advanced)' },
            { value: 'o1-mini', label: 'o1-mini (Fast Reasoning Model)' }
        ];
        models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.value;
            option.textContent = model.label;
            browserUseLlmModel.appendChild(option);
        });
    } else if (provider === 'ChatGoogle') {
        const models = [
            { value: 'gemini-3-pro-preview', label: 'gemini-3-pro (Latest - Most Advanced, November 2025)' },
            { value: 'gemini-3-flash', label: 'gemini-3-flash (Latest - Fast, November 2025)' },
            { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Advanced - Enhanced Reasoning, March 2025)' },
            { value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Fast - Enhanced Reasoning, March 2025)' },
            { value: 'gemini-1.5-pro', label: 'gemini-1.5-pro (Powerful - Best Quality)' },
            { value: 'gemini-1.5-flash-latest', label: 'gemini-1.5-flash-latest (Fast - Recommended)' }
        ];
        models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.value;
            option.textContent = model.label;
            browserUseLlmModel.appendChild(option);
        });
    } else if (provider === 'ChatAnthropic') {
        const models = [
            { value: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5 (Latest, 2025)' },
            { value: 'claude-opus-4-1', label: 'claude-opus-4-1 (Most Powerful, 2025)' },
            { value: 'claude-sonnet-4-0', label: 'claude-sonnet-4-0 (Claude 4.0 - Advanced, 2024)' },
            { value: 'claude-3-5-sonnet-20241022', label: 'claude-3-5-sonnet-20241022 (Best Quality, October 2024)' },
            { value: 'claude-3-5-haiku-20241022', label: 'claude-3-5-haiku-20241022 (Fast, October 2024)' }
        ];
        models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.value;
            option.textContent = model.label;
            browserUseLlmModel.appendChild(option);
        });
    } else {
        // ChatBrowserUse - uses Browser Use's managed service, no model selection needed
        const option = document.createElement('option');
        option.value = 'ChatBrowserUse';
        option.textContent = 'Default (Browser Use managed - no model selection)';
        browserUseLlmModel.appendChild(option);
    }

    // Update model hint text based on provider
    const modelHint = document.getElementById('browser-use-model-hint');
    if (modelHint) {
        if (provider === 'ChatOpenAI') {
            modelHint.textContent = 'Latest: gpt-5.1 (most advanced). Recommended: gpt-4o-mini-2024-11-20 for best balance of speed, cost, and quality.';
        } else if (provider === 'ChatGoogle') {
            modelHint.textContent = 'Latest: gemini-3-pro (most advanced, November 2025). Recommended: gemini-3-flash for best balance of speed and quality.';
        } else if (provider === 'ChatAnthropic') {
            modelHint.textContent = 'Latest: claude-sonnet-4-5. Recommended: claude-sonnet-4-5 or claude-opus-4-1.';
        } else {
            modelHint.textContent = 'Browser Use manages the model selection automatically.';
        }
    }

    // Restore current selection if it exists in new options
    if (Array.from(browserUseLlmModel.options).some(opt => opt.value === currentModel)) {
        browserUseLlmModel.value = currentModel;
    } else {
        browserUseLlmModel.selectedIndex = 0;
    }
}

function updateBrowserUseLlmSettingsVisibility() {
    if (!browserUseLlmSettings) return;

    // Always show the LLM settings block so users can configure provider/model/key
    // even if Browser Use is not currently available.
    browserUseLlmSettings.style.display = 'block';
}

// Add event listeners for Browser Use LLM settings
if (browserUseLlmProvider) {
    browserUseLlmProvider.addEventListener('change', updateBrowserUseModelOptions);
}

// Workflow Name Modal functions
async function openWorkflowNameModal(events = null) {
    console.log('openWorkflowNameModal: Called with events:', events ? events.length : 'null');

    // Use events parameter or pendingWorkflowEvents
    const eventsToUse = events || pendingWorkflowEvents;
    console.log('openWorkflowNameModal: Events to use:', eventsToUse ? eventsToUse.length : 'null');

    // Set default name
    const defaultName = `Workflow ${new Date().toLocaleString()}`;
    workflowNameInput.value = defaultName;

    // Create description with action summary
    let description = `Workflow recorded on ${new Date().toLocaleString()}\n\n`;
    if (eventsToUse && Array.isArray(eventsToUse) && eventsToUse.length > 0) {
        description += `Actions recorded: ${eventsToUse.length}\n\n`;
        description += `Action list:\n`;
        eventsToUse.forEach((event, index) => {
            const actionType = event.eventType || event.type || 'unknown';
            const actionDesc = getActionDescription(event);
            description += `${index + 1}. ${actionType}${actionDesc ? ': ' + actionDesc : ''}\n`;
        });
    } else if (pendingWorkflowEvents && Array.isArray(pendingWorkflowEvents)) {
        description += `Actions recorded: ${pendingWorkflowEvents.length}\n`;
    } else {
        description += `No actions recorded.\n`;
    }

    workflowDescriptionInput.value = description;

    // Make sure modal element exists
    if (!workflowNameModal) {
        console.error('openWorkflowNameModal: Modal element not found!');
        addChatMessage('system', '❌ Error: Save workflow dialog element not found. Please refresh the app.');
        return;
    }

    // Hide BrowserView so modal appears on top
    try {
        await window.electronAPI.showModal();
        console.log('BrowserView hidden for modal');
    } catch (error) {
        console.error('Error hiding BrowserView:', error);
    }

    // Show modal - force it to be visible
    workflowNameModal.classList.add('active');
    workflowNameModal.style.display = 'flex';
    workflowNameModal.style.zIndex = '999999';
    workflowNameModal.style.pointerEvents = 'auto';
    console.log('openWorkflowNameModal: Modal class added, active:', workflowNameModal.classList.contains('active'));

    // Disable pointer events on everything except modal
    document.body.style.overflow = 'hidden'; // Prevent scrolling when modal is open

    // Focus input
    setTimeout(() => {
        workflowNameInput.focus();
        workflowNameInput.select();
    }, 100);
}

function getActionDescription(event) {
    if (event.eventType === 'click' || event.type === 'click') {
        const text = event.innerText || event.text || '';
        const selector = event.selectorHint || event.selector || '';
        if (text) return text.substring(0, 50);
        if (selector) return selector;
        return 'element';
    } else if (event.eventType === 'input' || event.type === 'input' || event.eventType === 'type' || event.type === 'type') {
        const value = event.value || event.text || '';
        const placeholder = event.placeholder || '';
        if (placeholder) return `type in ${placeholder}`;
        if (value) return `type: ${value.substring(0, 30)}`;
        return 'type';
    } else if (event.eventType === 'navigation' || event.type === 'navigation' || event.eventType === 'navigate' || event.type === 'navigate') {
        const url = event.url || '';
        if (url && typeof url === 'string' && url.trim()) {
            try {
                // Validate URL before constructing URL object
                // Check if it's a valid absolute URL or can be made into one
                let validUrl = url.trim();
                if (!validUrl.startsWith('http://') && !validUrl.startsWith('https://') && !validUrl.startsWith('file://')) {
                    // Not a valid absolute URL, return truncated version
                    return `navigate to ${validUrl.substring(0, 30)}`;
                }
                const urlObj = new URL(validUrl);
                return `navigate to ${urlObj.hostname}`;
            } catch (e) {
                // URL construction failed, return truncated version
                return `navigate to ${url.substring(0, 30)}`;
            }
        }
        return 'navigate';
    }
    return '';
}

async function closeWorkflowNameModal() {
    // Show BrowserView again
    try {
        await window.electronAPI.hideModal();
        console.log('BrowserView shown after modal close');
    } catch (error) {
        console.error('Error showing BrowserView:', error);
    }

    workflowNameModal.classList.remove('active');
    workflowNameModal.style.display = 'none';
    workflowNameModal.style.zIndex = '';
    workflowNameModal.style.pointerEvents = '';

    // Re-enable scrolling
    document.body.style.overflow = '';

    // Reset button states
    confirmWorkflowSaveBtn.disabled = false;
    confirmWorkflowSaveBtn.textContent = 'Save Workflow';
    cancelWorkflowSaveBtn.disabled = false;

    // Stop recording and discard events when closing modal
    if (isRecording || pendingWorkflowEvents) {
        try {
            // Stop recording in browser view
            await window.electronAPI.stopRecording();

            // Reset recording state
            isRecording = false;
            recordedActionsCount = 0;
            pendingWorkflowEvents = null;

            // Update UI
            recordWorkflowBtn.classList.remove('recording');
            recordWorkflowBtn.textContent = '🔴 Record';
            recordWorkflowBtn.title = 'Start recording workflow';
            newWorkflowBtn.textContent = '➕';
            newWorkflowBtn.title = 'New Workflow';
            updateRecordingDisplay(0);

            console.log('Recording stopped when modal was closed');
        } catch (error) {
            console.error('Error stopping recording on modal close:', error);
        }
    }
}

async function cancelWorkflowSave() {
    closeWorkflowNameModal();

    // Stop recording and discard events
    if (isRecording || pendingWorkflowEvents) {
        try {
            // Stop recording in browser view
            await window.electronAPI.stopRecording();

            // Reset recording state
            isRecording = false;
            recordedActionsCount = 0;
            pendingWorkflowEvents = null;

            // Update UI
            recordWorkflowBtn.classList.remove('recording');
            recordWorkflowBtn.textContent = '🔴 Record';
            recordWorkflowBtn.title = 'Start recording workflow';
            newWorkflowBtn.textContent = '➕';
            newWorkflowBtn.title = 'New Workflow';
            updateRecordingDisplay(0);

            addChatMessage('system', '❌ Recording canceled. Events discarded.');
        } catch (error) {
            console.error('Error canceling recording:', error);
            addChatMessage('system', `❌ Error canceling recording: ${error.message}`);
        }
    }
}

async function confirmWorkflowSave() {
    console.log('confirmWorkflowSave: Function called');
    addChatMessage('system', '🔍 Debug: confirmWorkflowSave() function called!');

    // Check if inputs exist
    if (!workflowNameInput) {
        addChatMessage('system', '❌ Error: Workflow name input not found!');
        console.error('confirmWorkflowSave: workflowNameInput is null');
        return;
    }

    const workflowName = workflowNameInput.value.trim();
    const description = workflowDescriptionInput ? workflowDescriptionInput.value.trim() : '';

    console.log('confirmWorkflowSave: Workflow name:', workflowName);
    console.log('confirmWorkflowSave: Pending events:', pendingWorkflowEvents ? pendingWorkflowEvents.length : 'null');
    addChatMessage('system', `🔍 Debug: Workflow name: "${workflowName}", Events: ${pendingWorkflowEvents ? pendingWorkflowEvents.length : 0}`);

    if (!workflowName) {
        addChatMessage('system', '❌ Workflow name is required.');
        workflowNameInput.focus();
        workflowNameInput.style.borderColor = '#ff4444';
        setTimeout(() => {
            workflowNameInput.style.borderColor = '';
        }, 2000);
        return;
    }

    if (!pendingWorkflowEvents || !Array.isArray(pendingWorkflowEvents) || pendingWorkflowEvents.length === 0) {
        addChatMessage('system', '❌ No workflow events to save. Please record some actions first.');
        console.error('confirmWorkflowSave: No events to save');
        addChatMessage('system', '🔍 Debug: Pending events is null or empty');
        closeWorkflowNameModal();
        return;
    }

    addChatMessage('system', `🔍 Debug: Validations passed! Name: "${workflowName}", Events: ${pendingWorkflowEvents.length}`);

    // Disable buttons and show loading state
    if (confirmWorkflowSaveBtn) {
        confirmWorkflowSaveBtn.disabled = true;
        confirmWorkflowSaveBtn.textContent = '⏳ Saving...';
    }
    if (cancelWorkflowSaveBtn) {
        cancelWorkflowSaveBtn.disabled = true;
    }

    // Send to backend
    if (!backendReady) {
        addChatMessage('system', '⏳ Backend is not ready yet. Please wait...');
        // Re-enable buttons before returning
        if (confirmWorkflowSaveBtn) {
            confirmWorkflowSaveBtn.disabled = false;
            confirmWorkflowSaveBtn.textContent = 'Save';
        }
        if (cancelWorkflowSaveBtn) {
            cancelWorkflowSaveBtn.disabled = false;
        }
        return;
    }

    const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
    const apiUrl = `${backendUrl}/api/workflows/record/`;

    // Log the request for debugging
    console.log('confirmWorkflowSave: Saving workflow to:', apiUrl);
    console.log('confirmWorkflowSave: Request data:', {
        name: workflowName,
        eventCount: pendingWorkflowEvents.length,
        events: pendingWorkflowEvents.slice(0, 3), // Log first 3 events
        totalEvents: pendingWorkflowEvents.length
    });

    addChatMessage('system', `💾 Saving workflow "${workflowName}" with ${pendingWorkflowEvents.length} action${pendingWorkflowEvents.length !== 1 ? 's' : ''}...`);
    addChatMessage('system', `🔍 Debug: Sending POST request to ${apiUrl}...`);

    try {
        const requestBody = {
            name: workflowName,
            description: description || `Workflow recorded on ${new Date().toLocaleString()}`,
            actions: pendingWorkflowEvents
        };

        console.log('confirmWorkflowSave: Making fetch request...');
        addChatMessage('system', `🔍 Debug: Request body prepared: ${pendingWorkflowEvents.length} actions`);
        addChatMessage('system', `🔍 Debug: Calling fetch() now...`);

        // Make the request
        const fetchPromise = fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody)
        });

        addChatMessage('system', '🔍 Debug: Fetch promise created, waiting for response...');

        const response = await fetchPromise;

        console.log('confirmWorkflowSave: Response received:', {
            status: response.status,
            statusText: response.statusText,
            ok: response.ok,
            headers: Object.fromEntries(response.headers.entries())
        });

        addChatMessage('system', `🔍 Debug: Response received: Status ${response.status} (${response.statusText})`);

        if (response.ok) {
            const workflow = await response.json();
            console.log('confirmWorkflowSave: Workflow created successfully:', workflow);

            // Close modal first
            closeWorkflowNameModal();

            // Clear events after successful save
            pendingWorkflowEvents = null;

            addChatMessage('system', `✅ Workflow "${workflowName}" saved successfully! (ID: ${workflow.id})`);

            // Reload workflows list
            await loadWorkflows();
        } else {
            // Try to get error message
            let errorMessage = response.statusText;
            let errorData = null;
            try {
                errorData = await response.json();
                errorMessage = errorData.error || errorData.detail || errorData.message || JSON.stringify(errorData);
                console.error('confirmWorkflowSave: Error response (JSON):', errorData);
            } catch (e) {
                // If response is not JSON, try to get text
                try {
                    const errorText = await response.text();
                    console.error('confirmWorkflowSave: Error response (text):', errorText);
                    errorMessage = errorText || errorMessage;
                } catch (e2) {
                    console.error('confirmWorkflowSave: Could not parse error response');
                }
            }

            addChatMessage('system', `❌ Failed to save workflow (${response.status}): ${errorMessage}`);
            console.error('confirmWorkflowSave: Full error details:', {
                status: response.status,
                statusText: response.statusText,
                errorMessage: errorMessage,
                errorData: errorData
            });

            // Re-enable buttons on error
            confirmWorkflowSaveBtn.disabled = false;
            confirmWorkflowSaveBtn.textContent = 'Save Workflow';
            cancelWorkflowSaveBtn.disabled = false;
        }
    } catch (error) {
        addChatMessage('system', `❌ Error saving workflow: ${error.message}`);
        console.error('confirmWorkflowSave: Exception caught:', error);
        console.error('confirmWorkflowSave: Error stack:', error.stack);

        // Re-enable buttons on error
        confirmWorkflowSaveBtn.disabled = false;
        confirmWorkflowSaveBtn.textContent = 'Save Workflow';
        cancelWorkflowSaveBtn.disabled = false;
    }
}

async function checkBackendConnection() {
    if (!backendReady) {
        // Don't check if backend isn't ready yet (still in initialization)
        return;
    }

    try {
        let backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        // Ensure we don't double up on /api/ - backendUrl should be base URL
        backendUrl = backendUrl.replace(/\/api\/?$/, ''); // Remove trailing /api if present
        const response = await fetch(`${backendUrl}/api/health/`, { method: 'GET' });

        if (response.ok) {
            connectionStatus.classList.add('connected');
            connectionStatus.classList.remove('disconnected');
            connectionStatus.title = 'Connected to backend';
        } else {
            throw new Error('Backend not responding');
        }
    } catch (error) {
        connectionStatus.classList.add('disconnected');
        connectionStatus.classList.remove('connected');
        connectionStatus.title = 'Backend disconnected';
    }
}

// ============================================
// Conversation Management Functions (Chat History)
// ============================================

// Toggle conversation sidebar (overlay mode)
function toggleConversationSidebar() {
    if (!conversationSidebar) return;

    const isExpanded = conversationSidebar.classList.contains('expanded');

    if (isExpanded) {
        // Close sidebar
        conversationSidebar.classList.remove('expanded');
        conversationSidebar.classList.add('collapsed');
        if (conversationSidebarBackdrop) {
            conversationSidebarBackdrop.classList.remove('active');
        }
        if (sidebarToggleBtn) {
            sidebarToggleBtn.textContent = '▶';
            sidebarToggleBtn.title = 'Expand';
        }
        localStorage.setItem('chatSidebarCollapsed', 'true');
    } else {
        // Open sidebar
        conversationSidebar.classList.remove('collapsed');
        conversationSidebar.classList.add('expanded');
        if (conversationSidebarBackdrop) {
            conversationSidebarBackdrop.classList.add('active');
        }
        if (sidebarToggleBtn) {
            sidebarToggleBtn.textContent = '◀';
            sidebarToggleBtn.title = 'Collapse';
        }
        localStorage.setItem('chatSidebarCollapsed', 'false');
    }
}

// Restore sidebar state on load (starts collapsed by default)
function restoreSidebarState() {
    if (!conversationSidebar) return;

    // Sidebar starts collapsed (overlay mode)
    conversationSidebar.classList.remove('expanded');
    conversationSidebar.classList.add('collapsed');

    if (conversationSidebarBackdrop) {
        conversationSidebarBackdrop.classList.remove('active');
    }

    if (sidebarToggleBtn) {
        sidebarToggleBtn.textContent = '▶';
        sidebarToggleBtn.title = 'Expand';
    }
}

// Load all conversations
async function loadConversations() {
    if (!backendReady) {
        console.log('⏳ Backend not ready yet, skipping conversation load');
        return;
    }

    try {
        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const backendUrlClean = backendUrl.replace(/\/api\/?$/, '');
        const response = await fetch(`${backendUrlClean}/api/chat-sessions/`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        if (response.ok) {
            const data = await response.json();

            // Handle paginated response or direct array
            if (Array.isArray(data)) {
                conversations = data;
            } else if (data && Array.isArray(data.results)) {
                conversations = data.results;
            } else {
                conversations = [];
            }

            // Sort by updated_at (newest first)
            conversations.sort((a, b) => {
                const dateA = new Date(a.updated_at || a.created_at);
                const dateB = new Date(b.updated_at || b.created_at);
                return dateB - dateA;
            });

            renderConversationList();

            // Load last conversation if exists, otherwise create new one
            if (conversations.length > 0) {
                await loadConversation(conversations[0].conversation_id);
            } else {
                // Don't auto-create - wait for user to send message
                currentConversationId = null;
                chatMessages.innerHTML = '';
            }
        } else {
            console.error('Failed to load conversations:', response.statusText);
            conversations = [];
            renderConversationList();
        }
    } catch (error) {
        console.error('Error loading conversations:', error);
        conversations = [];
        renderConversationList();
    }
}

// Create new conversation
async function createNewConversation() {
    if (!backendReady) {
        addChatMessage('system', '⏳ Backend is not ready yet. Please wait...');
        return;
    }

    try {
        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const backendUrlClean = backendUrl.replace(/\/api\/?$/, '');
        const response = await fetch(`${backendUrlClean}/api/chat-sessions/`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                title: ''
            })
        });

        if (response.ok) {
            const conversation = await response.json();
            currentConversationId = conversation.conversation_id;
            currentConversation = conversation;

            // Clear chat messages
            chatMessages.innerHTML = '';

            // Reload conversations list to show new one
            await loadConversations();

            // Focus input
            if (chatInput) {
                chatInput.focus();
            }

            addChatMessage('system', 'New conversation started. How can I help you?');
        } else {
            const errorData = await response.json().catch(() => ({ error: response.statusText }));
            addChatMessage('system', `❌ Failed to create conversation: ${errorData.error || response.statusText}`);
        }
    } catch (error) {
        console.error('Error creating conversation:', error);
        addChatMessage('system', `❌ Error creating conversation: ${error.message}`);
    }
}

// Load conversation with messages
async function loadConversation(conversationId) {
    if (!backendReady || !conversationId) {
        console.error('Cannot load conversation: backendReady=', backendReady, 'conversationId=', conversationId);
        return;
    }

    try {
        const backendUrl = localStorage.getItem('backend_url') || 'http://localhost:8000';
        const backendUrlClean = backendUrl.replace(/\/api\/?$/, '');

        // Use conversation_id directly with custom endpoint (more reliable)
        const response = await fetch(`${backendUrlClean}/api/chat-sessions/by-conversation-id/${conversationId}/`);

        if (response.ok) {
            const fullConversation = await response.json();
            currentConversationId = conversationId;
            currentConversation = fullConversation;

            // Clear and reload messages
            chatMessages.innerHTML = '';

            if (fullConversation.messages && fullConversation.messages.length > 0) {
                fullConversation.messages.forEach(msg => {
                    addChatMessage(msg.message_type, msg.message);
                });
            }

            // Update conversation list UI
            renderConversationList();

            // Scroll to bottom
            chatMessages.scrollTop = chatMessages.scrollHeight;
        } else {
            const errorText = await response.text().catch(() => response.statusText);
            console.error('Failed to load conversation:', response.status, errorText);
            addChatMessage('system', `❌ Failed to load conversation: ${response.status} ${errorText}`);
        }
    } catch (error) {
        console.error('Error loading conversation:', error);
        addChatMessage('system', `❌ Error loading conversation: ${error.message}`);
    }
}

// Render conversation list
function renderConversationList() {
    if (!conversationList) return;

    if (conversations.length === 0) {
        conversationList.innerHTML = '<div class="empty-state" style="padding: 16px; text-align: center; color: #888; font-size: 12px;">No conversations yet</div>';
        return;
    }

    conversationList.innerHTML = conversations.map(conv => {
        const isActive = conv.conversation_id === currentConversationId;
        const lastMessage = conv.last_message_preview || {};
        const timeAgo = formatTimeAgo(conv.updated_at || conv.created_at);
        const title = conv.title || 'New Chat';

        return `
            <div class="conversation-item ${isActive ? 'active' : ''}" 
                 data-conversation-id="${conv.conversation_id}">
                <div class="conversation-title">📝 ${escapeHtml(title)}</div>
                ${lastMessage.message ? `<div class="conversation-preview">${escapeHtml(lastMessage.message)}</div>` : ''}
                <div class="conversation-time">${timeAgo}</div>
            </div>
        `;
    }).join('');

    // Add click handlers
    conversationList.querySelectorAll('.conversation-item').forEach(item => {
        item.addEventListener('click', async () => {
            const convId = item.dataset.conversationId;
            await loadConversation(convId);
        });
    });
}

// Format time ago
function formatTimeAgo(dateString) {
    if (!dateString) return '';

    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
}

// Tab Management Functions
async function loadTabs() {
    try {
        const result = await window.electronAPI.listTabs();
        if (result.success) {
            tabs = result.tabs || [];
            activeTabId = result.activeTabId;
            renderTabs();
        }
    } catch (error) {
        console.error('Error loading tabs:', error);
    }
}

async function createNewTab(url = 'about:blank') {
    try {
        const result = await window.electronAPI.createTab(url);
        if (result.success) {
            // Tab will be updated via onTabUpdated event
            await loadTabs();
        } else {
            console.error('Failed to create tab:', result.error);
        }
    } catch (error) {
        console.error('Error creating tab:', error);
    }
}

async function closeTab(tabId) {
    try {
        const result = await window.electronAPI.closeTab(tabId);
        if (result.success) {
            // Tab will be updated via onTabUpdated event
            await loadTabs();
        } else {
            console.error('Failed to close tab:', result.error);
        }
    } catch (error) {
        console.error('Error closing tab:', error);
    }
}

async function switchTab(tabId) {
    try {
        const result = await window.electronAPI.switchTab(tabId);
        if (result.success) {
            // Tab will be updated via onTabUpdated event
            await loadTabs();
        } else {
            console.error('Failed to switch tab:', result.error);
        }
    } catch (error) {
        console.error('Error switching tab:', error);
    }
}

function renderTabs() {
    if (!tabsContainer) return;

    tabsContainer.innerHTML = '';

    tabs.forEach(tab => {
        const tabElement = document.createElement('div');
        tabElement.className = `tab-item ${tab.tabId === activeTabId ? 'active' : ''}`;
        tabElement.dataset.tabId = tab.tabId;

        const title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = tab.title || 'New Tab';
        title.title = tab.url || '';

        const closeBtn = document.createElement('button');
        closeBtn.className = 'tab-close';
        closeBtn.textContent = '×';
        closeBtn.title = 'Close tab';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            closeTab(tab.tabId);
        });

        tabElement.appendChild(title);
        tabElement.appendChild(closeBtn);

        tabElement.addEventListener('click', () => {
            if (tab.tabId !== activeTabId) {
                switchTab(tab.tabId);
            }
        });

        tabsContainer.appendChild(tabElement);
    });

    // Scroll active tab into view
    const activeTabElement = tabsContainer.querySelector('.tab-item.active');
    if (activeTabElement) {
        activeTabElement.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
}

