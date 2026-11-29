"""Symmetric encryption for secrets at rest (Fernet = AES-128-CBC + HMAC-SHA256)."""

from __future__ import annotations

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings


@lru_cache
def _fernet() -> Fernet:
    settings = get_settings()
    key = settings.data_encryption_key
    if not key:
        # Development fallback derived from SECRET_KEY (production refuses to start without a key).
        key = base64.urlsafe_b64encode(hashlib.sha256(settings.secret_key.encode()).digest()).decode()
    return Fernet(key.encode())


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Cannot decrypt value: wrong DATA_ENCRYPTION_KEY?") from exc


def subject_key(value: str) -> str:
    """Stable pseudonymous key for a person (normalized email/phone) — links consents and promo usage
    without storing raw identifiers in those tables."""
    pepper = get_settings().secret_key
    return hashlib.sha256(f"{pepper}:{value.strip().lower()}".encode()).hexdigest()
