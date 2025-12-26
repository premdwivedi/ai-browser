"""
Loop execution engine for repeating workflows with variables.
"""
from typing import Dict, List, Any, Optional
from django.contrib.auth.models import User
from api.models import Workflow, WorkflowRun, AuditLog
from .mcp_workflow_executor import MCPWorkflowExecutor
import time


class LoopExecutor:
    """Executes workflows in a loop with variable substitution."""
    
    def __init__(self):
        # LoopExecutor uses MCP-based executor
        self.workflow_executor = MCPWorkflowExecutor()
    
    def execute_loop(
        self,
        workflow: Workflow,
        variable_data: List[Dict[str, Any]],
        run_mode: str = 'dry_run',
        confirm_destructive: bool = False,
        user: Optional[User] = None
    ) -> Dict:
        """
        Execute workflow multiple times with different variable values.
        
        Args:
            workflow: Workflow to execute
            variable_data: List of dictionaries, each containing variable values
                          Example: [{'recipient_email': 'user1@example.com', 'email_subject': 'Hello'}, ...]
            run_mode: Execution mode
            confirm_destructive: Whether to confirm destructive actions
            user: User executing the workflow
        
        Returns:
            Dict with execution results for each iteration
        """
        steps = workflow.workflow_json.get('steps', [])
        all_results = []
        
        # Create run record
        run = WorkflowRun.objects.create(
            workflow=workflow,
            run_mode=run_mode,
            status='running'
        )
        
        try:
            for iteration, vars in enumerate(variable_data):
                iteration_result = {
                    'iteration': iteration + 1,
                    'variables': vars,
                    'status': 'pending',
                    'log': [],
                    'error': None
                }
                
                try:
                    # Execute workflow with variables using MCP executor
                    result = self.workflow_executor.execute(
                        workflow=workflow,
                        run_mode=run_mode,
                        confirm_destructive=confirm_destructive,
                        user=user,
                        variables=vars
                    )
                    
                    iteration_result['status'] = result['status']
                    iteration_result['log'] = result.get('log', [])
                    
                    # Create audit logs for this iteration
                    for log_entry in result.get('log', []):
                        AuditLog.objects.create(
                            run=run,
                            step_index=log_entry.get('step_index', 0),
                            step_type=log_entry.get('operation_type', 'unknown'),
                            action=f"Iteration {iteration + 1}: {log_entry.get('details', {}).get('action', 'executed')}",
                            result=log_entry.get('result', 'success'),
                            details=log_entry.get('details', {}),
                            error_trace=log_entry.get('error', '')
                        )
                    
                    if result['status'] == 'failed':
                        iteration_result['error'] = result.get('error', 'Execution failed')
                        # Option: continue or stop on error
                        # For now, continue to next iteration
                
                except Exception as e:
                    iteration_result['status'] = 'failed'
                    iteration_result['error'] = str(e)
                
                all_results.append(iteration_result)
            
            # Update run status
            all_success = all(r['status'] == 'completed' for r in all_results)
            run.status = 'completed' if all_success else 'failed'
            run.save()
            
            return {
                'status': 'completed',
                'total_iterations': len(variable_data),
                'successful': sum(1 for r in all_results if r['status'] == 'completed'),
                'failed': sum(1 for r in all_results if r['status'] == 'failed'),
                'results': all_results
            }
        
        except Exception as e:
            run.status = 'failed'
            run.error_message = str(e)
            run.save()
            return {
                'status': 'failed',
                'error': str(e),
                'results': all_results
            }
    
    def _substitute_variables(self, steps: List[Dict[str, Any]], variables: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Substitute variable placeholders with actual values and optimize type steps."""
        substituted = []
        email_context = {}  # Collect email data from type steps
        i = 0
        
        while i < len(steps):
            step = steps[i]
            new_step = step.copy()
            step_type = new_step.get('type')
            
            # Handle variable type steps - fill text from variables
            if step_type == 'type':
                # Check if this step is marked as a variable
                if new_step.get('is_variable'):
                    var_name = new_step.get('variable_name')
                    if var_name and var_name in variables:
                        # Get the full variable value
                        full_value = variables[var_name]
                        
                        # Fill the text field with the variable value
                        new_step['text'] = str(full_value)
                        email_context[var_name] = full_value
                        
                        # Skip any subsequent type steps for the same variable (if any exist)
                        j = i + 1
                        while j < len(steps):
                            next_step = steps[j]
                            if next_step.get('type') == 'type' and next_step.get('variable_name') == var_name:
                                j += 1
                            else:
                                break
                        
                        substituted.append(new_step)
                        i = j
                        continue
                
                # Also check if this is part of a character-by-character sequence that matches a variable
                # Look for patterns where text is being built up incrementally (p, pr, pre, prem, etc.)
                current_text = new_step.get('text', '')
                if current_text:
                    # Check if this text is a prefix of any variable value
                    for var_name, var_value in variables.items():
                        var_str = str(var_value)
                        # If current text is a prefix of the variable, try to aggregate
                        if var_str.startswith(current_text) and len(current_text) < len(var_str):
                            # Collect all subsequent type steps with same selector that build up to this variable
                            accumulated_text = current_text
                            j = i + 1
                            same_selector = new_step.get('selector_hint') or new_step.get('selector')
                            
                            # Try to accumulate until we reach the full variable value
                            while j < len(steps) and accumulated_text != var_str:
                                next_step = steps[j]
                                if next_step.get('type') != 'type':
                                    break
                                
                                next_text = next_step.get('text', '')
                                next_selector = next_step.get('selector_hint') or next_step.get('selector')
                                
                                # Must have same selector to be part of same field
                                if next_selector != same_selector:
                                    break
                                
                                if not next_text:
                                    j += 1
                                    continue
                                
                                # Try to build up the text
                                # Handle both full-text additions and character-by-character
                                if var_str.startswith(accumulated_text + next_text):
                                    # Full text addition
                                    accumulated_text += next_text
                                    j += 1
                                elif len(next_text) == 1 and var_str.startswith(accumulated_text + next_text):
                                    # Single character
                                    accumulated_text += next_text
                                    j += 1
                                elif accumulated_text + next_text == var_str:
                                    # Exact match
                                    accumulated_text = var_str
                                    j += 1
                                    break
                                else:
                                    # Doesn't match, stop accumulating
                                    break
                            
                            # If we successfully accumulated to the full variable value, replace with single step
                            if accumulated_text == var_str:
                                new_step['text'] = var_str
                                new_step['is_variable'] = True
                                new_step['variable_name'] = var_name
                                email_context[var_name] = var_str
                                substituted.append(new_step)
                                i = j
                                continue
            
            # Substitute in other fields that might contain variables
            if 'text' in new_step and isinstance(new_step['text'], str):
                # Replace variable placeholders like {{variable_name}}
                for var_name, var_value in variables.items():
                    placeholder = f'{{{{{var_name}}}}}'
                    if placeholder in new_step['text']:
                        new_step['text'] = new_step['text'].replace(placeholder, str(var_value))
            
            # If this is a send_email action, attach email context
            semantics = new_step.get('semantics', {})
            if semantics.get('action') == 'send_email':
                new_step['recipient_email'] = email_context.get('recipient_email', '')
                new_step['email_subject'] = email_context.get('email_subject', '')
                new_step['email_body'] = email_context.get('email_body', '')
            
            substituted.append(new_step)
            i += 1
        
        return substituted
    
    
    def extract_variables(self, workflow: Workflow) -> List[Dict[str, Any]]:
        """
        Extract variable definitions from a workflow.
        
        Returns:
            List of variable definitions with name, type, label, and example
        """
        steps = workflow.workflow_json.get('steps', [])
        variables = {}
        
        for step in steps:
            if step.get('is_variable'):
                var_name = step.get('variable_name')
                if var_name:
                    variables[var_name] = {
                        'name': var_name,
                        'type': step.get('variable_type', 'text'),
                        'label': step.get('variable_label', var_name),
                        'example': step.get('text', ''),
                        'selector': step.get('selector', ''),
                    }
        
        return list(variables.values())

