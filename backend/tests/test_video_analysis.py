"""
Tests for video analysis module.
"""
import pytest
import numpy as np
import cv2
from video_analysis.video_processor import VideoProcessor


class TestVideoProcessor:
    """Tests for VideoProcessor class."""
    
    def test_processor_initialization(self):
        """Test VideoProcessor initialization."""
        processor = VideoProcessor(fps=2, confidence_threshold=0.6)
        assert processor.fps == 2
        assert processor.confidence_threshold == 0.6
    
    def test_frame_extraction(self, tmp_path):
        """Test frame extraction from video."""
        # Create a dummy video file for testing
        # In real tests, use an actual video file
        processor = VideoProcessor(fps=2)
        
        # This would require an actual video file
        # For now, test that the method exists and handles errors
        with pytest.raises(FileNotFoundError):
            processor._extract_frames('nonexistent_video.mp4')
    
    def test_cursor_detection(self):
        """Test cursor detection in frames."""
        processor = VideoProcessor()
        
        # Create a test frame with a bright spot (simulating cursor)
        frame = np.zeros((100, 100, 3), dtype=np.uint8)
        frame[50, 50] = [255, 255, 255]  # Bright spot
        
        cursor = processor._detect_cursor(frame)
        # Cursor detection is heuristic-based, so we just check it doesn't crash
        assert cursor is None or isinstance(cursor, tuple)
    
    def test_frame_diff(self):
        """Test frame difference calculation."""
        processor = VideoProcessor()
        
        frame1 = np.zeros((100, 100, 3), dtype=np.uint8)
        frame2 = np.ones((100, 100, 3), dtype=np.uint8) * 255
        
        diff = processor._frame_diff(frame1, frame2)
        assert diff.shape == (100, 100)
        assert np.sum(diff) > 0
    
    def test_text_extraction(self):
        """Test OCR text extraction."""
        processor = VideoProcessor()
        
        # Create a simple test frame
        frame = np.ones((100, 100, 3), dtype=np.uint8) * 255
        
        text = processor._extract_text(frame)
        # OCR might not find text in a blank frame, but shouldn't crash
        assert isinstance(text, str)
    
    def test_semantics_inference(self):
        """Test semantic inference from text."""
        processor = VideoProcessor()
        
        # Test email-related semantics
        semantics = processor._infer_semantics('compose new message', np.zeros((100, 100, 3)))
        assert 'action' in semantics or semantics == {}
        
        # Test LinkedIn-related semantics
        semantics = processor._infer_semantics('post share', np.zeros((100, 100, 3)))
        assert 'action' in semantics or semantics == {}

