"""Session-derived risk alerts endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.api.deps import get_workspace_session
from app.db.session import get_db
from app.models.trust import RiskAlert, WorkspaceSession
from app.schemas.trust import AlertResponse, AlertSeverity, AlertStatusUpdate

router = APIRouter(prefix="/api/v1/alerts", tags=["alerts"])


def _to_alert_response(row: RiskAlert) -> AlertResponse:
    return AlertResponse(
        id=row.id,
        analysis_id=row.analysis_id,
        reconciliation_id=row.reconciliation_id,
        severity=row.severity,  # type: ignore[arg-type]
        discrepancy_category=row.discrepancy_category,
        title=row.title,
        summary=row.summary,
        evidence_reference=row.evidence_reference,
        verification_guidance=row.verification_guidance or [],
        review_status=row.review_status,  # type: ignore[arg-type]
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.get("", response_model=list[AlertResponse])
def list_alerts(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    severity: Annotated[AlertSeverity | None, Query()] = None,
) -> list[AlertResponse]:
    """Return risk alerts strictly derived from the caller's session analyses/reconciliations."""
    stmt = select(RiskAlert).where(RiskAlert.session_id == session.id).order_by(desc(RiskAlert.created_at))
    if severity is not None:
        stmt = stmt.where(RiskAlert.severity == severity)
    rows = db.scalars(stmt).all()
    return [_to_alert_response(r) for r in rows]


@router.patch("/{alert_id}", response_model=AlertResponse)
def update_alert_status(
    alert_id: UUID,
    payload: AlertStatusUpdate,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
) -> AlertResponse:
    """Update review status for an alert owned by the current anonymous session."""
    alert = db.scalar(select(RiskAlert).where(RiskAlert.id == alert_id, RiskAlert.session_id == session.id))
    if alert is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "ALERT_NOT_FOUND", "message": "Alert not found in this session."},
        )
    alert.review_status = payload.review_status
    db.commit()
    db.refresh(alert)
    return _to_alert_response(alert)
