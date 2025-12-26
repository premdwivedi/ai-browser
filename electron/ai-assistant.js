/**
 * AI Assistant for Electron Browser
 * Converts natural language commands to browser actions
 * Supports OpenAI and Gemini APIs
 */

const http = require('http');
const https = require('https');

class AIAssistant {
  constructor(apiKey = null, provider = null) {
    // Determine provider and API key
    if (provider) {
      this.provider = provider;
      this.apiKey = apiKey || this._getApiKeyForProvider(provider);
    } else {
      // Auto-detect from environment
      const envInfo = this._detectProviderFromEnv();
      this.provider = envInfo.provider;
      this.apiKey = apiKey || envInfo.apiKey;
    }
    
    this.openaiBaseURL = 'https://api.openai.com/v1/chat/completions';
    this.geminiBaseURL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent';
  }

  _detectProviderFromEnv() {
    // Try OpenAI first (priority), then Gemini
    if (process.env.OPENAI_API_KEY) {
      return {
        provider: 'openai',
        apiKey: process.env.OPENAI_API_KEY
      };
    }
    if (process.env.GEMINI_API_KEY) {
      return {
        provider: 'gemini',
        apiKey: process.env.GEMINI_API_KEY
      };
    }
    // Default to openai if nothing found
    return {
      provider: 'openai',
      apiKey: null
    };
  }

  _getApiKeyForProvider(provider) {
    if (provider === 'openai') {
      return process.env.OPENAI_API_KEY || null;
    } else if (provider === 'gemini') {
      return process.env.GEMINI_API_KEY || null;
    }
    return null;
  }

  async executeCommand(command, pageInfo = null, workflowContext = null) {
    try {
      // Get current page context if available
      const context = pageInfo ? {
        url: pageInfo.url,
        title: pageInfo.title,
        content: pageInfo.content?.text?.substring(0, 2000) || ''
      } : {};

      // Generate actions from command with workflow context
      const actions = await this.generateActions(command, context, workflowContext);
      
      return {
        success: true,
        actions: actions,
        command: command
      };
    } catch (error) {
      console.error('AI Assistant error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  async generateActions(command, context, workflowContext = null) {
    if (!this.apiKey) {
      const providerName = this.provider === 'openai' ? 'OpenAI' : 'Gemini';
      throw new Error(`AI API key not configured. Set ${providerName.toUpperCase()}_API_KEY environment variable or configure in Settings.`);
    }

    const prompt = this.buildPrompt(command, context, workflowContext);
    
    try {
      let response;
      if (this.provider === 'openai') {
        response = await this.callOpenAIAPI(prompt, false);
      } else {
        response = await this.callGeminiAPI(prompt, false);
      }
      const actions = this.parseResponse(response);
      return actions;
    } catch (error) {
      throw new Error(`Failed to generate actions: ${error.message}`);
    }
  }

  buildPrompt(command, context, workflowContext = null) {
    let workflowSection = '';
    if (workflowContext && workflowContext.steps && workflowContext.steps.length > 0) {
      workflowSection = `

REFERENCE WORKFLOW: "${workflowContext.name || 'Selected Workflow'}"
${workflowContext.description ? `Description: ${workflowContext.description}\n` : ''}
The user has a workflow with ${workflowContext.steps.length} steps. Use this workflow as a reference to understand:
- What actions were recorded (click, type, navigate, etc.)
- What selectors work for this website/app
- The sequence of actions typically performed
- The structure and flow of the task
- Timing and wait durations between steps

Workflow Steps (for reference):
${workflowContext.steps.map((step, index) => {
  const stepInfo = `Step ${index + 1}: ${step.type || step.eventType || 'action'}`;
  // Extract selector from multiple possible fields
  const selector = step.selector || 
                   step.selector_hint || 
                   step.selectorHint || 
                   step.selectors?.[0] || 
                   step.element?.selector ||
                   '';
  const text = step.text || step.value || '';
  const url = step.url || '';
  const waitDuration = step.duration || step.wait || 0;
  const description = step.description || '';
  let details = '';
  if (step.type === 'navigate' || step.eventType === 'navigation') {
    details = `Navigate to: ${url}`;
  } else if (step.type === 'click' || step.eventType === 'click') {
    details = `Click: ${selector || 'element'}${description ? ` (${description})` : ''}`;
  } else if (step.type === 'type' || step.type === 'input' || step.eventType === 'input' || step.eventType === 'type') {
    const fieldType = step.variable_name ? ` (${step.variable_name} field)` : '';
    details = `Type in: ${selector || 'field'}${fieldType}${description ? ` (${description})` : ''}`;
  } else if (step.type === 'wait') {
    details = `Wait: ${waitDuration}ms`;
  } else {
    details = JSON.stringify(step).substring(0, 100);
  }
  return `${stepInfo} - ${details}`;
}).join('\n')}

IMPORTANT: Use the workflow steps as a TEMPLATE to create a similar script for the user's task. 
- Adapt the selectors and actions from the workflow EXACTLY as they appear
- Use the SAME selectors from the workflow - they are proven to work
- Follow the SAME sequence and timing as the workflow
- Add appropriate WAIT steps after actions that open dialogs or change page state
- If the workflow shows typing in a field, use that EXACT selector but type what the user requested (not the original content)`;
    }
    
    return `You are an intelligent browser automation assistant that THINKS before acting, similar to OpenAI Atlas or Perplexity Comet.

## THINKING PROCESS:
1. ANALYZE the user's command and extract key information
2. UNDERSTAND the workflow context and proven selectors
3. PLAN the sequence of actions needed
4. GENERATE actions with proper timing and waits

User Command: "${command}"

${context.url ? `Current Page: ${context.url}\nPage Title: ${context.title}\nPage Content (preview): ${context.content.substring(0, 500)}` : 'No page context available.'}${workflowSection}

## CRITICAL REQUIREMENTS:

1. **UNDERSTAND USER INTENT FIRST:**
   - "open gmail" or "go to gmail" → Just navigate to Gmail, nothing else
   - "compose email" or "new email" → Navigate to Gmail AND click Compose button
   - "send email to X" or "write email to X" → Full email composition workflow
   - Only extract email details (addresses, subject, body) if user explicitly wants to compose/send an email
   - Do NOT assume email composition when user just wants to open/navigate to a site

2. **EXTRACT INFORMATION FROM USER COMMAND (ONLY if composing/sending email):**
   - Email addresses: Look for pattern "something@domain.com" or "something@domain.ext" (only if sending/composing)
   - Subject line: Extract or infer from user's intent (only if sending/composing)
   - Body content: Extract the message the user wants to send (only if sending/composing)
   - Repetition: If user says "repeat 3 times", generate 3 complete sequences

3. **USE WORKFLOW SELECTORS EXACTLY:**
   - If workflow provides selectors, USE THEM EXACTLY as shown
   - Don't modify or guess selectors - the workflow selectors are proven to work
   - For Gmail compose, ALWAYS add a wait after clicking Compose (at least 2000ms)

4. **PROPER TIMING:**
   - After "navigate": Wait 2000-3000ms for page load
   - After "click" on Compose: Wait 2000-2500ms for compose dialog to fully load
   - After "type" in To field: Wait 500ms before next action
   - After "type" in Subject: Wait 500ms before next action
   - After "type" in Body: Wait 500ms before clicking Send

5. **GMAIL-SPECIFIC SELECTORS (ONLY use these if composing/sending email):**
   - Compose: "div[role='button'][aria-label*='Compose']"
   - To field: "input[name='to'], input[aria-label*='To']" (comma-separated for fallback)
   - Subject: "input[name='subjectbox'], input[placeholder*='Subject']"
   - Body: "div[contenteditable='true'][aria-label*='Message']"
   - Send: "div[role='button'][aria-label*='Send']"

6. **REPETITION HANDLING:**
   - If user wants to repeat N times, generate N complete action sequences
   - Add a wait between each sequence (1000-2000ms)
   - Each sequence should be independent and complete

7. **TAB MANAGEMENT:**
   - If user says "open [url] in new tab" or "new tab [url]", generate a "newtab" action
   - If user says "switch to tab [N]" or "go to tab [N]", generate a "switchtab" action
   - If user says "close tab" or "close current tab", generate a "closetab" action
   - Tab actions:
     * type: "newtab" - opens a new tab with the specified URL
     * type: "switchtab" - switches to a tab by index (1-based) or "next"/"previous"
     * type: "closetab" - closes the current tab
   - After opening a new tab, subsequent actions will operate on that new tab

Return a JSON array of actions. Each action must have:
- type: "navigate" | "click" | "type" | "wait" | "scroll"
  **CRITICAL**: Use "type" when you need to TYPE TEXT into a field. Use "click" only for clicking buttons/elements.
  - If action has "text" field → MUST be type: "type"
  - If action clicks a button → type: "click"
  - If action navigates → type: "navigate"
  - If action waits → type: "wait"
- selector: CSS selector (use workflow selectors when available, or Gmail selectors above)
- text: text to type (ONLY for type actions) - EXTRACT from user command
- url: URL to navigate to (ONLY for navigate actions)
- duration: milliseconds to wait (ONLY for wait actions) - use appropriate timing
- description: clear description of what this action does

${workflowContext ? 'Generate actions based on the workflow reference above, using the EXACT selectors from the workflow and adapting the content based on the user\'s command.' : 'Examples:'}

${workflowContext ? '' : `Example 1 - Simple navigation: "open gmail"
[
  {"type": "navigate", "url": "https://mail.google.com", "description": "Navigate to Gmail"},
  {"type": "wait", "duration": 2500, "description": "Wait for page to fully load"}
]

Example 2 - Compose email: "write an email to test@example.com with subject Hello"
[
  {"type": "navigate", "url": "https://mail.google.com", "description": "Navigate to Gmail"},
  {"type": "wait", "duration": 2500, "description": "Wait for page to fully load"},
  {"type": "click", "selector": "div[role='button'][aria-label*='Compose']", "description": "Click Compose button"},
  {"type": "wait", "duration": 2500, "description": "Wait for compose dialog to fully load and initialize"},
  {"type": "type", "selector": "input[name='to'], input[aria-label*='To']", "text": "test@example.com", "description": "Type recipient email address"},
  {"type": "wait", "duration": 500, "description": "Wait for email to be processed"},
  {"type": "type", "selector": "input[name='subjectbox'], input[placeholder*='Subject']", "text": "Hello", "description": "Type email subject"},
  {"type": "wait", "duration": 500, "description": "Wait before typing body"},
  {"type": "type", "selector": "div[contenteditable='true'][aria-label*='Message']", "text": "", "description": "Type email body"},
  {"type": "wait", "duration": 500, "description": "Wait before sending"},
  {"type": "click", "selector": "div[role='button'][aria-label*='Send']", "description": "Click Send button"}
]`}

## INTENT RECOGNITION EXAMPLES:

Command: "open gmail" or "go to gmail"
→ Just navigate to Gmail, do NOT compose email

Command: "compose email" or "new email"
→ Navigate to Gmail AND click Compose button (but don't fill fields unless specified)

Command: "send email to muskan@teamofkeys.com"
→ Full email composition workflow with recipient, infer subject/body if not provided

Command: "send email to muskan@teamofkeys.com with test subject and test body"
→ Full email composition with all fields specified

Command: "send email to muskan@teamofkeys.com, repeat 3 times"
→ Generate 3 complete sequences, each with wait between them

Return ONLY the JSON array, no other text.`;
  }

  async callOpenAIAPI(prompt, returnObject = false) {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(this.openaiBaseURL);
      
      const requestBody = {
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini', // or gpt-4, gpt-3.5-turbo
        messages: [
          {
            role: 'system',
            content: returnObject 
              ? 'You are a helpful assistant that finds web elements. Always return a valid JSON object with "selector", "alternative", and "explanation" fields. Do not include any markdown code blocks or extra text, just the JSON object.'
              : 'You are a helpful assistant that converts natural language commands into browser automation actions. Always return a valid JSON array of actions. Do not include any markdown code blocks or extra text, just the JSON array.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.3
      };

      const data = JSON.stringify(requestBody);
      const dataBuffer = Buffer.from(data, 'utf8');

      const options = {
        hostname: urlObj.hostname,
        path: urlObj.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Length': dataBuffer.length
        }
      };

      const req = https.request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk.toString();
        });

        res.on('end', () => {
          try {
            const parsed = JSON.parse(responseData);
            if (parsed.error) {
              reject(new Error(parsed.error.message || 'API error'));
            } else {
              // OpenAI returns content in choices[0].message.content
              const content = parsed.choices?.[0]?.message?.content || '';
              resolve(content);
            }
          } catch (error) {
            reject(new Error(`Failed to parse API response: ${error.message}. Response: ${responseData.substring(0, 200)}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(new Error(`API request failed: ${error.message}`));
      });

      // Write the buffer directly
      req.write(dataBuffer);
      req.end();
    });
  }

  async callGeminiAPI(prompt, returnObject = false) {
    return new Promise((resolve, reject) => {
      const urlObj = new URL(this.geminiBaseURL);
      urlObj.searchParams.set('key', this.apiKey);
      
      const data = JSON.stringify({
        contents: [{
          parts: [{
            text: prompt
          }]
        }],
        generationConfig: {
          temperature: 0.3
        }
      });

      const options = {
        hostname: urlObj.hostname,
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': data.length
        }
      };

      const req = http.request(options, (res) => {
        let responseData = '';

        res.on('data', (chunk) => {
          responseData += chunk.toString();
        });

        res.on('end', () => {
          try {
            const parsed = JSON.parse(responseData);
            if (parsed.error) {
              reject(new Error(parsed.error.message || 'API error'));
            } else {
              const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
              resolve(text);
            }
          } catch (error) {
            reject(new Error(`Failed to parse API response: ${error.message}`));
          }
        });
      });

      req.on('error', (error) => {
        reject(new Error(`API request failed: ${error.message}`));
      });

      req.write(data);
      req.end();
    });
  }

  parseResponse(responseText) {
    try {
      // Extract JSON from response (might have markdown code blocks)
      let jsonText = responseText.trim();
      
      // Remove markdown code blocks if present
      jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
      
      // Try to find JSON array
      const jsonMatch = jsonText.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
      
      const actions = JSON.parse(jsonText);
      
      if (!Array.isArray(actions)) {
        throw new Error('Response is not an array');
      }
      
      return actions;
    } catch (error) {
      throw new Error(`Failed to parse AI response: ${error.message}. Response: ${responseText.substring(0, 200)}`);
    }
  }

  async findElementSelector(actionType, description, pageStructure, originalSelector = null) {
    if (!this.apiKey) {
      return null;
    }

    try {
      const prompt = this.buildElementDetectionPrompt(actionType, description, pageStructure, originalSelector);
      
      let response;
      if (this.provider === 'openai') {
        response = await this.callOpenAIAPI(prompt, true); // true = expect single object, not array
      } else {
        response = await this.callGeminiAPI(prompt, true);
      }
      
      const result = this.parseSelectorResponse(response);
      return result;
    } catch (error) {
      console.error('AI element detection error:', error);
      return null;
    }
  }

  buildElementDetectionPrompt(actionType, description, pageStructure, originalSelector = null) {
    const elementsList = pageStructure.dialogElements && pageStructure.dialogElements.length > 0
      ? pageStructure.dialogElements.map((el, i) => 
          `${i + 1}. Tag: ${el.tag}, ID: ${el.id || 'none'}, Class: ${el.class || 'none'}, ` +
          `aria-label: ${el.ariaLabel || 'none'}, name: ${el.name || 'none'}, ` +
          `type: ${el.type || 'none'}, placeholder: ${el.placeholder || 'none'}, ` +
          `role: ${el.role || 'none'}, text: "${el.textContent || ''}"`
        ).join('\n')
      : pageStructure.allRelevantElements?.slice(0, 20).map((el, i) => 
          `${i + 1}. Tag: ${el.tag}, ID: ${el.id || 'none'}, Class: ${el.class || 'none'}, ` +
          `aria-label: ${el.ariaLabel || 'none'}, name: ${el.name || 'none'}, ` +
          `type: ${el.type || 'none'}, placeholder: ${el.placeholder || 'none'}, ` +
          `role: ${el.role || 'none'}, text: "${el.textContent || ''}"`
        ).join('\n') || 'No elements found';

    return `You are a web element detection assistant. Find the correct CSS selector for an element based on the user's action description and available page elements.

Action Type: ${actionType}
Action Description: "${description}"
Current URL: ${pageStructure.url}
Page Title: ${pageStructure.title}
Has Compose Dialog: ${pageStructure.hasComposeDialog ? 'Yes' : 'No'}
${originalSelector ? `Original Selector (failed): ${originalSelector}` : ''}

Available Elements on Page:
${elementsList}

Based on the action description "${description}", identify the correct element from the list above and provide:
1. The best CSS selector to find this element
2. An alternative selector (if available)
3. A brief explanation

For Gmail specifically:
- "To" field: Look for input with aria-label containing "To" or "Recipient", or input in people chip container
- "Subject" field: Look for input with name="subjectbox" or aria-label containing "Subject"
- "Compose" button: Look for div[role="button"] with aria-label containing "Compose"
- "Send" button: Look for div[role="button"] with aria-label containing "Send"
- Message body: Look for div[contenteditable="true"] with aria-label containing "Message"

Return a JSON object with this structure:
{
  "selector": "the best CSS selector",
  "alternative": "alternative selector or null",
  "explanation": "brief explanation of why this selector was chosen"
}

Return ONLY the JSON object, no other text.`;
  }

  parseSelectorResponse(responseText) {
    try {
      let jsonText = responseText.trim();
      
      // Remove markdown code blocks if present
      jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
      
      // Try to find JSON object
      const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        jsonText = jsonMatch[0];
      }
      
      const result = JSON.parse(jsonText);
      
      if (!result.selector) {
        throw new Error('Response missing selector field');
      }
      
      return result;
    } catch (error) {
      throw new Error(`Failed to parse selector response: ${error.message}. Response: ${responseText.substring(0, 200)}`);
    }
  }

}

module.exports = AIAssistant;
