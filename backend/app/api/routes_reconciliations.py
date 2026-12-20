"""Payment Intent Firewall deterministic reconciliation & Interactive Payment Sandbox endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_workspace_session
from app.db.session import get_db
from app.models.trust import (
    AnalysisRecord,
    ReconciliationRecord,
    ResolutionCase,
    RiskAlert,
    WorkspaceSession,
)
from app.schemas.trust import (
    AssessmentState,
    ExtractedFinancialIntent,
    MismatchItem,
    ReconcileRequest,
    ReconciliationResponse,
    SandboxDecisionUpdate,
)
from app.services.reconciliation_engine import SAFETY_DISCLAIMER, reconcile_transaction, to_verdict_label

router = APIRouter(prefix="/api/v1/reconciliations", tags=["reconciliations"])


def _derive_assessment_state(verdict: str, mismatch_detected: bool) -> AssessmentState:
    if mismatch_detected or verdict == "mismatch_detected":
        return "significant_discrepancy"
    if verdict == "caution_incomplete":
        return "insufficient_information"
    if verdict == "verification_required":
        return "verification_recommended"
    return "no_discrepancy_detected"


def _to_reconciliation_response(rec: ReconciliationRecord) -> ReconciliationResponse:
    intended_amt = float(rec.intended_amount_inr) if rec.intended_amount_inr is not None else None
    proposed_amt = float(rec.proposed_amount_inr) if rec.proposed_amount_inr is not None else None
    return ReconciliationResponse(
        id=rec.id,
        analysis_id=rec.analysis_id,
        intended_action=rec.intended_action,  # type: ignore[arg-type]
        intended_direction=rec.intended_direction,  # type: ignore[arg-type]
        intended_amount_inr=intended_amt,
        intended_recipient=rec.intended_recipient,
        proposed_flow_type=rec.proposed_flow_type,  # type: ignore[arg-type]
        proposed_amount_inr=proposed_amt,
        proposed_recipient_name=rec.proposed_recipient_name,
        proposed_upi_id=rec.proposed_upi_id,
        proposed_note=rec.proposed_note,
        mismatch_detected=rec.mismatch_detected,
        mismatches=[MismatchItem.model_validate(item) for item in rec.mismatches],
        overall_verdict=rec.overall_verdict,  # type: ignore[arg-type]
        assessment_state=_derive_assessment_state(rec.overall_verdict, rec.mismatch_detected),
        verdict_label=to_verdict_label(_derive_assessment_state(rec.overall_verdict, rec.mismatch_detected)),
        safety_disclaimer=SAFETY_DISCLAIMER,
        sandbox_user_decision=rec.sandbox_user_decision,  # type: ignore[arg-type]
        created_at=rec.created_at,
    )


@router.post("/evaluate", response_model=ReconciliationResponse)
def preview_reconciliation(
    payload: ReconcileRequest,
    _session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
) -> ReconciliationResponse:
    """Stateless deterministic preview used by interactive Dashboard simulations without altering metrics."""
    outcome = reconcile_transaction(
        intended_action=payload.intended_action,
        intended_direction=payload.intended_direction,
        intended_amount_inr=payload.intended_amount_inr,
        intended_recipient=payload.intended_recipient,
        proposed_flow_type=payload.proposed_flow_type,
        proposed_amount_inr=payload.proposed_amount_inr,
        proposed_recipient_name=payload.proposed_recipient_name,
        proposed_upi_id=payload.proposed_upi_id,
        proposed_note=payload.proposed_note,
        extracted_intent=None,
        context_notes=payload.context_notes,
    )
    return ReconciliationResponse(
        id=None,
        analysis_id=None,
        intended_action=payload.intended_action,
        intended_direction=payload.intended_direction,
        intended_amount_inr=payload.intended_amount_inr,
        intended_recipient=payload.intended_recipient,
        proposed_flow_type=payload.proposed_flow_type,
        proposed_amount_inr=payload.proposed_amount_inr,
        proposed_recipient_name=payload.proposed_recipient_name,
        proposed_upi_id=payload.proposed_upi_id,
        proposed_note=payload.proposed_note,
        mismatch_detected=outcome.mismatch_detected,
        mismatches=outcome.mismatches,
        overall_verdict=outcome.overall_verdict,  # type: ignore[arg-type]
        assessment_state=outcome.assessment_state,
        verdict_label=to_verdict_label(outcome.assessment_state),
        safety_disclaimer=outcome.safety_disclaimer,
        sandbox_user_decision=None,
        created_at=None,
    )


@router.post("", response_model=ReconciliationResponse, status_code=status.HTTP_201_CREATED)
def run_reconciliation(
    payload: ReconcileRequest,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> ReconciliationResponse:
    """Evaluate deterministic firewall rules against intended vs proposed transaction details."""
    linked_analysis: AnalysisRecord | None = None
    extracted_intent: ExtractedFinancialIntent | None = None

    if payload.analysis_id is not None:
        linked_analysis = db.scalar(
            select(AnalysisRecord).where(
                AnalysisRecord.id == payload.analysis_id,
                AnalysisRecord.session_id == session.id,
            )
        )
        if linked_analysis is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "ANALYSIS_NOT_FOUND",
                    "message": "Referenced analysis does not belong to this workspace session.",
                },
            )
        extracted_intent = ExtractedFinancialIntent.model_validate(linked_analysis.extracted_intent)

    outcome = reconcile_transaction(
        intended_action=payload.intended_action,
        intended_direction=payload.intended_direction,
        intended_amount_inr=payload.intended_amount_inr,
        intended_recipient=payload.intended_recipient,
        proposed_flow_type=payload.proposed_flow_type,
        proposed_amount_inr=payload.proposed_amount_inr,
        proposed_recipient_name=payload.proposed_recipient_name,
        proposed_upi_id=payload.proposed_upi_id,
        proposed_note=payload.proposed_note,
        extracted_intent=extracted_intent,
        context_notes=payload.context_notes,
    )

    rec = ReconciliationRecord(
        session_id=session.id,
        analysis_id=linked_analysis.id if linked_analysis else None,
        intended_action=payload.intended_action,
        intended_direction=payload.intended_direction,
        intended_amount_inr=payload.intended_amount_inr,
        intended_recipient=payload.intended_recipient,
        proposed_flow_type=payload.proposed_flow_type,
        proposed_amount_inr=payload.proposed_amount_inr,
        proposed_recipient_name=payload.proposed_recipient_name,
        proposed_upi_id=payload.proposed_upi_id,
        proposed_note=payload.proposed_note,
        mismatch_detected=outcome.mismatch_detected,
        mismatches=[m.model_dump(mode="json") for m in outcome.mismatches],
        overall_verdict=outcome.overall_verdict,
        sandbox_user_decision="pending",
    )
    db.add(rec)
    db.flush()

    if outcome.mismatch_detected:
        top_titles = "; ".join(m.title for m in outcome.mismatches[:2])
        first_category = outcome.mismatches[0].category if outcome.mismatches else "general_risk"
        guidance = (
            extracted_intent.verification_guidance
            if extracted_intent is not None
            else [
                "Verify whether this request sends money OUT or receives money IN before entering any PIN.",
                "Confirm the exact amount and recipient identity via official channels.",
            ]
        )
        existing_alert = None
        if linked_analysis:
            existing_alert = db.scalar(
                select(RiskAlert).where(
                    RiskAlert.session_id == session.id,
                    RiskAlert.analysis_id == linked_analysis.id,
                    RiskAlert.discrepancy_category == first_category,
                    RiskAlert.review_status == "unreviewed",
                )
            )
        if existing_alert is None:
            db.add(
                RiskAlert(
                    session_id=session.id,
                    analysis_id=linked_analysis.id if linked_analysis else None,
                    reconciliation_id=rec.id,
                    severity="high",
                    discrepancy_category=first_category,
                    title="Intent Firewall Mismatch Detected",
                    summary=top_titles,
                    evidence_reference=(
                        f"Proposed {payload.proposed_flow_type.replace('_', ' ')} to "
                        f"{payload.proposed_upi_id or 'N/A'}"
                    ),
                    verification_guidance=guidance,
                    review_status="unreviewed",
                )
            )
        else:
            existing_alert.reconciliation_id = rec.id
            existing_alert.summary = top_titles
            existing_alert.evidence_reference = (
                f"Proposed {payload.proposed_flow_type.replace('_', ' ')} to {payload.proposed_upi_id or 'N/A'}"
            )
        existing_case = None
        if linked_analysis:
            existing_case = db.scalar(
                select(ResolutionCase).where(
                    ResolutionCase.session_id == session.id,
                    ResolutionCase.analysis_id == linked_analysis.id,
                )
            )
        if existing_case is None:
            db.add(
                ResolutionCase(
                    session_id=session.id,
                    analysis_id=linked_analysis.id if linked_analysis else None,
                    reconciliation_id=rec.id,
                    incident_description=(
                        f"Intent Firewall detected mismatch(es): {top_titles}. "
                        f"Proposed UPI ID: {payload.proposed_upi_id or 'N/A'}."
                    ),
                    complaint_draft=(
                        "PAYMENT INTENT MISMATCH DRAFT (LOCAL SIMULATION RECORD)\n"
                        f"- Intended Action: {payload.intended_action} "
                        f"({payload.intended_direction})\n"
                        f"- Proposed Flow: {payload.proposed_flow_type} "
                        f"to {payload.proposed_upi_id or 'N/A'}\n"
                        f"- Rule Conflicts: {top_titles}\n"
                        "- Guidance: Pause transaction and verify independently before paying."
                    ),
                    status="open",
                )
            )
        elif existing_case.reconciliation_id is None:
            existing_case.reconciliation_id = rec.id

    db.commit()
    db.refresh(rec)
    return _to_reconciliation_response(rec)


@router.get("", response_model=list[ReconciliationResponse])
def list_reconciliations(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> list[ReconciliationResponse]:
    """List session-scoped reconciliation runs."""
    rows = db.scalars(
        select(ReconciliationRecord)
        .where(ReconciliationRecord.session_id == session.id)
        .order_by(desc(ReconciliationRecord.created_at))
    ).all()
    return [_to_reconciliation_response(row) for row in rows]


@router.patch("/{reconciliation_id}/decision", response_model=ReconciliationResponse)
def update_sandbox_decision(
    reconciliation_id: UUID,
    payload: SandboxDecisionUpdate,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> ReconciliationResponse:
    """Record user's simulated payment sandbox decision."""
    rec = db.scalar(
        select(ReconciliationRecord).where(
            ReconciliationRecord.id == reconciliation_id,
            ReconciliationRecord.session_id == session.id,
        )
    )
    if rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "RECONCILIATION_NOT_FOUND",
                "message": "Reconciliation record not found.",
            },
        )

    rec.sandbox_user_decision = payload.decision

    if payload.decision in {"paused_to_verify", "cancelled_payment"}:
        linked_case = db.scalar(
            select(ResolutionCase).where(
                ResolutionCase.session_id == session.id,
                ResolutionCase.reconciliation_id == rec.id,
            )
        )
        if linked_case is None and rec.analysis_id is not None:
            linked_case = db.scalar(
                select(ResolutionCase).where(
                    ResolutionCase.session_id == session.id,
                    ResolutionCase.analysis_id == rec.analysis_id,
                )
            )
        if linked_case and linked_case.status == "open":
            linked_case.status = "avoided_unsafe_payment"

    db.commit()
    db.refresh(rec)
    return _to_reconciliation_response(rec)
