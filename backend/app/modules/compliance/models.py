"""Russian-market compliance entities: consents (152-ФЗ), legal document versions,
data-subject requests, seller legal profile, and «Честный знак» marking codes."""

from __future__ import annotations

import uuid
from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, ForeignKey, Index, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.db.types import enum_check, enum_column


class ConsentType(StrEnum):
    personal_data = "personal_data"  # согласие на обработку ПДн
    terms = "terms"  # акцепт оферты / условий продажи
    marketing_email = "marketing_email"
    marketing_sms = "marketing_sms"


class LegalDocumentKind(StrEnum):
    privacy_policy = "privacy_policy"
    personal_data_consent = "personal_data_consent"
    terms_of_sale = "terms_of_sale"
    marketing_consent = "marketing_consent"


class DataRequestType(StrEnum):
    access = "access"  # предоставление сведений
    deletion = "deletion"  # удаление / уничтожение
    rectification = "rectification"
    restriction = "restriction"  # блокирование
    consent_withdrawal = "consent_withdrawal"


class DataRequestStatus(StrEnum):
    received = "received"
    in_progress = "in_progress"
    completed = "completed"
    rejected = "rejected"


class MarkingCodeStatus(StrEnum):
    """Lifecycle of a «Честный знак» identification code for one physical unit."""

    received = "received"  # imported, physically in stock
    reserved = "reserved"  # scanned & attached to an order item at packing
    sold = "sold"  # left the warehouse; included in the fiscal receipt
    returned = "returned"  # came back via return, can be resold after check
    written_off = "written_off"  # withdrawn from circulation (defect, loss)


class LegalDocument(UUIDPk, Timestamps, Base):
    __tablename__ = "legal_documents"
    __table_args__ = (
        UniqueConstraint("kind", "version"),
        Index("uq_legal_documents_current", "kind", unique=True, postgresql_where=text("is_current")),
        enum_check("kind", LegalDocumentKind),
    )

    kind: Mapped[str] = enum_column(LegalDocumentKind)
    version: Mapped[str] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(500))
    is_current: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_legally_approved: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    published_at: Mapped[datetime | None]


class CustomerConsent(UUIDPk, Base):
    """Evidence of a consent given/withdrawn: who, which document version, when, from where.
    Rows are never updated except to set ``withdrawn_at``."""

    __tablename__ = "customer_consents"
    __table_args__ = (
        Index("ix_customer_consents_user", "user_id", "consent_type"),
        Index("ix_customer_consents_subject", "subject_key"),
        Index("ix_customer_consents_order", "order_id"),
        enum_check("consent_type", ConsentType),
    )

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    subject_key: Mapped[str] = mapped_column(String(64))  # sha256 of normalized email/phone
    consent_type: Mapped[str] = enum_column(ConsentType)
    document_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("legal_documents.id", ondelete="RESTRICT"))
    document_version: Mapped[str | None] = mapped_column(String(20))
    granted: Mapped[bool] = mapped_column(Boolean)
    source: Mapped[str] = mapped_column(String(30))  # checkout | registration | profile | admin
    ip_address: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now(), default=utcnow)
    withdrawn_at: Mapped[datetime | None]


class DataSubjectRequest(UUIDPk, Timestamps, Base):
    __tablename__ = "data_subject_requests"
    __table_args__ = (enum_check("type", DataRequestType), enum_check("status", DataRequestStatus))

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    contact_email: Mapped[str] = mapped_column(String(254))
    type: Mapped[str] = enum_column(DataRequestType)
    status: Mapped[str] = enum_column(DataRequestStatus, default=DataRequestStatus.received)
    details: Mapped[str] = mapped_column(String(2000), default="", server_default="")
    due_at: Mapped[datetime]
    resolution: Mapped[str | None] = mapped_column(String(2000))
    handled_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completed_at: Mapped[datetime | None]
    export_payload: Mapped[dict | None] = mapped_column(JSONB)


class MerchantLegalProfile(UUIDPk, Timestamps, Base):
    """Seller of record. Deliberately does NOT assume a Russian ООО/ИП: entity type and jurisdiction
    are explicit and ``is_verified`` stays false until a lawyer confirms the setup."""

    __tablename__ = "merchant_legal_profiles"
    __table_args__ = (
        Index("uq_merchant_legal_profiles_active", "is_active", unique=True, postgresql_where=text("is_active")),
    )

    entity_type: Mapped[str] = mapped_column(
        String(30), default="unknown", server_default="unknown"
    )  # unknown|ooo|ip|foreign_company|...
    jurisdiction: Mapped[str | None] = mapped_column(String(2))  # ISO country of registration
    legal_name: Mapped[str | None] = mapped_column(String(300))
    brand_owner_name: Mapped[str | None] = mapped_column(String(300))
    tax_id: Mapped[str | None] = mapped_column(String(20))  # ИНН / foreign TIN
    registration_number: Mapped[str | None] = mapped_column(String(30))  # ОГРН / ОГРНИП / foreign reg no
    kpp: Mapped[str | None] = mapped_column(String(9))
    legal_address: Mapped[str | None] = mapped_column(String(500))
    postal_address: Mapped[str | None] = mapped_column(String(500))
    tax_system: Mapped[str | None] = mapped_column(String(30))  # osn | usn_income | usn_income_outcome | ...
    vat_payer: Mapped[bool | None] = mapped_column(Boolean)
    default_vat_code: Mapped[str] = mapped_column(String(10), default="none", server_default="none")
    support_email: Mapped[str | None] = mapped_column(String(254))
    support_phone: Mapped[str | None] = mapped_column(String(20))
    pd_operator_registry_number: Mapped[str | None] = mapped_column(String(60))  # реестр операторов ПДн РКН
    data_storage_location: Mapped[str | None] = mapped_column(String(200))
    marking_participant_registered: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    verified_by: Mapped[str | None] = mapped_column(String(200))
    verified_at: Mapped[datetime | None]
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    notes: Mapped[str] = mapped_column(Text, default="", server_default="")


class MarkingCode(UUIDPk, Timestamps, Base):
    """Identification code of one physical unit. Admin-only — never exposed in public APIs."""

    __tablename__ = "marking_codes"
    __table_args__ = (
        Index("ix_marking_codes_variant_status", "variant_id", "status"),
        Index("ix_marking_codes_order_item", "order_item_id"),
        enum_check("status", MarkingCodeStatus),
    )

    variant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_variants.id", ondelete="RESTRICT"))
    code: Mapped[str] = mapped_column(String(255), unique=True)  # full DataMatrix content (CIS + crypto tail)
    gtin: Mapped[str | None] = mapped_column(String(14))
    status: Mapped[str] = enum_column(MarkingCodeStatus, default=MarkingCodeStatus.received)
    order_item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("order_items.id", ondelete="SET NULL"))
    # Exchange with the GIS MT («Честный знак»). Remains "not_sent" until the integration is connected.
    gis_mt_status: Mapped[str] = mapped_column(String(30), default="not_sent", server_default="not_sent")
    history: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
