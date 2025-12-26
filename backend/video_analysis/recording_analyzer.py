"""
⚠️ DEPRECATED: Video analysis is not used in the current workflow recording flow.
Recording now happens in Electron via recorder-inject.js which captures DOM events directly.
This module is kept for potential future use or for processing pre-recorded videos.

Analyzes recordings combining video and DOM event log.
"""
import cv2
import numpy as np
import pytesseract
from typing import List, Dict, Tuple, Optional, Any
import os
import json
from datetime import datetime
from .video_processor import VideoProcessor


class RecordingAnalyzer:
    """Analyzes recordings with both video and DOM events."""
    
    def __init__(self, fps: int = 2, confidence_threshold: float = 0.6):
        self.fps = fps
        self.confidence_threshold = confidence_threshold
        self.video_processor = VideoProcessor(fps=fps, confidence_threshold=confidence_threshold)
    
    def analyze(
        self,
        recording_path: Optional[str],
        event_log: List[Dict[str, Any]],
        snapshots_dir: Optional[str],
        metadata: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Analyze recording combining video and DOM events.
        
        Args:
            recording_path: Path to video file (optional)
            event_log: List of DOM events from preload script
            snapshots_dir: Directory containing snapshot images
            metadata: Recording metadata
        
        Returns:
            Workflow JSON structure
        """
        steps = []
        
        # Process DOM events (primary source)
        dom_steps = self._process_dom_events(event_log, snapshots_dir)
        steps.extend(dom_steps)
        
        # If video available, use it to enhance/validate steps
        if recording_path and os.path.exists(recording_path):
            video_steps = self._process_video(recording_path, event_log)
            # Merge video insights with DOM steps
            steps = self._merge_steps(dom_steps, video_steps)
        
        # Infer semantics and variables
        self._infer_semantics(steps)
        self._identify_variables(steps)
        self._suggest_api_mappings(steps)
        
        # Build workflow
        workflow = {
            'version': '1.0.0',
            'instruction': metadata.get('instruction', ''),
            'metadata': {
                'recording_method': 'electron',
                'event_count': len(event_log),
                'step_count': len(steps),
                'duration': metadata.get('duration', 0),
                **metadata
            },
            'steps': steps,
            'created_at': datetime.now().isoformat()
        }
        
        return workflow
    
    def _process_dom_events(
        self,
        event_log: List[Dict[str, Any]],
        snapshots_dir: Optional[str]
    ) -> List[Dict[str, Any]]:
        """Process DOM events into workflow steps."""
        steps = []
        
        for event in event_log:
            event_type = event.get('eventType')
            timestamp = event.get('timestamp', 0) / 1000  # Convert to seconds
            
            if event_type == 'click':
                step = {
                    'type': 'click',
                    'timestamp': timestamp,
                    'confidence': 0.95,  # DOM events are high confidence
                    'selector_hint': event.get('selectorHint', ''),
                    'url': event.get('url', ''),
                    'title': event.get('title', ''),
                    'element': {
                        'tag': event.get('tagName', ''),
                        'text': event.get('innerText', '')[:100],
                        'id': event.get('id', ''),
                        'className': event.get('className', '')
                    },
                    'snapshot_path': self._find_snapshot_for_timestamp(snapshots_dir, timestamp),
                    'semantics': {},
                    'suggested_adapter': None
                }
                steps.append(step)
            
            elif event_type == 'input':
                # Skip typing actions - we only record operations (clicks, navigation)
                # Typing will be handled via variables in workflow execution
                continue
            
            elif event_type == 'focus':
                # Focus on input fields - create placeholder step for variable input
                # Event data comes from captureEvent which includes selectorHint at top level
                tag = event.get('tagName', '').lower()
                input_type = event.get('inputType', '')
                name = event.get('name', '')
                aria_label = event.get('ariaLabel', '').lower() if event.get('ariaLabel') else ''
                selector_hint = event.get('selectorHint', '')
                
                # Only create variable steps for actual input fields
                # Check if it's an input field or contenteditable element
                is_input_field = tag in ['input', 'textarea']
                is_contenteditable = (event.get('isContentEditable') or 
                                     event.get('contentEditable') == 'true' or
                                     'contenteditable' in selector_hint.lower())
                
                if is_input_field or is_contenteditable:
                    # Determine variable type based on field characteristics
                    variable_name = None
                    variable_label = None
                    
                    # Gmail-specific detection
                    if 'gmail.com' in event.get('url', '').lower() or 'mail.google.com' in event.get('url', '').lower():
                        # Body field detection FIRST (most specific) - Gmail body is contenteditable div
                        # Check for "Message Body" aria-label or contenteditable div
                        if (is_contenteditable and tag == 'div') or \
                           ('message body' in aria_label) or \
                           ('message body' in selector_hint.lower()) or \
                           (tag == 'div' and ('contenteditable' in selector_hint.lower() or 
                                             'aria-label' in selector_hint.lower())):
                            variable_name = 'email_body'
                            variable_label = 'Email Body'
                        # To/recipient field
                        elif ('to' in aria_label or 'recipient' in aria_label or 
                            'to' in selector_hint.lower() or 'recipient' in selector_hint.lower() or
                            name.lower() == 'to'):
                            variable_name = 'recipient_email'
                            variable_label = 'Recipient Email'
                        # Subject field
                        elif ('subject' in aria_label or 'subject' in name.lower() or 
                               'subject' in selector_hint.lower() or
                               name.lower() == 'subjectbox'):
                            variable_name = 'email_subject'
                            variable_label = 'Email Subject'
                        # Fallback: If it's a contenteditable or textarea in Gmail compose, assume body
                        elif (is_contenteditable or tag == 'textarea') and not variable_name:
                            variable_name = 'email_body'
                            variable_label = 'Email Body'
                    
                    # Generic email field detection
                    if not variable_name and input_type == 'email':
                        variable_name = 'recipient_email'
                        variable_label = 'Recipient Email'
                    
                    # Generic text input (if no specific match)
                    if not variable_name and tag in ['input', 'textarea']:
                        variable_name = 'text_input'
                        variable_label = 'Text Input'
                    
                    # Create placeholder step for variable input
                    if variable_name:
                        step = {
                            'type': 'type',  # Keep as type step for variable substitution
                            'timestamp': timestamp,
                            'confidence': 0.8,
                            'selector_hint': selector_hint,
                            'text': '',  # Empty - will be filled by variable
                            'url': event.get('url', ''),
                            'element': {
                                'tag': tag,
                                'type': input_type,
                                'name': name,
                                'placeholder': event.get('placeholder', ''),
                                'aria-label': aria_label
                            },
                            'is_variable': True,
                            'variable_name': variable_name,
                            'variable_label': variable_label,
                            'variable_type': 'email' if variable_name == 'recipient_email' else 'text',
                            'snapshot_path': self._find_snapshot_for_timestamp(snapshots_dir, timestamp),
                            'semantics': {
                                'action': 'enter_' + variable_name,
                                'service': 'gmail' if 'gmail.com' in event.get('url', '').lower() else None
                            },
                            'suggested_adapter': None
                        }
                        steps.append(step)
            
            elif event_type == 'submit':
                step = {
                    'type': 'submit',
                    'timestamp': timestamp,
                    'confidence': 0.95,
                    'selector_hint': event.get('selectorHint', ''),
                    'url': event.get('url', ''),
                    'action': event.get('action', ''),
                    'method': event.get('method', ''),
                    'snapshot_path': self._find_snapshot_for_timestamp(snapshots_dir, timestamp),
                    'semantics': {},
                    'suggested_adapter': None
                }
                steps.append(step)
            
            elif event_type == 'navigation':
                step = {
                    'type': 'navigate',
                    'timestamp': timestamp,
                    'confidence': 1.0,
                    'url': event.get('url', ''),
                    'title': event.get('title', ''),
                    'snapshot_path': self._find_snapshot_for_timestamp(snapshots_dir, timestamp),
                    'semantics': {},
                    'suggested_adapter': None
                }
                steps.append(step)
        
        return steps
    
    def _process_video(
        self,
        video_path: str,
        event_log: List[Dict[str, Any]]
    ) -> List[Dict[str, Any]]:
        """Process video to enhance/validate DOM events."""
        # Extract frames
        frames = self.video_processor._extract_frames(video_path)
        
        # Correlate frames with events
        video_insights = []
        
        for i, frame in enumerate(frames):
            frame_time = i / self.fps
            
            # Find closest event
            closest_event = self._find_closest_event(event_log, frame_time)
            
            if closest_event:
                # Use video to enhance event data
                cursor_pos = self.video_processor._detect_cursor(frame)
                if cursor_pos:
                    video_insights.append({
                        'timestamp': frame_time,
                        'cursor_position': cursor_pos,
                        'event_timestamp': closest_event.get('timestamp', 0) / 1000
                    })
        
        return video_insights
    
    def _merge_steps(
        self,
        dom_steps: List[Dict[str, Any]],
        video_insights: List[Dict[str, Any]]
    ) -> List[Dict[str, Any]]:
        """Merge DOM steps with video insights."""
        # Enhance DOM steps with video data
        for step in dom_steps:
            timestamp = step.get('timestamp', 0)
            
            # Find matching video insight
            for insight in video_insights:
                if abs(insight['timestamp'] - timestamp) < 0.5:  # Within 0.5 seconds
                    if 'cursor_position' in insight:
                        step['position'] = insight['cursor_position']
                    break
        
        return dom_steps
    
    def _find_snapshot_for_timestamp(
        self,
        snapshots_dir: Optional[str],
        timestamp: float
    ) -> Optional[str]:
        """Find snapshot image closest to timestamp."""
        if not snapshots_dir or not os.path.exists(snapshots_dir):
            return None
        
        # Look for snapshot files
        snapshot_files = [f for f in os.listdir(snapshots_dir) if f.endswith('.png')]
        
        if not snapshot_files:
            return None
        
        # Find closest by filename (assuming timestamp in name) or use first
        # In production, would match by actual timestamp metadata
        if snapshot_files:
            return os.path.join(snapshots_dir, snapshot_files[0])
        
        return None
    
    def _find_closest_event(
        self,
        event_log: List[Dict[str, Any]],
        target_time: float
    ) -> Optional[Dict[str, Any]]:
        """Find event closest to target timestamp."""
        if not event_log:
            return None
        
        target_ms = target_time * 1000
        closest = None
        min_diff = float('inf')
        
        for event in event_log:
            event_time = event.get('timestamp', 0)
            diff = abs(event_time - target_ms)
            if diff < min_diff:
                min_diff = diff
                closest = event
        
        return closest if min_diff < 2000 else None  # Within 2 seconds
    
    def _infer_semantics(self, steps: List[Dict[str, Any]]) -> None:
        """Infer semantic meaning from steps."""
        for step in steps:
            semantics = step.get('semantics', {})
            url = step.get('url', '').lower()
            text = step.get('text', '').lower()
            selector = step.get('selector_hint', '').lower()
            element = step.get('element', {})
            
            # Gmail semantics
            if 'gmail.com' in url or 'mail.google.com' in url:
                if step.get('type') == 'click' and ('compose' in text or 'compose' in selector):
                    semantics['action'] = 'compose_email'
                    semantics['service'] = 'gmail'
                elif step.get('type') == 'click' and 'send' in text:
                    semantics['action'] = 'send_email'
                    semantics['service'] = 'gmail'
                elif step.get('type') == 'type' and '@' in step.get('text', ''):
                    semantics['action'] = 'enter_recipient'
                    semantics['service'] = 'gmail'
            
            # LinkedIn semantics
            elif 'linkedin.com' in url:
                if step.get('type') == 'click' and ('post' in text or 'share' in selector):
                    semantics['action'] = 'create_post'
                    semantics['service'] = 'linkedin'
                elif step.get('type') == 'click' and 'message' in text:
                    semantics['action'] = 'send_message'
                    semantics['service'] = 'linkedin'
            
            step['semantics'] = semantics
    
    def _identify_variables(self, steps: List[Dict[str, Any]]) -> None:
        """Identify variables vs constants."""
        for step in steps:
            if step.get('type') == 'type':
                # If already marked as variable from focus event, keep it
                if step.get('is_variable'):
                    continue
                
                text = step.get('text', '')
                selector = step.get('selector_hint', '').lower()
                element = step.get('element', {})
                
                # Email addresses
                if '@' in text and '.' in text:
                    step['is_variable'] = True
                    step['variable_name'] = 'recipient_email'
                    step['variable_label'] = 'Recipient Email'
                
                # Subject fields
                elif 'subject' in selector or element.get('name', '').lower() == 'subject':
                    step['is_variable'] = True
                    step['variable_name'] = 'email_subject'
                    step['variable_label'] = 'Email Subject'
                
                # Body/content (long text)
                elif len(text) > 50 or element.get('tag', '').lower() in ['textarea', 'div']:
                    step['is_variable'] = True
                    step['variable_name'] = 'email_body'
                    step['variable_label'] = 'Email Body'
                
                # Short button text = constant
                elif len(text) < 10 and text.lower() in ['send', 'submit', 'post', 'next']:
                    step['is_variable'] = False
    
    def _suggest_api_mappings(self, steps: List[Dict[str, Any]]) -> None:
        """Suggest API adapters for steps."""
        for step in steps:
            semantics = step.get('semantics', {})
            service = semantics.get('service')
            action = semantics.get('action')
            
            if service == 'gmail' and action in ['send_email', 'compose_email']:
                step['suggested_adapter'] = 'gmail'
                step['suggested_api_method'] = 'send_message' if action == 'send_email' else 'compose'
            
            elif service == 'linkedin' and action == 'create_post':
                step['suggested_adapter'] = 'linkedin'
                step['suggested_api_method'] = 'create_post'
            
            # Mark if step can use API vs UI
            if step.get('suggested_adapter'):
                step['can_use_api'] = True
            else:
                step['can_use_api'] = False

