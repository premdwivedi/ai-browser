"""
Serializers for Recording model.
"""
from rest_framework import serializers
from .models import Recording, Workflow


class RecordingSerializer(serializers.ModelSerializer):
    """Serializer for Recording model."""
    workflow_id = serializers.IntegerField(source='workflow.id', read_only=True, allow_null=True)
    workflow_name = serializers.CharField(source='workflow.name', read_only=True, allow_null=True)
    created_by_username = serializers.CharField(source='created_by.username', read_only=True, allow_null=True)
    
    class Meta:
        model = Recording
        fields = [
            'id', 'video_file', 'event_log', 'snapshots', 'metadata',
            'status', 'workflow_id', 'workflow_name', 'created_by_username',
            'created_at', 'processed_at'
        ]
        read_only_fields = ['id', 'created_at', 'processed_at', 'status']

