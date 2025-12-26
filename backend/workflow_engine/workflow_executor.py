"""
Workflow execution engine using Browser Use for replay.
"""
from typing import Dict, List, Optional
from django.contrib.auth.models import User
from api.models import Workflow, WorkflowRun, AuditLog
from automation.adapters.registry import AdapterRegistry
from automation.browser_use_runner import get_browser_use_runner
import time
import logging

logger = logging.getLogger(__name__)


class WorkflowExecutor:
    """Executes workflows using Browser Use for UI automation."""
    
    def __init__(self):
        self.adapter_registry = AdapterRegistry()
        
        # Browser Use for UI automation
        self.browser_use_runner = get_browser_use_runner()
        self.use_browser_use = self.browser_use_runner is not None
        
        if self.use_browser_use:
            logger.info("Browser Use is available and will be used for UI automation")
        else:
            logger.warning("Browser Use is not available. Workflow replay requires Browser Use to be configured.")
    
    def execute(
        self,
        workflow: Workflow,
        run_mode: str = 'dry_run',
        confirm_destructive: bool = False,
        user: Optional[User] = None,
        variables: Optional[Dict] = None
    ) -> Dict:
        """
        Execute a workflow with optional variable substitution.
        
        Args:
            workflow: Workflow instance
            run_mode: 'dry_run', 'interactive', or 'full_run'
            confirm_destructive: Whether user confirmed destructive actions
            user: User executing the workflow
            variables: Optional dictionary of variable values to substitute
        
        Returns:
            Dict with status, log, and error info
        """
        steps = workflow.workflow_json.get('steps', [])
        
        # Substitute variables if provided
        if variables:
            steps = self._substitute_variables_in_steps(steps, variables)
        
        execution_log = []
        
        # Categorize steps
        ui_steps = [s for s in steps if s.get('type') in ['click', 'type', 'navigate', 'wait', 'scroll']]
        api_steps = [s for s in steps if s.get('type') == 'api_call' or s.get('semantics', {}).get('action') == 'send_email']
        
        # Use Browser Use for UI automation (required)
        if not self.use_browser_use and len(ui_steps) > 0:
            return {
                'status': 'failed',
                'log': execution_log,
                'error': 'Browser Use is required for workflow replay but is not configured. Set USE_BROWSER_USE=True and BROWSER_USE_API_KEY in .env'
            }
        
        if len(ui_steps) > 0 and run_mode != 'dry_run':
            logger.info(f"Using Browser Use for UI automation ({len(ui_steps)} UI steps)")
            # Pre-process: Detect Gmail composition flow and aggregate steps
            steps = self._optimize_gmail_workflow(steps, user, run_mode)
            # Re-categorize after optimization
            ui_steps = [s for s in steps if s.get('type') in ['click', 'type', 'navigate', 'wait', 'scroll']]
            api_steps = [s for s in steps if s.get('type') == 'api_call' or s.get('semantics', {}).get('action') == 'send_email']
            # Execute UI steps via Browser Use, API steps via adapters
            return self._execute_with_browser_use_workflow(
                workflow, steps, ui_steps, api_steps, run_mode, confirm_destructive, user
            )
        
        # Dry run or API-only workflow
        if run_mode == 'dry_run':
            return {
                'status': 'completed',
                'log': [{'step_type': 'dry_run', 'result': 'success', 'details': {'mode': 'dry_run', 'ui_steps': len(ui_steps), 'api_steps': len(api_steps)}}],
                'error': ''
            }
        
        # Execute API steps only
        for i, step in enumerate(api_steps):
            step_result = self._execute_step(
                step=step,
                step_index=i,
                run_mode=run_mode,
                confirm_destructive=confirm_destructive,
                user=user
            )
            execution_log.append(step_result)
            
            if step_result.get('result') == 'failure':
                return {
                    'status': 'failed',
                    'log': execution_log,
                    'error': step_result.get('error', 'Step execution failed')
                }
        
        return {
            'status': 'completed',
            'log': execution_log,
            'error': ''
        }
    
    def _execute_step(
        self,
        step: Dict,
        step_index: int,
        run_mode: str,
        confirm_destructive: bool,
        user: Optional[User]
    ) -> Dict:
        """Execute a single workflow step."""
        step_type = step.get('type', 'unknown')
        timestamp = time.time()
        
        result = {
            'step_index': step_index,
            'step_type': step_type,
            'timestamp': timestamp,
            'result': 'success',
            'details': {}
        }
        
        try:
            # Check if destructive action needs confirmation
            if self._is_destructive_action(step) and not confirm_destructive:
                if run_mode == 'dry_run':
                    result['result'] = 'skipped'
                    result['details'] = {'reason': 'Destructive action requires confirmation'}
                    return result
                else:
                    raise ValueError('Destructive action requires user confirmation')
            
            # Check if this is a send_email action that should use API
            # Only use API if Gmail adapter is available and authenticated
            semantics = step.get('semantics', {})
            use_api = False
            if (semantics.get('action') == 'send_email' or step_type == 'api_call'):
                # Check if we have Gmail adapter available
                gmail_adapter = self.adapter_registry.get_adapter('gmail', user)
                if gmail_adapter and gmail_adapter.is_authenticated():
                    use_api = True
                    result['details'] = self._execute_send_email(step, run_mode, user)
                else:
                    # No Gmail adapter - fall back to UI automation
                    logger.info("Gmail adapter not available. Executing send_email as UI automation (click/type steps).")
                    use_api = False  # Will execute as regular UI step below
            
            # Execute based on step type (if not using API)
            if not use_api:
                # Each execution method will try Browser Operator first, then fall back to Playwright/PyAutoGUI
                if step_type == 'click':
                    result['details'] = self._execute_click(step, run_mode)
                elif step_type == 'type':
                    # Execute type steps only if they're marked as variables (from focus events)
                    # These will have their text filled from variables during loop execution
                    if step.get('is_variable'):
                        # This is a variable input field - execute it (text will come from variables)
                        result['details'] = self._execute_type(step, run_mode)
                    else:
                        # Skip non-variable typing actions - we only execute operations (clicks, navigation)
                        result['result'] = 'skipped'
                        result['details'] = {'reason': 'Typing actions are skipped - use variables or API calls for text input'}
                elif step_type == 'wait':
                    result['details'] = self._execute_wait(step, run_mode)
                elif step_type == 'scroll':
                    result['details'] = self._execute_scroll(step, run_mode)
                elif step_type == 'navigate':
                    result['details'] = self._execute_navigate(step, run_mode)
                elif step_type == 'api_call':
                    # API call but no adapter - try to execute as UI if possible
                    logger.warning(f"API call requested but adapter not available. Step: {step.get('type', 'unknown')}")
                    result['result'] = 'skipped'
                    result['details'] = {'reason': 'API adapter not available. Connect integration to use API mode.'}
                elif step_type == 'conditional':
                    result['details'] = self._execute_conditional(step, run_mode)
                elif step_type == 'loop':
                    result['details'] = self._execute_loop(step, run_mode)
                else:
                    result['result'] = 'skipped'
                    result['details'] = {'reason': f'Unknown step type: {step_type}'}
            
        except Exception as e:
            result['result'] = 'failure'
            result['error'] = str(e)
            result['details'] = {'exception': str(e)}
        
        return result
    
    def _is_destructive_action(self, step: Dict) -> bool:
        """Check if step is a destructive action."""
        semantics = step.get('semantics', {})
        action = semantics.get('action', '')
        
        destructive_actions = [
            'send_email',
            'send_message',
            'create_post',
            'delete',
            'remove'
        ]
        
        return action in destructive_actions
    
    
    def _execute_in_browser_use(self, step: Dict) -> Optional[Dict]:
        """Execute a step using Browser Use if available."""
        if not self.use_browser_use or not self.browser_use_runner:
            return None
        
        try:
            context = {'current_url': step.get('url')}
            result = self.browser_use_runner.execute_step(step, context)
            
            if result.get('success'):
                step_type = step.get('type', 'unknown')
                method_info = {
                    'action': step_type,
                    'method': 'browser_use',
                    'steps_taken': result.get('steps_taken', 0),
                    'urls': result.get('urls', [])
                }
                
                # Add step-specific info
                if step_type == 'navigate':
                    method_info['url'] = step.get('url')
                elif step_type == 'click':
                    method_info['selector'] = step.get('selector_hint') or step.get('selector')
                elif step_type == 'type':
                    method_info['text'] = step.get('text') or step.get('value')
                
                return {**method_info, **result}
            else:
                logger.warning(f"Browser Use execution failed: {result.get('error')}")
        
        except Exception as e:
            logger.warning(f"Browser Use execution failed: {e}. Falling back to other methods.")
        
        return None
    
    
    def _execute_click(self, step: Dict, run_mode: str) -> Dict:
        """Execute click action using Browser Use."""
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would click',
                'selector': step.get('selector_hint') or step.get('selector')
            }
        
        # Use Browser Use for click actions
        browser_use_result = self._execute_in_browser_use(step)
        if browser_use_result:
            return browser_use_result
        
        # Browser Use is required
        return {
            'action': 'failed',
            'error': 'Browser Use is required for click actions but is not available',
            'method': 'browser_use'
        }
    
    def _optimize_gmail_workflow(self, steps: List[Dict], user: Optional[User], run_mode: str) -> List[Dict]:
        """Optimize Gmail workflow by aggregating composition steps into API calls."""
        # Check if we have Gmail adapter available
        gmail_adapter = self.adapter_registry.get_adapter('gmail', user)
        if not gmail_adapter or not gmail_adapter.is_authenticated():
            logger.info("Gmail adapter not available or not authenticated. Using original workflow steps.")
            return steps  # No adapter, use original steps
        
        logger.info("Gmail adapter available. Optimizing workflow to use API instead of UI automation.")
        optimized = []
        email_context = {}
        in_composition = False
        current_field = None  # 'recipient_email', 'email_subject', 'email_body'
        current_text = ''  # Accumulate text for current field
        i = 0
        
        while i < len(steps):
            step = steps[i]
            semantics = step.get('semantics', {})
            url = step.get('url', '').lower() if step.get('url') else ''
            step_type = step.get('type', '')
            text = step.get('text', '')
            
            # Check if we're entering Gmail composition (more flexible detection)
            if not in_composition:
                # Look for Gmail URL or compose action
                if ('gmail.com' in url or 'mail.google.com' in url) or \
                   semantics.get('action') == 'compose_email' or \
                   ('compose' in text.lower() and step_type == 'click'):
                    in_composition = True
                    email_context = {}
                    current_field = None
                    current_text = ''
                    logger.info("Detected Gmail composition start. Skipping UI steps, will use API.")
                    # Skip the compose click - we'll use API
                    i += 1
                    continue
            
            # If in composition, aggregate type steps
            if in_composition:
                if step_type == 'type':
                    # Accumulate text character by character
                    current_text += text
                    
                    # Detect which field we're typing into based on patterns
                    if not current_field:
                        # Check if this looks like an email address
                        if '@' in current_text and '.' in current_text:
                            current_field = 'recipient_email'
                            logger.debug("Detected recipient_email field")
                        # Check if we have variable_name hint
                        elif step.get('variable_name') == 'recipient_email':
                            current_field = 'recipient_email'
                        elif step.get('variable_name') == 'email_subject':
                            current_field = 'email_subject'
                        elif step.get('variable_name') == 'email_body':
                            current_field = 'email_body'
                        # Check selector/element hints
                        elif 'subject' in str(step.get('selector', '')).lower() or \
                             'subject' in str(step.get('element', {})).lower():
                            current_field = 'email_subject'
                            logger.debug("Detected email_subject field from selector")
                        elif 'contenteditable' in str(step.get('element', {})).lower() or \
                             step.get('element', {}).get('role') == 'textbox':
                            # Likely body field if we already have recipient
                            if email_context.get('recipient_email'):
                                current_field = 'email_body'
                                logger.debug("Detected email_body field from element")
                    
                    # Check if we've completed a field (click after typing usually means field is done)
                    # Or if next step is a click/navigate, save current field
                    if i + 1 < len(steps):
                        next_step = steps[i + 1]
                        next_type = next_step.get('type', '')
                        # If next is click and we have a complete email, save recipient
                        if next_type == 'click' and current_field == 'recipient_email' and '@' in current_text:
                            email_context['recipient_email'] = current_text
                            logger.debug(f"Saved recipient_email: {current_text}")
                            current_text = ''
                            current_field = None
                        # If next is click and we're in subject, save it
                        elif next_type == 'click' and current_field == 'email_subject':
                            email_context['email_subject'] = current_text
                            logger.debug(f"Saved email_subject: {current_text}")
                            current_text = ''
                            current_field = None
                    
                    # Skip this type step - we're accumulating
                    i += 1
                    continue
                
                elif step_type == 'click':
                    # Save current field if we have accumulated text
                    if current_field and current_text:
                        email_context[current_field] = current_text
                        logger.debug(f"Saved {current_field}: {current_text[:50]}...")
                        current_text = ''
                        current_field = None
                    
                    # Check if this is the send button
                    if semantics.get('action') == 'send_email' or 'send' in text.lower():
                        # Replace send click with API call
                        logger.info(f"Aggregating email composition into API call: to={email_context.get('recipient_email', 'N/A')}")
                        optimized.append({
                            'type': 'api_call',
                            'semantics': {'action': 'send_email', 'service': 'gmail'},
                            'recipient_email': email_context.get('recipient_email', ''),
                            'email_subject': email_context.get('email_subject', ''),
                            'email_body': email_context.get('email_body', ''),
                            'url': step.get('url', ''),
                            'timestamp': step.get('timestamp', time.time())
                        })
                        in_composition = False
                        email_context = {}
                        current_field = None
                        current_text = ''
                        i += 1
                        continue
                    else:
                        # Other clicks in composition - skip them
                        i += 1
                        continue
                
                elif step_type == 'navigate':
                    # Navigation in composition - skip
                    i += 1
                    continue
            
            # Not in composition or not a composition step - keep original
            optimized.append(step)
            i += 1
        
        logger.info(f"Workflow optimization complete: {len(steps)} steps -> {len(optimized)} steps")
        return optimized
    
    def _execute_type(self, step: Dict, run_mode: str) -> Dict:
        """Execute type action using Browser Use."""
        text = step.get('text', '')
        
        # If text is empty but this is a variable step, log a warning
        if not text and step.get('is_variable'):
            logger.warning(f"Variable step {step.get('variable_name')} has no text value. Make sure variables are provided in loop execution.")
            return {
                'action': 'skipped',
                'reason': f"Variable {step.get('variable_name')} has no value",
                'text': ''
            }
        
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would type text',
                'text': text
            }
        
        # Check if this is marked to skip (part of aggregated API call)
        if step.get('_skip_ui', False):
            return {
                'action': 'skipped',
                'reason': 'Handled by API adapter',
                'text': text
            }
        
        # Use Browser Use for type actions
        browser_use_result = self._execute_in_browser_use(step)
        if browser_use_result:
            return browser_use_result
        
        # Browser Use is required
        return {
            'action': 'failed',
            'error': 'Browser Use is required for type actions but is not available',
            'method': 'browser_use'
        }
    
    def _execute_wait(self, step: Dict, run_mode: str) -> Dict:
        """Execute wait action."""
        duration = step.get('duration', 1.0)
        
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would wait',
                'duration': duration
            }
        
        time.sleep(duration)
        return {'action': 'waited', 'duration': duration}
    
    def _execute_navigate(self, step: Dict, run_mode: str) -> Dict:
        """Execute navigate action using Browser Use."""
        url = step.get('url', '')
        
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would navigate',
                'url': url
            }
        
        # Use Browser Use for navigation
        browser_use_result = self._execute_in_browser_use(step)
        if browser_use_result:
            return browser_use_result
        
        # Browser Use is required
        return {
            'action': 'failed',
            'error': 'Browser Use is required for navigation but is not available',
            'method': 'browser_use',
            'url': url
        }
    
    def _execute_scroll(self, step: Dict, run_mode: str) -> Dict:
        """Execute scroll action using Browser Use."""
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would scroll',
                'direction': step.get('direction', 'down')
            }
        
        # Use Browser Use for scroll actions
        browser_use_result = self._execute_in_browser_use(step)
        if browser_use_result:
            return browser_use_result
        
        # Browser Use is required
        return {
            'action': 'failed',
            'error': 'Browser Use is required for scroll actions but is not available',
            'method': 'browser_use'
        }
    
    def _execute_api_call(self, step: Dict, run_mode: str, user: Optional[User]) -> Dict:
        """Execute API call action."""
        service = step.get('service')
        method = step.get('method')
        params = step.get('params', {})
        
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': f'Would call {service}.{method}',
                'params': params
            }
        
        adapter = self.adapter_registry.get_adapter(service, user)
        if not adapter:
            raise ValueError(f'No adapter available for service: {service}')
        
        # Call adapter method
        if hasattr(adapter, method):
            result = getattr(adapter, method)(**params)
            return {'action': 'api_call', 'result': result}
        else:
            raise ValueError(f'Adapter does not support method: {method}')
    
    def _substitute_variables_in_steps(self, steps: List[Dict], variables: Dict) -> List[Dict]:
        """
        Substitute variable values in workflow steps.
        
        Args:
            steps: List of workflow steps
            variables: Dictionary of variable_name -> value mappings
        
        Returns:
            List of steps with variables substituted
        """
        substituted = []
        
        for step in steps:
            new_step = step.copy()
            step_type = new_step.get('type')
            
            # If step is marked as variable, replace text with variable value
            if step_type == 'type' and new_step.get('is_variable'):
                var_name = new_step.get('variable_name')
                if var_name and var_name in variables:
                    new_step['text'] = str(variables[var_name])
                    logger.debug(f"Substituted variable {var_name} in step: {new_step.get('description', step_type)}")
            
            # Also substitute {{variable_name}} placeholders in text fields
            if 'text' in new_step and isinstance(new_step['text'], str):
                for var_name, var_value in variables.items():
                    placeholder = f'{{{{{var_name}}}}}'
                    if placeholder in new_step['text']:
                        new_step['text'] = new_step['text'].replace(placeholder, str(var_value))
                        logger.debug(f"Substituted placeholder {placeholder} in step text")
            
            # Substitute in other string fields that might contain variables
            for field in ['url', 'selector', 'selector_hint', 'description']:
                if field in new_step and isinstance(new_step[field], str):
                    for var_name, var_value in variables.items():
                        placeholder = f'{{{{{var_name}}}}}'
                        if placeholder in new_step[field]:
                            new_step[field] = new_step[field].replace(placeholder, str(var_value))
            
            substituted.append(new_step)
        
        return substituted
    
    def _execute_with_browser_use_workflow(
        self,
        workflow: Workflow,
        all_steps: List[Dict],
        ui_steps: List[Dict],
        api_steps: List[Dict],
        run_mode: str,
        confirm_destructive: bool,
        user: Optional[User]
    ) -> Dict:
        """
        Execute workflow using Browser Use for UI steps and adapters for API steps.
        """
        execution_log = []
        
        try:
            # Execute API steps first (if any)
            for api_step in api_steps:
                result = self._execute_step(api_step, 0, run_mode, confirm_destructive, user)
                execution_log.append(result)
            
            # Execute UI steps via Browser Use
            if ui_steps:
                # Build task description from workflow
                task_description = workflow.description or f"Execute workflow: {workflow.name}"
                
                # Get initial URL from first navigation step
                initial_url = None
                for step in ui_steps:
                    if step.get('type') == 'navigate' and step.get('url'):
                        initial_url = step.get('url')
                        break
                
                # Execute via Browser Use
                browser_use_result = self.browser_use_runner.execute_task(
                    task=task_description,
                    steps=ui_steps,
                    initial_url=initial_url
                )
                
                if browser_use_result.get('success'):
                    execution_log.append({
                        'step_type': 'browser_use_workflow',
                        'result': 'success',
                        'details': {
                            'method': 'browser_use',
                            'steps_taken': browser_use_result.get('steps_taken', 0),
                            'urls': browser_use_result.get('urls', []),
                            'ui_steps_count': len(ui_steps),
                            'final_result': browser_use_result.get('result')
                        }
                    })
                else:
                    execution_log.append({
                        'step_type': 'browser_use_workflow',
                        'result': 'failure',
                        'error': browser_use_result.get('error', 'Unknown error'),
                        'details': browser_use_result
                    })
                    return {
                        'status': 'failed',
                        'log': execution_log,
                        'error': f"Browser Use execution failed: {browser_use_result.get('error')}"
                    }
            
            return {
                'status': 'completed',
                'log': execution_log,
                'method': 'browser_use_hybrid'
            }
            
        except Exception as e:
            logger.error(f"Error executing workflow with Browser Use: {e}")
            return {
                'status': 'failed',
                'log': execution_log,
                'error': str(e)
            }
    
    def _execute_conditional(self, step: Dict, run_mode: str) -> Dict:
        """Execute conditional step."""
        condition = step.get('condition')
        if_branch = step.get('if_branch', [])
        else_branch = step.get('else_branch', [])
        
        # Evaluate condition (simplified)
        condition_result = self._evaluate_condition(condition, run_mode)
        
        branch_to_execute = if_branch if condition_result else else_branch
        
        results = []
        for sub_step in branch_to_execute:
            sub_result = self._execute_step(sub_step, 0, run_mode, False, None)
            results.append(sub_result)
        
        return {
            'action': 'conditional',
            'condition_result': condition_result,
            'branch_results': results
        }
    
    def _execute_loop(self, step: Dict, run_mode: str) -> Dict:
        """Execute loop step."""
        iterations = step.get('iterations', 1)
        loop_steps = step.get('steps', [])
        
        results = []
        for i in range(iterations):
            iteration_results = []
            for sub_step in loop_steps:
                sub_result = self._execute_step(sub_step, i, run_mode, False, None)
                iteration_results.append(sub_result)
            results.append(iteration_results)
        
        return {
            'action': 'loop',
            'iterations': iterations,
            'results': results
        }
    
    def _get_adapter_for_step(self, step: Dict, user: Optional[User] = None):
        """Get appropriate adapter for step based on semantics."""
        semantics = step.get('semantics', {})
        action = semantics.get('action', '')
        
        # Map semantics to services
        if 'email' in action:
            return self.adapter_registry.get_adapter('gmail', user)
        elif 'post' in action or 'message' in action:
            return self.adapter_registry.get_adapter('linkedin', user)
        
        return None
    
    def _execute_send_email(self, step: Dict, run_mode: str, user: Optional[User]) -> Dict:
        """Execute send_email action using Gmail API adapter."""
        # Extract email data from step context
        # Variables should have been substituted by loop_executor or _optimize_gmail_workflow
        recipient = step.get('recipient_email', '') or step.get('text', '')
        subject = step.get('email_subject', '')
        body = step.get('email_body', '')
        
        # Try to get from step metadata if variables were stored there
        if not recipient and step.get('variable_name') == 'recipient_email':
            recipient = step.get('variable_value', '')
        
        # Validate required fields
        if not recipient:
            raise ValueError('Recipient email is required. Make sure your workflow has recipient_email variable.')
        
        if run_mode == 'dry_run':
            return {
                'mode': 'dry_run',
                'action': 'Would send email',
                'to': recipient,
                'subject': subject,
                'body_preview': body[:100] if body else ''
            }
        
        # Get Gmail adapter
        adapter = self.adapter_registry.get_adapter('gmail', user)
        if not adapter:
            raise ValueError('Gmail adapter not available. Please connect your Gmail account in the Integrations page.')
        
        if not adapter.is_authenticated():
            raise ValueError('Gmail not authenticated. Please connect your Gmail account in the Integrations page.')
        
        # Send email via API
        try:
            logger.info(f"Sending email via Gmail API: to={recipient}, subject={subject[:50]}...")
            send_result = adapter.send_message(
                to=recipient,
                subject=subject,
                body=body
            )
            logger.info(f"Email sent successfully: message_id={send_result.get('id', 'unknown')}")
            return {
                'action': 'email_sent',
                'method': 'gmail_api',
                'to': recipient,
                'subject': subject,
                'body': body,
                'message_id': send_result.get('id', 'unknown'),
                'sandbox': send_result.get('sandbox', False)
            }
        except Exception as e:
            logger.error(f"Failed to send email: {str(e)}")
            raise ValueError(f'Failed to send email: {str(e)}')
    
    def _evaluate_condition(self, condition: Dict, run_mode: str) -> bool:
        """Evaluate a condition (simplified implementation)."""
        # In production, implement proper condition evaluation
        return condition.get('value', False) if condition else False

