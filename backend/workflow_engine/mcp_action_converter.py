"""
Convert recorded actions to MCP server calls.
"""
from typing import Dict, List, Any, Optional
import logging

logger = logging.getLogger(__name__)


class MCPActionConverter:
    """Converts recorded actions to MCP server operations."""
    
    def __init__(self):
        self.action_mappings = {
            'click': self._convert_click_to_mcp,
            'navigate': self._convert_navigate_to_mcp,
            'type': self._convert_type_to_mcp,
            'wait': self._convert_wait_to_mcp,
            'scroll': self._convert_scroll_to_mcp,
        }
    
    def convert_action_to_mcp_operation(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Convert a recorded action to an MCP operation.
        
        Args:
            action: Recorded action dict
            
        Returns:
            MCP operation dict or None if action should be skipped
        """
        action_type = action.get('type')
        
        if action_type not in self.action_mappings:
            logger.debug(f"Unknown action type: {action_type}, skipping")
            return None
        
        converter = self.action_mappings[action_type]
        return converter(action)
    
    def _convert_click_to_mcp(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Convert click action to MCP operation.
        
        For Gmail operations, we infer semantic meaning:
        - Click on "Compose" button -> send_email operation
        - Click on "Send" button -> confirm_send_email operation
        - Other clicks are recorded but may not map to MCP operations
        """
        semantics = action.get('semantics', {})
        semantic_action = semantics.get('action')
        
        # Check if this is a Gmail-specific action
        element = action.get('element', '')
        selector = action.get('selector', '')
        selector_hint = action.get('selector_hint', '')
        
        # Infer Gmail operations from selectors/text
        text_lower = (element.get('text', '') + ' ' + selector_hint).lower()
        
        if 'compose' in text_lower or semantic_action == 'compose_email':
            # This is a compose email action - will be handled by type actions
            return None  # Don't create MCP operation for compose click
        
        if 'send' in text_lower and ('button' in text_lower or 'submit' in text_lower):
            # This is a send email action
            return {
                'type': 'mcp_operation',
                'server': 'gmail',
                'operation': 'send_email',
                'timestamp': action.get('timestamp', 0),
                'metadata': {
                    'original_action': 'click',
                    'selector': selector_hint
                }
            }
        
        # Other clicks don't map to MCP operations directly
        # They're recorded for context but won't be executed
        return None
    
    def _convert_navigate_to_mcp(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Convert navigate action to MCP operation.
        
        Navigation to Gmail is recorded but doesn't create an MCP operation.
        The MCP server handles email operations, not navigation.
        """
        url = action.get('url', '')
        
        # Navigation is recorded for context but doesn't map to MCP operations
        # MCP servers operate on services, not web pages
        return None
    
    def _convert_type_to_mcp(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """
        Convert type action to MCP operation.
        
        Type actions are used to identify email composition fields:
        - To field -> recipient_email variable
        - Subject field -> email_subject variable
        - Body field -> email_body variable
        """
        # Type actions are handled as variables, not MCP operations
        # They'll be used when constructing the send_email operation
        return None
    
    def _convert_wait_to_mcp(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Wait actions don't map to MCP operations."""
        return None
    
    def _convert_scroll_to_mcp(self, action: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Scroll actions don't map to MCP operations."""
        return None
    
    def infer_gmail_operation(self, actions: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """
        Infer Gmail operation from a sequence of actions.
        
        This analyzes a sequence of actions (e.g., compose -> type to -> type subject -> type body -> send)
        and converts them into a single MCP send_email operation.
        """
        # Look for email composition pattern
        recipient = None
        subject = None
        body = None
        send_action = None
        
        for action in actions:
            action_type = action.get('type')
            
            if action_type == 'type':
                # Check if this is a variable field
                is_variable = action.get('is_variable', False)
                if is_variable:
                    field_type = action.get('field_type')  # recipient_email, email_subject, email_body
                    text = action.get('text', '')
                    
                    if field_type == 'recipient_email':
                        recipient = text
                    elif field_type == 'email_subject':
                        subject = text
                    elif field_type == 'email_body':
                        body = text
            
            elif action_type == 'click':
                # Check if this is a send button
                selector_hint = action.get('selector_hint', '').lower()
                if 'send' in selector_hint and ('button' in selector_hint or 'submit' in selector_hint):
                    send_action = action
        
        # If we have all required fields and a send action, create MCP operation
        if recipient and subject and body and send_action:
            return {
                'type': 'mcp_operation',
                'server': 'gmail',
                'operation': 'send_email',
                'parameters': {
                    'to': recipient,
                    'subject': subject,
                    'body': body
                },
                'timestamp': send_action.get('timestamp', 0)
            }
        
        return None


