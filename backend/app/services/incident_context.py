"""Reusable, session-scoped incident context retrieval (history-ready for MASTER 04.4B).

Kept strictly separate from AI prompt construction and response generation. Never infers that
a real payment was completed merely because an analysis, alert, or reconciliation exists.
"""

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session

from app.models.trust import AnalysisRecord, ReconciliationRecord, RiskAlert
from app.services.data_minimizer import minimize_input_text

ContextStatus = Literal["omitted", "none", "linked", "ambiguous"]
PaymentStatus = Literal[
    "no_proposed_payment",
    "proposed_unacted",
    "paused_to_verify",
    "cancelled_payment",
    "completed_simulated_payment",
    "unknown",
]

_SEVERITY_RANK = {"high": 3, "medium": 2, "low": 1}


class IncidentContextError(Exception):
    """Typed ownership or linkage validation failure without exposing foreign records."""

    def __init__(self, *, code: str, message: str, status_code: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class LinkedIncidentContext:
    """Structured, minimized snapshot of a coherent incident or explicit ambiguity summary."""

    context_status: ContextStatus
    analysis_id: str | None = None
    reconciliation_id: str | None = None
    alert_id: str | None = None
    intended_action: str | None = None
    intended_direction: str | None = None
    proposed_flow_type: str | None = None
    intended_amount_inr: float | None = None
    proposed_amount_inr: float | None = None
    mismatch_detected: bool = False
    mismatch_codes: tuple[str, ...] = ()
    mismatch_titles: tuple[str, ...] = ()
    missing_information: tuple[str, ...] = ()
    assessment_state: str | None = None
    risk_level: str | None = None
    alert_severity: str | None = None
    sandbox_user_decision: str | None = None
    payment_status: PaymentStatus = "no_proposed_payment"
    multiple_reconciliations_for_analysis: bool = False
    user_confirmed_details: dict | None = None
    incident_count_hint: int = 0
    unreviewed_alerts_hint: int = 0
    ambiguous_candidates: tuple[dict, ...] = ()
    incident_date: str | None = None
    claimed_purpose: str | None = None
    masked_recipient: str | None = None
    evidence_summary: str | None = None

    def to_prompt_dict(self) -> dict:
        """Serialize strictly minimized non-secret incident data for untrusted-context framing."""
        if self.context_status == "omitted":
            return {"context_status": "omitted"}
        if self.context_status == "none":
            return {
                "context_status": "none",
                "incident_count": 0,
                "unreviewed_alerts": 0,
                "payment_status": "no_proposed_payment",
            }
        if self.context_status == "ambiguous":
            return {
                "context_status": "ambiguous",
                "incident_count_in_session": self.incident_count_hint,
                "unreviewed_alerts": self.unreviewed_alerts_hint,
                "multiple_reconciliations_for_analysis": self.multiple_reconciliations_for_analysis,
                "analysis_id": self.analysis_id,
                "assessment_state": self.assessment_state,
                "risk_level": self.risk_level,
                "alert_severity": self.alert_severity,
                "candidate_summaries": list(self.ambiguous_candidates),
            }
        return {
            "context_status": "linked",
            "analysis_id": self.analysis_id,
            "reconciliation_id": self.reconciliation_id,
            "alert_id": self.alert_id,
            "intended_action": self.intended_action,
            "intended_direction": self.intended_direction,
            "proposed_flow_type": self.proposed_flow_type,
            "intended_amount_inr": self.intended_amount_inr,
            "proposed_amount_inr": self.proposed_amount_inr,
            "mismatch_detected": self.mismatch_detected,
            "mismatch_codes": list(self.mismatch_codes),
            "mismatch_titles": list(self.mismatch_titles),
            "missing_information": list(self.missing_information),
            "assessment_state": self.assessment_state,
            "risk_level": self.risk_level,
            "alert_severity": self.alert_severity,
            "sandbox_user_decision": self.sandbox_user_decision,
            "payment_status": self.payment_status,
            "payment_status_note": ("Reflects local sandbox record only; never proves real bank settlement."),
            "user_confirmed_details": self.user_confirmed_details,
        }


def derive_payment_status(recon: ReconciliationRecord | None) -> PaymentStatus:
    """Derive explicit payment lifecycle state strictly from verified local sandbox fields."""
    if recon is None:
        return "no_proposed_payment"
    decision = recon.sandbox_user_decision
    if decision == "cancelled_payment":
        return "cancelled_payment"
    if decision == "paused_to_verify":
        return "paused_to_verify"
    if decision == "proceeded_in_simulation":
        return "completed_simulated_payment"
    if decision in (None, "pending"):
        return "proposed_unacted"
    return "unknown"


def _minimize_confirmed_details(raw: dict | None) -> dict | None:
    if not isinstance(raw, dict):
        return None
    result: dict = {}
    for key in ("confirmed_action", "confirmed_direction", "confirmed_amount_inr"):
        if raw.get(key) is not None:
            result[key] = raw[key]
    for text_key in ("confirmed_purpose", "user_notes"):
        val = raw.get(text_key)
        if isinstance(val, str) and val.strip():
            result[text_key] = minimize_input_text(val, max_excerpt_chars=200).excerpt
    return result or None


def _mask_upi_handle(upi_id: str | None) -> str | None:
    """Mask the local username of a UPI handle while keeping the PSP suffix for reference."""
    if not upi_id or "@" not in upi_id:
        return None
    local, domain = upi_id.strip().split("@", 1)
    if len(local) <= 2:
        masked_local = "*" * len(local)
    else:
        masked_local = f"{local[:2]}***"
    return f"{masked_local}@{domain.lower()}"


def _format_masked_recipient(
    *,
    proposed_name: str | None,
    proposed_upi: str | None,
    intended_name: str | None,
    intended_upi: str | None,
) -> str | None:
    raw_name = proposed_name or intended_name
    raw_upi = proposed_upi or intended_upi
    name_clean = minimize_input_text(raw_name, max_excerpt_chars=80).excerpt if raw_name else None
    upi_masked = _mask_upi_handle(raw_upi)
    if name_clean and upi_masked:
        return f"{name_clean} ({upi_masked})"
    return name_clean or upi_masked


def _derive_recon_assessment_state(recon: ReconciliationRecord) -> str:
    if recon.mismatch_detected or recon.overall_verdict == "mismatch_detected":
        return "significant_discrepancy"
    if recon.overall_verdict == "caution_incomplete":
        return "insufficient_information"
    if recon.overall_verdict == "verification_required":
        return "verification_recommended"
    return "no_discrepancy_detected"


def _select_highest_linked_alert(
    db: Session,
    *,
    session_id: UUID,
    analysis_id: UUID | None,
    reconciliation_id: UUID | None,
) -> RiskAlert | None:
    conditions = []
    if reconciliation_id is not None:
        conditions.append(RiskAlert.reconciliation_id == reconciliation_id)
    if analysis_id is not None:
        conditions.append(RiskAlert.analysis_id == analysis_id)
    if not conditions:
        return None
    alerts = list(
        db.scalars(
            select(RiskAlert)
            .where(RiskAlert.session_id == session_id, or_(*conditions))
            .order_by(desc(RiskAlert.created_at))
            .limit(5)
        ).all()
    )
    if not alerts:
        return None
    return max(alerts, key=lambda a: (_SEVERITY_RANK.get(a.severity, 0), a.created_at))


def _assemble_linked_context(
    db: Session,
    *,
    session_id: UUID,
    analysis: AnalysisRecord | None,
    recon: ReconciliationRecord | None,
    incident_count_hint: int = 1,
    unreviewed_alerts_hint: int = 0,
) -> LinkedIncidentContext:
    intent = (
        analysis.extracted_intent if analysis is not None and isinstance(analysis.extracted_intent, dict) else {}
    )
    mismatches = recon.mismatches if recon is not None and isinstance(recon.mismatches, list) else []
    mismatch_codes = tuple(
        str(m.get("rule_code")) for m in mismatches if isinstance(m, dict) and m.get("rule_code")
    )
    mismatch_titles = tuple(
        str(m.get("title"))[:120] for m in mismatches if isinstance(m, dict) and m.get("title")
    )
    missing_raw = intent.get("missing_information")
    missing_info = (
        tuple(minimize_input_text(str(item), max_excerpt_chars=160).excerpt for item in missing_raw[:5])
        if isinstance(missing_raw, list)
        else ()
    )

    alert = _select_highest_linked_alert(
        db,
        session_id=session_id,
        analysis_id=analysis.id if analysis is not None else None,
        reconciliation_id=recon.id if recon is not None else None,
    )

    if recon is not None:
        intended_action = recon.intended_action
        intended_direction = recon.intended_direction
        intended_amount = float(recon.intended_amount_inr) if recon.intended_amount_inr is not None else None
        proposed_amount = float(recon.proposed_amount_inr) if recon.proposed_amount_inr is not None else None
        proposed_flow = recon.proposed_flow_type
        recon_state = _derive_recon_assessment_state(recon)
    else:
        intended_action = intent.get("intended_action")
        intended_direction = intent.get("intended_direction")
        raw_amt = intent.get("stated_amount_inr")
        intended_amount = float(raw_amt) if isinstance(raw_amt, (int, float)) else None
        proposed_amount = None
        proposed_flow = None
        recon_state = None

    analysis_state = analysis.assessment_state if analysis is not None else None
    analysis_risk = analysis.risk_level if analysis is not None else None

    if (
        recon_state == "significant_discrepancy"
        or analysis_state == "significant_discrepancy"
        or analysis_risk == "high"
    ):
        combined_state = "significant_discrepancy"
    elif (
        recon_state == "insufficient_information"
        or analysis_state == "insufficient_information"
        or analysis_risk == "uncertain"
    ):
        combined_state = "insufficient_information"
    elif (
        recon_state == "verification_recommended"
        or analysis_state == "verification_recommended"
        or analysis_risk == "medium"
    ):
        combined_state = "verification_recommended"
    else:
        combined_state = recon_state or analysis_state

    created_ts = recon.created_at if recon is not None else (analysis.created_at if analysis is not None else None)
    incident_date = created_ts.strftime("%Y-%m-%d") if created_ts is not None else None

    raw_purpose = intent.get("claimed_purpose") or (recon.proposed_note if recon is not None else None)
    claimed_purpose = (
        minimize_input_text(str(raw_purpose), max_excerpt_chars=180).excerpt
        if isinstance(raw_purpose, str) and raw_purpose.strip()
        else None
    )
    masked_recipient = _format_masked_recipient(
        proposed_name=recon.proposed_recipient_name if recon is not None else None,
        proposed_upi=recon.proposed_upi_id if recon is not None else None,
        intended_name=(recon.intended_recipient if recon is not None else intent.get("stated_counterparty")),
        intended_upi=intent.get("stated_upi_id") if isinstance(intent.get("stated_upi_id"), str) else None,
    )
    evidence_parts: list[str] = []
    if mismatch_titles:
        evidence_parts.append("; ".join(mismatch_titles[:3]))
    tactics = intent.get("manipulation_tactics")
    if isinstance(tactics, list) and tactics:
        clean_tactics = [
            minimize_input_text(str(t), max_excerpt_chars=100).excerpt for t in tactics[:3] if str(t).strip()
        ]
        if clean_tactics:
            evidence_parts.append("Signals: " + ", ".join(clean_tactics))
    if analysis is not None and analysis.input_excerpt:
        evidence_parts.append(
            "Excerpt: " + minimize_input_text(analysis.input_excerpt, max_excerpt_chars=240).excerpt
        )
    evidence_summary = " | ".join(evidence_parts) if evidence_parts else None

    return LinkedIncidentContext(
        context_status="linked",
        analysis_id=str(analysis.id) if analysis is not None else None,
        reconciliation_id=str(recon.id) if recon is not None else None,
        alert_id=str(alert.id) if alert is not None else None,
        intended_action=intended_action,
        intended_direction=intended_direction,
        proposed_flow_type=proposed_flow,
        intended_amount_inr=intended_amount,
        proposed_amount_inr=proposed_amount,
        mismatch_detected=bool(recon.mismatch_detected) if recon is not None else False,
        mismatch_codes=mismatch_codes,
        mismatch_titles=mismatch_titles,
        missing_information=missing_info,
        assessment_state=combined_state,
        risk_level=analysis_risk or ("high" if recon is not None and recon.mismatch_detected else None),
        alert_severity=alert.severity if alert is not None else None,
        sandbox_user_decision=recon.sandbox_user_decision if recon is not None else None,
        payment_status=derive_payment_status(recon),
        user_confirmed_details=_minimize_confirmed_details(
            analysis.user_confirmed_details if analysis is not None else None
        ),
        incident_count_hint=incident_count_hint,
        unreviewed_alerts_hint=unreviewed_alerts_hint,
        incident_date=incident_date,
        claimed_purpose=claimed_purpose,
        masked_recipient=masked_recipient,
        evidence_summary=evidence_summary,
    )


def _candidate_from_analysis(a: AnalysisRecord) -> dict:
    intent = a.extracted_intent if isinstance(a.extracted_intent, dict) else {}
    return {
        "analysis_id": str(a.id),
        "reconciliation_id": None,
        "action": intent.get("intended_action") or "unknown",
        "assessment_state": a.assessment_state,
        "payment_status": "no_proposed_payment",
        "created_at": a.created_at.isoformat(),
    }


def _candidate_from_recon(r: ReconciliationRecord) -> dict:
    return {
        "analysis_id": str(r.analysis_id) if r.analysis_id else None,
        "reconciliation_id": str(r.id),
        "action": r.intended_action,
        "proposed_flow_type": r.proposed_flow_type,
        "proposed_amount_inr": float(r.proposed_amount_inr) if r.proposed_amount_inr is not None else None,
        "assessment_state": _derive_recon_assessment_state(r),
        "payment_status": derive_payment_status(r),
        "created_at": r.created_at.isoformat(),
    }


def load_linked_incident_context(
    db: Session,
    *,
    session_id: UUID,
    include_session_context: bool,
    analysis_id: UUID | None = None,
    reconciliation_id: UUID | None = None,
) -> LinkedIncidentContext:
    """Resolve one coherent session-scoped incident or return explicit omitted/none/ambiguous status."""
    if not include_session_context:
        # Strictly zero database reads when session context is disabled.
        return LinkedIncidentContext(context_status="omitted")

    unreviewed_alerts = (
        db.scalar(
            select(func.count(RiskAlert.id)).where(
                RiskAlert.session_id == session_id,
                RiskAlert.review_status == "unreviewed",
            )
        )
        or 0
    )

    # Explicit incident selection path (strictly session-scoped + link-validated)
    if analysis_id is not None or reconciliation_id is not None:
        analysis: AnalysisRecord | None = None
        recon: ReconciliationRecord | None = None

        if analysis_id is not None:
            analysis = db.scalar(
                select(AnalysisRecord).where(
                    AnalysisRecord.id == analysis_id,
                    AnalysisRecord.session_id == session_id,
                )
            )
            if analysis is None:
                raise IncidentContextError(
                    code="INCIDENT_NOT_FOUND",
                    message="Referenced analysis record was not found in this session.",
                    status_code=404,
                )

        if reconciliation_id is not None:
            recon = db.scalar(
                select(ReconciliationRecord).where(
                    ReconciliationRecord.id == reconciliation_id,
                    ReconciliationRecord.session_id == session_id,
                )
            )
            if recon is None:
                raise IncidentContextError(
                    code="INCIDENT_NOT_FOUND",
                    message="Referenced reconciliation record was not found in this session.",
                    status_code=404,
                )

        if analysis is not None and recon is not None:
            if recon.analysis_id != analysis.id:
                raise IncidentContextError(
                    code="INCIDENT_LINK_MISMATCH",
                    message="Provided analysis_id and reconciliation_id are not linked in this session.",
                    status_code=400,
                )
            return _assemble_linked_context(
                db,
                session_id=session_id,
                analysis=analysis,
                recon=recon,
                unreviewed_alerts_hint=unreviewed_alerts,
            )

        if recon is not None and analysis is None:
            if recon.analysis_id is not None:
                analysis = db.scalar(
                    select(AnalysisRecord).where(
                        AnalysisRecord.id == recon.analysis_id,
                        AnalysisRecord.session_id == session_id,
                    )
                )
            return _assemble_linked_context(
                db,
                session_id=session_id,
                analysis=analysis,
                recon=recon,
                unreviewed_alerts_hint=unreviewed_alerts,
            )

        # Only analysis_id provided: check for multiple reconciliations linked to this analysis.
        assert analysis is not None
        linked_recons = list(
            db.scalars(
                select(ReconciliationRecord)
                .where(
                    ReconciliationRecord.session_id == session_id,
                    ReconciliationRecord.analysis_id == analysis.id,
                )
                .order_by(desc(ReconciliationRecord.created_at))
                .limit(5)
            ).all()
        )
        if len(linked_recons) <= 1:
            return _assemble_linked_context(
                db,
                session_id=session_id,
                analysis=analysis,
                recon=linked_recons[0] if linked_recons else None,
                unreviewed_alerts_hint=unreviewed_alerts,
            )

        # Multiple payment proposals exist for this analysis; preserve analysis safety floor without guessing.
        alert = _select_highest_linked_alert(
            db, session_id=session_id, analysis_id=analysis.id, reconciliation_id=None
        )
        return LinkedIncidentContext(
            context_status="ambiguous",
            analysis_id=str(analysis.id),
            alert_id=str(alert.id) if alert is not None else None,
            assessment_state=analysis.assessment_state,
            risk_level=analysis.risk_level,
            alert_severity=alert.severity if alert is not None else None,
            mismatch_detected=any(r.mismatch_detected for r in linked_recons),
            multiple_reconciliations_for_analysis=True,
            incident_count_hint=len(linked_recons),
            unreviewed_alerts_hint=unreviewed_alerts,
            ambiguous_candidates=tuple(_candidate_from_recon(r) for r in linked_recons[:5]),
        )

    # Implicit lookup path (bounded queries, never guesses across unrelated incidents)
    analyses_count = (
        db.scalar(select(func.count(AnalysisRecord.id)).where(AnalysisRecord.session_id == session_id)) or 0
    )
    standalone_recon_count = (
        db.scalar(
            select(func.count(ReconciliationRecord.id)).where(
                ReconciliationRecord.session_id == session_id,
                ReconciliationRecord.analysis_id.is_(None),
            )
        )
        or 0
    )
    total_incidents = analyses_count + standalone_recon_count

    if total_incidents == 0:
        return LinkedIncidentContext(context_status="none", incident_count_hint=0, unreviewed_alerts_hint=0)

    if total_incidents == 1:
        if analyses_count == 1:
            only_analysis = db.scalar(
                select(AnalysisRecord).where(AnalysisRecord.session_id == session_id).limit(1)
            )
            if only_analysis is not None:
                linked_recons = list(
                    db.scalars(
                        select(ReconciliationRecord)
                        .where(
                            ReconciliationRecord.session_id == session_id,
                            ReconciliationRecord.analysis_id == only_analysis.id,
                        )
                        .order_by(desc(ReconciliationRecord.created_at))
                        .limit(5)
                    ).all()
                )
                if len(linked_recons) <= 1:
                    return _assemble_linked_context(
                        db,
                        session_id=session_id,
                        analysis=only_analysis,
                        recon=linked_recons[0] if linked_recons else None,
                        incident_count_hint=1,
                        unreviewed_alerts_hint=unreviewed_alerts,
                    )
                alert = _select_highest_linked_alert(
                    db, session_id=session_id, analysis_id=only_analysis.id, reconciliation_id=None
                )
                return LinkedIncidentContext(
                    context_status="ambiguous",
                    analysis_id=str(only_analysis.id),
                    alert_id=str(alert.id) if alert is not None else None,
                    assessment_state=only_analysis.assessment_state,
                    risk_level=only_analysis.risk_level,
                    alert_severity=alert.severity if alert is not None else None,
                    mismatch_detected=any(r.mismatch_detected for r in linked_recons),
                    multiple_reconciliations_for_analysis=True,
                    incident_count_hint=len(linked_recons),
                    unreviewed_alerts_hint=unreviewed_alerts,
                    ambiguous_candidates=tuple(_candidate_from_recon(r) for r in linked_recons[:5]),
                )
        only_recon = db.scalar(
            select(ReconciliationRecord)
            .where(
                ReconciliationRecord.session_id == session_id,
                ReconciliationRecord.analysis_id.is_(None),
            )
            .limit(1)
        )
        return _assemble_linked_context(
            db,
            session_id=session_id,
            analysis=None,
            recon=only_recon,
            incident_count_hint=1,
            unreviewed_alerts_hint=unreviewed_alerts,
        )

    # Multiple distinct incidents exist in the session and no explicit ID was supplied.
    recent_analyses = list(
        db.scalars(
            select(AnalysisRecord)
            .where(AnalysisRecord.session_id == session_id)
            .order_by(desc(AnalysisRecord.created_at))
            .limit(3)
        ).all()
    )
    recent_standalone = list(
        db.scalars(
            select(ReconciliationRecord)
            .where(
                ReconciliationRecord.session_id == session_id,
                ReconciliationRecord.analysis_id.is_(None),
            )
            .order_by(desc(ReconciliationRecord.created_at))
            .limit(3)
        ).all()
    )
    candidates = [_candidate_from_analysis(a) for a in recent_analyses] + [
        _candidate_from_recon(r) for r in recent_standalone
    ]
    candidates.sort(key=lambda c: c["created_at"], reverse=True)
    return LinkedIncidentContext(
        context_status="ambiguous",
        incident_count_hint=total_incidents,
        unreviewed_alerts_hint=unreviewed_alerts,
        ambiguous_candidates=tuple(candidates[:5]),
    )
