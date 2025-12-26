"""
Browser Use Event Streamer
Captures browser-use execution events and streams them to clients via Server-Sent Events
"""
import logging
import json
import queue
import threading
from typing import Optional, Dict, Any

logger = logging.getLogger(__name__)

class BrowserUseEventStreamer:
    """Streams browser-use execution events in real-time"""
    
    def __init__(self):
        self.event_queue = queue.Queue()
        self.active_streams = {}
        self.log_handler = None
        self.original_handlers = []
        
    def start_capturing(self, stream_id: str):
        """Start capturing events for a specific stream"""
        self.active_streams[stream_id] = {
            'queue': queue.Queue(),
            'step_count': 0,
            'current_step': None,
            'actions': []
        }
        
        # Set up custom log handler to capture browser-use logs
        self._setup_log_handler(stream_id)
        
    def stop_capturing(self, stream_id: str):
        """Stop capturing events for a specific stream"""
        if stream_id in self.active_streams:
            del self.active_streams[stream_id]
        self._remove_log_handler()
        
    def _setup_log_handler(self, stream_id: str):
        """Set up a custom log handler to capture browser-use service logs"""
        if self.log_handler:
            return
            
        class BrowserUseLogHandler(logging.Handler):
            def __init__(self, streamer_instance):
                super().__init__()
                self.streamer = streamer_instance
                self.setLevel(logging.INFO)
                
            def emit(self, record):
                try:
                    msg = self.format(record)
                    # Capture browser-use related logs
                    if any(keyword in record.name.lower() for keyword in ['browser_use', 'service', 'automation.browser_use']):
                        self.streamer._process_log_message(stream_id, msg, record)
                except Exception as e:
                    # Silently ignore errors to avoid recursion
                    pass
        
        self.log_handler = BrowserUseLogHandler(self)
        # Add to browser-use loggers - try multiple possible logger names
        logger_names = [
            'browser_use',
            'browser_use.service',
            'browser_use.browser',
            'browser_use.agent',
            'automation.browser_use_runner'  # Our own logger
        ]
        
        for logger_name in logger_names:
            try:
                logger_instance = logging.getLogger(logger_name)
                logger_instance.addHandler(self.log_handler)
                logger_instance.setLevel(logging.INFO)
                self.original_handlers.append((logger_instance, self.log_handler))
            except Exception as e:
                logger.warning(f"Could not add handler to {logger_name}: {e}")
        
    def _remove_log_handler(self):
        """Remove the custom log handler"""
        if self.log_handler:
            for logger_instance, handler in self.original_handlers:
                try:
                    logger_instance.removeHandler(handler)
                except Exception:
                    pass
            self.original_handlers = []
            self.log_handler = None
            
    def _process_log_message(self, stream_id: str, message: str, record: logging.LogRecord):
        """Process a log message and extract step information"""
        if stream_id not in self.active_streams:
            return
            
        stream_data = self.active_streams[stream_id]
        event = {
            'type': 'log',
            'message': message,
            'level': record.levelname,
            'timestamp': record.created
        }
        
        # Parse step information from browser-use logs
        if '📍 Step' in message:
            # Extract step number
            try:
                step_num = int(message.split('📍 Step')[1].split(':')[0].strip())
                stream_data['step_count'] = step_num
                stream_data['current_step'] = step_num
                event['type'] = 'step_start'
                event['step_number'] = step_num
            except:
                pass
                
        elif '▶️' in message:
            # Action being performed
            action_text = message.split('▶️')[1].strip() if '▶️' in message else message
            action_type = 'unknown'
            if 'navigate' in action_text.lower():
                action_type = 'navigate'
            elif 'click' in action_text.lower():
                action_type = 'click'
            elif 'input' in action_text.lower() or 'type' in action_text.lower():
                action_type = 'input'
            elif 'scroll' in action_text.lower():
                action_type = 'scroll'
            elif 'screenshot' in action_text.lower():
                action_type = 'screenshot'
            elif 'wait' in action_text.lower():
                action_type = 'wait'
            elif 'done' in action_text.lower():
                action_type = 'done'
                
            event['type'] = 'action'
            event['action'] = action_type
            event['action_text'] = action_text
            stream_data['actions'].append(action_type)
            
        elif '🎯 Next goal:' in message:
            event['type'] = 'goal'
            event['goal'] = message.split('🎯 Next goal:')[1].strip() if '🎯 Next goal:' in message else message
            
        elif '🧠 Memory:' in message:
            event['type'] = 'memory'
            event['memory'] = message.split('🧠 Memory:')[1].strip() if '🧠 Memory:' in message else message
            
        elif '👍 Eval:' in message or '❔ Eval:' in message or '⚠️ Eval:' in message:
            event['type'] = 'evaluation'
            eval_text = message.split('Eval:')[1].strip() if 'Eval:' in message else message
            event['evaluation'] = eval_text
            if '👍' in message:
                event['status'] = 'success'
            elif '❔' in message:
                event['status'] = 'uncertain'
            elif '⚠️' in message:
                event['status'] = 'warning'
                
        elif '✅ Task completed' in message or '📄 Final Result:' in message:
            event['type'] = 'task_complete'
            
        # Add to queue
        stream_data['queue'].put(event)
        
    def get_event(self, stream_id: str, timeout: float = 1.0) -> Optional[Dict[str, Any]]:
        """Get next event for a stream"""
        if stream_id not in self.active_streams:
            return None
            
        try:
            return self.active_streams[stream_id]['queue'].get(timeout=timeout)
        except queue.Empty:
            return None
            
    def get_stream_info(self, stream_id: str) -> Dict[str, Any]:
        """Get current stream information"""
        if stream_id not in self.active_streams:
            return {}
            
        stream_data = self.active_streams[stream_id]
        return {
            'step_count': stream_data['step_count'],
            'current_step': stream_data['current_step'],
            'actions': stream_data['actions']
        }

# Global instance
_event_streamer = BrowserUseEventStreamer()

def get_event_streamer() -> BrowserUseEventStreamer:
    """Get the global event streamer instance"""
    return _event_streamer

