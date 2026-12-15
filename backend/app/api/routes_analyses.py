"""Consent-governed text AI intent analysis endpoints."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_ai_provider, get_workspace_session
from app.core.config import Settings, get_settings
from app.core.security import rate_limiter
from app.db.session import get_db
from app.models.trust import (
    AnalysisRecord,
    ReconciliationRecord,
    ResolutionCase,
    RiskAlert,
    WorkspaceSession,
)
from app.schemas.trust import (
    AnalysisResponse,
    AnalyzeTextRequest,
    ExtractedFinancialIntent,
    ReconciliationResponse,
)
from app.services.ai_provider import AIProvider, AIProviderError
from app.services.data_minimizer import minimize_input_text
from app.services.reconciliation_engine import SAFETY_DISCLAIMER, reconcile_transaction

router = APIRouter(prefix="/api/v1/analyses", tags=["analyses"])


def _to_analysis_response(
    record: AnalysisRecord,
    reconciliation: ReconciliationResponse | None = None,
) -> AnalysisResponse:
    return AnalysisResponse(
        id=record.id,
        persisted=True,
        channel=record.channel,  # type: ignore[arg-type]
        language=record.language,  # type: ignore[arg-type]
        redaction_applied=record.redaction_applied,
        redacted_fields=record.redacted_fields,
        input_excerpt=record.input_excerpt,
        ai_provider=record.ai_provider,
        ai_model=record.ai_model,
        ai_latency_ms=record.ai_latency_ms,
        extracted_intent=ExtractedFinancialIntent.model_validate(record.extracted_intent),
        risk_level=record.risk_level,  # type: ignore[arg-type]
        flagged=record.flagged,
        reconciliation=reconciliation,
        created_at=record.created_at,
    )


def _build_default_complaint_draft(intent: ExtractedFinancialIntent, excerpt: str) -> str:
    counterparty = intent.stated_counterparty or "Unknown counterparty"
    upi = intent.stated_upi_id or "Not provided"
    amount = f"INR {intent.stated_amount_inr:,.2f}" if intent.stated_amount_inr is not None else "Unspecified"
    tactics = ", ".join(intent.manipulation_tactics) or "Review required"
    return (
        "INCIDENT SUMMARY (USER-EDITABLE DRAFT — NOT AN OFFICIAL SUBMISSION)\n"
        f"- Claimed Purpose: {intent.claimed_purpose}\n"
        f"- Suspected Counterparty / Handle: {counterparty} ({upi})\n"
        f"- Stated Amount: {amount}\n"
        f"- AI-Identified Risk Signals: {tactics}\n"
        f"- Redacted Context Excerpt: {excerpt}\n\n"
        "NEXT VERIFICATION & REPORTING STEPS:\n"
        "1. Do NOT approve pending UPI Collect requests or share OTP/UPI PIN/screen access.\n"
        "2. Verify through the official app or bank/Paytm helpline directly.\n"
        "3. If financial loss or fraud attempt occurred, report at cybercrime.gov.in or dial 1930."
    )


@router.post("", response_model=AnalysisResponse, status_code=status.HTTP_201_CREATED)
async def analyze_text_context(
    payload: AnalyzeTextRequest,
    request: Request,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    ai_provider: Annotated[AIProvider, Depends(get_ai_provider)],
) -> AnalysisResponse:
    """Run consent -> validation -> minimization -> AI intent extraction -> optional reconciliation."""
    if not payload.consent_ai:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit AI analysis consent is required before submitting text.",
            },
        )

    if len(payload.text) > settings.max_analysis_text_chars:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "TEXT_TOO_LONG",
                "message": f"Input exceeds maximum {settings.max_analysis_text_chars} characters.",
            },
        )

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"ai:{session.id}:{client_host}",
        limit=settings.ai_rate_limit_per_minute,
    )

    minimized = minimize_input_text(payload.text)

    try:
        ai_result = await ai_provider.analyze_text(
            minimized_text=minimized.cleaned_text,
            channel=payload.channel,
            language=payload.language,
        )
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": exc.code,
                "message": exc.message,
                "retryable": exc.retryable,
            },
        ) from exc

    intent = ai_result.extracted_intent
    is_flagged = intent.risk_level in {"high", "medium"} or any(
        [
            intent.urgency_pressure_detected,
            intent.authority_impersonation_detected,
            intent.secrecy_or_screen_share_detected,
        ]
    )

    reconciliation_resp: ReconciliationResponse | None = None
    reconciliation_outcome = None
    if payload.proposed_transaction is not None:
        reconciliation_outcome = reconcile_transaction(
            intended_action=intent.intended_action,
            intended_direction=intent.intended_direction,
            intended_amount_inr=intent.stated_amount_inr,
            intended_recipient=intent.stated_counterparty,
            proposed_flow_type=payload.proposed_transaction.proposed_flow_type,
            proposed_amount_inr=payload.proposed_transaction.proposed_amount_inr,
            proposed_recipient_name=payload.proposed_transaction.proposed_recipient_name,
            proposed_upi_id=payload.proposed_transaction.proposed_upi_id,
            proposed_note=payload.proposed_transaction.proposed_note,
            extracted_intent=intent,
            context_notes=minimized.excerpt,
        )

    if not payload.consent_persist:
        if reconciliation_outcome is not None and payload.proposed_transaction is not None:
            reconciliation_resp = ReconciliationResponse(
                intended_action=intent.intended_action,
                intended_direction=intent.intended_direction,
                intended_amount_inr=intent.stated_amount_inr,
                intended_recipient=intent.stated_counterparty,
                proposed_flow_type=payload.proposed_transaction.proposed_flow_type,
                proposed_amount_inr=payload.proposed_transaction.proposed_amount_inr,
                proposed_recipient_name=payload.proposed_transaction.proposed_recipient_name,
                proposed_upi_id=payload.proposed_transaction.proposed_upi_id,
                proposed_note=payload.proposed_transaction.proposed_note,
                mismatch_detected=reconciliation_outcome.mismatch_detected,
                mismatches=reconciliation_outcome.mismatches,
                overall_verdict=reconciliation_outcome.overall_verdict,  # type: ignore[arg-type]
                safety_disclaimer=reconciliation_outcome.safety_disclaimer,
            )
        return AnalysisResponse(
            id=None,
            persisted=False,
            channel=payload.channel,
            language=payload.language,
            redaction_applied=minimized.redaction_applied,
            redacted_fields=minimized.redacted_fields,
            input_excerpt=minimized.excerpt,
            ai_provider=ai_result.provider,
            ai_model=ai_result.model,
            ai_latency_ms=ai_result.latency_ms,
            extracted_intent=intent,
            risk_level=intent.risk_level,
            flagged=is_flagged,
            reconciliation=reconciliation_resp,
            created_at=datetime.now(UTC),
        )

    record = AnalysisRecord(
        session_id=session.id,
        channel=payload.channel,
        language=payload.language,
        consent_ai=payload.consent_ai,
        consent_persist=payload.consent_persist,
        redaction_applied=minimized.redaction_applied,
        redacted_fields=minimized.redacted_fields,
        input_excerpt=minimized.excerpt,
        ai_provider=ai_result.provider,
        ai_model=ai_result.model,
        ai_latency_ms=ai_result.latency_ms,
        extracted_intent=intent.model_dump(mode="json"),
        risk_level=intent.risk_level,
        flagged=is_flagged,
    )
    db.add(record)
    db.flush()

    recon_record: ReconciliationRecord | None = None
    if reconciliation_outcome is not None and payload.proposed_transaction is not None:
        recon_record = ReconciliationRecord(
            session_id=session.id,
            analysis_id=record.id,
            intended_action=intent.intended_action,
            intended_direction=intent.intended_direction,
            intended_amount_inr=intent.stated_amount_inr,
            intended_recipient=intent.stated_counterparty,
            proposed_flow_type=payload.proposed_transaction.proposed_flow_type,
            proposed_amount_inr=payload.proposed_transaction.proposed_amount_inr,
            proposed_recipient_name=payload.proposed_transaction.proposed_recipient_name,
            proposed_upi_id=payload.proposed_transaction.proposed_upi_id,
            proposed_note=payload.proposed_transaction.proposed_note,
            mismatch_detected=reconciliation_outcome.mismatch_detected,
            mismatches=[m.model_dump(mode="json") for m in reconciliation_outcome.mismatches],
            overall_verdict=reconciliation_outcome.overall_verdict,
            sandbox_user_decision="pending",
        )
        db.add(recon_record)
        db.flush()
        reconciliation_resp = ReconciliationResponse(
            id=recon_record.id,
            analysis_id=record.id,
            intended_action=intent.intended_action,
            intended_direction=intent.intended_direction,
            intended_amount_inr=intent.stated_amount_inr,
            intended_recipient=intent.stated_counterparty,
            proposed_flow_type=payload.proposed_transaction.proposed_flow_type,
            proposed_amount_inr=payload.proposed_transaction.proposed_amount_inr,
            proposed_recipient_name=payload.proposed_transaction.proposed_recipient_name,
            proposed_upi_id=payload.proposed_transaction.proposed_upi_id,
            proposed_note=payload.proposed_transaction.proposed_note,
            mismatch_detected=recon_record.mismatch_detected,
            mismatches=reconciliation_outcome.mismatches,
            overall_verdict=recon_record.overall_verdict,  # type: ignore[arg-type]
            safety_disclaimer=SAFETY_DISCLAIMER,
            sandbox_user_decision="pending",
            created_at=recon_record.created_at,
        )

    if is_flagged or (recon_record is not None and recon_record.mismatch_detected):
        alert_severity = (
            "high"
            if intent.risk_level == "high" or (recon_record and recon_record.mismatch_detected)
            else "medium"
        )
        action_label = intent.intended_action.replace("_", " ").title()
        db.add(
            RiskAlert(
                session_id=session.id,
                analysis_id=record.id,
                reconciliation_id=recon_record.id if recon_record else None,
                severity=alert_severity,
                title=f"{action_label} — Risk Signals Detected",
                summary=intent.summary,
                review_status="unreviewed",
            )
        )
        db.add(
            ResolutionCase(
                session_id=session.id,
                analysis_id=record.id,
                reconciliation_id=recon_record.id if recon_record else None,
                incident_description=intent.summary,
                complaint_draft=_build_default_complaint_draft(intent, minimized.excerpt),
                status="open",
            )
        )

    db.commit()
    db.refresh(record)
    return _to_analysis_response(record, reconciliation_resp)


@router.get("", response_model=list[AnalysisResponse])
def list_analyses(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    search: Annotated[str | None, Query(max_length=120)] = None,
    risk_level: Annotated[str | None, Query(max_length=20)] = None,
) -> list[AnalysisResponse]:
    """List persisted analyses scoped strictly to the caller's anonymous session."""
    stmt = (
        select(AnalysisRecord)
        .where(AnalysisRecord.session_id == session.id)
        .order_by(desc(AnalysisRecord.created_at))
    )
    if risk_level:
        stmt = stmt.where(AnalysisRecord.risk_level == risk_level)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(AnalysisRecord.input_excerpt.ilike(pattern))

    records = db.scalars(stmt).all()
    return [_to_analysis_response(rec) for rec in records]


@router.get("/{analysis_id}", response_model=AnalysisResponse)
def get_analysis_detail(
    analysis_id: UUID,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> AnalysisResponse:
    """Fetch a single analysis owned by the current anonymous session."""
    record = db.scalar(
        select(AnalysisRecord).where(
            AnalysisRecord.id == analysis_id,
            AnalysisRecord.session_id == session.id,
        )
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "ANALYSIS_NOT_FOUND",
                "message": "Analysis record not found in this session.",
            },
        )
    return _to_analysis_response(record)


@router.delete("/{analysis_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_analysis(
    analysis_id: UUID,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    """Delete a specific analysis from the caller's anonymous session."""
    record = db.scalar(
        select(AnalysisRecord).where(
            AnalysisRecord.id == analysis_id,
            AnalysisRecord.session_id == session.id,
        )
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "ANALYSIS_NOT_FOUND",
                "message": "Analysis record not found in this session.",
            },
        )
    db.delete(record)
    db.commit()


@router.get("/{analysis_id}/export")
def export_redacted_analysis(
    analysis_id: UUID,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> JSONResponse:
    """Export a redacted JSON report for the selected session analysis."""
    record = db.scalar(
        select(AnalysisRecord).where(
            AnalysisRecord.id == analysis_id,
            AnalysisRecord.session_id == session.id,
        )
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "ANALYSIS_NOT_FOUND",
                "message": "Analysis record not found in this session.",
            },
        )

    payload = {
        "prototype_notice": "Paytm Trust OS independent hackathon prototype — redacted local export",
        "workspace_code": session.workspace_code,
        "analysis_id": str(record.id),
        "created_at": record.created_at.isoformat(),
        "language": record.language,
        "redaction_applied": record.redaction_applied,
        "redacted_fields": record.redacted_fields,
        "redacted_excerpt": record.input_excerpt,
        "ai_provider": record.ai_provider,
        "ai_model": record.ai_model,
        "risk_level": record.risk_level,
        "extracted_intent": record.extracted_intent,
    }
    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": f'attachment; filename="trust-os-analysis-{record.id}.json"'},
    )
