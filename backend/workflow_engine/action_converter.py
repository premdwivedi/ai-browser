"""
Convert recorded actions to workflow JSON format.
"""
from typing import List, Dict, Any
from datetime import datetime


class ActionConverter:
    """Converts real-time recorded actions to workflow format."""
    
    def convert_actions_to_workflow(
        self,
        actions: List[Dict[str, Any]],
        instruction: str = ''
    ) -> Dict[str, Any]:
        """
        Convert recorded actions to workflow JSON.
        
        Args:
            actions: List of recorded actions from frontend
            instruction: Optional instruction text
        
        Returns:
            Workflow JSON structure
        """
        steps = []
        
        for action in actions:
            step = self._convert_action_to_step(action)
            if step:
                steps.append(step)
        
        # Infer semantics and variables
        self._infer_semantics(steps)
        self._identify_variables(steps)
        
        workflow = {
            'version': '1.0.0',
            'instruction': instruction,
            'metadata': {
                'recording_method': 'real_time',
                'action_count': len(actions),
                'duration': actions[-1].get('timestamp', 0) if actions else 0,
            },
            'steps': steps,
            'created_at': datetime.now().isoformat()
        }
        
        return workflow
    
    def _convert_action_to_step(self, action: Dict[str, Any]) -> Dict[str, Any] | None:
        """Convert a single action to a workflow step."""
        action_type = action.get('type')
        
        if action_type == 'click':
            return {
                'type': 'click',
                'timestamp': action.get('timestamp', 0) / 1000,  # Convert to seconds
                'confidence': action.get('confidence', 0.9),
                'position': action.get('position'),
                'selector': action.get('selector'),
                'element': action.get('element'),
                'snapshot': action.get('screenshot'),
                'semantics': {}
            }
        
        elif action_type == 'type':
            # Skip typing actions - we only record operations (clicks, navigation)
            # Typing will be handled via variables in workflow execution
            return None
        
        elif action_type == 'scroll':
            return {
                'type': 'scroll',
                'timestamp': action.get('timestamp', 0) / 1000,
                'confidence': action.get('confidence', 0.7),
                'direction': 'down',  # Could be inferred from scroll position
                'amount': 3,
                'selector': action.get('selector'),
                'semantics': {}
            }
        
        elif action_type == 'navigate':
            return {
                'type': 'navigate',
                'timestamp': action.get('timestamp', 0) / 1000,
                'confidence': 1.0,
                'url': action.get('url'),
                'semantics': {}
            }
        
        elif action_type == 'wait':
            return {
                'type': 'wait',
                'timestamp': action.get('timestamp', 0) / 1000,
                'duration': action.get('duration', 1.0),
                'confidence': 1.0,
                'semantics': {}
            }
        
        return None
    
    def _infer_semantics(self, steps: List[Dict[str, Any]]) -> None:
        """Infer semantic meaning from steps."""
        for step in steps:
            semantics = step.get('semantics', {})
            
            # Check text content for semantic clues
            text = step.get('text', '').lower()
            selector = step.get('selector', '').lower()
            element = step.get('element', {})
            tag = element.get('tag', '').lower()
            
            # Email semantics
            if 'compose' in text or 'compose' in selector or tag == 'textarea':
                if 'email' in text or '@' in text:
                    semantics['action'] = 'compose_email'
            
            # Send button
            if 'send' in text or 'submit' in text or 'post' in text:
                semantics['action'] = 'send' if 'email' in semantics.get('action', '') else 'submit'
            
            # Form inputs
            if tag in ['input', 'textarea', 'select']:
                input_type = element.get('className', '')
                if 'email' in input_type or selector.endswith('email'):
                    semantics['field_type'] = 'email'
                elif 'phone' in input_type or selector.endswith('phone'):
                    semantics['field_type'] = 'phone'
                elif 'name' in input_type or selector.endswith('name'):
                    semantics['field_type'] = 'name'
            
            step['semantics'] = semantics
    
    def _identify_variables(self, steps: List[Dict[str, Any]]) -> None:
        """Identify which values are variables vs constants."""
        for step in steps:
            if step.get('type') == 'type':
                # If already marked as variable from focus event, keep it
                if step.get('is_variable'):
                    continue
                
                text = step.get('text', '')
                selector = step.get('selector', '').lower()
                element = step.get('element', {})
                tag = element.get('tag', '').lower()
                
                # Gmail-specific variable detection
                # To field (email address)
                if '@' in text and '.' in text:
                    step['is_variable'] = True
                    step['variable_type'] = 'email'
                    step['variable_name'] = 'recipient_email'
                    step['variable_label'] = 'Recipient Email'
                # Subject field - check for Gmail subject input
                elif 'subject' in selector or 'subject' in element.get('id', '').lower() or 'name="subjectto"' in selector:
                    step['is_variable'] = True
                    step['variable_type'] = 'text'
                    step['variable_name'] = 'email_subject'
                    step['variable_label'] = 'Email Subject'
                # Body/content field - Gmail uses contenteditable divs
                elif 'contenteditable' in element.get('className', '').lower() or tag == 'div' and element.get('role') == 'textbox' or 'aria-label' in str(element) and 'message' in str(element.get('aria-label', '')).lower():
                    step['is_variable'] = True
                    step['variable_type'] = 'text'
                    step['variable_name'] = 'email_body'
                    step['variable_label'] = 'Email Body'
                # URLs are likely variables
                elif text.startswith('http://') or text.startswith('https://'):
                    step['is_variable'] = True
                    step['variable_type'] = 'url'
                    step['variable_name'] = 'url'
                    step['variable_label'] = 'URL'
                # Long text might be variable (likely body content)
                elif len(text) > 50:
                    step['is_variable'] = True
                    step['variable_type'] = 'text'
                    step['variable_name'] = f'text_{len(steps)}'
                    step['variable_label'] = 'Text Content'
                # Short common words are constants (buttons, labels)
                elif len(text) < 10 and text.lower() in ['submit', 'send', 'next', 'save', 'compose']:
                    step['is_variable'] = False
                else:
                    # Could be either, mark as potential variable
                    step['is_variable'] = None
                    step['variable_type'] = 'unknown'

