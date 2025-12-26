"""
Workflow JSON schema validator.
"""
from typing import Dict, List, Optional, Tuple
import json


class WorkflowSchemaValidator:
    """Validates workflow JSON against schema."""
    
    REQUIRED_FIELDS = ['version', 'steps']
    VALID_STEP_TYPES = [
        'click', 'type', 'wait', 'scroll',
        'api_call', 'conditional', 'loop'
    ]
    
    def validate(self, workflow_json: Dict) -> Tuple[bool, Optional[str]]:
        """
        Validate workflow JSON.
        
        Returns:
            (is_valid, error_message)
        """
        # Check required fields
        for field in self.REQUIRED_FIELDS:
            if field not in workflow_json:
                return False, f"Missing required field: {field}"
        
        # Validate steps
        steps = workflow_json.get('steps', [])
        if not isinstance(steps, list):
            return False, "Steps must be a list"
        
        for i, step in enumerate(steps):
            is_valid, error = self._validate_step(step, i)
            if not is_valid:
                return False, error
        
        return True, None
    
    def _validate_step(self, step: Dict, index: int) -> Tuple[bool, Optional[str]]:
        """Validate a single step."""
        if not isinstance(step, dict):
            return False, f"Step {index} must be a dictionary"
        
        step_type = step.get('type')
        if not step_type:
            return False, f"Step {index} missing 'type' field"
        
        if step_type not in self.VALID_STEP_TYPES:
            return False, f"Step {index} has invalid type: {step_type}"
        
        # Type-specific validation
        if step_type == 'click':
            if 'position' not in step and 'snapshot' not in step:
                return False, f"Step {index} (click) must have 'position' or 'snapshot'"
        
        elif step_type == 'type':
            if 'text' not in step:
                return False, f"Step {index} (type) must have 'text' field"
        
        elif step_type == 'wait':
            if 'duration' not in step:
                return False, f"Step {index} (wait) must have 'duration' field"
        
        elif step_type == 'api_call':
            if 'service' not in step or 'method' not in step:
                return False, f"Step {index} (api_call) must have 'service' and 'method' fields"
        
        elif step_type == 'conditional':
            if 'condition' not in step:
                return False, f"Step {index} (conditional) must have 'condition' field"
        
        elif step_type == 'loop':
            if 'steps' not in step:
                return False, f"Step {index} (loop) must have 'steps' field"
        
        return True, None

