"""
API views for workflows, runs, and integrations.
"""
import os
import json
import uuid
import time
import logging
from rest_framework import viewsets, status
from rest_framework.decorators import action, api_view
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.shortcuts import get_object_or_404
from django.conf import settings
from django.http import StreamingHttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt

from .models import Workflow, WorkflowRun, AuditLog, Integration, LLMSettings
from .serializers import (
    WorkflowSerializer, WorkflowRunSerializer,
    AuditLogSerializer, IntegrationSerializer, LLMSettingsSerializer
)
# ⚠️ DEPRECATED: Video processing - kept for backward compatibility
# Recording now happens in Electron via recorder-inject.js
try:
    from video_analysis.video_processor import VideoProcessor
    VIDEO_PROCESSING_AVAILABLE = True
except ImportError:
    VIDEO_PROCESSING_AVAILABLE = False
    VideoProcessor = None
from workflow_engine.mcp_workflow_executor import MCPWorkflowExecutor
from automation.browser_use_runner import get_browser_use_runner


class WorkflowViewSet(viewsets.ModelViewSet):
    """ViewSet for Workflow CRUD operations."""
    queryset = Workflow.objects.all()
    serializer_class = WorkflowSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    
    def create(self, request, *args, **kwargs):
        """Handle workflow upload and video processing."""
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        
        # Save workflow
        workflow = serializer.save(created_by=request.user if request.user.is_authenticated else None)
        
        # Process video and extract workflow
        # ⚠️ DEPRECATED: Video processing - use Electron recording instead
        try:
            if not VIDEO_PROCESSING_AVAILABLE or VideoProcessor is None:
                return Response(
                    {'error': 'Video processing is deprecated. Use Electron recording instead.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            video_path = workflow.video_file.path
            instruction = request.data.get('instruction', '')
            
            # Process video
            processor = VideoProcessor(
                fps=settings.VIDEO_FPS,
                confidence_threshold=settings.VIDEO_CONFIDENCE_THRESHOLD
            )
            workflow_data = processor.process_video(video_path, instruction)
            
            # Update workflow with extracted data
            workflow.workflow_json = workflow_data
            workflow.video_metadata = processor.get_metadata()
            workflow.save()
            
            return Response(WorkflowSerializer(workflow).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            workflow.delete()  # Clean up on error
            return Response(
                {'error': f'Video processing failed: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    @action(detail=False, methods=['post'])
    def record(self, request):
        """Create workflow from recorded actions."""
        import logging
        logger = logging.getLogger(__name__)
        
        actions = request.data.get('actions', [])
        name = request.data.get('name', '')
        description = request.data.get('description', '')
        instruction = request.data.get('instruction', '')
        
        logger.info(f"Received workflow record request: name={name}, action_count={len(actions)}")
        
        if not actions:
            logger.warning("No actions provided in workflow record request")
            return Response(
                {'error': 'No actions provided'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        if not name:
            logger.warning("No name provided in workflow record request")
            return Response(
                {'error': 'Workflow name is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            # Normalize action format - convert eventType to type, selectorHint to selector, etc.
            normalized_actions = []
            for action in actions:
                normalized = {}
                
                # Convert eventType to type
                if 'eventType' in action:
                    normalized['type'] = action['eventType']
                elif 'type' in action:
                    normalized['type'] = action['type']
                else:
                    logger.warning(f"Action missing type/eventType: {action}")
                    continue
                
                # Convert selectorHint to selector
                if 'selectorHint' in action:
                    normalized['selector'] = action['selectorHint']
                elif 'selectors' in action and isinstance(action['selectors'], list) and len(action['selectors']) > 0:
                    normalized['selector'] = action['selectors'][0]
                elif 'selector' in action:
                    normalized['selector'] = action['selector']
                
                # Keep timestamp (should be in milliseconds)
                if 'timestamp' in action:
                    normalized['timestamp'] = action['timestamp']
                
                # Copy other relevant fields
                for key in ['url', 'title', 'tagName', 'innerText', 'id', 'className', 'value', 'inputType', 'name', 'placeholder', 'offsetX', 'offsetY']:
                    if key in action:
                        normalized[key] = action[key]
                
                # Build element info
                if any(k in action for k in ['tagName', 'id', 'className', 'innerText']):
                    normalized['element'] = {
                        'tag': action.get('tagName', ''),
                        'id': action.get('id', ''),
                        'className': action.get('className', ''),
                        'text': action.get('innerText', '')[:100]
                    }
                
                normalized_actions.append(normalized)
            
            logger.info(f"Normalized {len(normalized_actions)} actions from {len(actions)} raw actions")
            
            # Convert recorded actions to workflow format
            from workflow_engine.action_converter import ActionConverter
            converter = ActionConverter()
            workflow_data = converter.convert_actions_to_workflow(normalized_actions, instruction)
            
            logger.info(f"Converted to workflow with {len(workflow_data.get('steps', []))} steps")
            
            # Create workflow
            workflow = Workflow.objects.create(
                name=name,
                description=description,
                workflow_json=workflow_data,
                video_metadata={
                    'recording_method': 'real_time',
                    'action_count': len(normalized_actions),
                    'duration': normalized_actions[-1].get('timestamp', 0) if normalized_actions else 0,
                },
                created_by=request.user if request.user.is_authenticated else None
            )
            
            logger.info(f"Workflow created successfully: id={workflow.id}, name={workflow.name}")
            
            return Response(WorkflowSerializer(workflow).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            logger.error(f"Failed to create workflow: {str(e)}", exc_info=True)
            return Response(
                {'error': f'Failed to create workflow: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    @action(detail=True, methods=['get'])
    def variables(self, request, pk=None):
        """Get variable definitions for a workflow."""
        workflow = self.get_object()
        from workflow_engine.loop_executor import LoopExecutor
        executor = LoopExecutor()
        variables = executor.extract_variables(workflow)
        return Response({'variables': variables})
    
    @action(detail=True, methods=['post'])
    def run_loop(self, request, pk=None):
        """Execute workflow in a loop with variable data."""
        workflow = self.get_object()
        variable_data = request.data.get('variable_data', [])
        run_mode = request.data.get('run_mode', 'dry_run')
        confirm_destructive = request.data.get('confirm_destructive', False)
        
        if not variable_data:
            return Response(
                {'error': 'variable_data is required. Provide a list of variable value sets.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        try:
            from workflow_engine.loop_executor import LoopExecutor
            executor = LoopExecutor()
            result = executor.execute_loop(
                workflow=workflow,
                variable_data=variable_data,
                run_mode=run_mode,
                confirm_destructive=confirm_destructive,
                user=request.user if request.user.is_authenticated else None
            )
            
            return Response(result, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(
                {'error': f'Loop execution failed: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=True, methods=['get'])
    def runs(self, request, pk=None):
        """Get run history for a workflow."""
        from .serializers import WorkflowRunSerializer
        workflow = self.get_object()
        runs = WorkflowRun.objects.filter(workflow=workflow)
        serializer = WorkflowRunSerializer(runs, many=True)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def run(self, request, pk=None):
        """Execute a workflow with optional user-provided variables/requirements."""
        workflow = self.get_object()
        run_mode = request.data.get('run_mode', 'dry_run')
        confirm_destructive = request.data.get('confirm_destructive', False)
        
        # Accept variables from user requirements
        # Can be a single dict or a list of dicts (for loop execution)
        variables = request.data.get('variables', {})  # Single set of variables
        variable_data = request.data.get('variable_data', [])  # Multiple sets for loops
        user_requirements = request.data.get('requirements', {})  # Alternative name for variables
        
        # If user_requirements is provided, use it as variables
        if user_requirements and not variables:
            variables = user_requirements
        
        # If variable_data is provided, use run_loop instead
        if variable_data:
            return self.run_loop(request, pk)
        
        # Browser Use is the default for workflow replay
        use_browser_use = request.data.get('use_browser_use', True)  # Default to True
        
        # Create run record
        run = WorkflowRun.objects.create(
            workflow=workflow,
            run_mode=run_mode,
            status='pending'
        )
        
        try:
            # Use Browser Use for workflow replay (default)
            if use_browser_use:
                runner = get_browser_use_runner()
                if runner:
                    # Convert workflow steps to Browser Use task
                    steps = workflow.workflow_json.get('steps', [])
                    task_description = workflow.description or f"Execute workflow: {workflow.name}"
                    
                    # Get initial URL from first navigation step
                    initial_url = None
                    for step in steps:
                        if step.get('type') == 'navigate' and step.get('url'):
                            initial_url = step.get('url')
                            break
                    
                    # Execute via Browser Use
                    browser_use_result = runner.execute_task(
                        task=task_description,
                        steps=steps,
                        initial_url=initial_url
                    )
                    
                    if browser_use_result.get('success'):
                        result = {
                            'status': 'completed',
                            'log': [{
                                'step_type': 'browser_use_workflow',
                                'result': 'success',
                                'details': browser_use_result
                            }],
                            'method': 'browser_use'
                        }
                    else:
                        result = {
                            'status': 'failed',
                            'log': [{
                                'step_type': 'browser_use_workflow',
                                'result': 'failure',
                                'error': browser_use_result.get('error')
                            }],
                            'error': browser_use_result.get('error', 'Browser Use execution failed')
                        }
                else:
                    # Fall back to MCP if Browser Use not available
                    executor = MCPWorkflowExecutor()
                    result = executor.execute(
                        workflow=workflow,
                        run_mode=run_mode,
                        confirm_destructive=confirm_destructive,
                        user=request.user if request.user.is_authenticated else None,
                        variables=variables if variables else None
                    )
            else:
                # Execute workflow using MCP with variables
                executor = MCPWorkflowExecutor()
                result = executor.execute(
                    workflow=workflow,
                    run_mode=run_mode,
                    confirm_destructive=confirm_destructive,
                    user=request.user if request.user.is_authenticated else None,
                    variables=variables if variables else None  # Pass variables if provided
                )
            
            # Update run status
            run.status = result['status']
            run.execution_log = result.get('log', [])
            run.error_message = result.get('error', '')
            run.save()
            
            # Return full run object
            serializer = WorkflowRunSerializer(run)
            return Response(serializer.data, status=status.HTTP_200_OK)
        except Exception as e:
            run.status = 'failed'
            run.error_message = str(e)
            run.save()
            return Response(
                {'error': f'Execution failed: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    @action(detail=True, methods=['get'])
    def logs(self, request, pk=None):
        """Get audit logs for a workflow."""
        workflow = self.get_object()
        run_id = request.query_params.get('run_id')
        
        if run_id:
            run = get_object_or_404(WorkflowRun, id=run_id, workflow=workflow)
            logs = AuditLog.objects.filter(run=run)
        else:
            runs = WorkflowRun.objects.filter(workflow=workflow)
            logs = AuditLog.objects.filter(run__in=runs)
        
        serializer = AuditLogSerializer(logs, many=True)
        return Response(serializer.data)


class WorkflowRunViewSet(viewsets.ReadOnlyModelViewSet):
    """ViewSet for viewing workflow runs."""
    queryset = WorkflowRun.objects.all()
    serializer_class = WorkflowRunSerializer
    
    @action(detail=True, methods=['get'])
    def logs(self, request, pk=None):
        """Get audit logs for a specific run."""
        run = self.get_object()
        logs = AuditLog.objects.filter(run=run)
        serializer = AuditLogSerializer(logs, many=True)
        return Response(serializer.data)


class IntegrationViewSet(viewsets.ModelViewSet):
    """ViewSet for managing OAuth integrations."""
    serializer_class = IntegrationSerializer
    
    def get_queryset(self):
        if self.request.user.is_authenticated:
            return Integration.objects.filter(user=self.request.user)
        return Integration.objects.none()
    
    @action(detail=False, methods=['get'])
    def gmail_auth_url(self, request):
        """Get Gmail OAuth authorization URL."""
        from automation.adapters.gmail.adapter import GmailAdapter
        adapter = GmailAdapter()
        auth_url = adapter.get_authorization_url()
        return Response({'auth_url': auth_url})
    
    @action(detail=False, methods=['post'])
    def gmail_callback(self, request):
        """Handle Gmail OAuth callback."""
        code = request.data.get('code')
        if not code:
            return Response({'error': 'Authorization code required'}, status=status.HTTP_400_BAD_REQUEST)
        
        from automation.adapters.gmail.adapter import GmailAdapter
        from automation.utils.encryption import encrypt_token
        
        try:
            adapter = GmailAdapter()
            tokens = adapter.exchange_code_for_tokens(code)
            
            # Store encrypted tokens
            integration, created = Integration.objects.update_or_create(
                user=request.user,
                service='gmail',
                defaults={
                    'access_token_encrypted': encrypt_token(tokens['access_token']),
                    'refresh_token_encrypted': encrypt_token(tokens.get('refresh_token', '')),
                    'expires_at': adapter.get_token_expiry(tokens),
                    'is_active': True,
                }
            )
            
            return Response(IntegrationSerializer(integration).data)
        except Exception as e:
            return Response(
                {'error': f'OAuth callback failed: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )


@api_view(['GET'])
def browser_use_status(request):
    """Check Browser Use availability and configuration."""
    import os
    from dotenv import load_dotenv
    from pathlib import Path
    
    # Ensure .env is loaded (in case it was updated after server start)
    BASE_DIR = Path(__file__).resolve().parent.parent.parent  # Go up to backend, then project root
    env_path = BASE_DIR / '.env'
    if env_path.exists():
        load_dotenv(env_path, override=True)  # Override to pick up new values
    
    try:
        use_browser_use = os.getenv('USE_BROWSER_USE', 'False')
        has_api_key = bool(os.getenv('BROWSER_USE_API_KEY'))
        
        # Force reset runner if env vars are correct but runner is None
        if use_browser_use.lower() == 'true' and has_api_key:
            from automation.browser_use_runner import reset_browser_use_runner, _browser_use_runner as current_runner
            if current_runner is None:
                reset_browser_use_runner()
        
        runner = get_browser_use_runner()
        if runner:
            return Response({
                'available': True,
                'configured': True,
                'model': runner.model_name,
                'message': 'Browser Use is available and configured'
            })
        else:
            # Provide more detailed error message
            if use_browser_use.lower() != 'true':
                msg = f'USE_BROWSER_USE is set to "{use_browser_use}" (expected "True"). Set USE_BROWSER_USE=True in .env'
            elif not has_api_key:
                msg = 'BROWSER_USE_API_KEY is not set. Add BROWSER_USE_API_KEY to .env'
            else:
                msg = 'Browser Use is not configured. Set USE_BROWSER_USE=True and BROWSER_USE_API_KEY in .env'
            
            return Response({
                'available': False,
                'configured': False,
                'message': msg
            })
    except Exception as e:
        return Response({
            'available': False,
            'configured': False,
            'error': str(e),
            'message': f'Browser Use check failed: {str(e)}'
        })


@api_view(['GET'])
def browser_use_get_cdp_endpoint(request):
    """Get CDP endpoint from Electron for browser-use integration."""
    import logging
    logger = logging.getLogger(__name__)
    
    try:
        # CDP endpoint retrieval - Browser Use can connect to Electron browser via CDP
        # This is handled directly in browser_use_runner when use_electron_browser=True
        return Response({
            'success': True,
            'endpoint': None,
            'message': 'CDP endpoint retrieval is handled by Browser Use runner'
        })
    except Exception as e:
        logger.error(f"Failed to get CDP endpoint: {e}", exc_info=True)
        return Response(
            {'success': False, 'error': str(e)},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )


@api_view(['POST'])
def browser_use_execute(request):
    """Execute a natural language task using Browser Use."""
    import logging
    import json
    logger = logging.getLogger(__name__)
    
    try:
        runner = get_browser_use_runner()
        if not runner:
            return Response(
                {'success': False, 'error': 'Browser Use is not configured'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get data from request.data (Django REST Framework automatically parses JSON body)
        request_data = request.data
        
        # Get task from request - check multiple possible field names
        if isinstance(request_data, dict):
            task = request_data.get('task') or request_data.get('task_description') or request_data.get('description')
        else:
            task = None
        
        if not task:
            return Response(
                {'success': False, 'error': 'Task description is required. Provide "task" field in request body.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Get optional parameters
        if isinstance(request_data, dict):
            initial_url = request_data.get('initial_url') or request_data.get('url')
            steps = request_data.get('steps')  # Optional workflow steps for context
            use_electron_browser = request_data.get('use_electron_browser', True)  # Default to True
            
            # Get LLM configuration
            llm_provider = request_data.get('llm_provider')
            llm_model = request_data.get('llm_model')
            llm_api_key = request_data.get('llm_api_key')
            
            # NEW: Get conversation_id for chat history
            conversation_id = request_data.get('conversation_id')
        else:
            initial_url = None
            steps = None
            use_electron_browser = True
            llm_provider = None
            llm_model = None
            llm_api_key = None
            conversation_id = None
        
        # Execute the task with LLM configuration
        result = runner.execute_task(
            task=task,
            steps=steps,
            initial_url=initial_url,
            use_electron_browser=use_electron_browser,
            llm_provider=llm_provider,
            llm_model=llm_model,
            llm_api_key=llm_api_key
        )
        
        # NEW: Save to chat history if conversation_id provided
        if conversation_id:
            try:
                from .models import ChatSession, Message
                from django.utils import timezone
                
                # Get or create chat session
                chat_session, created = ChatSession.objects.get_or_create(
                    conversation_id=conversation_id,
                    defaults={
                        'title': task[:50] if len(task) > 50 else task
                    }
                )
                
                # Save user message
                Message.objects.create(
                    chat_session=chat_session,
                    message=task,
                    message_type=Message.MESSAGE_TYPE_USER,
                    metadata={
                        'initial_url': initial_url,
                        'steps': steps,
                        'llm_provider': llm_provider,
                        'llm_model': llm_model
                    }
                )
                
                # Save AI response
                Message.objects.create(
                    chat_session=chat_session,
                    message=result.get('result', 'Task completed'),
                    message_type=Message.MESSAGE_TYPE_AI,
                    metadata={
                        'success': result.get('success', False),
                        'urls': result.get('urls', []),
                        'steps_taken': result.get('steps_taken', 0),
                        'error': result.get('error'),
                        'action_names': result.get('action_names', []),
                        'steps_info': result.get('steps_info', [])
                    }
                )
                
                # Update chat session timestamp
                chat_session.updated_at = timezone.now()
                chat_session.save(update_fields=['updated_at'])
                
                # Auto-generate title from first user message if it's a new session
                if created and not chat_session.title:
                    chat_session.auto_generate_title()
                    
            except Exception as e:
                logger.warning(f"Failed to save to chat history: {e}", exc_info=True)
                # Don't fail the request if chat history save fails
        
        if result.get('success'):
            return Response({
                'conversation_id': conversation_id,  # Return conversation_id
                'success': True,
                'result': result.get('result'),
                'urls': result.get('urls', []),
                'steps_taken': result.get('steps_taken', 0),
                'action_names': result.get('action_names', []),
                'extracted_content': result.get('extracted_content', []),
                'steps_info': result.get('steps_info', []),  # Add step-by-step information
                'error': result.get('error')  # Include error if any (for warnings)
            })
        else:
            # Even on failure, return steps_info so UI can show what was attempted
            return Response({
                'conversation_id': conversation_id,  # Return conversation_id
                'success': False,
                'error': result.get('error', 'Execution failed'),
                'steps_taken': result.get('steps_taken', 0),
                'action_names': result.get('action_names', []),
                'steps_info': result.get('steps_info', []),
                'urls': result.get('urls', []),
                'extracted_content': result.get('extracted_content', [])
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    except Exception as e:
        import logging
        logger = logging.getLogger(__name__)
        logger.error(f"Browser Use execute error: {e}", exc_info=True)
        return Response(
            {'success': False, 'error': str(e)},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )



@csrf_exempt  # SSE endpoints typically don't use CSRF
def browser_use_execute_stream(request):
    """Execute a browser-use task with Server-Sent Events streaming."""
    from automation.browser_use_event_streamer import get_event_streamer
    
    logger = logging.getLogger(__name__)
    
    # Only allow POST requests
    if request.method != 'POST':
        return JsonResponse({'error': 'Method not allowed'}, status=405)
    
    # Parse JSON body manually since we're not using DRF decorator
    try:
        if hasattr(request, 'body') and request.body:
            request_data = json.loads(request.body.decode('utf-8'))
        else:
            request_data = {}
    except (json.JSONDecodeError, AttributeError, UnicodeDecodeError) as e:
        logger.warning(f"Failed to parse request body: {e}")
        request_data = {}
    
    try:
        runner = get_browser_use_runner()
        if not runner:
            def error_stream():
                yield f"data: {json.dumps({'type': 'error', 'message': 'Browser Use is not configured'})}\n\n"
            response = StreamingHttpResponse(error_stream(), content_type='text/event-stream')
            response['Cache-Control'] = 'no-cache'
            response['X-Accel-Buffering'] = 'no'
            return response
        
        task = request_data.get('task') or request_data.get('task_description') or request_data.get('description')
        
        if not task:
            def error_stream():
                yield f"data: {json.dumps({'type': 'error', 'message': 'Task description is required'})}\n\n"
            response = StreamingHttpResponse(error_stream(), content_type='text/event-stream')
            response['Cache-Control'] = 'no-cache'
            response['X-Accel-Buffering'] = 'no'
            return response
        
        # Generate stream ID
        stream_id = str(uuid.uuid4())
        
        # Get parameters
        initial_url = request_data.get('initial_url') or request_data.get('url')
        steps = request_data.get('steps')
        use_electron_browser = request_data.get('use_electron_browser', True)
        llm_provider = request_data.get('llm_provider')
        llm_model = request_data.get('llm_model')
        llm_api_key = request_data.get('llm_api_key')
        conversation_id = request_data.get('conversation_id')  # NEW: Get conversation_id
        
        def event_stream():
            event_streamer = get_event_streamer()
            event_streamer.start_capturing(stream_id)
            
            # Set stream_id on runner for this execution
            runner._current_stream_id = stream_id
            
            try:
                # Send initial event
                yield f"data: {json.dumps({'type': 'start', 'stream_id': stream_id, 'task': task[:100]})}\n\n"
                
                # Execute task in a separate thread to allow streaming
                import threading
                result_container = {'result': None, 'error': None}
                
                def execute_task():
                    try:
                        result = runner.execute_task(
                            task=task,
                            steps=steps,
                            initial_url=initial_url,
                            use_electron_browser=use_electron_browser,
                            llm_provider=llm_provider,
                            llm_model=llm_model,
                            llm_api_key=llm_api_key
                        )
                        result_container['result'] = result
                        
                        # NEW: Save to chat history if conversation_id provided
                        if conversation_id:
                            try:
                                from .models import ChatSession, Message
                                from django.utils import timezone
                                
                                # Get or create chat session
                                chat_session, created = ChatSession.objects.get_or_create(
                                    conversation_id=conversation_id,
                                    defaults={
                                        'title': task[:50] if len(task) > 50 else task
                                    }
                                )
                                
                                # Save user message
                                Message.objects.create(
                                    chat_session=chat_session,
                                    message=task,
                                    message_type=Message.MESSAGE_TYPE_USER,
                                    metadata={
                                        'initial_url': initial_url,
                                        'steps': steps,
                                        'llm_provider': llm_provider,
                                        'llm_model': llm_model
                                    }
                                )
                                
                                # Save AI response
                                Message.objects.create(
                                    chat_session=chat_session,
                                    message=result.get('result') or result.get('error') or 'Task completed',
                                    message_type=Message.MESSAGE_TYPE_AI,
                                    metadata={
                                        'success': result.get('success', False),
                                        'urls': result.get('urls', []),
                                        'steps_taken': result.get('steps_taken', 0),
                                        'error': result.get('error'),
                                        'action_names': result.get('action_names', []),
                                        'steps_info': result.get('steps_info', [])
                                    }
                                )
                                
                                # Update chat session timestamp
                                chat_session.updated_at = timezone.now()
                                chat_session.save(update_fields=['updated_at'])
                                
                                # Auto-generate title from first user message if it's a new session
                                if created and not chat_session.title:
                                    chat_session.auto_generate_title()
                                    
                            except Exception as e:
                                logger.warning(f"Failed to save to chat history in stream: {e}", exc_info=True)
                                # Don't fail the request if chat history save fails
                        
                    except Exception as e:
                        result_container['error'] = str(e)
                
                execution_thread = threading.Thread(target=execute_task)
                execution_thread.start()
                
                # Stream events while task is running
                last_event_time = time.time()
                while execution_thread.is_alive():
                    event = event_streamer.get_event(stream_id, timeout=0.5)
                    if event:
                        yield f"data: {json.dumps(event)}\n\n"
                        last_event_time = time.time()
                    elif time.time() - last_event_time > 5:
                        # Send heartbeat
                        yield f"data: {json.dumps({'type': 'heartbeat', 'timestamp': time.time()})}\n\n"
                        last_event_time = time.time()
                
                # Wait for thread to complete
                execution_thread.join(timeout=1)
                
                # Send final result
                if result_container['error']:
                    yield f"data: {json.dumps({'type': 'error', 'message': result_container['error']})}\n\n"
                elif result_container['result']:
                    result = result_container['result']
                    complete_data = {
                        'type': 'complete',
                        'conversation_id': conversation_id,  # Include conversation_id in response
                        'success': result.get('success'),
                        'result': result.get('result'),
                        'steps_taken': result.get('steps_taken', 0),
                        'action_names': result.get('action_names', []),
                        'steps_info': result.get('steps_info', []),
                        'urls': result.get('urls', []),
                        'extracted_content': result.get('extracted_content', [])
                    }
                    yield f"data: {json.dumps(complete_data)}\n\n"
                else:
                    yield f"data: {json.dumps({'type': 'error', 'message': 'Task execution did not return a result'})}\n\n"
                    
            except Exception as e:
                logger.error(f"Streaming error: {e}", exc_info=True)
                yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
            finally:
                event_streamer.stop_capturing(stream_id)
                if hasattr(runner, '_current_stream_id'):
                    delattr(runner, '_current_stream_id')
        
        response = StreamingHttpResponse(event_stream(), content_type='text/event-stream')
        response['Cache-Control'] = 'no-cache'
        response['X-Accel-Buffering'] = 'no'
        return response
        
    except Exception as e:
        logger.error(f"Browser Use stream error: {e}", exc_info=True)
        def error_stream():
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
        response = StreamingHttpResponse(error_stream(), content_type='text/event-stream')
        response['Cache-Control'] = 'no-cache'
        response['X-Accel-Buffering'] = 'no'
        return response


@api_view(['GET', 'POST'])
def llm_settings(request):
    """Get or update LLM settings."""
    logger = logging.getLogger(__name__)
    
    try:
        if request.method == 'GET':
            # Get current LLM settings
            settings_obj = LLMSettings.objects.first()
            if settings_obj:
                serializer = LLMSettingsSerializer(settings_obj)
                return Response(serializer.data)
            else:
                # Return default settings if none exist
                return Response({
                    'id': None,
                    'provider': 'ChatBrowserUse',
                    'model_name': 'gpt-4o-mini',
                    'api_key': '',
                    'created_at': None,
                    'updated_at': None
                })
        
        elif request.method == 'POST':
            # Create or update LLM settings
            data = request.data
            
            # Get or create settings object (keep only one)
            settings_obj, created = LLMSettings.objects.get_or_create(pk=1)
            
            # Update fields
            if 'provider' in data:
                settings_obj.provider = data['provider']
            if 'model_name' in data:
                settings_obj.model_name = data['model_name']
            if 'api_key' in data:
                settings_obj.api_key = data['api_key']
            
            settings_obj.save()
            
            serializer = LLMSettingsSerializer(settings_obj)
            return Response(serializer.data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
    
    except Exception as e:
        logger.error(f"LLM settings error: {e}", exc_info=True)
        return Response(
            {'error': str(e)},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )
