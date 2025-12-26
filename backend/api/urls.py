"""
URL routing for API endpoints.
"""
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from rest_framework.decorators import api_view
from rest_framework.response import Response
from .views import (
    WorkflowViewSet, WorkflowRunViewSet, IntegrationViewSet,
    browser_use_status, browser_use_execute, browser_use_get_cdp_endpoint,
    browser_use_execute_stream, llm_settings
)
from .recordings_views import RecordingViewSet
from .chat_views import (
    ChatSessionViewSet,
    MessageViewSet,
    create_conversation_with_message
)

@api_view(['GET'])
def health_check(request):
    """Health check endpoint for browser connection status."""
    return Response({'status': 'ok', 'service': 'smart-agent-backend'})

router = DefaultRouter()
router.register(r'workflows', WorkflowViewSet, basename='workflow')
router.register(r'runs', WorkflowRunViewSet, basename='run')
router.register(r'integrations', IntegrationViewSet, basename='integration')
router.register(r'recordings', RecordingViewSet, basename='recording')
router.register(r'chat-sessions', ChatSessionViewSet, basename='chat-session')
router.register(r'messages', MessageViewSet, basename='message')

urlpatterns = [
    path('health/', health_check, name='health'),
    path('llm-settings/', llm_settings, name='llm-settings'),
    path('browser-use/status/', browser_use_status, name='browser-use-status'),
    path('browser-use/execute/', browser_use_execute, name='browser-use-execute'),
    path('browser-use/execute-stream/', browser_use_execute_stream, name='browser-use-execute-stream'),
    path('browser-use/get-cdp-endpoint/', browser_use_get_cdp_endpoint, name='browser-use-get-cdp-endpoint'),
    path('chat/create-conversation/', create_conversation_with_message, name='create-conversation-with-message'),
    path('', include(router.urls)),
]

