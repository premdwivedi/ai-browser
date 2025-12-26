"""
Adapter registry for managing service adapters.
"""
from typing import Dict, Optional, Type
from django.contrib.auth.models import User
from .base import BaseAdapter
from .gmail.adapter import GmailAdapter
from .linkedin.adapter import LinkedInAdapter
from automation.utils.encryption import decrypt_token
from api.models import Integration


class AdapterRegistry:
    """Registry for service adapters."""
    
    _adapters: Dict[str, Type[BaseAdapter]] = {
        'gmail': GmailAdapter,
        'linkedin': LinkedInAdapter,
    }
    
    def get_adapter(self, service: str, user: Optional[User] = None) -> Optional[BaseAdapter]:
        """
        Get an adapter instance for a service.
        
        Args:
            service: Service name (e.g., 'gmail', 'linkedin')
            user: User to get tokens for
        
        Returns:
            Adapter instance or None
        """
        adapter_class = self._adapters.get(service)
        if not adapter_class:
            return None
        
        # Get access token if user provided
        access_token = None
        sandbox_mode = True  # Default to sandbox for safety
        if user:
            try:
                integration = Integration.objects.get(user=user, service=service, is_active=True)
                access_token = decrypt_token(integration.access_token_encrypted)
                sandbox_mode = False  # User has integration, disable sandbox
            except Integration.DoesNotExist:
                pass
        
        # For Gmail adapter, pass sandbox_mode
        if service == 'gmail':
            return adapter_class(access_token=access_token, sandbox_mode=sandbox_mode)
        
        return adapter_class(access_token=access_token)
    
    def register_adapter(self, service: str, adapter_class: Type[BaseAdapter]) -> None:
        """Register a new adapter."""
        self._adapters[service] = adapter_class

