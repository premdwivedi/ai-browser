"""
Test workflow for sending a test email via Gmail
"""
TEST_EMAIL_WORKFLOW = {
    "name": "Test Email Workflow",
    "description": "Send a test email with test subject to pr",
    "workflow_json": {
        "steps": [
            {
                "type": "navigate",
                "url": "https://mail.google.com",
                "timestamp": 0
            },
            {
                "type": "wait",
                "duration": 2.0,
                "timestamp": 1
            },
            {
                "type": "click",
                "selector_hint": "div[role='button'][aria-label*='Compose']",
                "description": "Click Compose button",
                "timestamp": 2
            },
            {
                "type": "wait",
                "duration": 1.0,
                "timestamp": 3
            },
            {
                "type": "type",
                "selector_hint": "input[name='to'], input[aria-label*='To']",
                "text": "pr",
                "description": "Type recipient email",
                "timestamp": 4
            },
            {
                "type": "wait",
                "duration": 0.5,
                "timestamp": 5
            },
            {
                "type": "type",
                "selector_hint": "input[name='subjectbox'], input[placeholder*='Subject']",
                "text": "test subject",
                "description": "Type email subject",
                "timestamp": 6
            },
            {
                "type": "wait",
                "duration": 0.5,
                "timestamp": 7
            },
            {
                "type": "type",
                "selector_hint": "div[contenteditable='true'][aria-label*='Message']",
                "text": "test email",
                "description": "Type email body",
                "timestamp": 8
            },
            {
                "type": "wait",
                "duration": 1.0,
                "timestamp": 9
            },
            {
                "type": "click",
                "selector_hint": "div[role='button'][aria-label*='Send']",
                "description": "Click Send button",
                "timestamp": 10
            }
        ]
    }
}


