"""
Tests for API adapters.
"""
import pytest
from automation.adapters.gmail.adapter import GmailAdapter
from automation.adapters.linkedin.adapter import LinkedInAdapter
from automation.adapters.registry import AdapterRegistry


class TestGmailAdapter:
    """Tests for GmailAdapter."""
    
    def test_adapter_initialization(self):
        """Test GmailAdapter initialization."""
        adapter = GmailAdapter()
        assert adapter.access_token is None
        assert adapter.service is None
    
    def test_is_authenticated_false_when_no_token(self):
        """Test authentication check when no token."""
        adapter = GmailAdapter()
        assert not adapter.is_authenticated()
    
    def test_get_authorization_url_requires_config(self):
        """Test that authorization URL requires OAuth config."""
        adapter = GmailAdapter()
        
        # Should raise error if OAuth credentials not configured
        with pytest.raises((ValueError, KeyError)):
            adapter.get_authorization_url()


class TestLinkedInAdapter:
    """Tests for LinkedInAdapter."""
    
    def test_adapter_initialization(self):
        """Test LinkedInAdapter initialization."""
        adapter = LinkedInAdapter()
        assert adapter.is_authenticated()  # UI automation always "authenticated"
    
    def test_create_post_shows_warning(self):
        """Test that create_post shows ToS warning."""
        adapter = LinkedInAdapter()
        result = adapter.create_post('Test post')
        assert 'warning' in result or 'not_implemented' in result.get('status', '')


class TestAdapterRegistry:
    """Tests for AdapterRegistry."""
    
    def test_get_gmail_adapter(self):
        """Test getting Gmail adapter."""
        registry = AdapterRegistry()
        adapter = registry.get_adapter('gmail')
        assert isinstance(adapter, GmailAdapter)
    
    def test_get_linkedin_adapter(self):
        """Test getting LinkedIn adapter."""
        registry = AdapterRegistry()
        adapter = registry.get_adapter('linkedin')
        assert isinstance(adapter, LinkedInAdapter)
    
    def test_get_unknown_adapter(self):
        """Test getting unknown adapter returns None."""
        registry = AdapterRegistry()
        adapter = registry.get_adapter('unknown_service')
        assert adapter is None

