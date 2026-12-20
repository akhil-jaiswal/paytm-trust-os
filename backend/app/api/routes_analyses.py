"""Consent-governed multimodal and text AI intent analysis endpoints."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import ValidationError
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
    ChannelType,
    ExtractedFinancialIntent,
    InputMode,
    LanguageCode,
    ProposedTransactionInput,
    ReconciliationResponse,
    ResponseLanguage,
    StageTimings,
    TokenUsage,
    UserConfirmedDetails,
)
from app.services.ai_provider import AIProvider, AIProviderError
from app.services.data_minimizer import ImageValidationError, minimize_input_text
from app.services.pipeline_orchestrator import PipelineExecutionOutput, execute_trust_pipeline
from app.services.reconciliation_engine import SAFETY_DISCLAIMER, to_verdict_label
from app.services.url_inspector import extract_urls_from_text

router = APIRouter(prefix="/api/v1/analyses", tags=["analyses"])


def _to_analysis_response(
    record: AnalysisRecord,
    reconciliation: ReconciliationResponse | None = None,
) -> AnalysisResponse:
    return AnalysisResponse(
        id=record.id,
        persisted=True,
        input_mode=record.input_mode,  # type: ignore[arg-type]
        channel=record.channel,  # type: ignore[arg-type]
        language=record.language,  # type: ignore[arg-type]
        detected_language=record.detected_language,
        response_language=record.response_language,  # type: ignore[arg-type]
        redaction_applied=record.redaction_applied,
        redacted_fields=record.redacted_fields,
        input_excerpt=record.input_excerpt,
        has_image=record.has_image,
        image_mime_type=record.image_mime_type,
        image_sha256=record.image_sha256,
        ai_provider=record.ai_provider,
        ai_model=record.ai_model,
        ai_latency_ms=record.ai_latency_ms,
        token_usage=TokenUsage.model_validate(record.token_usage) if record.token_usage else None,
        stage_timings_ms=(
            StageTimings.model_validate(record.stage_timings_ms) if record.stage_timings_ms else None
        ),
        extracted_intent=ExtractedFinancialIntent.model_validate(record.extracted_intent),
        user_confirmed_details=(
            UserConfirmedDetails.model_validate(record.user_confirmed_details)
            if record.user_confirmed_details
            else None
        ),
        risk_level=record.risk_level,  # type: ignore[arg-type]
        assessment_state=record.assessment_state,  # type: ignore[arg-type]
        verdict_label=reconciliation.verdict_label if reconciliation is not None else None,
        assessment_authority="deterministic_firewall" if reconciliation is not None else "ai_assessment",
        flagged=record.flagged,
        detected_urls=extract_urls_from_text(record.input_excerpt),
        reconciliation=reconciliation,
        created_at=record.created_at,
    )


def _build_default_complaint_draft(intent: ExtractedFinancialIntent, excerpt: str) -> str:
    counterparty = intent.stated_counterparty or "Unknown counterparty"
    upi = intent.stated_upi_id or "Not provided"
    amount = f"INR {intent.stated_amount_inr:,.2f}" if intent.stated_amount_inr is not None else "Unspecified"
    tactics = ", ".join(intent.manipulation_tactics) or "Review required"
    raw_draft = (
        "INCIDENT SUMMARY (USER-EDITABLE DRAFT — NOT AN OFFICIAL SUBMISSION)\n"
        f"- Claimed Purpose: {intent.claimed_purpose}\n"
        f"- Suspected Counterparty / Handle: {counterparty} ({upi})\n"
        f"- Stated Amount: {amount}\n"
        f"- AI-Identified Risk Signals: {tactics}\n"
        f"- Redacted Context Excerpt: {excerpt}\n\n"
        "NEXT VERIFICATION & REPORTING STEPS:\n"
        "1. Do NOT approve misleading payment QR codes, payment links, or merchant payment requests, "
        "and never share OTP/UPI PIN/screen access.\n"
        "2. Verify through the official app or bank/Paytm helpline directly.\n"
        "3. If financial loss or fraud attempt occurred, report at cybercrime.gov.in or dial 1930."
    )
    return minimize_input_text(raw_draft, max_excerpt_chars=3900).cleaned_text


def _persist_or_return_analysis(
    *,
    output: PipelineExecutionOutput,
    input_mode: InputMode,
    channel: ChannelType,
    language: LanguageCode,
    response_language: ResponseLanguage,
    consent_ai: bool,
    consent_persist: bool,
    proposed_tx: ProposedTransactionInput | None,
    session: WorkspaceSession,
    db: Session,
) -> AnalysisResponse:
    intent = output.ai_result.extracted_intent
    recon_outcome = output.reconciliation_outcome
    minimized = output.minimized_text
    sanitized_img = output.sanitized_image

    reconciliation_resp: ReconciliationResponse | None = None
    if not consent_persist:
        if recon_outcome is not None and proposed_tx is not None:
            reconciliation_resp = ReconciliationResponse(
                intended_action=intent.intended_action,
                intended_direction=intent.intended_direction,
                intended_amount_inr=intent.stated_amount_inr,
                intended_recipient=intent.stated_counterparty,
                proposed_flow_type=proposed_tx.proposed_flow_type,
                proposed_amount_inr=proposed_tx.proposed_amount_inr,
                proposed_recipient_name=proposed_tx.proposed_recipient_name,
                proposed_upi_id=proposed_tx.proposed_upi_id,
                proposed_note=proposed_tx.proposed_note,
                mismatch_detected=recon_outcome.mismatch_detected,
                mismatches=recon_outcome.mismatches,
                overall_verdict=recon_outcome.overall_verdict,  # type: ignore[arg-type]
                assessment_state=recon_outcome.assessment_state,
                verdict_label=to_verdict_label(recon_outcome.assessment_state),
                safety_disclaimer=recon_outcome.safety_disclaimer,
            )
        return AnalysisResponse(
            id=None,
            persisted=False,
            input_mode=input_mode,
            channel=channel,
            language=language,
            detected_language=intent.detected_language,
            response_language=response_language,
            redaction_applied=minimized.redaction_applied,
            redacted_fields=minimized.redacted_fields,
            input_excerpt=minimized.excerpt,
            has_image=sanitized_img is not None,
            image_mime_type=sanitized_img.mime_type if sanitized_img else None,
            image_sha256=sanitized_img.sha256_prefix if sanitized_img else None,
            ai_provider=output.ai_result.provider,
            ai_model=output.ai_result.model,
            ai_latency_ms=output.ai_result.latency_ms,
            token_usage=output.ai_result.token_usage,
            stage_timings_ms=output.stage_timings,
            extracted_intent=intent,
            risk_level=intent.risk_level,
            assessment_state=output.assessment_state,
            verdict_label=reconciliation_resp.verdict_label if reconciliation_resp is not None else None,
            assessment_authority=(
                "deterministic_firewall" if reconciliation_resp is not None else "ai_assessment"
            ),
            flagged=output.is_flagged,
            detected_urls=extract_urls_from_text(minimized.cleaned_text),
            reconciliation=reconciliation_resp,
            created_at=datetime.now(UTC),
        )

    record = AnalysisRecord(
        session_id=session.id,
        input_mode=input_mode,
        channel=channel,
        language=language,
        detected_language=intent.detected_language,
        response_language=response_language,
        consent_ai=consent_ai,
        consent_persist=consent_persist,
        redaction_applied=minimized.redaction_applied,
        redacted_fields=minimized.redacted_fields,
        input_excerpt=minimized.excerpt,
        has_image=sanitized_img is not None,
        image_mime_type=sanitized_img.mime_type if sanitized_img else None,
        image_sha256=sanitized_img.sha256_prefix if sanitized_img else None,
        ai_provider=output.ai_result.provider,
        ai_model=output.ai_result.model,
        ai_latency_ms=output.ai_result.latency_ms,
        token_usage=output.ai_result.token_usage.model_dump() if output.ai_result.token_usage else None,
        stage_timings_ms=output.stage_timings.model_dump(),
        extracted_intent=intent.model_dump(mode="json"),
        risk_level=intent.risk_level,
        assessment_state=output.assessment_state,
        flagged=output.is_flagged,
    )
    db.add(record)
    db.flush()

    recon_record: ReconciliationRecord | None = None
    if recon_outcome is not None and proposed_tx is not None:
        recon_record = ReconciliationRecord(
            session_id=session.id,
            analysis_id=record.id,
            intended_action=intent.intended_action,
            intended_direction=intent.intended_direction,
            intended_amount_inr=intent.stated_amount_inr,
            intended_recipient=intent.stated_counterparty,
            proposed_flow_type=proposed_tx.proposed_flow_type,
            proposed_amount_inr=proposed_tx.proposed_amount_inr,
            proposed_recipient_name=proposed_tx.proposed_recipient_name,
            proposed_upi_id=proposed_tx.proposed_upi_id,
            proposed_note=proposed_tx.proposed_note,
            mismatch_detected=recon_outcome.mismatch_detected,
            mismatches=[m.model_dump(mode="json") for m in recon_outcome.mismatches],
            overall_verdict=recon_outcome.overall_verdict,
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
            proposed_flow_type=proposed_tx.proposed_flow_type,
            proposed_amount_inr=proposed_tx.proposed_amount_inr,
            proposed_recipient_name=proposed_tx.proposed_recipient_name,
            proposed_upi_id=proposed_tx.proposed_upi_id,
            proposed_note=proposed_tx.proposed_note,
            mismatch_detected=recon_record.mismatch_detected,
            mismatches=recon_outcome.mismatches,
            overall_verdict=recon_record.overall_verdict,  # type: ignore[arg-type]
            assessment_state=recon_outcome.assessment_state,
            verdict_label=to_verdict_label(recon_outcome.assessment_state),
            safety_disclaimer=SAFETY_DISCLAIMER,
            sandbox_user_decision="pending",
            created_at=recon_record.created_at,
        )

    if output.is_flagged or (recon_record is not None and recon_record.mismatch_detected):
        alert_severity = (
            "high"
            if intent.risk_level == "high"
            or output.assessment_state == "significant_discrepancy"
            or (recon_record and recon_record.mismatch_detected)
            else "medium"
        )
        if recon_outcome and recon_outcome.mismatches:
            primary_mismatch = next(
                (m for m in recon_outcome.mismatches if m.severity == "high"),
                None,
            )
            discrepancy_cat = (
                primary_mismatch.category
                if primary_mismatch is not None
                else (
                    "manipulation_signal"
                    if intent.risk_level == "high" or output.assessment_state == "significant_discrepancy"
                    else recon_outcome.mismatches[0].category
                )
            )
        else:
            discrepancy_cat = (
                "manipulation_signal"
                if intent.risk_level == "high" or output.assessment_state == "significant_discrepancy"
                else "missing_verification"
            )
        evidence_ref = (
            intent.supporting_evidence_quotes[0] if intent.supporting_evidence_quotes else minimized.excerpt[:180]
        )
        action_label = intent.intended_action.replace("_", " ").title()
        db.add(
            RiskAlert(
                session_id=session.id,
                analysis_id=record.id,
                reconciliation_id=recon_record.id if recon_record else None,
                severity=alert_severity,
                discrepancy_category=discrepancy_cat,
                title=f"{action_label} — {output.assessment_state.replace('_', ' ').title()}",
                summary=intent.summary,
                evidence_reference=evidence_ref,
                verification_guidance=intent.verification_guidance,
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

    try:
        output = await execute_trust_pipeline(
            ai_provider=ai_provider,
            raw_text=payload.text,
            image_bytes=None,
            image_mime=None,
            max_image_bytes=settings.max_image_upload_bytes,
            input_mode=payload.input_mode,
            channel=payload.channel,
            language=payload.language,
            response_language=payload.response_language,
            proposed_transaction=payload.proposed_transaction,
        )
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
        ) from exc

    return _persist_or_return_analysis(
        output=output,
        input_mode=payload.input_mode,
        channel=payload.channel,
        language=payload.language,
        response_language=payload.response_language,
        consent_ai=payload.consent_ai,
        consent_persist=payload.consent_persist,
        proposed_tx=payload.proposed_transaction,
        session=session,
        db=db,
    )


@router.post("/multimodal", response_model=AnalysisResponse, status_code=status.HTTP_201_CREATED)
async def analyze_multimodal_evidence(
    request: Request,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    ai_provider: Annotated[AIProvider, Depends(get_ai_provider)],
    text: Annotated[str, Form()] = "",
    input_mode: Annotated[InputMode, Form()] = "screenshot",
    channel: Annotated[ChannelType, Form()] = "auto",
    language: Annotated[LanguageCode, Form()] = "auto",
    response_language: Annotated[ResponseLanguage, Form()] = "auto",
    consent_ai: Annotated[bool, Form()] = False,
    consent_persist: Annotated[bool, Form()] = True,
    synthetic_screenshot_confirmed: Annotated[bool, Form()] = False,
    proposed_transaction_json: Annotated[str | None, Form()] = None,
    screenshot: Annotated[UploadFile | None, File()] = None,
) -> AnalysisResponse:
    """Multimodal evidence analysis supporting validated PNG/JPEG/WebP screenshots + context text."""
    if not consent_ai:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit AI analysis consent is required before submitting evidence.",
            },
        )

    cleaned_text = text.strip()
    if screenshot is None and len(cleaned_text) < 10:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "EVIDENCE_REQUIRED",
                "message": "Provide either a screenshot image or at least 10 characters of context.",
            },
        )

    if len(cleaned_text) > settings.max_analysis_text_chars:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "TEXT_TOO_LONG",
                "message": f"Input exceeds maximum {settings.max_analysis_text_chars} characters.",
            },
        )

    image_bytes: bytes | None = None
    image_mime: str | None = None
    if screenshot is not None:
        if not synthetic_screenshot_confirmed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "SCREENSHOT_REDACTION_CONFIRMATION_REQUIRED",
                    "message": (
                        "Confirm that the uploaded screenshot is synthetic or manually redacted of "
                        "PINs, OTPs, and banking credentials before sending to AI."
                    ),
                },
            )
        image_bytes = await screenshot.read(settings.max_image_upload_bytes + 1)
        image_mime = screenshot.content_type

    proposed_tx: ProposedTransactionInput | None = None
    if proposed_transaction_json and proposed_transaction_json.strip():
        try:
            proposed_tx = ProposedTransactionInput.model_validate_json(proposed_transaction_json)
        except ValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={
                    "code": "INVALID_PROPOSED_TRANSACTION",
                    "message": "Proposed transaction metadata failed validation.",
                    "details": exc.errors(),
                },
            ) from exc

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"ai:{session.id}:{client_host}",
        limit=settings.ai_rate_limit_per_minute,
    )

    try:
        output = await execute_trust_pipeline(
            ai_provider=ai_provider,
            raw_text=cleaned_text,
            image_bytes=image_bytes,
            image_mime=image_mime,
            max_image_bytes=settings.max_image_upload_bytes,
            input_mode=input_mode,
            channel=channel,
            language=language,
            response_language=response_language,
            proposed_transaction=proposed_tx,
        )
    except ImageValidationError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": False},
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
        ) from exc

    return _persist_or_return_analysis(
        output=output,
        input_mode=input_mode,
        channel=channel,
        language=language,
        response_language=response_language,
        consent_ai=consent_ai,
        consent_persist=consent_persist,
        proposed_tx=proposed_tx,
        session=session,
        db=db,
    )


@router.patch("/{analysis_id}/confirm", response_model=AnalysisResponse)
def confirm_analysis_details(
    analysis_id: UUID,
    payload: UserConfirmedDetails,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> AnalysisResponse:
    """Record user-confirmed corrections/confirmations for an analysis in Evidence Intelligence."""
    record = db.scalar(
        select(AnalysisRecord).where(
            AnalysisRecord.id == analysis_id,
            AnalysisRecord.session_id == session.id,
        )
    )
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "ANALYSIS_NOT_FOUND", "message": "Analysis record not found in this session."},
        )

    confirmed = payload.model_copy(update={"confirmed_at": datetime.now(UTC)})
    record.user_confirmed_details = confirmed.model_dump(mode="json")
    db.commit()
    db.refresh(record)
    return _to_analysis_response(record)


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
            detail={"code": "ANALYSIS_NOT_FOUND", "message": "Analysis record not found in this session."},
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
            detail={"code": "ANALYSIS_NOT_FOUND", "message": "Analysis record not found in this session."},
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
            detail={"code": "ANALYSIS_NOT_FOUND", "message": "Analysis record not found in this session."},
        )

    payload = {
        "prototype_notice": "Paytm Trust OS independent hackathon prototype — redacted local export",
        "workspace_code": session.workspace_code,
        "analysis_id": str(record.id),
        "created_at": record.created_at.isoformat(),
        "input_mode": record.input_mode,
        "detected_language": record.detected_language,
        "redaction_applied": record.redaction_applied,
        "redacted_fields": record.redacted_fields,
        "redacted_excerpt": record.input_excerpt,
        "has_image": record.has_image,
        "ai_provider": record.ai_provider,
        "ai_model": record.ai_model,
        "assessment_state": record.assessment_state,
        "extracted_intent": record.extracted_intent,
        "user_confirmed_details": record.user_confirmed_details,
    }
    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": f'attachment; filename="trust-os-analysis-{record.id}.json"'},
    )
