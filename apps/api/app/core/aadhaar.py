"""Aadhaar numbers: encrypted at rest, masked everywhere except the employer's profile Show.

Never log the digits handled here. Error messages never contain the input.
"""

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet

from app.core.config import get_settings


@lru_cache
def _fernet() -> Fernet:
    settings = get_settings()
    if settings.aadhaar_key:
        return Fernet(settings.aadhaar_key.encode())
    if settings.is_production:
        raise RuntimeError("AADHAAR_KEY must be set in production")
    # Development only: a stable key derived from the session secret.
    digest = hashlib.sha256(b"aadhaar:" + settings.session_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_aadhaar(number: str) -> bytes:
    return _fernet().encrypt(number.encode())


def decrypt_aadhaar(token: bytes) -> str:
    return _fernet().decrypt(token).decode()


def mask_aadhaar(last4: str | None) -> str | None:
    """ "1234" -> "XXXX XXXX 1234"."""
    return f"XXXX XXXX {last4}" if last4 else None
