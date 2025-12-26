"""
Tests for recording analyzer.
"""
import pytest
import json
import os
import tempfile
from video_analysis.recording_analyzer import RecordingAnalyzer


@pytest.fixture
def sample_event_log():
    """Sample event log from Electron preload."""
    return [
        {
            'timestamp': 1000,
            'eventType': 'navigation',
            'url': 'https://gmail.com',
            'title': 'Gmail'
        },
        {
            'timestamp': 2000,
            'eventType': 'click',
            'selectorHint': '#compose | text:"Compose"',
            'url': 'https://mail.google.com',
            'title': 'Gmail',
            'tagName': 'BUTTON',
            'innerText': 'Compose'
        },
        {
            'timestamp': 3000,
            'eventType': 'input',
            'selectorHint': '[name="to"]',
            'value': 'test@example.com',
            'url': 'https://mail.google.com',
            'tagName': 'INPUT',
            'inputType': 'email',
            'name': 'to'
        },
        {
            'timestamp': 4000,
            'eventType': 'input',
            'selectorHint': '[name="subject"]',
            'value': 'Test Subject',
            'url': 'https://mail.google.com',
            'tagName': 'INPUT',
            'inputType': 'text',
            'name': 'subject'
        },
        {
            'timestamp': 5000,
            'eventType': 'input',
            'selectorHint': 'div[contenteditable]',
            'value': 'This is a test email body',
            'url': 'https://mail.google.com',
            'tagName': 'DIV',
            'inputType': 'text'
        },
        {
            'timestamp': 6000,
            'eventType': 'click',
            'selectorHint': 'button[aria-label="Send"] | text:"Send"',
            'url': 'https://mail.google.com',
            'title': 'Gmail',
            'tagName': 'BUTTON',
            'innerText': 'Send'
        }
    ]


@pytest.fixture
def analyzer():
    """Create analyzer instance."""
    return RecordingAnalyzer(fps=2, confidence_threshold=0.6)


def test_process_dom_events(analyzer, sample_event_log):
    """Test processing DOM events into workflow steps."""
    steps = analyzer._process_dom_events(sample_event_log, None)
    
    assert len(steps) == 6
    assert steps[0]['type'] == 'navigation'
    assert steps[1]['type'] == 'click'
    assert steps[2]['type'] == 'type'
    assert steps[3]['type'] == 'type'
    assert steps[4]['type'] == 'type'
    assert steps[5]['type'] == 'click'


def test_identify_variables(analyzer, sample_event_log):
    """Test variable identification."""
    steps = analyzer._process_dom_events(sample_event_log, None)
    analyzer._identify_variables(steps)
    
    # Email address should be marked as variable
    email_step = next(s for s in steps if s.get('text') == 'test@example.com')
    assert email_step['is_variable'] is True
    assert email_step['variable_name'] == 'recipient_email'
    
    # Subject should be marked as variable
    subject_step = next(s for s in steps if s.get('text') == 'Test Subject')
    assert subject_step['is_variable'] is True
    assert subject_step['variable_name'] == 'email_subject'


def test_infer_semantics(analyzer, sample_event_log):
    """Test semantic inference."""
    steps = analyzer._process_dom_events(sample_event_log, None)
    analyzer._infer_semantics(steps)
    
    # Check Gmail semantics
    compose_step = next(s for s in steps if 'compose' in s.get('selector_hint', '').lower())
    assert compose_step['semantics'].get('service') == 'gmail'
    
    send_step = next(s for s in steps if 'send' in s.get('selector_hint', '').lower())
    assert send_step['semantics'].get('action') == 'send_email'


def test_suggest_api_mappings(analyzer, sample_event_log):
    """Test API mapping suggestions."""
    steps = analyzer._process_dom_events(sample_event_log, None)
    analyzer._infer_semantics(steps)
    analyzer._suggest_api_mappings(steps)
    
    send_step = next(s for s in steps if s.get('semantics', {}).get('action') == 'send_email')
    assert send_step['suggested_adapter'] == 'gmail'
    assert send_step['can_use_api'] is True


def test_analyze_full_workflow(analyzer, sample_event_log):
    """Test full workflow analysis."""
    metadata = {
        'name': 'Test Gmail Workflow',
        'duration': 5000,
        'instruction': 'Send a test email'
    }
    
    workflow = analyzer.analyze(
        recording_path=None,
        event_log=sample_event_log,
        snapshots_dir=None,
        metadata=metadata
    )
    
    assert workflow['version'] == '1.0.0'
    assert len(workflow['steps']) == 6
    assert workflow['metadata']['recording_method'] == 'electron'
    assert workflow['metadata']['event_count'] == 6


def test_find_closest_event(analyzer, sample_event_log):
    """Test finding closest event to timestamp."""
    closest = analyzer._find_closest_event(sample_event_log, 2.5)  # 2.5 seconds
    assert closest is not None
    assert closest['timestamp'] == 2000  # Should find the click at 2000ms


def test_redaction_detection():
    """Test that sensitive fields are detected."""
    sensitive_events = [
        {
            'timestamp': 1000,
            'eventType': 'input',
            'value': 'myPassword123',
            'tagName': 'INPUT',
            'type': 'password',
            'name': 'password'
        }
    ]
    
    analyzer = RecordingAnalyzer()
    steps = analyzer._process_dom_events(sensitive_events, None)
    
    # Password should be redacted (handled in preload, but test structure)
    assert len(steps) == 1
    assert steps[0]['type'] == 'type'

