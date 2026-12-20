"""Strict Pydantic v2 schemas for multimodal AI intent extraction, reconciliation, and API endpoints."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, field_validator

IntendedAction = Literal[
    "pay_merchant",
    "receive_payment",
    "receive_refund",
    "receive_prize",
    "kyc_update",
    "peer_transfer",
    "account_verification",
    "unknown",
]
IntendedDirection = Literal["outgoing", "incoming", "none", "unknown"]
RiskLevel = Literal["low", "medium", "high", "uncertain"]
AssessmentState = Literal[
    "significant_discrepancy",
    "verification_recommended",
    "insufficient_information",
    "no_discrepancy_detected",
]
VerdictLabel = Literal["SAFE", "CAUTION", "HOLD"]
UncertaintyStatus = Literal["clear", "partial", "insufficient"]
ProposedFlowType = Literal["pay_intent", "collect_request", "qr_scan", "mandate", "unknown"]
InputMode = Literal["text", "screenshot", "voice_transcript", "manual"]
LanguageCode = Literal["auto", "en", "hi", "hinglish", "kn"]
ResponseLanguage = Literal["auto", "en", "hi", "hinglish", "kn"]
ChannelType = Literal["auto", "text", "conversation", "context"]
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
TrustBotSafetyState = Literal["cyan", "blue", "green", "amber", "red", "grey"]
WorkspaceTabLiteral = Literal["dashboard", "analyses", "intent-firewall", "evidence", "alerts", "resolution"]


class ExtractedFinancialIntent(BaseModel):
    """Structured financial intent & evidence-grounded AI assessment schema."""

    model_config = ConfigDict(extra="forbid")

    intended_action: IntendedAction
    intended_direction: IntendedDirection
    claimed_purpose: str = Field(min_length=2, max_length=300)
    expected_outcome: str | None = Field(default=None, max_length=300)
    stated_amount_inr: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    stated_counterparty: str | None = Field(default=None, max_length=160)
    stated_upi_id: str | None = Field(default=None, max_length=160)

    detected_language: str = Field(default="en", max_length=32)
    urgency_pressure_detected: bool
    authority_impersonation_detected: bool
    secrecy_or_screen_share_detected: bool

    observed_facts: list[str] = Field(default_factory=list, max_length=8)
    ai_interpretations: list[str] = Field(default_factory=list, max_length=8)
    manipulation_tactics: list[str] = Field(default_factory=list, max_length=8)
    supporting_evidence_quotes: list[str] = Field(default_factory=list, max_length=6)
    missing_information: list[str] = Field(default_factory=list, max_length=8)
    uncertainty_notes: list[str] = Field(default_factory=list, max_length=6)
    uncertainty_status: UncertaintyStatus = "partial"

    confidence_score: float = Field(default=0.5, ge=0.0, le=1.0)
    risk_level: RiskLevel
    assessment_state: AssessmentState = "verification_recommended"
    potential_risks: list[str] = Field(default_factory=list, max_length=6)
    verification_guidance: list[str] = Field(min_length=1, max_length=6)
    final_recommendation: str | None = Field(default=None, max_length=450)
    summary: str = Field(min_length=8, max_length=600)


class TokenUsage(BaseModel):
    """Measured token counts from the AI provider when available."""

    input_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None


class StageTimings(BaseModel):
    """Measured pipeline stage latencies in milliseconds."""

    validation_ms: int = 0
    minimization_ms: int = 0
    ai_inference_ms: int = 0
    reconciliation_ms: int = 0
    total_ms: int = 0


class UserConfirmedDetails(BaseModel):
    """User-confirmed corrections or clarifications recorded in Evidence Intelligence."""

    model_config = ConfigDict(extra="forbid")

    confirmed_action: IntendedAction | None = None
    confirmed_direction: IntendedDirection | None = None
    confirmed_amount_inr: float | None = Field(default=None, gt=0.0, le=100_000_000.0)
    confirmed_recipient: str | None = Field(default=None, max_length=160)
    confirmed_purpose: str | None = Field(default=None, max_length=300)
    user_notes: str | None = Field(default=None, max_length=600)
    confirmed_at: datetime | None = None


class ProposedTransactionInput(BaseModel):
    """Optional proposed UPI transaction context submitted alongside an analysis or to Intent Firewall."""

    model_config = ConfigDict(extra="forbid")

    proposed_flow_type: ProposedFlowType = "unknown"
    proposed_amount_inr: float | None = Field(default=None, gt=0.0, le=100_000_000.0)
    proposed_recipient_name: str | None = Field(default=None, max_length=160)
    proposed_upi_id: str | None = Field(default=None, max_length=160)
    proposed_note: str | None = Field(default=None, max_length=240)


class AnalyzeTextRequest(BaseModel):
    """Request payload for consent-governed text/voice/manual AI intent analysis."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=10, max_length=8000)
    channel: ChannelType = "auto"
    input_mode: InputMode = "text"
    language: LanguageCode = "auto"
    response_language: ResponseLanguage = "auto"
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
    assessment_state: AssessmentState = "verification_recommended"
    verdict_label: VerdictLabel | None = None
    safety_disclaimer: str
    sandbox_user_decision: SandboxDecision | None = None
    created_at: datetime | None = None


class ReconcileRequest(BaseModel):
    """Standalone or analysis-linked deterministic reconciliation request."""

    model_config = ConfigDict(extra="forbid")

    analysis_id: UUID | None = None
    intended_action: IntendedAction = "unknown"
    intended_direction: IntendedDirection = "unknown"
    intended_amount_inr: float | None = Field(default=None, gt=0.0, le=100_000_000.0)
    intended_recipient: str | None = Field(default=None, max_length=160)
    proposed_flow_type: ProposedFlowType = "unknown"
    proposed_amount_inr: float | None = Field(default=None, gt=0.0, le=100_000_000.0)
    proposed_recipient_name: str | None = Field(default=None, max_length=160)
    proposed_upi_id: str | None = Field(default=None, max_length=160)
    proposed_note: str | None = Field(default=None, max_length=240)
    context_notes: str | None = Field(default=None, max_length=1000)


class SandboxDecisionUpdate(BaseModel):
    """User's simulated decision in the Interactive Payment Sandbox."""

    model_config = ConfigDict(extra="forbid")
    decision: SandboxDecision


class AnalysisResponse(BaseModel):
    """Response returned after genuine multimodal/text AI intent analysis."""

    id: UUID | None = None
    persisted: bool
    input_mode: InputMode = "text"
    channel: ChannelType
    language: LanguageCode
    detected_language: str = "en"
    response_language: ResponseLanguage = "auto"
    redaction_applied: bool
    redacted_fields: list[str]
    input_excerpt: str
    has_image: bool = False
    image_mime_type: str | None = None
    image_sha256: str | None = None
    ai_provider: str
    ai_model: str
    ai_latency_ms: int
    token_usage: TokenUsage | None = None
    stage_timings_ms: StageTimings | None = None
    extracted_intent: ExtractedFinancialIntent
    user_confirmed_details: UserConfirmedDetails | None = None
    risk_level: RiskLevel
    assessment_state: AssessmentState
    verdict_label: VerdictLabel | None = None
    assessment_authority: Literal["ai_assessment", "deterministic_firewall"] = "ai_assessment"
    flagged: bool
    detected_urls: list[str] = Field(default_factory=list)
    reconciliation: ReconciliationResponse | None = None
    created_at: datetime


class AlertResponse(BaseModel):
    """Session-scoped alert derived strictly from flagged analyses or firewall mismatches."""

    id: UUID
    analysis_id: UUID | None
    reconciliation_id: UUID | None
    severity: AlertSeverity
    discrepancy_category: str = "general_risk"
    title: str
    summary: str
    evidence_reference: str | None = None
    verification_guidance: list[str] = Field(default_factory=list)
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
    workflow_stage: int = 2
    draft_reviewed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ResolutionCreateRequest(BaseModel):
    """Create a resolution case for an analysis or incident description."""

    model_config = ConfigDict(extra="forbid")

    analysis_id: UUID | None = None
    reconciliation_id: UUID | None = None
    incident_description: str = Field(min_length=10, max_length=2000)
    complaint_draft: str | None = Field(default=None, max_length=8000)


class ResolutionUpdateRequest(BaseModel):
    """Update editable incident description, complaint draft, stage progress, or outcome status."""

    model_config = ConfigDict(extra="forbid")

    incident_description: str | None = Field(default=None, min_length=10, max_length=2000)
    complaint_draft: str | None = Field(default=None, min_length=10, max_length=8000)
    status: ResolutionStatus | None = None
    workflow_stage: int | None = Field(default=None, ge=1, le=5)
    confirm_review: bool | None = None


ScamCategory = Literal[
    "pay_to_receive",
    "investment",
    "digital_arrest",
    "accidental_transfer",
    "other",
]


class ReportEmailPrepareRequest(BaseModel):
    """Request Gemini extraction and formal complaint email draft for a fraud report."""

    model_config = ConfigDict(extra="forbid")

    source_type: Literal["session_analysis", "manual_real"] = "manual_real"
    analysis_id: UUID | None = None
    reconciliation_id: UUID | None = None
    scam_category: ScamCategory = "other"
    story: str = Field(min_length=10, max_length=2500)
    money_lost: bool = False
    amount_inr: str | None = Field(default=None, max_length=64)
    transaction_date: str | None = Field(default=None, max_length=64)
    transaction_reference: str | None = Field(default=None, max_length=128)
    payment_app: str | None = Field(default=None, max_length=64)
    recipient_details: str | None = Field(default=None, max_length=180)
    sender_name: str | None = Field(default=None, max_length=120)
    additional_context: str | None = Field(default=None, max_length=2000)
    confirmed_attachments: list[str] = Field(default_factory=list, max_length=10)
    consent_ai: bool = False

    @field_validator("amount_inr")
    @classmethod
    def validate_positive_amount_inr(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip().replace(",", "").lstrip("₹")
        if not cleaned:
            return None
        try:
            numeric = float(cleaned)
        except ValueError as exc:
            raise ValueError("Amount (INR) must be a valid positive number.") from exc
        if numeric <= 0 or numeric > 100_000_000:
            raise ValueError("Amount (INR) must be greater than zero.")
        return cleaned


class ChecklistCategoryStatus(BaseModel):
    """Category-grouped information checklist separating provided, missing, and optional items."""

    category: str = Field(min_length=2, max_length=80)
    provided: list[str] = Field(default_factory=list, max_length=12)
    missing: list[str] = Field(default_factory=list, max_length=12)
    optional_or_na: list[str] = Field(default_factory=list, max_length=12)


class ReportEmailPrepareResponse(BaseModel):
    """Structured Gemini fact extraction and editable complaint email preview."""

    detected_language: str
    incident_type: str | None = None
    recommended_recipient: str | None = None
    auto_populated_fields: list[str] = Field(default_factory=list)
    extracted_facts: list[str]
    missing_information: list[str]
    information_checklist: list[ChecklistCategoryStatus] = Field(default_factory=list)
    important_next_steps: list[str] = Field(default_factory=list)
    email_subject: str
    email_body: str
    official_recipient_guidance: str
    firewall_verdict_preserved: str | None = None
    ai_provider: str
    ai_model: str
    ai_latency_ms: int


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


class UrlIndicator(BaseModel):
    """Single deterministic URL phishing or safety observation."""

    code: str
    severity: AlertSeverity
    title: str
    explanation: str


class UrlCheckRequest(BaseModel):
    """User-submitted link inspection request (never auto-fetched server-side)."""

    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=4, max_length=2000)
    context: str | None = Field(default=None, max_length=800)
    consent_ai: bool = False
    response_language: ResponseLanguage = "auto"


class UrlCheckResponse(BaseModel):
    """Evidence-based suspicious URL inspection result driving TrustBot state."""

    submitted_url_redacted: str
    domain: str
    scheme: str
    ssrf_blocked: bool
    safety_state: TrustBotSafetyState
    status_label: str
    reputation_status: Literal["clean", "malicious", "unavailable"]
    reputation_provider: str
    reputation_message: str
    indicators: list[UrlIndicator] = Field(default_factory=list)
    ai_explanation: str
    missing_information: list[str] = Field(default_factory=list)
    verification_guidance: list[str] = Field(default_factory=list)
    safety_caveat: str
    ai_provider: str | None = None
    ai_model: str | None = None
    ai_latency_ms: int | None = None


class TrustBotChatMessageInput(BaseModel):
    """Bounded prior turn sent by client session."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1200)


class TrustBotChatRequest(BaseModel):
    """Contextual AI financial guardian chat request."""

    model_config = ConfigDict(extra="forbid")

    message: str = Field(min_length=2, max_length=1500)
    active_workspace: WorkspaceTabLiteral = "dashboard"
    response_language: ResponseLanguage = "auto"
    consent_ai: bool = False
    include_session_context: bool = True
    analysis_id: UUID | None = None
    reconciliation_id: UUID | None = None
    history: list[TrustBotChatMessageInput] = Field(default_factory=list, max_length=8)
    latest_url_summary: str | None = Field(default=None, max_length=400)


class TrustBotChatResponse(BaseModel):
    """Structured contextual assistant guidance from Gemini."""

    reply: str
    safety_state: TrustBotSafetyState
    status_label: str
    suggested_workspace: WorkspaceTabLiteral | None = None
    verification_steps: list[str] = Field(default_factory=list)
    uncertainty_note: str | None = None
    ai_provider: str
    ai_model: str
    ai_latency_ms: int


class TrustBotStatusResponse(BaseModel):
    """Assistant and reputation capability readiness for UI status display."""

    ai_configured: bool
    ai_provider: str
    ai_model: str
    reputation_configured: bool
    reputation_provider: str
    workspace_code: str
