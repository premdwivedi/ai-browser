"""
Token encryption utilities.
"""
from cryptography.fernet import Fernet
from django.conf import settings
import base64


def get_encryption_key() -> bytes:
    """Get or generate encryption key."""
    key_str = settings.ENCRYPTION_KEY
    
    # Ensure key is 32 bytes for Fernet
    if len(key_str) < 32:
        key_str = key_str.ljust(32, '0')
    elif len(key_str) > 32:
        key_str = key_str[:32]
    
    # Encode to base64 for Fernet
    key_bytes = key_str.encode('utf-8')
    key_b64 = base64.urlsafe_b64encode(key_bytes)
    
    return key_b64


def encrypt_token(token: str) -> str:
    """Encrypt a token."""
    key = get_encryption_key()
    f = Fernet(key)
    encrypted = f.encrypt(token.encode('utf-8'))
    return encrypted.decode('utf-8')


def decrypt_token(encrypted_token: str) -> str:
    """Decrypt a token."""
    key = get_encryption_key()
    f = Fernet(key)
    decrypted = f.decrypt(encrypted_token.encode('utf-8'))
    return decrypted.decode('utf-8')

