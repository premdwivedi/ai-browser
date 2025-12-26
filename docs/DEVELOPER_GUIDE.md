# Developer Guide

## Architecture Overview

### System Components

1. **Browser Operator**: AI browser with multi-agent platform for recording and execution
2. **Django Backend**: API server and workflow engine
3. **Video Analysis**: Combines DOM events + video frames
4. **Automation Runners**: Browser Operator (primary), Playwright, or PyAutoGUI
5. **MCP Servers**: For API-based execution (e.g., Gmail via Claude-Post)

### Data Flow

```
User Action (Gmail/LinkedIn)
    ↓
Browser Operator (captures DOM events)
    ↓
Agent Server (packages artifacts)
    ↓
Backend API (/api/recordings/finish/)
    ↓
Recording Analyzer (combines events + video)
    ↓
Workflow JSON (canonical format)
    ↓
Workflow Executor (Browser Operator, MCP, or Playwright)
```

## Browser Operator Integration

### Event Capture

Browser Operator captures:

- **Clicks**: Element, selector hint, position
- **Input**: Typed text, field type, value
- **Navigation**: URL changes, page loads
- **Focus**: Field focus events
- **Form Submit**: Form submissions

### Selector Hints

Instead of fragile CSS selectors, we use "selector hints":

```javascript
// Format: "id | text:... | [name=...] | tag.class"
selectorHint = "#compose | text:\"Compose\" | button.compose"
```

This provides multiple fallback options for element matching.

### Redaction

Sensitive data is redacted before sending to main process:

```javascript
if (shouldRedact(element, value)) {
    eventData.value = '[REDACTED]';
    eventData.redacted = true;
}
```

## Backend Development

### Adding New Adapters

1. Create adapter in `backend/automation/adapters/{service}/adapter.py`:

```python
from automation.adapters.base import BaseAdapter

class MyServiceAdapter(BaseAdapter):
    def send_message(self, to, subject, body):
        # Implementation
        pass
```

2. Register in `backend/automation/adapters/registry.py`:

```python
from .myservice.adapter import MyServiceAdapter

registry.register('myservice', MyServiceAdapter)
```

3. Update semantic detection in `recording_analyzer.py`:

```python
if 'myservice.com' in url:
    semantics['service'] = 'myservice'
```

### Workflow Execution

The `WorkflowExecutor` supports multiple execution modes:

- **dry_run**: Simulate without side effects
- **interactive**: Step-by-step with user confirmation
- **full_run**: Execute all steps

Execution order:
1. Check if step has API adapter
2. If yes and authenticated → use API
3. Else → use UI automation (Playwright or PyAutoGUI)

### Variable Detection

Variables are detected automatically:

- Email addresses → `recipient_email`
- Subject fields → `email_subject`
- Long text → `email_body` or `text_content`
- URLs → `url`

Users can override in workflow editor.

## Browser Operator Integration

### Recording and Automation

Browser Operator provides its own APIs for recording and automation. See `docs/BROWSER_OPERATOR_SETUP.md` for integration details.

### API Client

All API calls go through the Django REST API:

```python
# Example: Execute workflow via API
POST /api/workflows/{id}/run/
{
    "run_mode": "full_run",
    "confirm_destructive": true
}
```

See `docs/api-spec.md` for full API documentation.

## Testing

### Unit Tests

```bash
# Test recording analyzer
pytest backend/tests/test_recording_analyzer.py

# Test Playwright runner
pytest backend/tests/test_playwright_runner.py
```

### Integration Tests

```bash
# Full flow test
pytest backend/tests/test_integration.py
```

### Test Data

Sample recording artifacts in `backend/tests/sample_recording.json`

## Debugging

### Browser Operator

1. Check Browser Operator DevTools console
2. Check agent-server logs: `browser-operator/agent-server/nodejs/logs/`
3. Monitor agent-server API: `curl http://localhost:8081/status`
4. Check agent-server connection: `curl http://localhost:8081/clients`

### Backend

1. Enable debug logging:
```python
import logging
logging.basicConfig(level=logging.DEBUG)
```

2. Check workflow JSON:
```python
workflow = Workflow.objects.get(id=1)
print(json.dumps(workflow.workflow_json, indent=2))
```

### Playwright

1. Run with `headless=False` to see browser
2. Use `page.screenshot()` for debugging
3. Enable slow motion: `slow_mo=1000`

## Performance Optimization

### Video Analysis

- Use low FPS (2 fps default) for faster processing
- Process frames in parallel where possible
- Cache OCR results

### Event Processing

- Batch events before sending to backend
- Compress event log JSON
- Use streaming for large recordings

### Workflow Execution

- Cache adapter instances
- Parallel execution for independent steps
- Retry logic with exponential backoff

## Deployment

### Production Checklist

- [ ] HTTPS enabled
- [ ] Environment variables set
- [ ] Database migrations run
- [ ] Static files collected
- [ ] Playwright browsers installed
- [ ] Tesseract installed
- [ ] OAuth credentials configured
- [ ] Error tracking configured
- [ ] Logging configured
- [ ] Backup strategy in place

### Environment Variables

```bash
# Backend
SECRET_KEY=...
DEBUG=False
ALLOWED_HOSTS=...
DATABASE_URL=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

# Browser Operator
BROWSER_OPERATOR_URL=http://localhost:8081
```

## Contributing

1. Fork repository
2. Create feature branch
3. Write tests
4. Submit pull request

See CONTRIBUTING.md for details.

