"""Consent evidence (152-ФЗ / 38-ФЗ «О рекламе»). Each consent is its own row, tied to the document version."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import subject_key
from app.modules.compliance.models import ConsentType, CustomerConsent, LegalDocument, LegalDocumentKind

DOCUMENT_FOR_CONSENT = {
    ConsentType.personal_data: LegalDocumentKind.personal_data_consent,
    ConsentType.terms: LegalDocumentKind.terms_of_sale,
    ConsentType.marketing_email: LegalDocumentKind.marketing_consent,
    ConsentType.marketing_sms: LegalDocumentKind.marketing_consent,
}


async def current_document(session: AsyncSession, kind: LegalDocumentKind) -> LegalDocument | None:
    return await session.scalar(
        select(LegalDocument).where(LegalDocument.kind == kind, LegalDocument.is_current.is_(True))
    )


async def record_consent(
    session: AsyncSession,
    *,
    consent_type: ConsentType,
    granted: bool,
    subject: str,
    source: str,
    user_id: uuid.UUID | None = None,
    order_id: uuid.UUID | None = None,
    ip: str | None = None,
    user_agent: str | None = None,
) -> CustomerConsent:
    document = await current_document(session, DOCUMENT_FOR_CONSENT[consent_type])
    consent = CustomerConsent(
        user_id=user_id,
        order_id=order_id,
        subject_key=subject_key(subject),
        consent_type=consent_type,
        document_id=document.id if document else None,
        document_version=document.version if document else None,
        granted=granted,
        source=source,
        ip_address=ip,
        user_agent=(user_agent or "")[:300] or None,
    )
    session.add(consent)
    return consent


async def withdraw(session: AsyncSession, *, user_id: uuid.UUID, consent_type: ConsentType) -> int:
    result = await session.execute(
        update(CustomerConsent)
        .where(
            CustomerConsent.user_id == user_id,
            CustomerConsent.consent_type == consent_type,
            CustomerConsent.granted.is_(True),
            CustomerConsent.withdrawn_at.is_(None),
        )
        .values(withdrawn_at=datetime.now(UTC))
    )
    return result.rowcount or 0


async def has_active_consent(session: AsyncSession, user_id: uuid.UUID, consent_type: ConsentType) -> bool:
    row = await session.scalar(
        select(CustomerConsent.id)
        .where(
            CustomerConsent.user_id == user_id,
            CustomerConsent.consent_type == consent_type,
            CustomerConsent.granted.is_(True),
            CustomerConsent.withdrawn_at.is_(None),
        )
        .limit(1)
    )
    return row is not None
