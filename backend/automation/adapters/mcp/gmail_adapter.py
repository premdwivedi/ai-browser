"""
Gmail MCP adapter using claude-post MCP server.
"""
import os
import logging
import time
from typing import Dict, List, Optional
from automation.adapters.base import BaseAdapter
from automation.mcp_client import MCPClientManager

logger = logging.getLogger(__name__)


class GmailMCPAdapter(BaseAdapter):
    """Gmail adapter using claude-post MCP server."""
    
    def __init__(self, access_token: Optional[str] = None, sandbox_mode: bool = True):
        super().__init__(access_token)
        self.sandbox_mode = sandbox_mode
        self.mcp_manager = MCPClientManager()
        self.client = None
        self._initialize_mcp()
    
    def _initialize_mcp(self):
        """Initialize claude-post MCP server."""
        try:
            # Get claude-post path from environment
            claude_post_path = os.getenv('CLAUDE_POST_PATH')
            if not claude_post_path:
                # Try to find it in common locations
                possible_paths = [
                    os.path.join(os.path.dirname(__file__), '../../..', 'claude-post'),
                    os.path.expanduser('~/claude-post'),
                    '/opt/claude-post',
                ]
                
                for path in possible_paths:
                    if os.path.exists(path):
                        claude_post_path = path
                        break
            
            if not claude_post_path or not os.path.exists(claude_post_path):
                logger.warning("claude-post not found. Set CLAUDE_POST_PATH environment variable.")
                return
            
            # Get email credentials from environment
            email_address = os.getenv('EMAIL_ADDRESS')
            email_password = os.getenv('EMAIL_PASSWORD')  # App-specific password
            imap_server = os.getenv('IMAP_SERVER', 'imap.gmail.com')
            smtp_server = os.getenv('SMTP_SERVER', 'smtp.gmail.com')
            smtp_port = os.getenv('SMTP_PORT', '587')
            
            if not email_address or not email_password:
                logger.warning("Email credentials not configured. Set EMAIL_ADDRESS and EMAIL_PASSWORD.")
                return
            
            # Configure MCP server
            env = {
                'EMAIL_ADDRESS': email_address,
                'EMAIL_PASSWORD': email_password,
                'IMAP_SERVER': imap_server,
                'SMTP_SERVER': smtp_server,
                'SMTP_PORT': smtp_port,
            }
            
            # Register and start the MCP server
            # claude-post uses: uv --directory /path/to/claude-post/src/email_client run email-client
            email_client_path = os.path.join(claude_post_path, 'src', 'email_client')
            
            if not os.path.exists(email_client_path):
                logger.warning(f"claude-post email_client not found at {email_client_path}")
                return
            
            self.mcp_manager.register_server('gmail', {
                'command': 'uv',
                'args': [
                    '--directory', email_client_path,
                    'run',
                    'email-client'
                ],
                'working_dir': email_client_path,
                'env': env
            })
            
            self.client = self.mcp_manager.get_client('gmail')
            
            if self.client:
                logger.info("Gmail MCP server (claude-post) initialized successfully")
            else:
                logger.error("Failed to initialize Gmail MCP server")
        except Exception as e:
            logger.error(f"Error initializing Gmail MCP server: {e}")
    
    def is_authenticated(self) -> bool:
        """Check if adapter is authenticated."""
        return self.client is not None
    
    def authenticate(self, **kwargs) -> bool:
        """Authenticate with Gmail (MCP server handles this)."""
        return self.is_authenticated()
    
    def get_authorization_url(self) -> str:
        """MCP-based adapters don't use OAuth flow."""
        raise NotImplementedError("MCP adapters use app-specific passwords, not OAuth")
    
    def send_message(self, to: str, subject: str, body: str, **kwargs) -> Dict:
        """
        Send email using MCP server.
        
        Args:
            to: Recipient email address
            subject: Email subject
            body: Email body
            **kwargs: Additional parameters (cc, bcc, etc.)
        """
        if self.sandbox_mode:
            logger.info(f"[SANDBOX] Would send email to {to} with subject: {subject}")
            return {
                'id': f'sandbox-{int(time.time())}',
                'sandbox': True,
                'to': to,
                'subject': subject,
                'body_preview': body[:100]
            }
        
        if not self.client:
            raise ValueError("Gmail MCP server not available")
        
        try:
            # Use MCP tool to send email
            # claude-post provides tools like 'send_email' or similar
            # We need to check what tools are available
            tools = self.client.list_tools()
            logger.debug(f"Available MCP tools: {tools}")
            
            # claude-post uses "send-email" with hyphen
            tool_name = 'send-email'
            if tool_name not in tools:
                # Try alternative names
                for name in ['send_email', 'sendEmail', 'compose_and_send', 'send']:
                    if name in tools:
                        tool_name = name
                        break
                else:
                    raise ValueError(f"No email sending tool found. Available tools: {tools}")
            
            # claude-post expects: to (array), subject (string), content (string), cc (optional array)
            # Convert single email to array if needed
            to_list = [to] if isinstance(to, str) else to
            
            # Prepare arguments based on claude-post format
            arguments = {
                'to': to_list,
                'subject': subject,
                'content': body  # claude-post uses 'content', not 'body'
            }
            
            if 'cc' in kwargs:
                cc_value = kwargs['cc']
                arguments['cc'] = [cc_value] if isinstance(cc_value, str) else cc_value
            
            logger.info(f"Sending email via MCP: to={to_list}, subject={subject[:50]}")
            logger.debug(f"MCP tool: {tool_name}, arguments: {arguments}")
            
            result = self.client.call_tool(tool_name, arguments)
            
            # claude-post returns TextContent, extract the text
            text_content = ''
            if isinstance(result, list) and len(result) > 0:
                # MCP tools return list of TextContent/ImageContent
                text_content = result[0].get('text', '') if isinstance(result[0], dict) else str(result[0])
                logger.debug(f"MCP response text: {text_content}")
            elif isinstance(result, str):
                text_content = result
            
            # Check if the response indicates failure
            if text_content:
                text_lower = text_content.lower()
                # Check for common error indicators
                if any(indicator in text_lower for indicator in [
                    'failed to send',
                    'error',
                    'not accepted',
                    'badcredentials',
                    'authentication failed',
                    'invalid credentials',
                    'username and password not accepted'
                ]):
                    logger.error(f"Email sending failed: {text_content}")
                    raise ValueError(f"Email sending failed: {text_content}")
            
            # If we get here, email was sent successfully
            logger.info(f"Email sent successfully via MCP")
            
            return {
                'id': result.get('id', 'sent') if isinstance(result, dict) else 'sent',
                'to': to,
                'subject': subject,
                'success': True,
                'mcp_response': result
            }
        except Exception as e:
            logger.error(f"Failed to send email via MCP: {e}")
            raise ValueError(f"Failed to send message: {str(e)}")
    
    def list_messages(self, query: str = '', max_results: int = 10) -> List[Dict]:
        """List emails using MCP server."""
        if not self.client:
            raise ValueError("Gmail MCP server not available")
        
        try:
            tools = self.client.list_tools()
            
            # Find search/list tool
            tool_name = None
            for name in ['search_emails', 'list_emails', 'search', 'list']:
                if name in tools:
                    tool_name = name
                    break
            
            if not tool_name:
                raise ValueError(f"No email search tool found. Available tools: {tools}")
            
            arguments = {
                'query': query,
                'max_results': max_results
            }
            
            result = self.client.call_tool(tool_name, arguments)
            return result.get('messages', [])
        except Exception as e:
            logger.error(f"Failed to list emails via MCP: {e}")
            raise ValueError(f"Failed to list messages: {str(e)}")
    
    def read_message(self, message_id: str) -> Dict:
        """Read email using MCP server."""
        if not self.client:
            raise ValueError("Gmail MCP server not available")
        
        try:
            tools = self.client.list_tools()
            
            # Find read tool
            tool_name = None
            for name in ['read_email', 'get_email', 'read', 'get']:
                if name in tools:
                    tool_name = name
                    break
            
            if not tool_name:
                raise ValueError(f"No email read tool found. Available tools: {tools}")
            
            result = self.client.call_tool(tool_name, {'message_id': message_id})
            return result
        except Exception as e:
            logger.error(f"Failed to read email via MCP: {e}")
            raise ValueError(f"Failed to read message: {str(e)}")
    
    def __del__(self):
        """Cleanup MCP client on destruction."""
        if self.client:
            self.client.stop()

