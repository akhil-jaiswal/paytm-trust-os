"""Strict Pydantic v2 schemas for AI structured intent extraction, reconciliation, and API endpoints."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

IntendedAction = Literal[
    "pay_merchant",
    "receive_refund",
    "receive_prize",
    "kyc_update",
    "peer_transfer",
    "account_verification",
    "unknown",
]
IntendedDirection = Literal["outgoing", "incoming", "none", "unknown"]
RiskLevel = Literal["low", "medium", "high", "uncertain"]
ProposedFlowType = Literal["pay_intent", "collect_request", "qr_scan", "mandate", "unknown"]
LanguageCode = Literal["en", "hi", "hinglish", "kn"]
ChannelType = Literal["text", "conversation", "context"]
AlertSeverity = Literal["high", "medium", "low"]
AlertReviewStatus = Literal["unreviewed", "acknowledged", "escalated", "dismissed"]
ResolutionStatus = Literal[
    "open",
    "verified_safe",
    "avoided_unsafe_payment",
    "reported_by_user",
    "closed",
]
SandboxDecision = Literal["paused_to_verify", "cancelled_payment", "proceeded_in_simulation", "pending"]


class ExtractedFinancialIntent(BaseModel):
    """Structured financial intent & manipulation evidence schema validated from AI output."""

    model_config = ConfigDict(extra="forbid")

    intended_action: IntendedAction
    intended_direction: IntendedDirection
    claimed_purpose: str = Field(min_length=2, max_length=300)
    stated_amount_inr: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    stated_counterparty: str | None = Field(default=None, max_length=160)
    stated_upi_id: str | None = Field(default=None, max_length=160)

    urgency_pressure_detected: bool
    authority_impersonation_detected: bool
    secrecy_or_screen_share_detected: bool

    manipulation_tactics: list[str] = Field(default_factory=list, max_length=8)
    supporting_evidence_quotes: list[str] = Field(default_factory=list, max_length=6)
    uncertainty_notes: list[str] = Field(default_factory=list, max_length=6)

    confidence_score: float = Field(ge=0.0, le=1.0)
    risk_level: RiskLevel
    verification_guidance: list[str] = Field(min_length=1, max_length=6)
    summary: str = Field(min_length=8, max_length=600)


class ProposedTransactionInput(BaseModel):
    """Optional proposed UPI transaction context submitted alongside an analysis or to Intent Firewall."""

    model_config = ConfigDict(extra="forbid")

    proposed_flow_type: ProposedFlowType = "unknown"
    proposed_amount_inr: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    proposed_recipient_name: str | None = Field(default=None, max_length=160)
    proposed_upi_id: str | None = Field(default=None, max_length=160)
    proposed_note: str | None = Field(default=None, max_length=240)


class AnalyzeTextRequest(BaseModel):
    """Request payload for consent-governed text/context AI intent analysis."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=10, max_length=8000)
    channel: ChannelType = "text"
    language: LanguageCode = "en"
    consent_ai: bool
    consent_persist: bool = True
    proposed_transaction: ProposedTransactionInput | None = None

    @field_validator("text")
    @classmethod
    def require_meaningful_text(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 10:
            raise ValueError("Please provide at least 10 non-whitespace characters of context.")
        return cleaned


class MismatchItem(BaseModel):
    """Single deterministic transaction reconciliation discrepancy."""

    rule_code: str
    category: Literal[
        "direction_mismatch",
        "amount_inconsistency",
        "recipient_inconsistency",
        "ambiguous_purpose",
        "missing_verification",
        "manipulation_signal",
    ]
    severity: AlertSeverity
    title: str
    explanation: str


class ReconciliationResponse(BaseModel):
    """Result from deterministic Payment Intent Firewall reconciliation."""

    id: UUID | None = None
    analysis_id: UUID | None = None
    intended_action: IntendedAction
    intended_direction: IntendedDirection
    intended_amount_inr: float | None
    intended_recipient: str | None
    proposed_flow_type: ProposedFlowType
    proposed_amount_inr: float | None
    proposed_recipient_name: str | None
    proposed_upi_id: str | None
    proposed_note: str | None
    mismatch_detected: bool
    mismatches: list[MismatchItem]
    overall_verdict: Literal[
        "mismatch_detected",
        "verification_required",
        "caution_incomplete",
        "no_rule_conflict_detected",
    ]
    safety_disclaimer: str
    sandbox_user_decision: SandboxDecision | None = None
    created_at: datetime | None = None


class ReconcileRequest(BaseModel):
    """Standalone or analysis-linked deterministic reconciliation request."""

    model_config = ConfigDict(extra="forbid")

    analysis_id: UUID | None = None
    intended_action: IntendedAction = "unknown"
    intended_direction: IntendedDirection = "unknown"
    intended_amount_inr: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    intended_recipient: str | None = Field(default=None, max_length=160)
    proposed_flow_type: ProposedFlowType = "unknown"
    proposed_amount_inr: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    proposed_recipient_name: str | None = Field(default=None, max_length=160)
    proposed_upi_id: str | None = Field(default=None, max_length=160)
    proposed_note: str | None = Field(default=None, max_length=240)
    context_notes: str | None = Field(default=None, max_length=1000)


class SandboxDecisionUpdate(BaseModel):
    """User's simulated decision in the Interactive Payment Sandbox."""

    model_config = ConfigDict(extra="forbid")
    decision: SandboxDecision


class AnalysisResponse(BaseModel):
    """Response returned after genuine AI intent analysis."""

    id: UUID | None = None
    persisted: bool
    channel: ChannelType
    language: LanguageCode
    redaction_applied: bool
    redacted_fields: list[str]
    input_excerpt: str
    ai_provider: str
    ai_model: str
    ai_latency_ms: int
    extracted_intent: ExtractedFinancialIntent
    risk_level: RiskLevel
    flagged: bool
    reconciliation: ReconciliationResponse | None = None
    created_at: datetime


class AlertResponse(BaseModel):
    """Session-scoped alert derived strictly from flagged analyses or firewall mismatches."""

    id: UUID
    analysis_id: UUID | None
    reconciliation_id: UUID | None
    severity: AlertSeverity
    title: str
    summary: str
    review_status: AlertReviewStatus
    created_at: datetime
    updated_at: datetime


class AlertStatusUpdate(BaseModel):
    """Update alert review status."""

    model_config = ConfigDict(extra="forbid")
    review_status: AlertReviewStatus


class ResolutionResponse(BaseModel):
    """User-managed case resolution record."""

    id: UUID
    analysis_id: UUID | None
    reconciliation_id: UUID | None
    incident_description: str
    complaint_draft: str
    status: ResolutionStatus
    created_at: datetime
    updated_at: datetime


class ResolutionCreateRequest(BaseModel):
    """Create a resolution case for an analysis or incident description."""

    model_config = ConfigDict(extra="forbid")

    analysis_id: UUID | None = None
    reconciliation_id: UUID | None = None
    incident_description: str = Field(min_length=10, max_length=2000)
    complaint_draft: str | None = Field(default=None, max_length=4000)


class ResolutionUpdateRequest(BaseModel):
    """Update editable incident description, complaint draft, or outcome status."""

    model_config = ConfigDict(extra="forbid")

    incident_description: str | None = Field(default=None, min_length=10, max_length=2000)
    complaint_draft: str | None = Field(default=None, min_length=10, max_length=4000)
    status: ResolutionStatus | None = None


class DashboardStatsResponse(BaseModel):
    """Real session-scoped dashboard metrics (zero fabricated counts or trends)."""

    workspace_code: str
    total_analyses: int
    flagged_cases: int
    intent_mismatches: int
    total_reconciliations: int
    resolved_cases: int
    resolvable_cases: int
    resolution_rate: float | None
    unreviewed_alerts: int


class SessionStatusResponse(BaseModel):
    """Anonymous workspace session metadata and prototype AI status."""

    workspace_code: str
    ai_configured: bool
    ai_provider: str
    ai_model: str
    prototype_label: str
    disclaimer: str


class HealthResponse(BaseModel):
    """Backend service health & dependency readiness."""

    status: Literal["ok", "degraded"]
    database_connected: bool
    ai_configured: bool
    ai_provider: str
    ai_model: str
    environment: str
