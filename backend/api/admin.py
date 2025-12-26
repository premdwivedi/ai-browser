"""
Django admin configuration.
"""
from django.contrib import admin
from .models import Workflow, WorkflowRun, AuditLog, Integration


@admin.register(Workflow)
class WorkflowAdmin(admin.ModelAdmin):
    list_display = ['name', 'version', 'created_by', 'created_at']
    list_filter = ['created_at', 'version']
    search_fields = ['name', 'description']


@admin.register(WorkflowRun)
class WorkflowRunAdmin(admin.ModelAdmin):
    list_display = ['workflow', 'run_mode', 'status', 'started_at']
    list_filter = ['status', 'run_mode', 'started_at']
    search_fields = ['workflow__name']


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ['run', 'step_index', 'step_type', 'action', 'result', 'timestamp']
    list_filter = ['result', 'step_type', 'timestamp']
    search_fields = ['action', 'error_trace']


@admin.register(Integration)
class IntegrationAdmin(admin.ModelAdmin):
    list_display = ['user', 'service', 'is_active', 'created_at']
    list_filter = ['service', 'is_active', 'created_at']
    search_fields = ['user__username']

