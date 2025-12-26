"""
Unit tests for Browser Use runner.
Tests Pydantic models, task building, and runner initialization without API calls.
"""
import pytest
import os
from unittest.mock import patch, MagicMock
from django.test import TestCase
from pydantic import ValidationError

# Mock browser-use imports if not available
try:
    from browser_use import Agent, Browser, ChatBrowserUse
    BROWSER_USE_AVAILABLE = True
except ImportError:
    BROWSER_USE_AVAILABLE = False
    # Create mock classes
    class Agent:
        pass
    class Browser:
        pass
    class ChatBrowserUse:
        pass


class BrowserUseRunnerTest(TestCase):
    """Test Browser Use runner functionality."""
    
    def setUp(self):
        """Set up test environment."""
        # Mock environment variables
        self.env_patcher = patch.dict(os.environ, {
            'USE_BROWSER_USE': 'True',
            'BROWSER_USE_API_KEY': 'test-api-key',
            'BROWSER_USE_MODEL': 'ChatBrowserUse',
            'BROWSER_USE_HEADLESS': 'None',
            'BROWSER_USE_WINDOW_WIDTH': '1920',
            'BROWSER_USE_WINDOW_HEIGHT': '1080',
        })
        self.env_patcher.start()
    
    def tearDown(self):
        """Clean up after tests."""
        self.env_patcher.stop()
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.ChatBrowserUse')
    @patch('automation.browser_use_runner.Browser')
    def test_runner_initialization(self, mock_browser, mock_chat_browser_use):
        """Test Browser Use runner initialization."""
        from automation.browser_use_runner import BrowserUseRunner
        
        # Mock the classes
        mock_llm_instance = MagicMock()
        mock_chat_browser_use.return_value = mock_llm_instance
        mock_browser_instance = MagicMock()
        mock_browser.return_value = mock_browser_instance
        
        runner = BrowserUseRunner()
        
        # Verify initialization
        assert runner.model_name == 'ChatBrowserUse'
        assert runner.window_size == {'width': 1920, 'height': 1080}
        assert runner.max_steps == 100
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.ChatBrowserUse')
    @patch('automation.browser_use_runner.Browser')
    def test_runner_initialization_with_custom_params(self, mock_browser, mock_chat_browser_use):
        """Test Browser Use runner initialization with custom parameters."""
        from automation.browser_use_runner import BrowserUseRunner
        
        mock_llm_instance = MagicMock()
        mock_chat_browser_use.return_value = mock_llm_instance
        mock_browser_instance = MagicMock()
        mock_browser.return_value = mock_browser_instance
        
        runner = BrowserUseRunner(
            headless=True,
            window_size={'width': 1280, 'height': 720},
            max_steps=50
        )
        
        assert runner.headless is True
        assert runner.window_size == {'width': 1280, 'height': 720}
        assert runner.max_steps == 50
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', False)
    def test_runner_import_error(self):
        """Test that runner raises ImportError when browser-use is not installed."""
        from automation.browser_use_runner import BrowserUseRunner
        
        with pytest.raises(ImportError) as exc_info:
            BrowserUseRunner()
        
        assert "Browser Use is not installed" in str(exc_info.value)
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.ChatBrowserUse')
    @patch('automation.browser_use_runner.Browser')
    def test_build_task_from_steps(self, mock_browser, mock_chat_browser_use):
        """Test building natural language task from workflow steps."""
        from automation.browser_use_runner import BrowserUseRunner
        
        mock_llm_instance = MagicMock()
        mock_chat_browser_use.return_value = mock_llm_instance
        mock_browser_instance = MagicMock()
        mock_browser.return_value = mock_browser_instance
        
        runner = BrowserUseRunner()
        
        steps = [
            {'type': 'navigate', 'url': 'https://example.com'},
            {'type': 'click', 'selector_hint': '#button'},
            {'type': 'type', 'text': 'Hello', 'selector_hint': '[name="input"]'},
            {'type': 'wait', 'duration': 2},
            {'type': 'scroll', 'direction': 'down'},
        ]
        
        task = runner._build_task_from_steps(steps, initial_url='https://example.com')
        
        assert 'Navigate to https://example.com' in task
        assert 'Click on #button' in task
        assert "Type 'Hello' into [name=\"input\"]" in task
        assert 'Wait for 2 seconds' in task
        assert 'Scroll down' in task
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.ChatBrowserUse')
    @patch('automation.browser_use_runner.Browser')
    def test_build_task_with_descriptions(self, mock_browser, mock_chat_browser_use):
        """Test building task when steps have descriptions."""
        from automation.browser_use_runner import BrowserUseRunner
        
        mock_llm_instance = MagicMock()
        mock_chat_browser_use.return_value = mock_llm_instance
        mock_browser_instance = MagicMock()
        mock_browser.return_value = mock_browser_instance
        
        runner = BrowserUseRunner()
        
        steps = [
            {
                'type': 'click',
                'description': 'Click the submit button',
                'selector_hint': '#submit'
            },
            {
                'type': 'type',
                'description': 'Enter email address',
                'text': 'test@example.com'
            }
        ]
        
        task = runner._build_task_from_steps(steps)
        
        assert 'Click the submit button' in task
        assert 'Enter email address' in task
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.ChatBrowserUse')
    @patch('automation.browser_use_runner.Browser')
    def test_execute_step(self, mock_browser, mock_chat_browser_use):
        """Test executing a single step."""
        from automation.browser_use_runner import BrowserUseRunner
        
        mock_llm_instance = MagicMock()
        mock_chat_browser_use.return_value = mock_llm_instance
        mock_browser_instance = MagicMock()
        mock_browser.return_value = mock_browser_instance
        
        runner = BrowserUseRunner()
        runner._initialized = True  # Skip actual initialization
        
        # Mock execute_task to return success
        mock_result = {
            'success': True,
            'result': 'Step completed',
            'urls': ['https://example.com'],
            'steps_taken': 1
        }
        runner.execute_task = MagicMock(return_value=mock_result)
        
        step = {
            'type': 'click',
            'selector_hint': '#button',
            'url': 'https://example.com'
        }
        
        result = runner.execute_step(step, context={'current_url': 'https://example.com'})
        
        assert result['success'] is True
        assert result['result'] == 'Step completed'
        runner.execute_task.assert_called_once()
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.os.getenv')
    def test_get_browser_use_runner_disabled(self, mock_getenv):
        """Test that get_browser_use_runner returns None when disabled."""
        from automation.browser_use_runner import get_browser_use_runner
        
        mock_getenv.side_effect = lambda key, default=None: {
            'USE_BROWSER_USE': 'False',
            'BROWSER_USE_API_KEY': ''
        }.get(key, default)
        
        runner = get_browser_use_runner()
        assert runner is None
    
    @patch('automation.browser_use_runner.BROWSER_USE_AVAILABLE', True)
    @patch('automation.browser_use_runner.os.getenv')
    def test_get_browser_use_runner_no_api_key(self, mock_getenv):
        """Test that get_browser_use_runner returns None when API key is missing."""
        from automation.browser_use_runner import get_browser_use_runner
        
        mock_getenv.side_effect = lambda key, default=None: {
            'USE_BROWSER_USE': 'True',
            'BROWSER_USE_API_KEY': ''
        }.get(key, default)
        
        runner = get_browser_use_runner()
        assert runner is None
    
    def test_pydantic_task_input_model(self):
        """Test Pydantic task input model validation."""
        from automation.browser_use_runner import BrowserUseTaskInput
        
        # Valid input
        task_input = BrowserUseTaskInput(task="Navigate to example.com")
        assert task_input.task == "Navigate to example.com"
        assert task_input.url is None
        assert task_input.steps is None
        
        # With URL and steps
        steps = [{'type': 'click', 'selector': '#button'}]
        task_input = BrowserUseTaskInput(
            task="Click button",
            url="https://example.com",
            steps=steps
        )
        assert task_input.url == "https://example.com"
        assert task_input.steps == steps
    
    def test_pydantic_task_output_model(self):
        """Test Pydantic task output model validation."""
        from automation.browser_use_runner import BrowserUseTaskOutput
        
        # Valid output
        output = BrowserUseTaskOutput(
            success=True,
            result="Task completed",
            urls=['https://example.com'],
            steps_taken=5
        )
        assert output.success is True
        assert output.result == "Task completed"
        assert output.urls == ['https://example.com']
        assert output.steps_taken == 5
        assert output.error is None
        
        # With error
        output = BrowserUseTaskOutput(
            success=False,
            error="Task failed",
            steps_taken=0
        )
        assert output.success is False
        assert output.error == "Task failed"
        assert output.result is None


