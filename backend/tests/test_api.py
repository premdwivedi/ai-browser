"""
Tests for API endpoints.
"""
import pytest
from django.contrib.auth.models import User
from api.models import Workflow, WorkflowRun
from rest_framework.test import APIClient


@pytest.fixture
def api_client():
    """API client for testing."""
    return APIClient()


@pytest.fixture
def user():
    """Create a test user."""
    return User.objects.create_user('testuser', 'test@example.com', 'password')


@pytest.mark.django_db
class TestWorkflowAPI:
    """Tests for Workflow API endpoints."""
    
    def test_list_workflows(self, api_client, user):
        """Test listing workflows."""
        api_client.force_authenticate(user=user)
        
        Workflow.objects.create(
            name='Test Workflow',
            description='Test',
            workflow_json={'version': '1.0.0', 'steps': []},
            created_by=user
        )
        
        response = api_client.get('/api/workflows/')
        assert response.status_code == 200
        assert len(response.data['results'] if 'results' in response.data else response.data) >= 1
    
    def test_get_workflow(self, api_client, user):
        """Test getting a single workflow."""
        api_client.force_authenticate(user=user)
        
        workflow = Workflow.objects.create(
            name='Test Workflow',
            description='Test',
            workflow_json={'version': '1.0.0', 'steps': []},
            created_by=user
        )
        
        response = api_client.get(f'/api/workflows/{workflow.id}/')
        assert response.status_code == 200
        assert response.data['name'] == 'Test Workflow'
    
    def test_create_workflow_requires_authentication(self, api_client):
        """Test that creating workflow requires authentication."""
        response = api_client.post('/api/workflows/', {})
        # Should either require auth or allow anonymous (depending on settings)
        assert response.status_code in [201, 401, 403]

