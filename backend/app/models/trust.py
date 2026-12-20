"""Core PostgreSQL ORM models for anonymous sessions, analyses, reconciliations, alerts, and resolutions."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class WorkspaceSession(Base):
    """Isolated anonymous visitor demo workspace session."""

    __tablename__ = "workspace_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    workspace_code: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    analyses: Mapped[list["AnalysisRecord"]] = relationship(back_populates="session", cascade="all, delete-orphan")
    reconciliations: Mapped[list["ReconciliationRecord"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )
    alerts: Mapped[list["RiskAlert"]] = relationship(back_populates="session", cascade="all, delete-orphan")
    resolutions: Mapped[list["ResolutionCase"]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )


class AnalysisRecord(Base):
    """Consent-governed, data-minimized multimodal AI intent analysis record."""

    __tablename__ = "analyses"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspace_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    input_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="text")
    channel: Mapped[str] = mapped_column(String(32), nullable=False, default="text")
    language: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    detected_language: Mapped[str] = mapped_column(String(32), nullable=False, default="en")
    response_language: Mapped[str] = mapped_column(String(16), nullable=False, default="auto")
    consent_ai: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    consent_persist: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    redaction_applied: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    redacted_fields: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    input_excerpt: Mapped[str] = mapped_column(Text, nullable=False)
    has_image: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    image_mime_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    image_sha256: Mapped[str | None] = mapped_column(String(32), nullable=True)
    ai_provider: Mapped[str] = mapped_column(String(32), nullable=False)
    ai_model: Mapped[str] = mapped_column(String(64), nullable=False)
    ai_latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    token_usage: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    stage_timings_ms: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    extracted_intent: Mapped[dict] = mapped_column(JSONB, nullable=False)
    user_confirmed_details: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    risk_level: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    assessment_state: Mapped[str] = mapped_column(
        String(32), nullable=False, default="verification_recommended", index=True
    )
    flagged: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    session: Mapped[WorkspaceSession] = relationship(back_populates="analyses")
    reconciliations: Mapped[list["ReconciliationRecord"]] = relationship(back_populates="analysis")


class ReconciliationRecord(Base):
    """Deterministic payment intent reconciliation & interactive sandbox decision record."""

    __tablename__ = "reconciliations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspace_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("analyses.id", ondelete="SET NULL"), nullable=True, index=True
    )
    intended_action: Mapped[str] = mapped_column(String(32), nullable=False)
    intended_direction: Mapped[str] = mapped_column(String(16), nullable=False)
    intended_amount_inr: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    intended_recipient: Mapped[str | None] = mapped_column(String(160), nullable=True)

    proposed_flow_type: Mapped[str] = mapped_column(String(24), nullable=False)
    proposed_amount_inr: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    proposed_recipient_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    proposed_upi_id: Mapped[str | None] = mapped_column(String(160), nullable=True)
    proposed_note: Mapped[str | None] = mapped_column(String(240), nullable=True)

    mismatch_detected: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    mismatches: Mapped[list[dict]] = mapped_column(JSONB, nullable=False, default=list)
    overall_verdict: Mapped[str] = mapped_column(String(32), nullable=False)
    sandbox_user_decision: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)

    session: Mapped[WorkspaceSession] = relationship(back_populates="reconciliations")
    analysis: Mapped[AnalysisRecord | None] = relationship(back_populates="reconciliations")


class RiskAlert(Base):
    """Session-scoped risk alert derived strictly from flagged AI analyses or firewall mismatches."""

    __tablename__ = "risk_alerts"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspace_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("analyses.id", ondelete="CASCADE"), nullable=True
    )
    reconciliation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("reconciliations.id", ondelete="CASCADE"), nullable=True
    )
    severity: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    discrepancy_category: Mapped[str] = mapped_column(String(64), nullable=False, default="general_risk")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    verification_guidance: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    review_status: Mapped[str] = mapped_column(String(24), nullable=False, default="unreviewed", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    session: Mapped[WorkspaceSession] = relationship(back_populates="alerts")


class ResolutionCase(Base):
    """User-managed case resolution record driving genuine Resolution Rate telemetry."""

    __tablename__ = "resolutions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspace_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    analysis_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("analyses.id", ondelete="SET NULL"), nullable=True
    )
    reconciliation_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("reconciliations.id", ondelete="SET NULL"), nullable=True
    )
    incident_description: Mapped[str] = mapped_column(Text, nullable=False)
    complaint_draft: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="open", index=True)
    workflow_stage: Mapped[int] = mapped_column(Integer, nullable=False, default=2, server_default="2")
    draft_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    session: Mapped[WorkspaceSession] = relationship(back_populates="resolutions")
