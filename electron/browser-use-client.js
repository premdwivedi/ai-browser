/**
 * Browser Use Client for Electron
 * Connects to backend Browser Use runner for AI-powered browser automation
 */

const http = require('http');
const https = require('https');
const { URL } = require('url');

class BrowserUseClient {
  constructor(backendUrl = 'http://localhost:8000') {
    this.backendUrl = backendUrl.replace(/\/$/, ''); // Remove trailing slash
    this.apiKey = process.env.BROWSER_USE_API_KEY || null;
  }

  /**
   * Check if AI Agent is available and configured
   */
  async isAvailable() {
    try {
      // Check if backend has AI Agent enabled
      const response = await this._makeRequest('GET', '/api/browser-use/status/');
      return response.available === true && response.configured === true;
    } catch (error) {
      console.error('AI Agent availability check failed:', error.message);
      return false;
    }
  }

  /**
   * Execute a natural language task using AI Agent
   * @param {string} task - Natural language task description
   * @param {string} initialUrl - Optional starting URL
   * @param {Object} options - Additional options
   */
  async executeTask(task, initialUrl = null, options = {}) {
    try {
      // Validate task parameter
      if (!task || typeof task !== 'string' || !task.trim()) {
        console.error('[AI Agent Client] Invalid task:', { task, type: typeof task, isUndefined: task === undefined, isNull: task === null });
        throw new Error('Task description is required and must be a non-empty string');
      }

      const payload = {
        task: task.trim(),
        initial_url: initialUrl || null,
        headless: options.headless !== undefined ? options.headless : null,
        max_steps: options.maxSteps || 100
      };
      
      // Add conversation_id if provided (for chat history)
      if (options.conversation_id) {
        payload.conversation_id = options.conversation_id;
      }
      
      // Add LLM configuration if provided
      if (options.llmProvider) {
        payload.llm_provider = options.llmProvider;
      }
      if (options.llmModel) {
        payload.llm_model = options.llmModel;
      }
      if (options.llmApiKey) {
        payload.llm_api_key = options.llmApiKey;
      }

      console.log('[AI Agent Client] Sending request:', { 
        task: payload.task.substring(0, 50) + '...', 
        initial_url: payload.initial_url,
        payload_keys: Object.keys(payload),
        payload_stringified: JSON.stringify(payload).substring(0, 200)
      });

      // Ensure payload is properly formatted
      const response = await this._makeRequest('POST', '/api/browser-use/execute/', payload);
      
      if (response.success) {
        return {
          success: true,
          result: response.result,
          urls: response.urls || [],
          steps_taken: response.steps_taken || 0,
          action_names: response.action_names || [],
          extracted_content: response.extracted_content || [],
          steps_info: response.steps_info || []  // Include step-by-step information
        };
      } else {
        return {
          success: false,
          error: response.error || 'AI Agent execution failed'
        };
      }
    } catch (error) {
      console.error('AI Agent execution error:', error);
      return {
        success: false,
        error: error.message || 'Failed to execute AI Agent task'
      };
    }
  }

  /**
   * Execute a task with Server-Sent Events streaming for real-time updates
   * @param {string} task - Natural language task description
   * @param {string} initialUrl - Optional starting URL
   * @param {Object} options - Additional options
   * @param {Function} onEvent - Callback function for each event
   */
  executeTaskStream(task, initialUrl = null, options = {}, onEvent = null) {
    return new Promise((resolve, reject) => {
      try {
        // Validate task parameter
        if (!task || typeof task !== 'string' || !task.trim()) {
          reject(new Error('Task description is required and must be a non-empty string'));
          return;
        }

        const payload = {
          task: task.trim(),
          initial_url: initialUrl || null,
          headless: options.headless !== undefined ? options.headless : null,
          max_steps: options.maxSteps || 100
        };
        
        // Add conversation_id if provided (for chat history)
        if (options.conversation_id) {
          payload.conversation_id = options.conversation_id;
        }
        
        // Add LLM configuration if provided
        if (options.llmProvider) {
          payload.llm_provider = options.llmProvider;
        }
        if (options.llmModel) {
          payload.llm_model = options.llmModel;
        }
        if (options.llmApiKey) {
          payload.llm_api_key = options.llmApiKey;
        }

        const url = new URL('/api/browser-use/execute-stream/', this.backendUrl);
        const isHttps = url.protocol === 'https:';
        const httpModule = isHttps ? https : http;
        const requestBody = JSON.stringify(payload);
        const bodyLength = Buffer.byteLength(requestBody);

        const reqOptions = {
          hostname: url.hostname,
          port: url.port || (isHttps ? 443 : 80),
          path: url.pathname,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': bodyLength,
            'Accept': 'text/event-stream',
            'Cache-Control': 'no-cache'
          }
        };

        if (this.apiKey) {
          reqOptions.headers['Authorization'] = `Bearer ${this.apiKey}`;
        }

        let buffer = '';
        const req = httpModule.request(reqOptions, (res) => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
            return;
          }

          res.setEncoding('utf8');
          
          res.on('data', (chunk) => {
            buffer += chunk;
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              if (line.startsWith('data: ')) {
                try {
                  const data = JSON.parse(line.substring(6));
                  
                  if (onEvent) {
                    onEvent(data);
                  }
                  
                  if (data.type === 'complete') {
                    resolve({
                      success: data.success,
                      result: data.result,
                      urls: data.urls || [],
                      steps_taken: data.steps_taken || 0,
                      action_names: data.action_names || [],
                      extracted_content: data.extracted_content || [],
                      steps_info: data.steps_info || []
                    });
                    return;
                  } else if (data.type === 'error') {
                    reject(new Error(data.message || 'Execution failed'));
                    return;
                  }
                } catch (e) {
                  console.error('[Browser Use Client] Failed to parse SSE data:', e, line);
                }
              }
            }
          });

          res.on('end', () => {
            // Process any remaining buffer
            if (buffer.trim()) {
              const lines = buffer.split('\n');
              for (const line of lines) {
                if (line.startsWith('data: ')) {
                  try {
                    const data = JSON.parse(line.substring(6));
                    if (onEvent) {
                      onEvent(data);
                    }
                    if (data.type === 'complete') {
                      resolve({
                        success: data.success,
                        result: data.result,
                        urls: data.urls || [],
                        steps_taken: data.steps_taken || 0,
                        action_names: data.action_names || [],
                        extracted_content: data.extracted_content || [],
                        steps_info: data.steps_info || []
                      });
                      return;
                    }
                  } catch (e) {
                    console.error('[Browser Use Client] Failed to parse final SSE data:', e);
                  }
                }
              }
            }
            // If we get here without a complete event, resolve with success
            resolve({ success: true, completed: true });
          });

          res.on('error', (error) => {
            reject(error);
          });
        });

        req.on('error', (error) => {
          reject(error);
        });

        req.write(requestBody);
        req.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Execute a workflow using Browser Use
   * @param {number} workflowId - Workflow ID
   * @param {Object} options - Execution options
   */
  async executeWorkflow(workflowId, options = {}) {
    try {
      const payload = {
        run_mode: options.runMode || 'full_run',
        confirm_destructive: options.confirmDestructive !== false,
        use_browser_use: true, // Force Browser Use execution
        variables: options.variables || {}
      };

      const response = await this._makeRequest(
        'POST',
        `/api/workflows/${workflowId}/run/`,
        payload
      );

      if (response.status === 'completed' || response.status === 'success') {
        return {
          success: true,
          status: response.status,
          log: response.log || [],
          method: response.method || 'browser_use'
        };
      } else {
        return {
          success: false,
          status: response.status,
          error: response.error || 'Workflow execution failed',
          log: response.log || []
        };
      }
    } catch (error) {
      console.error('Browser Use workflow execution error:', error);
      return {
        success: false,
        error: error.message || 'Failed to execute workflow with Browser Use'
      };
    }
  }

  /**
   * Get Browser Use configuration status
   */
  async getStatus() {
    try {
      const response = await this._makeRequest('GET', '/api/browser-use/status/');
      return {
        available: response.available === true,
        configured: response.configured === true,
        model: response.model || 'ChatBrowserUse',
        message: response.message || ''
      };
    } catch (error) {
      console.error('Browser Use status check failed:', error.message);
      return {
        available: false,
        configured: false,
        error: error.message,
        message: `Connection failed: ${error.message}`
      };
    }
  }

  /**
   * Make HTTP/HTTPS request to backend
   * @private
   */
  _makeRequest(method, path, data = null) {
    return new Promise((resolve, reject) => {
      const url = new URL(path, this.backendUrl);
      const isHttps = url.protocol === 'https:';
      const httpModule = isHttps ? https : http;

      // Prepare request body
      console.log('[Browser Use Client] _makeRequest called with:', { method, path, hasData: !!data, dataType: typeof data });
      const requestBody = data ? JSON.stringify(data) : '';
      const bodyLength = Buffer.byteLength(requestBody);
      console.log('[Browser Use Client] Request body prepared:', { 
        bodyLength, 
        bodyPreview: requestBody.substring(0, 200),
        isEmpty: !requestBody || bodyLength === 0
      });
      
      const options = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: method,
        headers: {
          'Content-Type': 'application/json'
        }
      };

      // Only add Content-Length if there's a body
      if (bodyLength > 0) {
        options.headers['Content-Length'] = bodyLength;
        console.log('[Browser Use Client] Content-Length header set to:', bodyLength);
      } else {
        console.warn('[Browser Use Client] WARNING: Request body is empty!');
      }

      // Add API key if available
      if (this.apiKey) {
        options.headers['Authorization'] = `Bearer ${this.apiKey}`;
      }

      const req = httpModule.request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk;
        });

        res.on('end', () => {
          try {
            const parsed = JSON.parse(responseData);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || parsed.message || `HTTP ${res.statusCode}`));
            }
          } catch (error) {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(responseData);
            } else {
              reject(new Error(`HTTP ${res.statusCode}: ${responseData}`));
            }
          }
        });
      });

      req.on('error', (error) => {
        console.error('[Browser Use Client] Request error:', error);
        reject(error);
      });

      // Send request with body using req.end(data) - most reliable method
      console.log('[Browser Use Client] About to send request:', { 
        hasBody: !!requestBody, 
        bodyLength, 
        method,
        path: options.path,
        headers: options.headers
      });
      
      try {
        if (requestBody && bodyLength > 0) {
          console.log(`[Browser Use Client] ✓ Sending ${bodyLength} bytes in request body`);
          console.log(`[Browser Use Client] Full body:`, requestBody);
          
          // Use req.end(data) - this is the recommended way to send body with request
          // It writes the data and ends the request in one atomic operation
          req.end(requestBody, 'utf8');
          console.log('[Browser Use Client] ✓ req.end() called with body');
        } else {
          console.warn('[Browser Use Client] ⚠ No request body or body length is 0');
          console.warn('[Browser Use Client] Debug info:', { 
            requestBody: requestBody, 
            bodyLength, 
            data: data,
            dataType: typeof data,
            dataKeys: data ? Object.keys(data) : [],
            stringified: data ? JSON.stringify(data) : 'null'
          });
          req.end();
        }
      } catch (error) {
        console.error('[Browser Use Client] ✗ Error sending request:', error);
        req.destroy();
        reject(error);
      }
    });
  }
}

module.exports = BrowserUseClient;

