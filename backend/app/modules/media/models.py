from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.config import get_settings
from app.db.base import Base, UUIDPk, utcnow


class MediaFile(UUIDPk, Base):
    """Metadata only — the binary lives in S3-compatible storage, never in PostgreSQL."""

    __tablename__ = "media_files"

    storage_key: Mapped[str] = mapped_column(String(300), unique=True)
    original_filename: Mapped[str] = mapped_column(String(255), default="", server_default="")
    content_type: Mapped[str] = mapped_column(String(64))
    size_bytes: Mapped[int] = mapped_column(Integer)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    checksum_sha256: Mapped[str] = mapped_column(String(64), index=True)
    # {"thumb": {"key": "...", "width": 320, "height": 427}, "medium": {...}}
    renditions: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    alt: Mapped[str] = mapped_column(String(250), default="", server_default="")
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)

    @property
    def url(self) -> str:
        return public_url(self.storage_key)

    def rendition_url(self, name: str) -> str:
        rendition = (self.renditions or {}).get(name)
        return public_url(rendition["key"]) if rendition else self.url


def public_url(key: str) -> str:
    return f"{get_settings().media_public_base_url.rstrip('/')}/{key}"
