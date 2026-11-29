"""Column helpers: string-backed enums guarded by CHECK constraints (simpler migrations than PG ENUM)."""

from __future__ import annotations

from enum import StrEnum

from sqlalchemy import CheckConstraint, String
from sqlalchemy.orm import mapped_column


def enum_column(enum_cls: type[StrEnum], *, default: StrEnum | None = None, nullable: bool = False, **kwargs):
    return mapped_column(
        String(32),
        default=default.value if default is not None else None,
        server_default=default.value if default is not None else None,
        nullable=nullable,
        **kwargs,
    )


def enum_check(column: str, enum_cls: type[StrEnum], name: str | None = None) -> CheckConstraint:
    values = ", ".join(f"'{e.value}'" for e in enum_cls)
    return CheckConstraint(f"{column} IN ({values})", name=name or f"{column}_valid")
