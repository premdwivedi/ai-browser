"""
MCP (Model Context Protocol) client for communicating with MCP servers.
Supports stdio and HTTP transport methods.
"""
import json
import subprocess
import logging
import os
from typing import Dict, List, Optional, Any
from pathlib import Path

logger = logging.getLogger(__name__)


class MCPClient:
    """Client for communicating with MCP servers."""
    
    def __init__(self, server_name: str, command: str, args: List[str] = None, 
                 working_dir: Optional[str] = None, env: Optional[Dict[str, str]] = None):
        """
        Initialize MCP client.
        
        Args:
            server_name: Name of the MCP server (e.g., 'email', 'gmail')
            command: Command to run the MCP server (e.g., 'uv', 'python')
            args: Arguments for the command
            working_dir: Working directory for the server process
            env: Environment variables for the server process
        """
        self.server_name = server_name
        self.command = command
        self.args = args or []
        self.working_dir = working_dir
        self.env = env or {}
        self.process = None
        self._tools = {}
        self._resources = {}
        
    def start(self) -> bool:
        """Start the MCP server process."""
        try:
            # Merge environment variables
            env = os.environ.copy()
            env.update(self.env)
            
            # Start the server process
            self.process = subprocess.Popen(
                [self.command] + self.args,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd=self.working_dir,
                env=env,
                text=True,
                bufsize=0
            )
            
            # Initialize MCP protocol
            self._initialize()
            return True
        except Exception as e:
            logger.error(f"Failed to start MCP server {self.server_name}: {e}")
            return False
    
    def _initialize(self):
        """Initialize MCP protocol handshake."""
        try:
            # Send initialize request
            init_request = {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {
                        "tools": {}
                    },
                    "clientInfo": {
                        "name": "smart-agent",
                        "version": "1.0.0"
                    }
                }
            }
            
            self._send_request(init_request)
            response = self._read_response(timeout=10.0)
            
            if response and response.get('result'):
                # Store available tools and resources
                result = response['result']
                self._resources = result.get('resources', {})
                
                # Send initialized notification (required by MCP protocol)
                initialized_notification = {
                    "jsonrpc": "2.0",
                    "method": "notifications/initialized"
                }
                logger.debug("Sending initialized notification...")
                self._send_request(initialized_notification)
                
                # Wait a bit for server to be ready
                import time
                time.sleep(0.5)
                
                # Request tools list explicitly (claude-post requires this)
                logger.debug("Requesting tools list from MCP server...")
                self._request_tools_list()
                
                logger.info(f"MCP server {self.server_name} initialized. Tools: {list(self._tools.keys())}")
                return True
        except Exception as e:
            logger.error(f"Failed to initialize MCP server: {e}")
        return False
    
    def _send_request(self, request: Dict) -> None:
        """Send a JSON-RPC request to the MCP server."""
        if not self.process:
            raise RuntimeError("MCP server not started")
        
        request_str = json.dumps(request) + '\n'
        self.process.stdin.write(request_str)
        self.process.stdin.flush()
    
    def _read_response(self, timeout: float = 5.0) -> Optional[Dict]:
        """Read a JSON-RPC response from the MCP server."""
        if not self.process:
            return None
        
        try:
            import select
            import sys
            
            # For Windows, we'll use a simpler approach
            if sys.platform == 'win32':
                # Read line by line
                line = self.process.stdout.readline()
                if line:
                    return json.loads(line.strip())
            else:
                # Use select for Unix
                import select
                ready, _, _ = select.select([self.process.stdout], [], [], timeout)
                if ready:
                    line = self.process.stdout.readline()
                    if line:
                        return json.loads(line.strip())
        except Exception as e:
            logger.error(f"Failed to read MCP response: {e}")
        return None
    
    def call_tool(self, tool_name: str, arguments: Dict[str, Any]) -> Dict[str, Any]:
        """
        Call an MCP tool.
        
        Args:
            tool_name: Name of the tool to call
            arguments: Arguments for the tool
            
        Returns:
            Tool execution result
        """
        if not self.process:
            raise RuntimeError("MCP server not started")
        
        request = {
            "jsonrpc": "2.0",
            "id": self._get_next_id(),
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments
            }
        }
        
        logger.debug(f"Calling MCP tool: {tool_name} with arguments: {arguments}")
        self._send_request(request)
        response = self._read_response(timeout=30.0)  # Increase timeout for email sending
        
        if response and 'result' in response:
            result = response['result']
            logger.debug(f"MCP tool {tool_name} returned: {result}")
            # claude-post returns content as list of TextContent objects
            # Extract the actual content
            if isinstance(result, dict) and 'content' in result:
                return result['content']
            return result
        elif response and 'error' in response:
            error = response['error']
            error_msg = error.get('message', 'Unknown error')
            logger.error(f"MCP tool {tool_name} error: {error_msg}")
            raise RuntimeError(f"MCP tool error: {error_msg}")
        else:
            logger.error(f"Invalid response from MCP server for tool {tool_name}: {response}")
            raise RuntimeError(f"Invalid response from MCP server: {response}")
    
    def _request_tools_list(self):
        """Request tools list from MCP server."""
        try:
            request = {
                "jsonrpc": "2.0",
                "id": self._get_next_id(),
                "method": "tools/list",
                "params": {}
            }
            logger.debug(f"Sending tools/list request: {request}")
            self._send_request(request)
            response = self._read_response(timeout=10.0)
            
            logger.debug(f"Tools list response: {response}")
            
            if response and 'result' in response:
                tools = response['result'].get('tools', [])
                logger.debug(f"Raw tools from response: {tools}")
                
                # Convert list of tool objects to dict
                if isinstance(tools, list):
                    self._tools = {}
                    for tool in tools:
                        if isinstance(tool, dict):
                            tool_name = tool.get('name', '')
                            if tool_name:
                                self._tools[tool_name] = tool
                        elif isinstance(tool, str):
                            # Sometimes tools are just strings
                            self._tools[tool] = {}
                    logger.info(f"Parsed {len(self._tools)} tools: {list(self._tools.keys())}")
                elif isinstance(tools, dict):
                    self._tools = tools
                    logger.info(f"Tools as dict: {list(self._tools.keys())}")
                else:
                    logger.warning(f"Unexpected tools format: {type(tools)} - {tools}")
            elif response and 'error' in response:
                error = response['error']
                logger.error(f"Error getting tools list: {error}")
            else:
                logger.warning(f"Unexpected response format: {response}")
        except Exception as e:
            logger.error(f"Failed to request tools list: {e}", exc_info=True)
    
    def list_tools(self) -> List[str]:
        """List available tools from the MCP server."""
        # If tools dict is empty, try to request them
        if not self._tools:
            self._request_tools_list()
        return list(self._tools.keys())
    
    def stop(self):
        """Stop the MCP server process."""
        if self.process:
            try:
                self.process.terminate()
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
            except Exception as e:
                logger.error(f"Error stopping MCP server: {e}")
            finally:
                self.process = None
    
    def _get_next_id(self) -> int:
        """Get next request ID."""
        if not hasattr(self, '_request_id'):
            self._request_id = 0
        self._request_id += 1
        return self._request_id


class MCPClientManager:
    """Manages multiple MCP client connections."""
    
    def __init__(self):
        self.clients: Dict[str, MCPClient] = {}
        self.config: Dict[str, Dict] = {}
    
    def register_server(self, name: str, config: Dict):
        """
        Register an MCP server configuration.
        
        Args:
            name: Server name (e.g., 'email', 'gmail')
            config: Server configuration dict with:
                - command: Command to run
                - args: Command arguments
                - working_dir: Working directory
                - env: Environment variables
        """
        self.config[name] = config
    
    def get_client(self, name: str) -> Optional[MCPClient]:
        """Get or create an MCP client for the given server."""
        if name not in self.clients:
            if name not in self.config:
                logger.warning(f"MCP server {name} not configured")
                return None
            
            config = self.config[name]
            client = MCPClient(
                server_name=name,
                command=config['command'],
                args=config.get('args', []),
                working_dir=config.get('working_dir'),
                env=config.get('env', {})
            )
            
            if client.start():
                self.clients[name] = client
            else:
                logger.error(f"Failed to start MCP server {name}")
                return None
        
        return self.clients[name]
    
    def stop_all(self):
        """Stop all MCP clients."""
        for client in self.clients.values():
            client.stop()
        self.clients.clear()

