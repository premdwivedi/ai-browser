"""
Browser Use automation runner.
Uses Browser Use AI agent for intelligent browser automation.
"""
import asyncio
import os
import logging
import requests
from typing import Dict, List, Optional, Any
from pydantic import BaseModel, Field
from pathlib import Path
from dotenv import load_dotenv

from browser_use import Agent, Browser, ChatOpenAI, ChatGoogle, ChatAnthropic, ChatBrowserUse
from browser_use.agent.views import AgentHistoryList
from browser_use.tools.service import ActionResult
from browser_use.browser.session import BrowserSession
from browser_use.browser.profile import BrowserProfile

logger = logging.getLogger(__name__)

HAS_CHAT_BROWSER_USE = True


class BrowserUseTaskInput(BaseModel):
    """Pydantic model for Browser Use task input."""
    task: str = Field(..., description="Natural language description of the task")
    url: Optional[str] = Field(None, description="Optional starting URL")
    steps: Optional[List[Dict[str, Any]]] = Field(None, description="Workflow steps for context")



class BrowserUseTaskOutput(BaseModel):
    """Pydantic model for Browser Use task output."""
    success: bool = Field(..., description="Whether the task completed successfully")
    result: Optional[str] = Field(None, description="Final result or extracted content")
    urls: List[str] = Field(default_factory=list, description="List of visited URLs")
    error: Optional[str] = Field(None, description="Error message if task failed")
    steps_taken: int = Field(0, description="Number of steps taken")


# Define Custom Bridge Session at module level for reuse
class ElectronBridgeSession(BrowserSession):
    async def new_page(self, context=None):
        logger.info("🌉 ElectronBridgeSession: new_page called")
        # Ensure connected
        pages = await self.get_pages()
        logger.info(f"🌉 Bridge found {len(pages)} existing pages")
        
        target_page = None
        for p in pages:
            try:
                title = await p.title()
                url = p.url
                logger.info(f"  - Bridge Candidate: '{title}' ({url})")
                
                if "devtools://" in url: continue
                if "loading" in title.lower() or "loading" in url.lower(): continue
                
                # Prioritize pages that look like content
                if url.startswith('http') and 'localhost' not in url:
                    logger.info("    -> 🎯 Bridge MATCH! Content View.")
                    target_page = p
                    break
                
                if url.startswith('http') and not target_page:
                    target_page = p
            except: pass
        
        if target_page:
            logger.info(f"✅ Bridge reusing page: {await target_page.title()}")
            return target_page
        
        # Fallback: if we have ANY non-devtools pages, use the last one (fuzzy match)
        valid_pages = [p for p in pages if "devtools://" not in p.url]
        if valid_pages:
            logger.warning(f"⚠️ Bridge fuzzy match: defaulting to last available page: {valid_pages[-1].url}")
            return valid_pages[-1]

        logger.info("⚠️ Bridge found no target, falling back to super().new_page()")
        return await super().new_page(context)
    
    # Override close to be no-op
    async def close(self):
        logger.info("🚫 Bridge prevented close")
        pass


def get_electron_session():
    """Helper to create or return the Electron session."""
    try:
        # Reference Architecture: Query the main process HTTP server specific API
        # This API ensures we get the correct endpoint and that a tab exists
        api_url = 'http://localhost:3001/api/browser-use/get-cdp-endpoint'
        cdp_endpoint = 'http://localhost:9222' # Fallback
        use_url = None
        
        try:
            logger.info(f"Querying Electron Main API: {api_url}")
            api_response = requests.get(api_url, timeout=2)
            if api_response.status_code == 200:
                data = api_response.json()
                if data.get('success') and data.get('endpoint'):
                    ws_endpoint = data['endpoint']
                    logger.info(f"✅ Main API confirmed readiness. Endpoint: {ws_endpoint}")
                    # FORCE HTTP ENDPOINT: BrowserSession requires an HTTP URL to initialize correctl (it fetches version info via HTTP)
                    # Passing WS URL directly causes httpx.ConnectError because it tries to GET it.
                    use_url = cdp_endpoint
        except Exception as api_err:
            logger.warning(f"Main API query failed ({api_err}), falling back to direct CDP check")

        # Fallback to direct CDP check if API failed
        if not use_url:
            response = requests.get(f'{cdp_endpoint}/json/version', timeout=2)
            if response.status_code == 200:
                json_data = response.json()
                ws_url = json_data.get('webSocketDebuggerUrl')
                use_url = ws_url if ws_url else cdp_endpoint
        
        if use_url:
            logger.info(f"Connecting to Electron at {use_url}")
            
            browser_profile = BrowserProfile(
                allowed_domains=None,
                headless=False
            )
            
            session = ElectronBridgeSession(
                cdp_url=use_url,
                browser_profile=browser_profile
            )
            # Add a flag to indicate this session is managed
            session._is_electron_bridge = True
            return session
            
    except Exception as e:
        logger.warning(f"Failed to connect to Electron: {e}")
    return None



class BrowserUseRunner:
    """Browser automation using Browser Use AI agent."""
    
    def __init__(
        self,
        headless: Optional[bool] = None,
        window_size: Optional[Dict[str, int]] = None,
        model_name: Optional[str] = None,
        provider_name: Optional[str] = None,
        max_steps: int = 100
    ):
        """
        Initialize Browser Use runner.
        
        Args:
            headless: Run browser in headless mode (None = auto-detect)
            window_size: Browser window size {'width': 1920, 'height': 1080}
            model_name: LLM model name (default: ChatBrowserUse)
            max_steps: Maximum steps for agent execution
        """
        self.headless = headless
        if self.headless is None:
            headless_env = os.getenv('BROWSER_USE_HEADLESS', '').lower()
            if headless_env == 'true':
                self.headless = True
            elif headless_env == 'false':
                self.headless = False
            else:
                self.headless = None  # Auto-detect
        
        if window_size is None:
            width = int(os.getenv('BROWSER_USE_WINDOW_WIDTH', '1920'))
            height = int(os.getenv('BROWSER_USE_WINDOW_HEIGHT', '1080'))
            window_size = {'width': width, 'height': height}
        
        self.window_size = window_size
        # Provider/model default from env; will be updated from DB on each task
        self.provider_name = provider_name or os.getenv('BROWSER_USE_PROVIDER', None)
        # Default to latest model: GPT-5.1 (most advanced), fallback to gpt-4o-mini if not available
        self.model_name = model_name or os.getenv('BROWSER_USE_MODEL', 'gpt-5.1')
        self.max_steps = max_steps
        
        # Initialize browser and LLM (lazy initialization)
        self.browser: Optional[Browser] = None
        self.llm = None
        self._initialized = False
        self._electron_session = None
    
    def _initialize(self, browser_session=None):
        """Lazy initialization of browser and LLM."""
        if self._initialized:
            return
        
        try:
            # Initialize LLM based on provider + model name (env defaults). This is superseded per-task by DB/custom LLM.
            provider = self.provider_name or None
            # If provider not set, infer from model prefix for sensible default
            if provider is None:
                if isinstance(self.model_name, str) and self.model_name.startswith('gemini-'):
                    provider = 'ChatGoogle'
                elif isinstance(self.model_name, str) and (self.model_name.startswith('claude-')):
                    provider = 'ChatAnthropic'
                elif self.model_name == 'ChatBrowserUse':
                    provider = 'ChatBrowserUse'
                else:
                    provider = 'ChatOpenAI'

            if provider == 'ChatBrowserUse':
                self.llm = ChatBrowserUse()
            elif provider == 'ChatGoogle':
                # If model_name is a Google model use it; else pick a modern default
                model = self.model_name if self.model_name and self.model_name.startswith('gemini-') else "gemini-1.5-flash-latest"
                self.llm = ChatGoogle(model=model)
                logger.info(f"Initialized ChatGoogle with model: {model}")
            elif provider == 'ChatAnthropic':
                model = self.model_name if self.model_name and self.model_name.startswith('claude-') else "claude-3-5-sonnet-20241022"
                self.llm = ChatAnthropic(model=model)
                logger.info(f"Initialized ChatAnthropic with model: {model}")
            elif provider == 'ChatOpenAI':
                # If model_name looks like an OpenAI model, use it; else modern default
                if self.model_name and (self.model_name.startswith('gpt-') or self.model_name.startswith('o1') or self.model_name.startswith('o3')):
                    model = self.model_name
                else:
                    model = "gpt-4o-mini-2024-11-20"
                self.llm = ChatOpenAI(model=model)
                logger.info(f"Initialized ChatOpenAI with model: {model}")
            else:
                logger.warning(f"Unknown provider {provider}, falling back to ChatOpenAI")
                self.llm = ChatOpenAI(model="gpt-4o-mini-2024-11-20")
            
            # Initialize browser or use provided browser_session
            # Note: browser-use's Browser class creates its own browser instance
            # To use Electron browser, we need to pass a BrowserSession that connects to Electron
            if browser_session:
                # Use existing browser session (e.g., from Electron)
                logger.info("Using provided browser session (e.g., Electron browser)")
                # Store it but don't assign to self.browser - it will be used in Agent creation
                self._external_browser_session = browser_session
                # Still create a browser for compatibility, but it won't be used
                browser_kwargs = {
                    'headless': self.headless,
                    'window_size': self.window_size,
                }
                self.browser = Browser(**browser_kwargs)
            else:
                self._external_browser_session = None
                # Check if we should use existing Electron browser (via CDP endpoint)
                cdp_endpoint = os.environ.get('BROWSER_USE_CDP_ENDPOINT')
                
                if cdp_endpoint and not cdp_endpoint.startswith('electron://'):
                    # Try to connect to existing browser via CDP endpoint
                    try:
                        logger.info(f"Connecting to existing browser via CDP endpoint: {cdp_endpoint}")
                        # BrowserSession can be created from CDP endpoint
                        # Note: This may require browser-use to support CDP endpoint connection
                        self.browser = BrowserSession.from_cdp_endpoint(cdp_endpoint)
                        logger.info("Successfully connected to existing browser via CDP")
                    except (AttributeError, Exception) as e:
                        logger.warning(f"Failed to connect to existing browser via CDP: {e}")
                        logger.info("Falling back to creating new browser instance")
                        browser_kwargs = {
                            'headless': self.headless,
                            'window_size': self.window_size,
                        }
                        self.browser = Browser(**browser_kwargs)
                else:
                    # Create new browser instance
                    browser_kwargs = {
                        'headless': self.headless,
                        'window_size': self.window_size,
                    }
                    self.browser = Browser(**browser_kwargs)
            
            self._initialized = True
            logger.info(f"Browser Use initialized with model: {self.model_name}")
            
        except Exception as e:
            logger.error(f"Failed to initialize Browser Use: {e}")
            raise
    
    def _initialize_browser_only(self, browser_session=None):
        """Initialize only the browser, skipping LLM initialization (for use with custom LLM)."""
        if self._initialized:
            return
        
        try:
            # Initialize browser or use provided browser_session
            if browser_session:
                logger.info("Using provided browser session (e.g., Electron browser)")
                self._external_browser_session = browser_session
                browser_kwargs = {
                    'headless': self.headless,
                    'window_size': self.window_size,
                }
                self.browser = Browser(**browser_kwargs)
            else:
                self._external_browser_session = None
                cdp_endpoint = os.environ.get('BROWSER_USE_CDP_ENDPOINT')
                
                if cdp_endpoint and not cdp_endpoint.startswith('electron://'):
                    try:
                        logger.info(f"Connecting to existing browser via CDP endpoint: {cdp_endpoint}")
                        self.browser = BrowserSession.from_cdp_endpoint(cdp_endpoint)
                        logger.info("Successfully connected to existing browser via CDP")
                    except (AttributeError, Exception) as e:
                        logger.warning(f"Failed to connect to existing browser via CDP: {e}")
                        logger.info("Falling back to creating new browser instance")
                        browser_kwargs = {
                            'headless': self.headless,
                            'window_size': self.window_size,
                        }
                        self.browser = Browser(**browser_kwargs)
                else:
                    browser_kwargs = {
                        'headless': self.headless,
                        'window_size': self.window_size,
                    }
                    self.browser = Browser(**browser_kwargs)
            
            self._initialized = True
            
        except Exception as e:
            logger.error(f"Failed to initialize browser: {e}")
            raise
    
    def _build_task_from_steps(self, steps: List[Dict[str, Any]], initial_url: Optional[str] = None) -> str:
        """
        Build a natural language task from workflow steps.
        
        Args:
            steps: List of workflow steps
            initial_url: Optional starting URL
        
        Returns:
            Natural language task description
        """
        task_parts = []
        
        if initial_url:
            task_parts.append(f"Navigate to {initial_url}")
        
        for i, step in enumerate(steps, 1):
            step_type = step.get('type', 'unknown')
            url = step.get('url')
            selector = step.get('selector_hint') or step.get('selector', '')
            text = step.get('text') or step.get('value', '')
            description = step.get('description', '')
            
            if description:
                task_parts.append(f"{i}. {description}")
            elif step_type == 'navigate' and url:
                task_parts.append(f"{i}. Navigate to {url}")
            elif step_type == 'click' and selector:
                task_parts.append(f"{i}. Click on {selector}")
            elif step_type == 'type' and text:
                field_desc = selector if selector else "the input field"
                task_parts.append(f"{i}. Type '{text}' into {field_desc}")
            elif step_type == 'wait':
                duration = step.get('duration', 1)
                task_parts.append(f"{i}. Wait for {duration} seconds")
            elif step_type == 'scroll':
                direction = step.get('direction', 'down')
                task_parts.append(f"{i}. Scroll {direction}")
            else:
                task_parts.append(f"{i}. Execute {step_type} action")
        
        return "\n".join(task_parts)
    
    def _create_custom_llm(self, provider: Optional[str], model: Optional[str], api_key: Optional[str] = None):
        """
        Create a custom LLM instance based on provider and model.
        
        Args:
            provider: LLM provider name (ChatOpenAI, ChatGoogle, ChatAnthropic, ChatBrowserUse)
            model: Model name (e.g., 'gpt-4o-mini', 'gemini-flash-latest', 'claude-3-5-sonnet-20241022')
            api_key: Optional API key (uses environment variable if not provided)
        
        Returns:
            LLM instance or None if creation fails
        """
        if not provider:
            return None
        
        try:
            if provider == 'ChatOpenAI':
                llm_kwargs = {}
                if model:
                    llm_kwargs['model'] = model
                
                # Note: browser-use library's ChatOpenAI handles structured outputs automatically
                # We don't need to pass dont_force_structured_output parameter
                # The library will handle model capabilities internally
                
                if api_key:
                    # Set API key in environment for this call
                    original_key = os.environ.get('OPENAI_API_KEY')
                    os.environ['OPENAI_API_KEY'] = api_key
                    try:
                        llm = ChatOpenAI(**llm_kwargs)
                        # Restore original key
                        if original_key:
                            os.environ['OPENAI_API_KEY'] = original_key
                        else:
                            os.environ.pop('OPENAI_API_KEY', None)
                    except Exception:
                        if original_key:
                            os.environ['OPENAI_API_KEY'] = original_key
                        raise
                else:
                    llm = ChatOpenAI(**llm_kwargs)
                return llm
                
            elif provider == 'ChatGoogle':
                llm_kwargs = {}
                if model:
                    llm_kwargs['model'] = model
                if api_key:
                    # Set API key in environment for this call
                    # browser-use uses GOOGLE_API_KEY for ChatGoogle
                    original_key = os.environ.get('GOOGLE_API_KEY')
                    os.environ['GOOGLE_API_KEY'] = api_key
                    try:
                        llm = ChatGoogle(**llm_kwargs)
                        # Restore original key
                        if original_key:
                            os.environ['GOOGLE_API_KEY'] = original_key
                        else:
                            os.environ.pop('GOOGLE_API_KEY', None)
                    except Exception:
                        if original_key:
                            os.environ['GOOGLE_API_KEY'] = original_key
                        raise
                else:
                    llm = ChatGoogle(**llm_kwargs)
                return llm
                
            elif provider == 'ChatAnthropic':
                llm_kwargs = {}
                if model:
                    llm_kwargs['model'] = model
                else:
                    # Default to latest recommended model
                    llm_kwargs['model'] = 'claude-3-5-sonnet-20241022'
                if api_key:
                    # Set API key in environment for this call
                    original_key = os.environ.get('ANTHROPIC_API_KEY')
                    os.environ['ANTHROPIC_API_KEY'] = api_key
                    try:
                        llm = ChatAnthropic(**llm_kwargs)
                        # Restore original key
                        if original_key:
                            os.environ['ANTHROPIC_API_KEY'] = original_key
                        else:
                            os.environ.pop('ANTHROPIC_API_KEY', None)
                    except Exception:
                        if original_key:
                            os.environ['ANTHROPIC_API_KEY'] = original_key
                        raise
                else:
                    llm = ChatAnthropic(**llm_kwargs)
                return llm
                
            elif provider == 'ChatBrowserUse':
                llm = ChatBrowserUse()
                return llm
            else:
                logger.warning(f"Unknown LLM provider: {provider}, using default")
                return None
                
        except Exception as e:
            logger.error(f"Failed to create custom LLM ({provider}/{model}): {e}")
            return None
    
    async def execute_task_async(
        self,
        task: str,
        steps: Optional[List[Dict[str, Any]]] = None,
        initial_url: Optional[str] = None,
        browser_session: Optional[Any] = None,
        llm_provider: Optional[str] = None,
        llm_model: Optional[str] = None,
        llm_api_key: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Execute a task asynchronously using Browser Use agent.
        
        Args:
            task: Natural language task description
            steps: Optional workflow steps for context
            initial_url: Optional starting URL
        
        Returns:
            Dictionary with execution results
        """
        # If DB/custom settings are provided, use them to override provider/model/api key
        custom_llm = None
        has_custom_llm = False
        if llm_provider or llm_model:
            custom_llm = self._create_custom_llm(llm_provider, llm_model, llm_api_key)
            if custom_llm:
                has_custom_llm = True
            else:
                logger.warning(f"Failed to create custom LLM, will use default model: {self.model_name}")

        # Update runner state with latest provider/model so future init infers correctly
        if llm_provider:
            self.provider_name = llm_provider
        if llm_model:
            self.model_name = llm_model
        
        if not self._initialized:
            # If we have a custom LLM, initialize browser only (skip LLM initialization)
            if has_custom_llm:
                # Initialize browser only, skip LLM initialization
                self._initialize_browser_only(browser_session=browser_session)
            else:
                # Normal initialization with default LLM
                self._initialize(browser_session=browser_session)
        
        # Use custom LLM if provided (this overrides any default LLM from initialization)
        if custom_llm:
            self.llm = custom_llm
        
        # Use browser_session if provided
        # If it's a BrowserSession with cdp_url, it should already be connected
        actual_browser_session = browser_session
        
        try:
            # Build comprehensive task if steps provided
            if steps:
                step_task = self._build_task_from_steps(steps, initial_url)
                full_task = f"{task}\n\nDetailed steps:\n{step_task}"
            else:
                full_task = task
                if initial_url:
                    full_task = f"Navigate to {initial_url}. {full_task}"
            
            # Create agent - use browser_session if provided, otherwise use self.browser
            agent_kwargs = {
                'task': full_task,
                'llm': self.llm,
                'max_steps': self.max_steps
            }
            
            # If browser_session is provided, use it; otherwise use self.browser
            if actual_browser_session:
                # Use 'browser' argument as it seems to be the preferred way to force a specific instance
                # The 'browser_session' argument might be ignored or treated differently in newer versions
                agent_kwargs['browser'] = actual_browser_session
                logger.info("Using Electron browser session for Agent (passed as 'browser' arg)")
            else:
                agent_kwargs['browser'] = self.browser
            
            agent = Agent(**agent_kwargs)
            
            # Execute
            logger.info(f"Executing Browser Use task: {full_task[:100]}...")
            
            # Start event streaming if stream_id is provided
            stream_id = getattr(self, '_current_stream_id', None)
            if stream_id:
                from automation.browser_use_event_streamer import get_event_streamer
                event_streamer = get_event_streamer()
                event_streamer.start_capturing(stream_id)
                try:
                    history: AgentHistoryList = await agent.run()
                finally:
                    event_streamer.stop_capturing(stream_id)
            else:
                history: AgentHistoryList = await agent.run()
            
            # Extract step-by-step information for UI feedback
            steps_info = []
            try:
                # Get all steps from history
                for i in range(history.number_of_steps()):
                    step_info = {
                        'step_number': i + 1,
                        'action': history.action_names()[i] if i < len(history.action_names()) else 'unknown',
                    }
                    steps_info.append(step_info)
            except Exception as e:
                logger.warning(f"Could not extract step details: {e}")
            
            # Extract results
            result = {
                'success': history.is_done() and history.is_successful() is not False,
                'result': history.final_result(),
                'urls': history.urls(),
                'error': None,
                'steps_taken': history.number_of_steps(),
                'action_names': history.action_names(),
                'extracted_content': history.extracted_content(),
                'steps_info': steps_info,  # Add step-by-step information
            }
            
            # Check for errors - but don't mark as failed if task is done
            if history.has_errors():
                errors = [e for e in history.errors() if e is not None]
                if errors:
                    result['error'] = "; ".join(str(e) for e in errors[:3])  # First 3 errors
                    # Only mark as failed if task is not done or not successful
                    # Some steps may fail but overall task can still succeed
                    if not history.is_done() or history.is_successful() is False:
                        result['success'] = False
                    else:
                        # Task completed but had some errors - still consider it success
                        result['success'] = True
                        logger.warning(f"Task completed with some errors: {result['error']}")
            
            logger.info(f"Browser Use task completed: success={result['success']}, steps={result['steps_taken']}")
            return result
            
        except Exception as e:
            error_msg = str(e)
            # Check if it's a CDP connection error
            if 'WebSocket connection closed' in error_msg or 'Cannot navigate - browser not connected' in error_msg:
                error_msg = 'Browser connection lost. The Electron browser may have closed unexpectedly. Try creating a new browser tab before running tasks.'
            logger.error(f"Browser Use execution failed: {e}")
            return {
                'success': False,
                'result': None,
                'urls': [],
                'error': error_msg,
                'steps_taken': 0,
            }
    
    def execute_task(
        self,
        task: str,
        steps: Optional[List[Dict[str, Any]]] = None,
        initial_url: Optional[str] = None,
        use_electron_browser: bool = True,
        llm_provider: Optional[str] = None,
        llm_model: Optional[str] = None,
        llm_api_key: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Execute a task synchronously (Django-compatible wrapper).
        
        Args:
            task: Natural language task description
            steps: Optional workflow steps for context
            initial_url: Optional starting URL
            use_electron_browser: Whether to use Electron browser if available
            llm_provider: Optional LLM provider override (else loads from database)
            llm_model: Optional LLM model override (else loads from database)
            llm_api_key: Optional API key override (else loads from database)
        
        Returns:
            Dictionary with execution results
        """
        # Validate task parameter
        if not task or not isinstance(task, str) or not task.strip():
            return {
                'success': False,
                'result': None,
                'urls': [],
                'error': 'Task description is required and must be a non-empty string',
                'steps_taken': 0,
            }
        
        # Load LLM settings from database if not explicitly provided
        if llm_provider is None or llm_model is None:
            db_settings = get_llm_settings_from_db()
            
            # Use database settings, falling back to parameters if provided
            if llm_provider is None and db_settings.get('provider'):
                llm_provider = db_settings['provider']
            
            if llm_model is None and db_settings.get('model_name'):
                llm_model = db_settings['model_name']
            
            if llm_api_key is None and db_settings.get('api_key'):
                llm_api_key = db_settings['api_key']
        
        try:
            loop = asyncio.get_event_loop()
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
        
        # Try to connect to Electron browser via CDP
        # IMPORTANT: Disabled Electron browser integration due to instability
        # Browser-use is designed to manage its own browser instance
        # Using a separate headless browser is more stable and reliable
        browser_session = None
        
        if use_electron_browser:
            try:
                # Always get a fresh session to ensure connection validity
                # This prevents "CDP client not initialized" errors on subsequent tasks
                # The ElectronBridgeSession is lightweight (just a wrapper), but the 
                # underlying WebSocket connection can be unstable if reused across tasks.
                browser_session = get_electron_session()
                
                # We do NOT cache self._electron_session anymore because
                # the connection might drop between tasks.
                if browser_session:
                    self._electron_session = browser_session # Update for reference but don't rely on it for reuse logic above
                    


            except Exception as e:
                logger.warning(f"Error connecting to Electron browser: {e}")
                logger.info("Falling back to creating new browser instance")
                browser_session = None
        
        return loop.run_until_complete(
            self.execute_task_async(
                task, steps, initial_url, 
                browser_session=browser_session,
                llm_provider=llm_provider,
                llm_model=llm_model,
                llm_api_key=llm_api_key
            )
        )
    
    def execute_step(
        self,
        step: Dict[str, Any],
        context: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Execute a single workflow step using Browser Use.
        
        Args:
            step: Workflow step dictionary
            context: Optional context (current URL, etc.)
        
        Returns:
            Dictionary with step execution results
        """
        step_type = step.get('type', 'unknown')
        url = step.get('url')
        selector = step.get('selector_hint') or step.get('selector', '')
        text = step.get('text') or step.get('value', '')
        description = step.get('description', '')
        
        # Build task from step
        if description:
            task = description
        elif step_type == 'navigate' and url:
            task = f"Navigate to {url}"
        elif step_type == 'click' and selector:
            task = f"Click on the element: {selector}"
        elif step_type == 'type' and text:
            field_desc = selector if selector else "the focused input field"
            task = f"Type '{text}' into {field_desc}"
        elif step_type == 'wait':
            duration = step.get('duration', 1)
            task = f"Wait for {duration} seconds"
        elif step_type == 'scroll':
            direction = step.get('direction', 'down')
            amount = step.get('amount', 3)
            task = f"Scroll {direction} by {amount} pages"
        else:
            task = f"Execute {step_type} action"
        
        # Add context URL if available
        initial_url = context.get('current_url') if context else url
        
        return self.execute_task(task, steps=[step], initial_url=initial_url)
    
    def cleanup(self):
        """Clean up browser resources."""
        if self.browser:
            try:
                # Browser Use handles cleanup automatically, but we can close explicitly
                # Note: Browser Use doesn't expose a direct close method in all versions
                # The browser will be cleaned up when the agent completes
                pass
            except Exception as e:
                logger.warning(f"Error during Browser Use cleanup: {e}")
        self._initialized = False


# Global instance
_browser_use_runner = None


def reset_browser_use_runner():
    """Reset the global runner instance (useful for testing or after env changes)."""
    global _browser_use_runner
    _browser_use_runner = None


def get_browser_use_runner() -> Optional[BrowserUseRunner]:
    """Get or create Browser Use runner instance."""
    global _browser_use_runner
    
    # Reload .env to pick up any changes (useful if .env was updated after server start)
    BASE_DIR = Path(__file__).resolve().parent.parent.parent  # Go up to backend, then project root
    env_path = BASE_DIR / '.env'
    if env_path.exists():
        load_dotenv(env_path, override=True)
    
    # Load DB settings so we can allow Browser Use when configured via UI
    db_settings = get_llm_settings_from_db()
    db_api_key = db_settings.get('api_key')
    db_provider = db_settings.get('provider')
    db_model = db_settings.get('model_name')

    # Check if Browser Use is enabled via env; if not, allow when DB settings exist
    use_browser_use_env = os.getenv('USE_BROWSER_USE', 'False').lower() == 'true'
    allow_via_db = bool(db_api_key)
    if not use_browser_use_env and not allow_via_db:
        if _browser_use_runner is not None:
            _browser_use_runner = None
        return None
    
    # Pick API key: DB first, then env fallback
    api_key = db_api_key or os.getenv('BROWSER_USE_API_KEY')
    if not api_key:
        if _browser_use_runner is not None:
            _browser_use_runner = None
        return None

    # If DB has provider-specific keys, set env for downstream libraries
    if db_provider == 'ChatOpenAI':
        os.environ['OPENAI_API_KEY'] = api_key
    elif db_provider == 'ChatGoogle':
        os.environ['GOOGLE_API_KEY'] = api_key
    elif db_provider == 'ChatAnthropic':
        os.environ['ANTHROPIC_API_KEY'] = api_key
    else:
        # Default/fallback
        os.environ['OPENAI_API_KEY'] = api_key
    
    # Create runner if needed
    if _browser_use_runner is None:
        try:
            _browser_use_runner = BrowserUseRunner()
        except Exception as e:
            logger.error(f"Failed to create Browser Use runner: {e}", exc_info=True)
            return None
    
    return _browser_use_runner


def get_llm_settings_from_db() -> Dict[str, Optional[str]]:
    """
    Load LLM settings from database.
    
    Returns:
        Dictionary with 'provider', 'model_name', and 'api_key' keys
    """
    try:
        from api.models import LLMSettings
        
        settings_obj = LLMSettings.objects.first()
        if settings_obj:
            return {
                'provider': settings_obj.provider,
                'model_name': settings_obj.model_name,
                'api_key': settings_obj.api_key
            }
    except Exception as e:
        logger.warning(f"Failed to load LLM settings from database: {e}")
    
    # Return default settings if none exist or loading fails
    return {
        'provider': None,
        'model_name': None,
        'api_key': None
    }
