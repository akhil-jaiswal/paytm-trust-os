"""Deterministic Payment Intent Firewall transaction reconciliation rules.

Strictly separated from probabilistic AI inference. Never treats absence of
detected discrepancies as proof of safety.
"""

import re
from dataclasses import dataclass

from app.schemas.trust import (
    ExtractedFinancialIntent,
    IntendedAction,
    IntendedDirection,
    MismatchItem,
    ProposedFlowType,
)

_UPI_ID_REGEX = re.compile(r"^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$")
_COMMON_PERSONAL_HANDLES = {"okaxis", "okicici", "oksbi", "okhdfcbank", "ybl", "ibl", "axl", "apl"}
_INSTITUTIONAL_TERMS = {
    "paytm",
    "support",
    "helpdesk",
    "care",
    "bank",
    "rbi",
    "npci",
    "bescom",
    "electricity",
    "refund",
    "customs",
    "kyc",
    "courier",
    "amazon",
    "flipkart",
    "gov",
}
_MANIPULATION_KEYWORDS = (
    "anydesk",
    "teamviewer",
    "rustdesk",
    "quicksupport",
    "screen share",
    "screenshare",
    "otp",
    "upi pin",
    "mpin",
    "urgent",
    "immediately",
    "blocked",
    "suspend",
    "arrest",
    "lottery",
    "cashback",
)

SAFETY_DISCLAIMER = (
    "Simulation & deterministic check only. Absence of detected rule conflicts does not prove "
    "safety — always verify the recipient independently before approving any real payment."
)


@dataclass(frozen=True)
class ReconciliationOutcome:
    """Deterministic reconciliation output."""

    mismatch_detected: bool
    mismatches: list[MismatchItem]
    overall_verdict: str
    safety_disclaimer: str


def _normalize_tokens(value: str | None) -> set[str]:
    if not value:
        return set()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", value.lower())
    return {tok for tok in cleaned.split() if len(tok) >= 2}


def reconcile_transaction(
    *,
    intended_action: IntendedAction,
    intended_direction: IntendedDirection,
    intended_amount_inr: float | None,
    intended_recipient: str | None,
    proposed_flow_type: ProposedFlowType,
    proposed_amount_inr: float | None,
    proposed_recipient_name: str | None,
    proposed_upi_id: str | None,
    proposed_note: str | None,
    extracted_intent: ExtractedFinancialIntent | None = None,
    context_notes: str | None = None,
) -> ReconciliationOutcome:
    """Evaluate deterministic payment safety invariants comparing intent vs proposed UPI flow."""
    mismatches: list[MismatchItem] = []

    outgoing_flows = {"pay_intent", "collect_request", "qr_scan", "mandate"}
    incoming_actions = {"receive_refund", "receive_prize"}

    # 1. Payment direction mismatch (receiving vs debit flow)
    if (intended_direction == "incoming" or intended_action in incoming_actions) and (
        proposed_flow_type in outgoing_flows
    ):
        mismatches.append(
            MismatchItem(
                rule_code="DIRECTION_MISMATCH",
                category="direction_mismatch",
                severity="high",
                title="Payment direction conflict (Expecting credit vs debit flow)",
                explanation=(
                    f"Your stated intent expects incoming money ({intended_action.replace('_', ' ')}), "
                    f"but the proposed UPI flow ({proposed_flow_type.replace('_', ' ')}) debits money "
                    "from your account. Receiving a legitimate UPI refund or prize never requires "
                    "approving a Collect request or entering a UPI PIN."
                ),
            )
        )

    # 2. Collect request / mandate in verification or KYC context
    if proposed_flow_type in {"collect_request", "mandate"} and intended_action in {
        "kyc_update",
        "account_verification",
        "receive_refund",
        "receive_prize",
    }:
        mismatches.append(
            MismatchItem(
                rule_code="COLLECT_TRAP_PATTERN",
                category="direction_mismatch",
                severity="high",
                title="Suspicious Collect/Mandate request during verification or refund",
                explanation=(
                    "Legitimate KYC checks, account verification, and refunds never use UPI Collect requests "
                    "or recurring mandates."
                ),
            )
        )

    # 3. Amount consistency check
    if intended_amount_inr is not None and proposed_amount_inr is not None:
        diff = abs(intended_amount_inr - proposed_amount_inr)
        if diff > 0.01:
            ratio_severe = (
                intended_amount_inr == 0
                or proposed_amount_inr >= intended_amount_inr * 2
                or (diff / max(intended_amount_inr, 1.0)) > 0.10
            )
            mismatches.append(
                MismatchItem(
                    rule_code="AMOUNT_INCONSISTENCY",
                    category="amount_inconsistency",
                    severity="high" if ratio_severe else "medium",
                    title="Proposed transaction amount differs from stated intent",
                    explanation=(
                        f"Intended amount is INR {intended_amount_inr:,.2f}, while the proposed "
                        f"transaction requests INR {proposed_amount_inr:,.2f} (difference INR {diff:,.2f})."
                    ),
                )
            )

    # 4. Recipient identity and UPI handle verification
    intended_tokens = _normalize_tokens(intended_recipient)
    proposed_name_tokens = _normalize_tokens(proposed_recipient_name)
    upi_local = proposed_upi_id.split("@")[0] if proposed_upi_id and "@" in proposed_upi_id else ""
    upi_domain = proposed_upi_id.split("@")[1].lower() if proposed_upi_id and "@" in proposed_upi_id else ""
    upi_tokens = _normalize_tokens(upi_local)

    if intended_tokens and (proposed_name_tokens or upi_tokens):
        combined_proposed = proposed_name_tokens | upi_tokens
        if not (intended_tokens & combined_proposed):
            mismatches.append(
                MismatchItem(
                    rule_code="RECIPIENT_MISMATCH",
                    category="recipient_inconsistency",
                    severity="high",
                    title="Proposed recipient does not match expected counterparty",
                    explanation=(
                        f"Intended recipient '{intended_recipient}' shares no matching identifier "
                        f"tokens with proposed recipient '{proposed_recipient_name or 'N/A'}' "
                        f"({proposed_upi_id or 'N/A'})."
                    ),
                )
            )

    if intended_tokens & _INSTITUTIONAL_TERMS and upi_domain in _COMMON_PERSONAL_HANDLES:
        mismatches.append(
            MismatchItem(
                rule_code="INSTITUTION_VS_PERSONAL_VPA",
                category="recipient_inconsistency",
                severity="high",
                title="Institutional claim paired with consumer UPI handle",
                explanation=(
                    f"Expected counterparty '{intended_recipient}' suggests an official institution "
                    f"or merchant, but UPI handle '{proposed_upi_id}' uses a consumer handle "
                    f"(@{upi_domain}). Verify via official channels."
                ),
            )
        )

    # 5. Ambiguous financial purpose
    if intended_action == "unknown" or (
        proposed_flow_type in outgoing_flows
        and (
            not proposed_note
            or len(proposed_note.strip()) < 3
            or proposed_note.strip().lower() in {"test", "ok", "na"}
        )
    ):
        mismatches.append(
            MismatchItem(
                rule_code="AMBIGUOUS_PURPOSE",
                category="ambiguous_purpose",
                severity="medium",
                title="Ambiguous or missing financial purpose",
                explanation=(
                    "The financial purpose of this payment is unspecified or generic. Clear transaction purpose "
                    "helps prevent social-engineering misdirection."
                ),
            )
        )

    # 6. Missing verification details / malformed UPI ID
    missing_fields: list[str] = []
    if proposed_flow_type in outgoing_flows:
        if not proposed_recipient_name or not proposed_recipient_name.strip():
            missing_fields.append("recipient name")
        if not proposed_upi_id or not proposed_upi_id.strip():
            missing_fields.append("UPI ID")
        elif not _UPI_ID_REGEX.match(proposed_upi_id.strip()):
            mismatches.append(
                MismatchItem(
                    rule_code="MALFORMED_UPI_HANDLE",
                    category="missing_verification",
                    severity="medium",
                    title="Unusual or malformed UPI ID format",
                    explanation=(
                        f"Provided UPI ID '{proposed_upi_id}' does not match standard handle "
                        "formatting (`name@bank`)."
                    ),
                )
            )
        if proposed_amount_inr is None:
            missing_fields.append("proposed amount")

    if missing_fields:
        mismatches.append(
            MismatchItem(
                rule_code="MISSING_VERIFICATION_FIELDS",
                category="missing_verification",
                severity="medium",
                title="Incomplete verification details",
                explanation=(f"Missing key transaction verification fields: {', '.join(missing_fields)}."),
            )
        )

    # 7. Manipulation signal propagation (from AI evidence or direct keywords)
    manipulation_reasons: list[str] = []
    if extracted_intent is not None:
        if extracted_intent.urgency_pressure_detected:
            manipulation_reasons.append("urgency or time pressure")
        if extracted_intent.authority_impersonation_detected:
            manipulation_reasons.append("authority or support impersonation")
        if extracted_intent.secrecy_or_screen_share_detected:
            manipulation_reasons.append("secrecy or remote screen-sharing request")

    combined_notes = f"{proposed_note or ''} {context_notes or ''}".lower()
    matched_keywords = [kw for kw in _MANIPULATION_KEYWORDS if kw in combined_notes]
    if matched_keywords:
        manipulation_reasons.append(f"high-risk keywords ({', '.join(matched_keywords[:3])})")

    if manipulation_reasons:
        mismatches.append(
            MismatchItem(
                rule_code="MANIPULATION_PRESSURE_SIGNAL",
                category="manipulation_signal",
                severity="high",
                title="Potential social-engineering manipulation signal",
                explanation=(
                    f"Detected manipulation risk factors: {'; '.join(manipulation_reasons)}. "
                    "Pause and verify independently before acting."
                ),
            )
        )

    has_high_or_conflict = any(
        m.category
        in {
            "direction_mismatch",
            "amount_inconsistency",
            "recipient_inconsistency",
            "manipulation_signal",
        }
        for m in mismatches
    )
    has_any_issue = len(mismatches) > 0

    if has_high_or_conflict:
        verdict = "mismatch_detected"
    elif any(m.rule_code == "MISSING_VERIFICATION_FIELDS" for m in mismatches):
        verdict = "caution_incomplete"
    elif has_any_issue:
        verdict = "verification_required"
    else:
        verdict = "no_rule_conflict_detected"

    return ReconciliationOutcome(
        mismatch_detected=has_high_or_conflict,
        mismatches=mismatches,
        overall_verdict=verdict,
        safety_disclaimer=SAFETY_DISCLAIMER,
    )
