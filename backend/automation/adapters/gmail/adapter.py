"""
Gmail API adapter using official Google API.
"""
from typing import Dict, List, Optional
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from datetime import datetime, timedelta
import os
from django.conf import settings
from automation.adapters.base import BaseAdapter


class GmailAdapter(BaseAdapter):
    """Gmail API adapter."""
    
    SCOPES = ['https://www.googleapis.com/auth/gmail.readonly',
              'https://www.googleapis.com/auth/gmail.send',
              'https://www.googleapis.com/auth/gmail.modify']
    
    def __init__(self, access_token: Optional[str] = None, sandbox_mode: bool = True):
        super().__init__(access_token)
        self.service = None
        self.credentials = None
        self.sandbox_mode = sandbox_mode
        
        if access_token and not sandbox_mode:
            self._initialize_service()
    
    def _initialize_service(self) -> None:
        """Initialize Gmail service with credentials."""
        if not self.access_token:
            return
        
        try:
            creds = Credentials(token=self.access_token)
            if creds.expired:
                creds.refresh(Request())
            
            self.service = build('gmail', 'v1', credentials=creds)
            self.credentials = creds
        except Exception as e:
            # Handle token refresh or other errors
            pass
    
    def is_authenticated(self) -> bool:
        """Check if adapter is authenticated."""
        return self.service is not None
    
    def authenticate(self, **kwargs) -> bool:
        """Authenticate with Gmail."""
        # This would typically be called after OAuth flow
        if self.access_token:
            self._initialize_service()
            return self.is_authenticated()
        return False
    
    def get_authorization_url(self) -> str:
        """Get OAuth authorization URL."""
        client_id = os.getenv('GMAIL_CLIENT_ID')
        client_secret = os.getenv('GMAIL_CLIENT_SECRET')
        redirect_uri = os.getenv('GMAIL_REDIRECT_URI', 'http://localhost:8000/api/integrations/gmail_callback/')
        
        if not client_id or not client_secret:
            raise ValueError("Gmail OAuth credentials not configured")
        
        flow = Flow.from_client_config(
            {
                "web": {
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                    "token_uri": "https://oauth2.googleapis.com/token",
                    "redirect_uris": [redirect_uri]
                }
            },
            scopes=self.SCOPES,
            redirect_uri=redirect_uri
        )
        
        authorization_url, _ = flow.authorization_url(
            access_type='offline',
            include_granted_scopes='true'
        )
        
        return authorization_url
    
    def exchange_code_for_tokens(self, code: str) -> Dict:
        """Exchange authorization code for tokens."""
        client_id = os.getenv('GMAIL_CLIENT_ID')
        client_secret = os.getenv('GMAIL_CLIENT_SECRET')
        redirect_uri = os.getenv('GMAIL_REDIRECT_URI', 'http://localhost:8000/api/integrations/gmail_callback/')
        
        flow = Flow.from_client_config(
            {
                "web": {
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                    "token_uri": "https://oauth2.googleapis.com/token",
                    "redirect_uris": [redirect_uri]
                }
            },
            scopes=self.SCOPES,
            redirect_uri=redirect_uri
        )
        
        flow.fetch_token(code=code)
        credentials = flow.credentials
        
        return {
            'access_token': credentials.token,
            'refresh_token': credentials.refresh_token,
            'expires_at': credentials.expiry.isoformat() if credentials.expiry else None
        }
    
    def get_token_expiry(self, tokens: Dict) -> Optional[datetime]:
        """Get token expiry datetime."""
        expires_at = tokens.get('expires_at')
        if expires_at:
            if isinstance(expires_at, str):
                return datetime.fromisoformat(expires_at)
            return expires_at
        return None
    
    def list_messages(self, query: str = '', max_results: int = 10) -> List[Dict]:
        """List Gmail messages."""
        if not self.service:
            raise ValueError("Not authenticated")
        
        try:
            results = self.service.users().messages().list(
                userId='me',
                q=query,
                maxResults=max_results
            ).execute()
            
            messages = results.get('messages', [])
            return messages
        except Exception as e:
            raise ValueError(f"Failed to list messages: {str(e)}")
    
    def read_message(self, message_id: str) -> Dict:
        """Read a Gmail message."""
        if not self.service:
            raise ValueError("Not authenticated")
        
        try:
            message = self.service.users().messages().get(
                userId='me',
                id=message_id
            ).execute()
            
            return message
        except Exception as e:
            raise ValueError(f"Failed to read message: {str(e)}")
    
    def send_message(self, to: str, subject: str, body: str, **kwargs) -> Dict:
        """Send a Gmail message."""
        # Sandbox mode: simulate send without actual API call
        if self.sandbox_mode:
            return {
                'id': f'sandbox-{int(time.time())}',
                'threadId': f'sandbox-thread-{int(time.time())}',
                'labelIds': ['SENT'],
                'sandbox': True,
                'simulated': True,
                'to': to,
                'subject': subject,
                'body_preview': body[:100]
            }
        
        if not self.service:
            raise ValueError("Not authenticated")
        
        try:
            from email.mime.text import MIMEText
            from email.mime.multipart import MIMEMultipart
            import base64
            import time
            
            message = MIMEMultipart()
            message['to'] = to
            message['subject'] = subject
            message.attach(MIMEText(body, 'plain'))
            
            raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode('utf-8')
            
            send_result = self.service.users().messages().send(
                userId='me',
                body={'raw': raw_message}
            ).execute()
            
            return send_result
        except Exception as e:
            raise ValueError(f"Failed to send message: {str(e)}")
    
    def reply_message(self, message_id: str, body: str) -> Dict:
        """Reply to a Gmail message."""
        if not self.service:
            raise ValueError("Not authenticated")
        
        try:
            # Get original message
            original = self.read_message(message_id)
            headers = original['payload'].get('headers', [])
            
            # Extract original subject and from
            subject = next((h['value'] for h in headers if h['name'] == 'Subject'), 'Re: ')
            if not subject.startswith('Re: '):
                subject = f"Re: {subject}"
            
            to = next((h['value'] for h in headers if h['name'] == 'From'), '')
            
            # Send reply
            return self.send_message(to=to, subject=subject, body=body)
        except Exception as e:
            raise ValueError(f"Failed to reply to message: {str(e)}")

