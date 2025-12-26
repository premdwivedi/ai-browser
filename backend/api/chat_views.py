"""
API views for chat sessions and messages.
"""
import logging
import uuid
from rest_framework import viewsets, status
from rest_framework.decorators import action, api_view
from rest_framework.response import Response
from django.shortcuts import get_object_or_404
from django.utils import timezone

from .models import ChatSession, Message
from .serializers import (
    ChatSessionSerializer,
    ChatSessionListSerializer,
    MessageSerializer
)

logger = logging.getLogger(__name__)


class ChatSessionViewSet(viewsets.ModelViewSet):
    """ViewSet for managing chat sessions."""
    
    queryset = ChatSession.objects.all()
    serializer_class = ChatSessionSerializer
    
    def get_queryset(self):
        """Return all chat sessions (no user filtering)."""
        # Return all conversations - no user filtering needed
        return ChatSession.objects.all()
    
    def get_serializer_class(self):
        """Use different serializers for list vs detail."""
        if self.action == 'list':
            return ChatSessionListSerializer
        return ChatSessionSerializer
    
    def perform_create(self, serializer):
        """Create chat session with conversation_id."""
        # Generate conversation_id if not provided
        conversation_id = serializer.validated_data.get('conversation_id')
        if not conversation_id:
            conversation_id = str(uuid.uuid4())
        
        # Save without user (user support will be added later)
        serializer.save(conversation_id=conversation_id)
    
    @action(detail=True, methods=['get'])
    def messages(self, request, pk=None):
        """Get all messages for a chat session."""
        chat_session = self.get_object()
        messages = chat_session.messages.all()
        serializer = MessageSerializer(messages, many=True)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def add_message(self, request, pk=None):
        """Add a message to the chat session."""
        chat_session = self.get_object()
        
        serializer = MessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        
        message = serializer.save(chat_session=chat_session)
        
        # Auto-generate title from first user message
        if (chat_session.messages.filter(message_type=Message.MESSAGE_TYPE_USER).count() == 1 
            and not chat_session.title):
            chat_session.auto_generate_title()
        
        # Update chat session timestamp
        chat_session.updated_at = timezone.now()
        chat_session.save(update_fields=['updated_at'])
        
        return Response(MessageSerializer(message).data, status=status.HTTP_201_CREATED)
    
    @action(detail=True, methods=['post'])
    def regenerate_title(self, request, pk=None):
        """Manually regenerate conversation title."""
        chat_session = self.get_object()
        chat_session.auto_generate_title()
        return Response({
            'title': chat_session.title
        })
    
    @action(detail=False, methods=['get'], url_path='by-conversation-id/(?P<conversation_id>[^/.]+)')
    def by_conversation_id(self, request, conversation_id=None):
        """Get a chat session by conversation_id (instead of database ID)."""
        try:
            chat_session = ChatSession.objects.get(conversation_id=conversation_id)
            serializer = self.get_serializer(chat_session)
            return Response(serializer.data)
        except ChatSession.DoesNotExist:
            return Response(
                {'error': 'Conversation not found'},
                status=status.HTTP_404_NOT_FOUND
            )


class MessageViewSet(viewsets.ModelViewSet):
    """ViewSet for managing messages."""
    
    queryset = Message.objects.all()
    serializer_class = MessageSerializer
    
    def get_queryset(self):
        """Filter messages by chat_session."""
        queryset = Message.objects.all()
        
        # Filter by chat_session if provided
        chat_session_id = self.request.query_params.get('chat_session', None)
        if chat_session_id:
            try:
                chat_session = ChatSession.objects.get(conversation_id=chat_session_id)
                queryset = queryset.filter(chat_session=chat_session)
            except ChatSession.DoesNotExist:
                queryset = queryset.none()
        
        return queryset
    
    def perform_create(self, serializer):
        """Create message and link to chat session."""
        chat_session_id = self.request.data.get('chat_session_id')
        if not chat_session_id:
            from rest_framework import serializers as drf_serializers
            raise drf_serializers.ValidationError("chat_session_id is required")
        
        chat_session = get_object_or_404(
            ChatSession,
            conversation_id=chat_session_id
        )
        
        # No ownership check needed - user support will be added later
        message = serializer.save(chat_session=chat_session)
        
        # Update chat session timestamp
        chat_session.updated_at = timezone.now()
        chat_session.save(update_fields=['updated_at'])
        
        return message


@api_view(['POST'])
def create_conversation_with_message(request):
    """Create a new conversation and add first message in one call."""
    conversation_title = request.data.get('title', '')
    message_content = request.data.get('message', '')
    
    if not message_content:
        return Response(
            {'error': 'Message content is required'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    try:
        # Create chat session
        conversation_id = str(uuid.uuid4())
        chat_session = ChatSession.objects.create(
            conversation_id=conversation_id,
            title=conversation_title
        )
        
        # Add first message
        message = Message.objects.create(
            chat_session=chat_session,
            message=message_content,
            message_type=Message.MESSAGE_TYPE_USER
        )
        
        # Auto-generate title if not provided
        if not conversation_title:
            chat_session.auto_generate_title()
        
        serializer = ChatSessionSerializer(chat_session)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    
    except Exception as e:
        logger.error(f"Failed to create conversation with message: {e}", exc_info=True)
        return Response(
            {'error': f'Failed to create conversation: {str(e)}'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

