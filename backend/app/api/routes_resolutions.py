"""Resolution case tracking, user-editable drafts, and redacted report exports."""

from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_workspace_session
from app.core.config import get_settings
from app.db.session import get_db
from app.models.trust import AnalysisRecord, ReconciliationRecord, ResolutionCase, WorkspaceSession
from app.schemas.trust import (
    ReportEmailPrepareRequest,
    ReportEmailPrepareResponse,
    ResolutionCreateRequest,
    ResolutionResponse,
    ResolutionUpdateRequest,
)
from app.services.ai_provider import AIProviderError
from app.services.data_minimizer import minimize_input_text
from app.services.incident_context import _derive_recon_assessment_state
from app.services.reconciliation_engine import to_verdict_label
from app.services.report_email_service import prepare_fraud_complaint_email

router = APIRouter(prefix="/api/v1/resolutions", tags=["resolutions"])


def _to_resolution_response(row: ResolutionCase) -> ResolutionResponse:
    return ResolutionResponse(
        id=row.id,
        analysis_id=row.analysis_id,
        reconciliation_id=row.reconciliation_id,
        incident_description=row.incident_description,
        complaint_draft=row.complaint_draft,
        status=row.status,  # type: ignore[arg-type]
        workflow_stage=row.workflow_stage,
        draft_reviewed_at=row.draft_reviewed_at,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.get("", response_model=list[ResolutionResponse])
def list_resolutions(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> list[ResolutionResponse]:
    """List session-scoped resolution cases."""
    rows = db.scalars(
        select(ResolutionCase)
        .where(ResolutionCase.session_id == session.id)
        .order_by(desc(ResolutionCase.created_at))
    ).all()
    return [_to_resolution_response(row) for row in rows]


@router.post("", response_model=ResolutionResponse, status_code=status.HTTP_201_CREATED)
def create_resolution_case(
    payload: ResolutionCreateRequest,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> ResolutionResponse:
    """Create a user-initiated resolution case with ownership checks and automatic data minimization."""
    if payload.analysis_id is not None:
        owned_analysis = db.scalar(
            select(AnalysisRecord.id).where(
                AnalysisRecord.id == payload.analysis_id,
                AnalysisRecord.session_id == session.id,
            )
        )
        if owned_analysis is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "ANALYSIS_NOT_FOUND", "message": "Referenced analysis not found in this session."},
            )

    if payload.reconciliation_id is not None:
        owned_rec = db.scalar(
            select(ReconciliationRecord.id).where(
                ReconciliationRecord.id == payload.reconciliation_id,
                ReconciliationRecord.session_id == session.id,
            )
        )
        if owned_rec is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "RECONCILIATION_NOT_FOUND",
                    "message": "Referenced reconciliation not found in this session.",
                },
            )

    min_desc = minimize_input_text(payload.incident_description, max_excerpt_chars=2000)
    default_draft = (
        payload.complaint_draft
        if payload.complaint_draft
        else (
            "USER INCIDENT REPORT DRAFT (LOCAL EXPORT ONLY — NOT AUTOMATICALLY SUBMITTED)\n"
            f"- Incident Summary: {min_desc.cleaned_text}\n"
            "- Official Reporting Channels (India): National Cyber Crime Portal (cybercrime.gov.in) "
            "or helpline 1930, plus your bank / Paytm app support channel."
        )
    )
    min_draft = minimize_input_text(default_draft, max_excerpt_chars=8000)

    case = ResolutionCase(
        session_id=session.id,
        analysis_id=payload.analysis_id,
        reconciliation_id=payload.reconciliation_id,
        incident_description=min_desc.cleaned_text,
        complaint_draft=min_draft.cleaned_text,
        status="open",
        workflow_stage=2,
        draft_reviewed_at=None,
    )
    db.add(case)
    db.commit()
    db.refresh(case)
    return _to_resolution_response(case)


@router.patch("/{resolution_id}", response_model=ResolutionResponse)
def update_resolution_case(
    resolution_id: UUID,
    payload: ResolutionUpdateRequest,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> ResolutionResponse:
    """Update resolution draft, Stage 1-5 review progress, or case outcome status."""
    case = db.scalar(
        select(ResolutionCase).where(
            ResolutionCase.id == resolution_id,
            ResolutionCase.session_id == session.id,
        )
    )
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "RESOLUTION_NOT_FOUND", "message": "Resolution case not found."},
        )

    content_changed = False
    if payload.incident_description is not None:
        minimized_desc = minimize_input_text(payload.incident_description, max_excerpt_chars=2000).cleaned_text
        if minimized_desc != case.incident_description:
            case.incident_description = minimized_desc
            content_changed = True
    if payload.complaint_draft is not None:
        minimized_draft = minimize_input_text(payload.complaint_draft, max_excerpt_chars=8000).cleaned_text
        if minimized_draft != case.complaint_draft:
            case.complaint_draft = minimized_draft
            content_changed = True

    if payload.confirm_review is True:
        if len(case.complaint_draft.strip()) < 10:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={"code": "DRAFT_TOO_SHORT", "message": "Review requires a prepared complaint draft."},
            )
        case.draft_reviewed_at = datetime.now(UTC)
        case.workflow_stage = 5
    elif content_changed and payload.workflow_stage != 4:
        case.draft_reviewed_at = None
        if payload.workflow_stage is not None:
            case.workflow_stage = min(payload.workflow_stage, 4)
        elif case.workflow_stage >= 4:
            case.workflow_stage = 3
    elif payload.workflow_stage is not None:
        if payload.workflow_stage == 5 and case.draft_reviewed_at is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "REVIEW_REQUIRED_BEFORE_STAGE_5",
                    "message": "Complete Stage 4 draft review before advancing to Stage 5.",
                },
            )
        case.workflow_stage = payload.workflow_stage

    if payload.status is not None:
        case.status = payload.status

    db.commit()
    db.refresh(case)
    return _to_resolution_response(case)


@router.get("/{resolution_id}/export")
def export_resolution_report(
    resolution_id: UUID,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> JSONResponse:
    """Export a redacted resolution report for manual user filing."""
    case = db.scalar(
        select(ResolutionCase).where(
            ResolutionCase.id == resolution_id,
            ResolutionCase.session_id == session.id,
        )
    )
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "RESOLUTION_NOT_FOUND", "message": "Resolution case not found."},
        )

    payload = {
        "notice": "Redacted prototype resolution export — does not claim official submission.",
        "workspace_code": session.workspace_code,
        "resolution_id": str(case.id),
        "status": case.status,
        "incident_description": case.incident_description,
        "complaint_draft": case.complaint_draft,
        "official_guidance": [
            "Dial 1930 (India National Cyber Crime Helpline) or visit cybercrime.gov.in if money was lost.",
            "Report suspicious UPI handles inside your official UPI/banking application.",
        ],
        "created_at": case.created_at.isoformat(),
        "updated_at": case.updated_at.isoformat(),
    }
    return JSONResponse(
        content=payload,
        headers={"Content-Disposition": f'attachment; filename="trust-os-resolution-{case.id}.json"'},
    )


@router.delete("/{resolution_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resolution_case(
    resolution_id: UUID,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    """Delete a resolution case owned by the caller's anonymous session."""
    case = db.scalar(
        select(ResolutionCase).where(
            ResolutionCase.id == resolution_id,
            ResolutionCase.session_id == session.id,
        )
    )
    if case is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "RESOLUTION_NOT_FOUND", "message": "Resolution case not found."},
        )
    db.delete(case)
    db.commit()


@router.post("/prepare-email", response_model=ReportEmailPrepareResponse)
async def prepare_report_email(
    payload: ReportEmailPrepareRequest,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> ReportEmailPrepareResponse:
    """Use Gemini to extract grounded facts and prepare an editable formal complaint email."""
    if not payload.consent_ai:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit AI processing consent is required before preparing an AI email draft.",
            },
        )

    linked_summary: str | None = None
    firewall_verdict: str | None = None
    analysis: AnalysisRecord | None = None
    rec: ReconciliationRecord | None = None

    auto_populated_fields: list[str] = []
    resolved_amount = payload.amount_inr
    resolved_date = payload.transaction_date
    resolved_recipient = payload.recipient_details
    resolved_attachments = list(payload.confirmed_attachments)
    auto_context_lines: list[str] = []

    if payload.analysis_id is not None:
        analysis = db.scalar(
            select(AnalysisRecord).where(
                AnalysisRecord.id == payload.analysis_id,
                AnalysisRecord.session_id == session.id,
            )
        )
        if analysis is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "ANALYSIS_NOT_FOUND", "message": "Referenced analysis not found in this session."},
            )
        intent_dict = analysis.extracted_intent if isinstance(analysis.extracted_intent, dict) else {}
        confirmed_dict = (
            analysis.user_confirmed_details if isinstance(analysis.user_confirmed_details, dict) else {}
        )
        raw_summary = str(intent_dict.get("summary") or "")
        min_summary = minimize_input_text(raw_summary, max_excerpt_chars=400).cleaned_text
        linked_summary = f"Session check ({analysis.assessment_state}): {min_summary or analysis.input_excerpt}"

        if not resolved_amount:
            amt = confirmed_dict.get("confirmed_amount_inr") or intent_dict.get("stated_amount_inr")
            if isinstance(amt, (int, float)) and amt > 0:
                resolved_amount = str(int(amt) if float(amt).is_integer() else amt)
                auto_populated_fields.append("Transaction Amount (from session analysis)")
        if not resolved_recipient:
            rec_parts = [
                confirmed_dict.get("confirmed_recipient") or intent_dict.get("stated_counterparty"),
                intent_dict.get("stated_upi_id"),
            ]
            rec_str = " / ".join(str(p).strip() for p in rec_parts if p)
            if rec_str:
                resolved_recipient = rec_str
                auto_populated_fields.append("Counterparty / UPI ID (from session analysis)")
        if not resolved_date and analysis.created_at is not None:
            resolved_date = analysis.created_at.strftime("%d/%m/%Y")
            auto_populated_fields.append("Incident Check Date (from session record)")
        if analysis.has_image and "Uploaded payment screenshot" not in resolved_attachments:
            resolved_attachments.append("Uploaded payment screenshot")
            auto_populated_fields.append("Screenshot Evidence Reference")

        direction = confirmed_dict.get("confirmed_direction") or intent_dict.get("intended_direction")
        if direction in ("incoming", "outgoing"):
            dir_label = "Money received" if direction == "incoming" else "Money sent"
            auto_context_lines.append(f"Expected Direction: {dir_label}")
        if intent_dict.get("claimed_purpose"):
            auto_context_lines.append(f"Claimed Purpose: {intent_dict['claimed_purpose']}")
        if intent_dict.get("observed_facts"):
            facts_preview = "; ".join(str(f) for f in intent_dict["observed_facts"][:4])
            auto_context_lines.append(f"Observed Facts: {facts_preview}")

    if payload.reconciliation_id is not None:
        rec = db.scalar(
            select(ReconciliationRecord).where(
                ReconciliationRecord.id == payload.reconciliation_id,
                ReconciliationRecord.session_id == session.id,
            )
        )
        if rec is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "RECONCILIATION_NOT_FOUND",
                    "message": "Referenced reconciliation not found in this session.",
                },
            )
        if analysis is not None and rec.analysis_id != analysis.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "INCIDENT_LINK_MISMATCH",
                    "message": "Provided analysis_id and reconciliation_id are not linked in this session.",
                },
            )
    elif analysis is not None:
        rec = db.scalar(
            select(ReconciliationRecord)
            .where(
                ReconciliationRecord.analysis_id == analysis.id,
                ReconciliationRecord.session_id == session.id,
            )
            .order_by(ReconciliationRecord.created_at.desc())
        )

    if rec is not None:
        rec_state = _derive_recon_assessment_state(rec)
        verdict_label = to_verdict_label(rec_state)
        firewall_verdict = (
            f"{verdict_label or rec_state} "
            f"(verdict: {rec.overall_verdict}, mismatch_detected={rec.mismatch_detected})"
        )
        if not resolved_amount and rec.proposed_amount_inr is not None and float(rec.proposed_amount_inr) > 0:
            amt_val = float(rec.proposed_amount_inr)
            resolved_amount = str(int(amt_val) if amt_val.is_integer() else amt_val)
            auto_populated_fields.append("Proposed Payment Amount (from Intent Firewall)")
        if not resolved_recipient and (rec.proposed_recipient_name or rec.proposed_upi_id):
            resolved_recipient = " / ".join(
                p for p in [rec.proposed_recipient_name, rec.proposed_upi_id] if p
            )
            auto_populated_fields.append("Proposed Recipient / UPI ID (from Intent Firewall)")
        auto_context_lines.append(f"Proposed Payment Flow: {rec.proposed_flow_type}")
        if rec.proposed_note:
            auto_context_lines.append(f"Payment Note Shown: {rec.proposed_note}")

    settings = get_settings()
    try:
        return await prepare_fraud_complaint_email(
            settings=settings,
            source_type=payload.source_type,
            scam_category=payload.scam_category,
            story=payload.story,
            money_lost=payload.money_lost,
            amount_inr=resolved_amount,
            transaction_date=resolved_date,
            transaction_reference=payload.transaction_reference,
            payment_app=payload.payment_app,
            recipient_details=resolved_recipient,
            linked_analysis_summary=linked_summary,
            firewall_verdict=firewall_verdict,
            sender_name=payload.sender_name,
            additional_context="\n".join(
                [c for c in [payload.additional_context, "\n".join(auto_context_lines)] if c]
            )
            or None,
            confirmed_attachments=resolved_attachments,
            auto_populated_fields=auto_populated_fields,
        )
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
        ) from exc
