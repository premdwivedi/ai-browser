"""
Integration tests for recording → analysis → workflow flow.
"""
import pytest
import json
import tempfile
import os
from django.test import TestCase
from django.contrib.auth.models import User
from api.models import Recording, Workflow
from video_analysis.recording_analyzer import RecordingAnalyzer


class RecordingIntegrationTest(TestCase):
    """Integration test for full recording flow."""
    
    def setUp(self):
        """Set up test data."""
        self.user = User.objects.create_user(
            username='testuser',
            email='test@example.com',
            password='testpass123'
        )
        self.analyzer = RecordingAnalyzer(fps=2, confidence_threshold=0.6)
    
    def test_recording_to_workflow_flow(self):
        """Test complete flow: recording → analysis → workflow."""
        # Sample event log (simulating Electron recording)
        event_log = [
            {
                'timestamp': 0,
                'eventType': 'navigation',
                'url': 'https://gmail.com',
                'title': 'Gmail'
            },
            {
                'timestamp': 1000,
                'eventType': 'click',
                'selectorHint': '#compose',
                'url': 'https://mail.google.com',
                'tagName': 'BUTTON',
                'innerText': 'Compose'
            },
            {
                'timestamp': 2000,
                'eventType': 'input',
                'selectorHint': '[name="to"]',
                'value': 'recipient@example.com',
                'tagName': 'INPUT',
                'name': 'to'
            },
            {
                'timestamp': 3000,
                'eventType': 'input',
                'selectorHint': '[name="subject"]',
                'value': 'Test Email',
                'tagName': 'INPUT',
                'name': 'subject'
            },
            {
                'timestamp': 4000,
                'eventType': 'input',
                'selectorHint': 'div[contenteditable]',
                'value': 'This is the email body',
                'tagName': 'DIV'
            },
            {
                'timestamp': 5000,
                'eventType': 'click',
                'selectorHint': 'button[aria-label="Send"]',
                'url': 'https://mail.google.com',
                'tagName': 'BUTTON',
                'innerText': 'Send'
            }
        ]
        
        metadata = {
            'name': 'Gmail Send Workflow',
            'duration': 5000,
            'instruction': 'Send an email via Gmail'
        }
        
        # Analyze recording
        workflow_data = self.analyzer.analyze(
            recording_path=None,  # No video for this test
            event_log=event_log,
            snapshots_dir=None,
            metadata=metadata
        )
        
        # Verify workflow structure
        assert workflow_data['version'] == '1.0.0'
        assert len(workflow_data['steps']) == 6
        assert workflow_data['metadata']['recording_method'] == 'electron'
        
        # Verify steps
        steps = workflow_data['steps']
        assert steps[0]['type'] == 'navigate'
        assert steps[1]['type'] == 'click'
        assert steps[2]['type'] == 'type'
        assert steps[3]['type'] == 'type'
        assert steps[4]['type'] == 'type'
        assert steps[5]['type'] == 'click'
        
        # Verify variable detection
        email_step = next(s for s in steps if s.get('text') == 'recipient@example.com')
        assert email_step['is_variable'] is True
        assert email_step['variable_name'] == 'recipient_email'
        
        subject_step = next(s for s in steps if s.get('text') == 'Test Email')
        assert subject_step['is_variable'] is True
        assert subject_step['variable_name'] == 'email_subject'
        
        # Verify API suggestions
        send_step = next(s for s in steps if s.get('semantics', {}).get('action') == 'send_email')
        assert send_step['suggested_adapter'] == 'gmail'
        assert send_step['can_use_api'] is True
        
        # Create workflow in database
        workflow = Workflow.objects.create(
            name=metadata['name'],
            description='Test workflow',
            workflow_json=workflow_data,
            created_by=self.user
        )
        
        assert workflow.id is not None
        assert len(workflow.workflow_json['steps']) == 6
        
        # Verify workflow can be retrieved
        retrieved = Workflow.objects.get(id=workflow.id)
        assert retrieved.name == metadata['name']
        assert retrieved.workflow_json['version'] == '1.0.0'

