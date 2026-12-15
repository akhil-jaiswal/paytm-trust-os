"""Anonymous session lifecycle and real session-scoped dashboard metrics."""

from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_workspace_session, set_session_cookie
from app.core.config import Settings, get_settings
from app.core.security import generate_session_token, generate_workspace_code, hash_session_token
from app.db.session import get_db
from app.models.trust import (
    AnalysisRecord,
    ReconciliationRecord,
    ResolutionCase,
    RiskAlert,
    WorkspaceSession,
)
from app.schemas.trust import DashboardStatsResponse, SessionStatusResponse

router = APIRouter(prefix="/api/v1", tags=["sessions"])

PROTOTYPE_DISCLAIMER = "Independent hackathon prototype designed for the Paytm ecosystem."
RESOLVED_STATUSES = ("verified_safe", "avoided_unsafe_payment", "reported_by_user", "closed")


@router.get("/session", response_model=SessionStatusResponse)
def get_session_status(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SessionStatusResponse:
    """Return current anonymous demo workspace status and AI readiness."""
    label = "Prototype • AI Ready" if settings.ai_configured else "Prototype • AI Key Needed"
    return SessionStatusResponse(
        workspace_code=session.workspace_code,
        ai_configured=settings.ai_configured,
        ai_provider=settings.ai_provider,
        ai_model=settings.gemini_model,
        prototype_label=label,
        disclaimer=PROTOTYPE_DISCLAIMER,
    )


@router.post("/session/reset", response_model=SessionStatusResponse)
def reset_workspace_session(
    response: Response,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SessionStatusResponse:
    """Rotate to a brand-new isolated anonymous workspace and remove prior session records."""
    db.delete(session)
    db.commit()

    new_token = generate_session_token()
    new_session = WorkspaceSession(
        session_token_hash=hash_session_token(new_token),
        workspace_code=generate_workspace_code(),
    )
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    set_session_cookie(response, new_token, settings)

    label = "Prototype • AI Ready" if settings.ai_configured else "Prototype • AI Key Needed"
    return SessionStatusResponse(
        workspace_code=new_session.workspace_code,
        ai_configured=settings.ai_configured,
        ai_provider=settings.ai_provider,
        ai_model=settings.gemini_model,
        prototype_label=label,
        disclaimer=PROTOTYPE_DISCLAIMER,
    )


@router.delete("/session/data", status_code=status.HTTP_204_NO_CONTENT)
def clear_session_data(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> None:
    """Delete all analyses, reconciliations, alerts, and resolution cases in the current session."""
    db.execute(delete(RiskAlert).where(RiskAlert.session_id == session.id))
    db.execute(delete(ResolutionCase).where(ResolutionCase.session_id == session.id))
    db.execute(delete(ReconciliationRecord).where(ReconciliationRecord.session_id == session.id))
    db.execute(delete(AnalysisRecord).where(AnalysisRecord.session_id == session.id))
    db.commit()


@router.get("/dashboard/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> DashboardStatsResponse:
    """Compute real session-scoped metrics from PostgreSQL without synthetic numbers."""
    total_analyses = (
        db.scalar(select(func.count(AnalysisRecord.id)).where(AnalysisRecord.session_id == session.id)) or 0
    )
    flagged_analyses = (
        db.scalar(
            select(func.count(AnalysisRecord.id)).where(
                AnalysisRecord.session_id == session.id,
                AnalysisRecord.flagged.is_(True),
            )
        )
        or 0
    )
    standalone_mismatched_reconciliations = (
        db.scalar(
            select(func.count(ReconciliationRecord.id)).where(
                ReconciliationRecord.session_id == session.id,
                ReconciliationRecord.analysis_id.is_(None),
                ReconciliationRecord.mismatch_detected.is_(True),
            )
        )
        or 0
    )
    flagged_cases = flagged_analyses + standalone_mismatched_reconciliations

    total_reconciliations = (
        db.scalar(select(func.count(ReconciliationRecord.id)).where(ReconciliationRecord.session_id == session.id))
        or 0
    )
    intent_mismatches = (
        db.scalar(
            select(func.count(ReconciliationRecord.id)).where(
                ReconciliationRecord.session_id == session.id,
                ReconciliationRecord.mismatch_detected.is_(True),
            )
        )
        or 0
    )
    resolvable_cases = (
        db.scalar(select(func.count(ResolutionCase.id)).where(ResolutionCase.session_id == session.id)) or 0
    )
    resolved_cases = (
        db.scalar(
            select(func.count(ResolutionCase.id)).where(
                ResolutionCase.session_id == session.id,
                ResolutionCase.status.in_(RESOLVED_STATUSES),
            )
        )
        or 0
    )
    unreviewed_alerts = (
        db.scalar(
            select(func.count(RiskAlert.id)).where(
                RiskAlert.session_id == session.id,
                RiskAlert.review_status == "unreviewed",
            )
        )
        or 0
    )

    resolution_rate = round((resolved_cases / resolvable_cases) * 100.0, 1) if resolvable_cases > 0 else None

    return DashboardStatsResponse(
        workspace_code=session.workspace_code,
        total_analyses=total_analyses,
        flagged_cases=flagged_cases,
        intent_mismatches=intent_mismatches,
        total_reconciliations=total_reconciliations,
        resolved_cases=resolved_cases,
        resolvable_cases=resolvable_cases,
        resolution_rate=resolution_rate,
        unreviewed_alerts=unreviewed_alerts,
    )
