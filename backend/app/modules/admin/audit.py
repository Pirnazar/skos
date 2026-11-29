"""Audit trail for administrative actions: who, when, what, on which entity, with what result."""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import mask_value, request_id_var
from app.db.session import get_sessionmaker
from app.modules.admin.models import AuditLog

_SECRET_FIELDS = {"password", "password_hash", "mfa_secret", "mfa_secret_encrypted", "token", "secret", "code"}


@dataclass
class Actor:
    user_id: uuid.UUID | None
    email: str | None
    permissions: frozenset[str] = field(default_factory=frozenset)
    role_codes: frozenset[str] = field(default_factory=frozenset)
    ip: str | None = None
    user_agent: str | None = None

    def can(self, permission: str) -> bool:
        return permission in self.permissions


SYSTEM_ACTOR = Actor(user_id=None, email="system")


def _sanitize(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: ("***" if k in _SECRET_FIELDS else _sanitize(mask_value(k, v))) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize(v) for v in value]
    if isinstance(value, uuid.UUID):
        return str(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def diff(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    changed = {}
    for key in set(before) | set(after):
        if before.get(key) != after.get(key):
            changed[key] = {"from": before.get(key), "to": after.get(key)}
    return changed


def snapshot(obj: Any, fields: list[str]) -> dict[str, Any]:
    return {f: getattr(obj, f, None) for f in fields}


async def record(
    session: AsyncSession,
    actor: Actor,
    action: str,
    *,
    entity_type: str | None = None,
    entity_id: Any = None,
    changes: dict[str, Any] | None = None,
    result: str = "success",
    category: str = "change",
) -> None:
    """Adds an audit row to the current transaction (committed together with the change itself)."""
    session.add(
        AuditLog(
            actor_user_id=actor.user_id,
            actor_email=actor.email,
            action=action,
            category=category,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id is not None else None,
            result=result,
            changes=_sanitize(changes or {}),
            ip_address=actor.ip,
            user_agent=(actor.user_agent or "")[:300] or None,
            request_id=request_id_var.get(),
        )
    )


async def record_standalone(actor: Actor, action: str, **kwargs: Any) -> None:
    """Writes an audit row in its own transaction — for denied/failed attempts whose main
    transaction is rolled back."""
    async with get_sessionmaker()() as session:
        await record(session, actor, action, **kwargs)
        await session.commit()
