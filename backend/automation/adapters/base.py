"""
Base adapter interface for service integrations.
"""
from abc import ABC, abstractmethod
from typing import Dict, Optional


class BaseAdapter(ABC):
    """Base class for all service adapters."""
    
    def __init__(self, access_token: Optional[str] = None):
        self.access_token = access_token
    
    @abstractmethod
    def is_authenticated(self) -> bool:
        """Check if adapter is authenticated."""
        pass
    
    @abstractmethod
    def authenticate(self, **kwargs) -> bool:
        """Authenticate with the service."""
        pass
    
    def get_authorization_url(self) -> str:
        """Get OAuth authorization URL."""
        raise NotImplementedError("Adapter does not support OAuth")
    
    def exchange_code_for_tokens(self, code: str) -> Dict:
        """Exchange authorization code for tokens."""
        raise NotImplementedError("Adapter does not support OAuth")

