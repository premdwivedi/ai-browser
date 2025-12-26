"""
MCP-based workflow executor.
Executes workflows using MCP servers instead of UI automation.
"""
from typing import Dict, List, Optional
from django.contrib.auth.models import User
from api.models import Workflow, WorkflowRun, AuditLog
from automation.adapters.registry import AdapterRegistry
from automation.adapters.mcp.gmail_adapter import GmailMCPAdapter
from workflow_engine.mcp_action_converter import MCPActionConverter
from workflow_engine.mcp_prompt_generator import MCPPromptGenerator
import time
import logging

logger = logging.getLogger(__name__)


class MCPWorkflowExecutor:
    """Executes workflows using MCP servers."""
    
    def __init__(self):
        self.adapter_registry = AdapterRegistry()
        self.mcp_converter = MCPActionConverter()
        self.prompt_generator = MCPPromptGenerator()
        self.gmail_adapter = None
        self._initialize_adapters()
    
    def _initialize_adapters(self):
        """Initialize MCP adapters."""
        try:
            # Initialize Gmail MCP adapter
            self.gmail_adapter = GmailMCPAdapter(sandbox_mode=False)
            if self.gmail_adapter.is_authenticated():
                logger.info("Gmail MCP adapter initialized successfully")
            else:
                logger.warning("Gmail MCP adapter not available")
        except Exception as e:
            logger.error(f"Failed to initialize MCP adapters: {e}")
    
    def execute(
        self,
        workflow: Workflow,
        run_mode: str = 'dry_run',
        confirm_destructive: bool = False,
        user: Optional[User] = None,
        variables: Optional[Dict] = None
    ) -> Dict:
        """
        Execute a workflow using MCP servers.
        
        Args:
            workflow: Workflow model instance
            run_mode: 'dry_run' or 'full_run'
            confirm_destructive: Whether destructive actions are confirmed
            user: User executing the workflow
            variables: Variable values for this execution
            
        Returns:
            Execution result dict
        """
        workflow_json = workflow.workflow_json or {}
        steps = workflow_json.get('steps', [])
        
        execution_log = []
        start_time = time.time()
        
        try:
            # Try AI-powered conversion first (if available)
            mcp_operations = []
            if self.prompt_generator.is_available():
                logger.info("Using AI-powered MCP operation generation")
                # Get available tools from MCP adapter
                available_tools = []
                if self.gmail_adapter and self.gmail_adapter.client:
                    available_tools = self.gmail_adapter.client.list_tools()
                
                mcp_operations = self.prompt_generator.generate_mcp_operations(
                    steps=steps,
                    variables=variables,
                    available_tools=available_tools
                )
            
            # Fallback to rule-based conversion if AI didn't generate operations
            if not mcp_operations:
                logger.info("Falling back to rule-based MCP operation generation")
                mcp_operations = self._convert_steps_to_mcp_operations(steps, variables)
            
            if not mcp_operations:
                logger.warning("No MCP operations generated from workflow steps")
                return {
                    'status': 'failed',
                    'log': execution_log,
                    'error': 'No MCP operations could be generated from workflow steps'
                }
            
            # Execute MCP operations
            for i, operation in enumerate(mcp_operations):
                step_result = self._execute_mcp_operation(
                    operation,
                    i,
                    run_mode,
                    confirm_destructive,
                    user
                )
                execution_log.append(step_result)
            
            execution_time = time.time() - start_time
            
            return {
                'status': 'completed',
                'log': execution_log,
                'execution_time': execution_time,
                'operations_executed': len(mcp_operations),
                'error': ''
            }
        except Exception as e:
            logger.error(f"Workflow execution failed: {e}", exc_info=True)
            return {
                'status': 'failed',
                'log': execution_log,
                'error': str(e)
            }
        finally:
            # Cleanup MCP clients
            if self.gmail_adapter:
                try:
                    del self.gmail_adapter
                except:
                    pass
    
    def _convert_steps_to_mcp_operations(
        self,
        steps: List[Dict],
        variables: Optional[Dict] = None
    ) -> List[Dict]:
        """
        Convert workflow steps to MCP operations.
        
        This analyzes the sequence of steps and infers MCP operations.
        For Gmail, it looks for email composition patterns and converts them
        to send_email operations.
        """
        operations = []
        variables = variables or {}
        
        logger.debug(f"Converting {len(steps)} steps to MCP operations. Variables: {list(variables.keys())}")
        
        # Group steps by semantic operations
        # For Gmail: look for compose -> type recipient -> type subject -> type body -> send
        email_context = {}
        in_email_composition = False
        seen_gmail = False
        
        for i, step in enumerate(steps):
            step_type = step.get('type')
            semantics = step.get('semantics', {})
            url = step.get('url', '')
            
            # Check if we're starting email composition (more flexible detection)
            if not in_email_composition:
                url_lower = url.lower() if url else ''
                # Check URL or semantics for Gmail
                if 'gmail.com' in url_lower or 'mail.google.com' in url_lower:
                    seen_gmail = True
                    in_email_composition = True
                    email_context = {}
                    logger.debug(f"Step {i}: Detected Gmail URL, starting email composition tracking")
                    continue
                elif semantics.get('action') == 'compose_email':
                    seen_gmail = True
                    in_email_composition = True
                    email_context = {}
                    logger.debug(f"Step {i}: Detected compose_email action, starting email composition tracking")
                    continue
            
            # If we've seen Gmail context, collect variable values from any step
            if seen_gmail or in_email_composition:
                # Collect from type steps (variable or not)
                if step_type == 'type':
                    variable_name = step.get('variable_name')
                    text = step.get('text', '')
                    
                    # Use variable value if provided, otherwise use recorded text
                    if variable_name and variable_name in variables:
                        text = variables[variable_name]
                        logger.debug(f"Step {i}: Using variable value for {variable_name}: {text[:50]}")
                    
                    # Detect field type from variable_name or infer from context
                    if variable_name == 'recipient_email' or (not email_context.get('to') and '@' in text and '.' in text):
                        email_context['to'] = text
                        logger.debug(f"Step {i}: Collected recipient: {text}")
                    elif variable_name == 'email_subject' or (not email_context.get('subject') and 'subject' in str(step.get('selector_hint', '')).lower()):
                        email_context['subject'] = text
                        logger.debug(f"Step {i}: Collected subject: {text[:50]}")
                    elif variable_name == 'email_body' or (not email_context.get('body') and ('body' in str(step.get('selector_hint', '')).lower() or step.get('isContentEditable'))):
                        email_context['body'] = text
                        logger.debug(f"Step {i}: Collected body: {text[:50]}")
                
                # Check if this is a send action (more flexible detection)
                elif step_type == 'click':
                    selector_hint = str(step.get('selector_hint', '')).lower()
                    element_text = str(step.get('element', {}).get('text', '')).lower()
                    semantics_action = semantics.get('action', '').lower()
                    
                    # Multiple ways to detect send button
                    is_send = (
                        'send' in selector_hint or 
                        'send' in element_text or
                        semantics_action == 'send' or
                        semantics_action == 'send_email'
                    )
                    
                    if is_send:
                        logger.debug(f"Step {i}: Detected send action. Email context: {list(email_context.keys())}")
                        # Create send_email operation if we have all required fields
                        # Try to get from variables if not in context
                        to = email_context.get('to') or variables.get('recipient_email', '')
                        subject = email_context.get('subject') or variables.get('email_subject', '')
                        body = email_context.get('body') or variables.get('email_body', '')
                        
                        if to and subject and body:
                            # claude-post uses "send-email" with hyphen and expects:
                            # - to: array of strings
                            # - subject: string
                            # - content: string (not "body")
                            operations.append({
                                'type': 'mcp_operation',
                                'server': 'gmail',
                                'operation': 'send-email',  # claude-post tool name
                                'parameters': {
                                    'to': [to] if isinstance(to, str) else to,  # Must be array
                                    'subject': subject,
                                    'content': body  # claude-post uses 'content', not 'body'
                                },
                                'timestamp': step.get('timestamp', 0)
                            })
                            logger.info(f"Created send-email MCP operation: to={to}, subject={subject[:50]}")
                            in_email_composition = False
                            email_context = {}
                        else:
                            logger.warning(f"Send action detected but missing email fields. Have: to={bool(to)}, subject={bool(subject)}, body={bool(body)}")
        
        if not operations:
            logger.warning(f"No MCP operations generated. Steps analyzed: {len(steps)}, Variables available: {list(variables.keys())}, Email context: {list(email_context.keys())}")
        
        return operations
    
    def _execute_mcp_operation(
        self,
        operation: Dict,
        step_index: int,
        run_mode: str,
        confirm_destructive: bool,
        user: Optional[User]
    ) -> Dict:
        """Execute a single MCP operation."""
        server = operation.get('server')
        op_type = operation.get('operation')
        parameters = operation.get('parameters', {})
        
        result = {
            'step_index': step_index,
            'operation_type': op_type,
            'server': server,
            'timestamp': time.time(),
            'result': 'success',
            'details': {}
        }
        
        try:
            # Handle both 'send_email' (legacy) and 'send-email' (claude-post)
            if server == 'gmail' and op_type in ['send_email', 'send-email']:
                if run_mode == 'dry_run':
                    to_param = parameters.get('to')
                    to_display = to_param[0] if isinstance(to_param, list) else to_param
                    result['details'] = {
                        'mode': 'dry_run',
                        'action': 'Would send email',
                        'to': to_display,
                        'subject': parameters.get('subject'),
                        'body_preview': (parameters.get('content') or parameters.get('body', ''))[:100]
                    }
                else:
                    if not confirm_destructive:
                        raise ValueError(
                            'Sending email requires confirmation. '
                            'Please set confirm_destructive=true in your request. '
                            'This is a safety feature to prevent accidental email sends.'
                        )
                    
                    if not self.gmail_adapter or not self.gmail_adapter.is_authenticated():
                        raise ValueError('Gmail MCP adapter not available')
                    
                    # Extract parameters (handle both 'content' and 'body')
                    to_param = parameters.get('to')
                    subject = parameters.get('subject')
                    body = parameters.get('content') or parameters.get('body', '')
                    
                    # Ensure 'to' is a string (adapter will convert to array)
                    if isinstance(to_param, list):
                        to_param = to_param[0] if to_param else ''
                    
                    logger.info(f"Executing send-email operation: to={to_param}, subject={subject[:50]}")
                    send_result = self.gmail_adapter.send_message(
                        to=to_param,
                        subject=subject,
                        body=body,
                        cc=parameters.get('cc')
                    )
                    
                    logger.info(f"Email sent successfully: {send_result}")
                    result['details'] = {
                        'action': 'sent_email',
                        'message_id': send_result.get('id'),
                        'to': to_param,
                        'subject': subject,
                        'success': send_result.get('success', True)
                    }
            else:
                result['result'] = 'skipped'
                result['details'] = {
                    'reason': f'Unknown operation: {server}/{op_type}'
                }
        except Exception as e:
            result['result'] = 'failure'
            result['error'] = str(e)
            result['details'] = {'exception': str(e)}
        
        return result

