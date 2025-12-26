"""
⚠️ DEPRECATED: Video processing is not used in the current workflow recording flow.
Recording now happens in Electron via recorder-inject.js which captures DOM events directly.
This module is kept for potential future use or for processing pre-recorded videos.

Video processing module for extracting frames and analyzing actions.
"""
import cv2
import numpy as np
import pytesseract
from typing import List, Dict, Tuple, Optional
import os
import sys
from datetime import datetime

# Windows Tesseract path configuration
if sys.platform == 'win32':
    # Default Windows installation path
    default_tesseract_path = r'C:\Program Files\Tesseract-OCR\tesseract.exe'
    if os.path.exists(default_tesseract_path):
        pytesseract.pytesseract.tesseract_cmd = default_tesseract_path
    # Alternative common paths
    elif os.path.exists(r'C:\Program Files (x86)\Tesseract-OCR\tesseract.exe'):
        pytesseract.pytesseract.tesseract_cmd = r'C:\Program Files (x86)\Tesseract-OCR\tesseract.exe'


class VideoProcessor:
    """Processes video files to extract workflow steps."""
    
    def __init__(self, fps: int = 2, confidence_threshold: float = 0.6):
        self.fps = fps
        self.confidence_threshold = confidence_threshold
        self.metadata = {}
        self.frames = []
        self.cursor_positions = []
        
    def process_video(self, video_path: str, instruction: str = '') -> Dict:
        """
        Main entry point for video processing.
        Returns a workflow JSON structure.
        """
        if not os.path.exists(video_path):
            raise FileNotFoundError(f"Video file not found: {video_path}")
        
        # Extract frames
        self.frames = self._extract_frames(video_path)
        
        # Detect cursor and actions
        actions = self._detect_actions()
        
        # Build workflow JSON
        workflow = {
            'version': '1.0.0',
            'instruction': instruction,
            'metadata': self.metadata,
            'steps': actions,
            'created_at': datetime.now().isoformat()
        }
        
        return workflow
    
    def _extract_frames(self, video_path: str) -> List[np.ndarray]:
        """Extract frames from video at specified FPS."""
        cap = cv2.VideoCapture(video_path)
        
        if not cap.isOpened():
            raise ValueError(f"Could not open video: {video_path}")
        
        # Get video properties
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        original_fps = cap.get(cv2.CAP_PROP_FPS)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        duration = total_frames / original_fps if original_fps > 0 else 0
        
        self.metadata = {
            'total_frames': total_frames,
            'original_fps': original_fps,
            'extraction_fps': self.fps,
            'width': width,
            'height': height,
            'duration': duration
        }
        
        frames = []
        frame_interval = int(original_fps / self.fps) if original_fps > 0 else 1
        frame_count = 0
        
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            
            if frame_count % frame_interval == 0:
                frames.append(frame.copy())
            
            frame_count += 1
        
        cap.release()
        return frames
    
    def _detect_actions(self) -> List[Dict]:
        """Detect actions from frame sequence."""
        actions = []
        
        if len(self.frames) < 2:
            return actions
        
        prev_frame = self.frames[0]
        prev_cursor = self._detect_cursor(prev_frame)
        
        for i in range(1, len(self.frames)):
            current_frame = self.frames[i]
            current_cursor = self._detect_cursor(current_frame)
            
            # Detect frame differences
            diff = self._frame_diff(prev_frame, current_frame)
            
            # Infer action type
            action = self._infer_action(
                prev_frame, current_frame,
                prev_cursor, current_cursor,
                diff, i
            )
            
            if action:
                actions.append(action)
            
            prev_frame = current_frame
            prev_cursor = current_cursor
        
        return actions
    
    def _detect_cursor(self, frame: np.ndarray) -> Optional[Tuple[int, int]]:
        """Detect cursor position in frame using template matching or color detection."""
        # Convert to grayscale
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        
        # Simple heuristic: look for small bright regions (cursor-like)
        # This is a simplified approach; in production, use more sophisticated methods
        _, thresh = cv2.threshold(gray, 200, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        # Find small bright regions
        for contour in contours:
            area = cv2.contourArea(contour)
            if 5 < area < 100:  # Cursor-like size
                M = cv2.moments(contour)
                if M["m00"] != 0:
                    cx = int(M["m10"] / M["m00"])
                    cy = int(M["m01"] / M["m00"])
                    return (cx, cy)
        
        return None
    
    def _frame_diff(self, frame1: np.ndarray, frame2: np.ndarray) -> np.ndarray:
        """Calculate difference between two frames."""
        gray1 = cv2.cvtColor(frame1, cv2.COLOR_BGR2GRAY)
        gray2 = cv2.cvtColor(frame2, cv2.COLOR_BGR2GRAY)
        diff = cv2.absdiff(gray1, gray2)
        return diff
    
    def _infer_action(
        self,
        prev_frame: np.ndarray,
        current_frame: np.ndarray,
        prev_cursor: Optional[Tuple[int, int]],
        current_cursor: Optional[Tuple[int, int]],
        diff: np.ndarray,
        frame_index: int
    ) -> Optional[Dict]:
        """Infer action type from frame differences and cursor movement."""
        diff_sum = np.sum(diff)
        diff_threshold = 10000  # Threshold for significant change
        
        if diff_sum < diff_threshold:
            # Minimal change - might be a wait or no action
            return None
        
        # Check for cursor movement
        cursor_moved = False
        if prev_cursor and current_cursor:
            distance = np.sqrt(
                (current_cursor[0] - prev_cursor[0])**2 +
                (current_cursor[1] - prev_cursor[1])**2
            )
            cursor_moved = distance > 5
        
        # Extract text from current frame (OCR)
        text = self._extract_text(current_frame)
        
        # Detect action type
        action_type = 'unknown'
        confidence = 0.5
        
        if cursor_moved and diff_sum > diff_threshold * 2:
            # Significant change with cursor movement - likely a click
            action_type = 'click'
            confidence = 0.7
            position = current_cursor
        elif diff_sum > diff_threshold * 3:
            # Very significant change - might be typing or form input
            if text and len(text) > 3:
                action_type = 'type'
                confidence = 0.8
                position = current_cursor if current_cursor else (0, 0)
            else:
                action_type = 'click'
                confidence = 0.6
                position = current_cursor if current_cursor else (0, 0)
        else:
            return None
        
        # Only return actions above confidence threshold
        if confidence < self.confidence_threshold:
            return None
        
        # Create snapshot (crop around cursor/action area)
        snapshot = self._create_snapshot(current_frame, position if 'position' in locals() else None)
        
        # Infer semantics
        semantics = self._infer_semantics(text, current_frame)
        
        action = {
            'type': action_type,
            'timestamp': frame_index / self.fps,
            'confidence': confidence,
            'position': position if 'position' in locals() else None,
            'text': text if action_type == 'type' else None,
            'snapshot': snapshot,
            'semantics': semantics
        }
        
        return action
    
    def _extract_text(self, frame: np.ndarray) -> str:
        """Extract text from frame using OCR."""
        try:
            # Preprocess image for better OCR
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            
            # Run OCR
            text = pytesseract.image_to_string(thresh)
            return text.strip()
        except Exception as e:
            # OCR might fail, return empty string
            return ''
    
    def _create_snapshot(self, frame: np.ndarray, position: Optional[Tuple[int, int]]) -> Optional[str]:
        """Create a cropped snapshot around action area."""
        if position is None:
            return None
        
        # Crop area around position (200x200 pixels)
        x, y = position
        h, w = frame.shape[:2]
        
        x1 = max(0, x - 100)
        y1 = max(0, y - 100)
        x2 = min(w, x + 100)
        y2 = min(h, y + 100)
        
        snapshot = frame[y1:y2, x1:x2]
        
        # Encode as base64 for JSON storage (simplified - in production, save to file)
        import base64
        _, buffer = cv2.imencode('.png', snapshot)
        snapshot_b64 = base64.b64encode(buffer).decode('utf-8')
        
        return snapshot_b64
    
    def _infer_semantics(self, text: str, frame: np.ndarray) -> Dict:
        """Infer semantic meaning of action."""
        semantics = {}
        text_lower = text.lower()
        
        # Gmail semantics
        if 'compose' in text_lower or 'new message' in text_lower:
            semantics['action'] = 'compose_email'
        elif 'send' in text_lower:
            semantics['action'] = 'send_email'
        elif 'reply' in text_lower:
            semantics['action'] = 'reply_email'
        
        # LinkedIn semantics
        elif 'post' in text_lower or 'share' in text_lower:
            semantics['action'] = 'create_post'
        elif 'message' in text_lower:
            semantics['action'] = 'send_message'
        
        return semantics
    
    def get_metadata(self) -> Dict:
        """Get processing metadata."""
        return self.metadata

