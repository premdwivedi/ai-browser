"""
Django models for workflows, runs, audit logs, and chat history.
"""
from django.db import models
from django.contrib.auth.models import User
import json


class Recording(models.Model):
    """Represents a recorded session from Electron app."""
    STATUS_CHOICES = [
        ('pending', 'Pending Analysis'),
        ('processing', 'Processing'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]
    
    video_file = models.FileField(upload_to='recordings/videos/', null=True, blank=True)
    event_log = models.JSONField(default=list, blank=True)
    snapshots = models.JSONField(default=list, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    workflow = models.ForeignKey('Workflow', on_delete=models.SET_NULL, null=True, blank=True, related_name='recordings')
    created_by = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)
    
    class Meta:
        ordering = ['-created_at']
    
    def __str__(self):
        return f"Recording {self.id} - {self.status}"


class Workflow(models.Model):
    """Represents a workflow extracted from a demo video."""
    name = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    video_file = models.FileField(upload_to='videos/', null=True, blank=True)
    video_metadata = models.JSONField(default=dict, blank=True)
    workflow_json = models.JSONField(default=dict)
    version = models.CharField(max_length=20, default='1.0.0')
    created_by = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['-created_at']
    
    def __str__(self):
        return self.name


class WorkflowRun(models.Model):
    """Represents a single execution of a workflow."""
    RUN_MODES = [
        ('dry_run', 'Dry Run'),
        ('interactive', 'Interactive'),
        ('full_run', 'Full Run'),
    ]
    
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('running', 'Running'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
        ('cancelled', 'Cancelled'),
    ]
    
    workflow = models.ForeignKey(Workflow, on_delete=models.CASCADE, related_name='runs')
    run_mode = models.CharField(max_length=20, choices=RUN_MODES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    started_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    error_message = models.TextField(blank=True)
    execution_log = models.JSONField(default=list, blank=True)
    
    class Meta:
        ordering = ['-started_at']
    
    def __str__(self):
        return f"{self.workflow.name} - {self.run_mode} - {self.status}"


class AuditLog(models.Model):
    """Audit log entry for workflow execution."""
    run = models.ForeignKey(WorkflowRun, on_delete=models.CASCADE, related_name='audit_logs')
    step_index = models.IntegerField()
    step_type = models.CharField(max_length=50)
    timestamp = models.DateTimeField(auto_now_add=True)
    action = models.CharField(max_length=255)
    result = models.CharField(max_length=50)  # success, failure, skipped
    details = models.JSONField(default=dict, blank=True)
    screenshot = models.ImageField(upload_to='screenshots/', null=True, blank=True)
    error_trace = models.TextField(blank=True)
    
    class Meta:
        ordering = ['run', 'step_index', 'timestamp']
    
    def __str__(self):
        return f"{self.run.workflow.name} - Step {self.step_index} - {self.action}"


class Integration(models.Model):
    """OAuth integrations for services like Gmail, LinkedIn."""
    SERVICE_CHOICES = [
        ('gmail', 'Gmail'),
        ('linkedin', 'LinkedIn'),
    ]
    
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='integrations')
    service = models.CharField(max_length=50, choices=SERVICE_CHOICES)
    access_token_encrypted = models.TextField()  # Encrypted token
    refresh_token_encrypted = models.TextField(blank=True)  # Encrypted refresh token
    expires_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        unique_together = ['user', 'service']
    
    def __str__(self):
        return f"{self.user.username} - {self.service}"


class ChatSession(models.Model):
    """Represents a chat conversation session."""
    
    # Unique identifier for the conversation (UUID format)
    conversation_id = models.CharField(
        max_length=255, 
        unique=True, 
        db_index=True,
        help_text="Unique identifier for this conversation"
    )
    
    # Optional title for the conversation (auto-generated from first message)
    title = models.CharField(
        max_length=255, 
        blank=True,
        help_text="Title/name of the conversation (auto-generated from first message)"
    )
    
    # Timestamps
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    # Metadata (store additional info like browser automation results)
    metadata = models.JSONField(
        default=dict, 
        blank=True,
        help_text="Additional metadata (URLs visited, steps taken, etc.)"
    )
    
    class Meta:
        ordering = ['-updated_at']  # Most recent conversations first
        indexes = [
            models.Index(fields=['conversation_id']),       # Fast lookup by ID
            models.Index(fields=['-updated_at']),           # Fast recent queries
        ]
        verbose_name = "Chat Session"
        verbose_name_plural = "Chat Sessions"
    
    def __str__(self):
        title_display = self.title or f"Conversation {self.conversation_id[:8]}"
        return title_display
    
    def get_message_count(self):
        """Get total number of messages in this conversation."""
        return self.messages.count()
    
    def get_last_message(self):
        """Get the most recent message in this conversation."""
        return self.messages.order_by('-created_at').first()
    
    def auto_generate_title(self):
        """Generate title from first user message (max 50 chars)."""
        # Use string literal since Message is defined after this class
        first_user_message = self.messages.filter(
            message_type='user'
        ).order_by('created_at').first()
        
        if first_user_message:
            title = first_user_message.message[:50]
            if len(first_user_message.message) > 50:
                title += "..."
            self.title = title
            self.save(update_fields=['title'])


class Message(models.Model):
    """Represents a single message in a chat session."""
    
    MESSAGE_TYPE_USER = 'user'
    MESSAGE_TYPE_AI = 'ai'
    MESSAGE_TYPE_SYSTEM = 'system'
    
    MESSAGE_TYPE_CHOICES = [
        (MESSAGE_TYPE_USER, 'User'),
        (MESSAGE_TYPE_AI, 'AI'),
        (MESSAGE_TYPE_SYSTEM, 'System'),
    ]
    
    # Foreign key to ChatSession
    chat_session = models.ForeignKey(
        ChatSession,
        on_delete=models.CASCADE,
        related_name='messages',
        help_text="Chat session this message belongs to"
    )
    
    # Message content
    message = models.TextField(
        help_text="The message content"
    )
    
    # Message type: user, ai, or system
    message_type = models.CharField(
        max_length=20,
        choices=MESSAGE_TYPE_CHOICES,
        help_text="Type of message (user, ai, or system)"
    )
    
    # Timestamp
    created_at = models.DateTimeField(auto_now_add=True)
    
    # Metadata (for storing browser automation results, URLs, etc.)
    metadata = models.JSONField(
        default=dict,
        blank=True,
        help_text="Additional metadata (URLs, steps, execution results, etc.)"
    )
    
    class Meta:
        ordering = ['created_at']  # Chronological order
        indexes = [
            models.Index(fields=['chat_session', 'created_at']),  # Fast conversation queries
        ]
        verbose_name = "Message"
        verbose_name_plural = "Messages"
    
    def __str__(self):
        message_preview = self.message[:50]
        if len(self.message) > 50:
            message_preview += "..."
        return f"{self.get_message_type_display()}: {message_preview}"


class LLMSettings(models.Model):
    """Stores user's LLM configuration preferences."""
    
    PROVIDER_CHOICES = [
        ('ChatOpenAI', 'OpenAI'),
        ('ChatGoogle', 'Google'),
        ('ChatAnthropic', 'Anthropic'),
        ('ChatBrowserUse', 'Browser Use'),
    ]
    
    provider = models.CharField(
        max_length=50,
        choices=PROVIDER_CHOICES,
        default='ChatBrowserUse',
        help_text="LLM provider selection"
    )
    
    model_name = models.CharField(
        max_length=255,
        default='gpt-4o-mini',
        help_text="Model name for the selected provider"
    )
    
    api_key = models.CharField(
        max_length=1000,
        blank=True,
        help_text="API key for the selected provider (encrypted)"
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = "LLM Settings"
        verbose_name_plural = "LLM Settings"
    
    def __str__(self):
        return f"LLM Settings: {self.provider} - {self.model_name}"