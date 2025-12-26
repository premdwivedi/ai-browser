"""
Tests for workflow engine.
"""
import pytest
from workflow_engine.schema_validator import WorkflowSchemaValidator
from workflow_engine.workflow_executor import WorkflowExecutor
from api.models import Workflow
from django.contrib.auth.models import User


class TestWorkflowSchemaValidator:
    """Tests for WorkflowSchemaValidator."""
    
    def test_valid_workflow(self, sample_workflow_json):
        """Test validation of valid workflow."""
        validator = WorkflowSchemaValidator()
        is_valid, error = validator.validate(sample_workflow_json)
        assert is_valid
        assert error is None
    
    def test_missing_version(self):
        """Test validation fails when version is missing."""
        validator = WorkflowSchemaValidator()
        workflow = {'steps': []}
        is_valid, error = validator.validate(workflow)
        assert not is_valid
        assert 'version' in error
    
    def test_missing_steps(self):
        """Test validation fails when steps are missing."""
        validator = WorkflowSchemaValidator()
        workflow = {'version': '1.0.0'}
        is_valid, error = validator.validate(workflow)
        assert not is_valid
        assert 'steps' in error
    
    def test_invalid_step_type(self):
        """Test validation fails for invalid step type."""
        validator = WorkflowSchemaValidator()
        workflow = {
            'version': '1.0.0',
            'steps': [{'type': 'invalid_type'}]
        }
        is_valid, error = validator.validate(workflow)
        assert not is_valid
        assert 'invalid type' in error
    
    def test_click_step_validation(self):
        """Test click step requires position or snapshot."""
        validator = WorkflowSchemaValidator()
        workflow = {
            'version': '1.0.0',
            'steps': [{'type': 'click'}]
        }
        is_valid, error = validator.validate(workflow)
        assert not is_valid
        assert 'position' in error or 'snapshot' in error
    
    def test_type_step_validation(self):
        """Test type step requires text field."""
        validator = WorkflowSchemaValidator()
        workflow = {
            'version': '1.0.0',
            'steps': [{'type': 'type'}]
        }
        is_valid, error = validator.validate(workflow)
        assert not is_valid
        assert 'text' in error


class TestWorkflowExecutor:
    """Tests for WorkflowExecutor."""
    
    @pytest.mark.django_db
    def test_executor_initialization(self):
        """Test WorkflowExecutor initialization."""
        executor = WorkflowExecutor()
        assert executor.adapter_registry is not None
        # Browser Use runner may be None if not configured
        assert executor.browser_use_runner is not None or not executor.use_browser_use
    
    @pytest.mark.django_db
    def test_dry_run_execution(self, sample_workflow_json):
        """Test dry run execution."""
        user = User.objects.create_user('testuser', 'test@example.com', 'password')
        workflow = Workflow.objects.create(
            name='Test Workflow',
            description='Test',
            workflow_json=sample_workflow_json,
            created_by=user
        )
        
        executor = WorkflowExecutor()
        result = executor.execute(
            workflow=workflow,
            run_mode='dry_run',
            confirm_destructive=False,
            user=user
        )
        
        assert result['status'] in ['completed', 'failed']
        assert 'log' in result
    
    def test_destructive_action_detection(self):
        """Test detection of destructive actions."""
        executor = WorkflowExecutor()
        
        destructive_step = {
            'type': 'click',
            'semantics': {'action': 'send_email'}
        }
        
        assert executor._is_destructive_action(destructive_step)
        
        non_destructive_step = {
            'type': 'click',
            'semantics': {}
        }
        
        assert not executor._is_destructive_action(non_destructive_step)

