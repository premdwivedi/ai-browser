"""
API views for recording ingestion and management.
"""
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.shortcuts import get_object_or_404
from django.conf import settings
import json
import os

from .models import Recording, Workflow
from .recordings_serializers import RecordingSerializer
from video_analysis.recording_analyzer import RecordingAnalyzer


class RecordingViewSet(viewsets.ModelViewSet):
    """ViewSet for Recording CRUD operations."""
    queryset = Recording.objects.all()
    serializer_class = RecordingSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    
    def create(self, request, *args, **kwargs):
        """Handle recording upload - legacy endpoint."""
        return Response(
            {'error': 'Use /api/recordings/finish/ endpoint'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    @action(detail=False, methods=['post'])
    def finish(self, request):
        """
        Finish recording and trigger analysis.
        
        Accepts:
        - video: Video file (webm/mp4)
        - event_log: JSON string of events
        - snapshot_*: Image files for snapshots
        - metadata: JSON string with recording metadata
        """
        try:
            # Extract files and data
            video_file = request.FILES.get('video')
            event_log_str = request.data.get('event_log', '[]')
            metadata_str = request.data.get('metadata', '{}')
            
            # Parse JSON
            try:
                event_log = json.loads(event_log_str) if isinstance(event_log_str, str) else event_log_str
            except json.JSONDecodeError:
                event_log = []
            
            try:
                metadata = json.loads(metadata_str) if isinstance(metadata_str, str) else metadata_str
            except json.JSONDecodeError:
                metadata = {}
            
            # Collect snapshots
            snapshots = []
            snapshot_index = 0
            while f'snapshot_{snapshot_index}' in request.FILES:
                snapshot_file = request.FILES[f'snapshot_{snapshot_index}']
                snapshots.append({
                    'index': snapshot_index,
                    'filename': snapshot_file.name,
                    'size': snapshot_file.size
                })
                snapshot_index += 1
            
            # Create recording record
            recording = Recording.objects.create(
                video_file=video_file,
                event_log=event_log,
                snapshots=snapshots,
                metadata=metadata,
                status='pending',
                created_by=request.user if request.user.is_authenticated else None
            )
            
            # Save snapshot files
            snapshot_dir = os.path.join(settings.MEDIA_ROOT, 'recordings', 'snapshots', str(recording.id))
            os.makedirs(snapshot_dir, exist_ok=True)
            
            snapshot_index = 0
            while f'snapshot_{snapshot_index}' in request.FILES:
                snapshot_file = request.FILES[f'snapshot_{snapshot_index}']
                snapshot_path = os.path.join(snapshot_dir, f'snapshot_{snapshot_index}.png')
                with open(snapshot_path, 'wb') as f:
                    for chunk in snapshot_file.chunks():
                        f.write(chunk)
                snapshot_index += 1
            
            # Trigger analysis (synchronous for MVP)
            try:
                recording.status = 'processing'
                recording.save()
                
                analyzer = RecordingAnalyzer(
                    fps=getattr(settings, 'VIDEO_FPS', 2),
                    confidence_threshold=getattr(settings, 'VIDEO_CONFIDENCE_THRESHOLD', 0.6)
                )
                
                workflow_data = analyzer.analyze(
                    recording_path=recording.video_file.path if recording.video_file else None,
                    event_log=event_log,
                    snapshots_dir=snapshot_dir,
                    metadata=metadata
                )
                
                # Create workflow
                workflow = Workflow.objects.create(
                    name=metadata.get('name', f'Workflow from Recording {recording.id}'),
                    description=metadata.get('description', ''),
                    workflow_json=workflow_data,
                    video_metadata={
                        'recording_id': recording.id,
                        'recording_method': 'electron',
                        'event_count': len(event_log),
                        'snapshot_count': len(snapshots),
                        **metadata
                    },
                    created_by=request.user if request.user.is_authenticated else None
                )
                
                recording.workflow = workflow
                recording.status = 'completed'
                recording.save()
                
                return Response({
                    'recording_id': recording.id,
                    'workflow_id': workflow.id,
                    'status': 'completed'
                }, status=status.HTTP_201_CREATED)
                
            except Exception as e:
                recording.status = 'failed'
                recording.save()
                return Response(
                    {'error': f'Analysis failed: {str(e)}'},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR
                )
        
        except Exception as e:
            return Response(
                {'error': f'Recording upload failed: {str(e)}'},
                status=status.HTTP_400_BAD_REQUEST
            )
    
    @action(detail=True, methods=['get'])
    def status(self, request, pk=None):
        """Get recording status."""
        recording = self.get_object()
        return Response({
            'id': recording.id,
            'status': recording.status,
            'workflow_id': recording.workflow.id if recording.workflow else None,
            'created_at': recording.created_at,
            'processed_at': recording.processed_at
        })

