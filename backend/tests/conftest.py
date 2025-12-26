"""
Pytest configuration and fixtures.
"""
import pytest
import os
import django
from django.conf import settings

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'settings.settings')
django.setup()


@pytest.fixture
def sample_video_path():
    """Path to a sample video file (placeholder)."""
    # In real tests, use an actual sample video
    return os.path.join(os.path.dirname(__file__), 'sample_data', 'sample_video.mp4')


@pytest.fixture
def sample_workflow_json():
    """Sample workflow JSON for testing."""
    return {
        'version': '1.0.0',
        'instruction': 'Test workflow',
        'metadata': {
            'total_frames': 100,
            'original_fps': 30,
            'extraction_fps': 2,
        },
        'steps': [
            {
                'type': 'click',
                'timestamp': 0.5,
                'confidence': 0.8,
                'position': [100, 200],
                'snapshot': 'base64_encoded_image',
                'semantics': {}
            },
            {
                'type': 'type',
                'timestamp': 1.0,
                'confidence': 0.9,
                'position': [150, 250],
                'text': 'Hello World',
                'semantics': {'action': 'compose_email'}
            }
        ],
        'created_at': '2024-01-01T00:00:00'
    }

