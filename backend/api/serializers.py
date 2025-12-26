"""
DRF serializers for API views.
"""
from rest_framework import serializers
from .models import Workflow, WorkflowRun, AuditLog, Integration, ChatSession, Message, LLMSettings


class WorkflowSerializer(serializers.ModelSerializer):
    """Serializer for Workflow model."""
    created_by_username = serializers.CharField(source='created_by.username', read_only=True)
    
    class Meta:
        model = Workflow
        fields = [
            'id', 'name', 'description', 'video_file', 'video_metadata',
            'workflow_json', 'version', 'created_by_username', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class WorkflowRunSerializer(serializers.ModelSerializer):
    """Serializer for WorkflowRun model."""
    workflow_name = serializers.CharField(source='workflow.name', read_only=True)
    
    class Meta:
        model = WorkflowRun
        fields = [
            'id', 'workflow', 'workflow_name', 'run_mode', 'status',
            'started_at', 'completed_at', 'error_message', 'execution_log'
        ]
        read_only_fields = ['id', 'started_at', 'completed_at']


class AuditLogSerializer(serializers.ModelSerializer):
    """Serializer for AuditLog model."""
    class Meta:
        model = AuditLog
        fields = [
            'id', 'run', 'step_index', 'step_type', 'timestamp',
            'action', 'result', 'details', 'screenshot', 'error_trace'
        ]
        read_only_fields = ['id', 'timestamp']


class IntegrationSerializer(serializers.ModelSerializer):
    """Serializer for Integration model."""
    class Meta:
        model = Integration
        fields = [
            'id', 'service', 'expires_at', 'is_active', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class MessageSerializer(serializers.ModelSerializer):
    """Serializer for Message model."""
    
    # Read-only fields for display
    message_type_display = serializers.CharField(
        source='get_message_type_display',
        read_only=True
    )
    
    class Meta:
        model = Message
        fields = [
            'id',
            'message',
            'message_type',
            'message_type_display',
            'created_at',
            'metadata'
        ]
        read_only_fields = ['id', 'created_at']
    
    def validate_message_type(self, value):
        """Validate message type."""
        valid_types = [choice[0] for choice in Message.MESSAGE_TYPE_CHOICES]
        if value not in valid_types:
            raise serializers.ValidationError(
                f"Invalid message type. Must be one of: {', '.join(valid_types)}"
            )
        return value


class ChatSessionSerializer(serializers.ModelSerializer):
    """Serializer for ChatSession model."""
    
    # Read-only computed fields
    message_count = serializers.IntegerField(
        source='get_message_count',
        read_only=True
    )
    
    last_message = MessageSerializer(
        source='get_last_message',
        read_only=True
    )
    
    # Nested messages (for detail view)
    messages = MessageSerializer(
        many=True,
        read_only=True,
        required=False
    )
    
    class Meta:
        model = ChatSession
        fields = [
            'conversation_id',
            'title',
            'created_at',
            'updated_at',
            'message_count',
            'last_message',
            'messages',  # Only included in detail view
            'metadata'
        ]
        read_only_fields = [
            'conversation_id',
            'created_at',
            'updated_at'
        ]
    
    def validate(self, attrs):
        """Custom validation."""
        # Auto-generate conversation_id if not provided (though it should always be provided)
        # This is a safety mechanism
        if 'conversation_id' not in attrs:
            import uuid
            attrs['conversation_id'] = str(uuid.uuid4())
        return attrs


class ChatSessionListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for listing chat sessions."""
    
    message_count = serializers.IntegerField(
        source='get_message_count',
        read_only=True
    )
    
    last_message_preview = serializers.SerializerMethodField()
    
    class Meta:
        model = ChatSession
        fields = [
            'id',  # Add id field so frontend can use it for API calls
            'conversation_id',
            'title',
            'created_at',
            'updated_at',
            'message_count',
            'last_message_preview'
        ]
        read_only_fields = ['id', 'conversation_id', 'created_at', 'updated_at']
    
    def get_last_message_preview(self, obj):
        """Get preview of last message (50 chars)."""
        last_message = obj.get_last_message()
        if last_message:
            preview = last_message.message[:50]
            if len(last_message.message) > 50:
                preview += "..."
            return {
                'message': preview,
                'type': last_message.message_type,
                'created_at': last_message.created_at
            }
        return None


class LLMSettingsSerializer(serializers.ModelSerializer):
    """Serializer for LLMSettings model."""
    
    class Meta:
        model = LLMSettings
        fields = [
            'id',
            'provider',
            'model_name',
            'api_key',
            'created_at',
            'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']
    
    def validate_provider(self, value):
        """Validate provider choice."""
        valid_providers = [choice[0] for choice in LLMSettings.PROVIDER_CHOICES]
        if value not in valid_providers:
            raise serializers.ValidationError(
                f"Invalid provider. Must be one of: {', '.join(valid_providers)}"
            )
        return value
    
    def validate_model_name(self, value):
        """Validate model name."""
        if not value or not isinstance(value, str) or not value.strip():
            raise serializers.ValidationError("Model name is required and must be a non-empty string")
        return value.strip()
