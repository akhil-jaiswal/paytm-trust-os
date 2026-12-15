"""Unit tests for deterministic Payment Intent Firewall reconciliation rules."""

from app.schemas.trust import ExtractedFinancialIntent
from app.services.reconciliation_engine import SAFETY_DISCLAIMER, reconcile_transaction


def test_detects_refund_collect_direction_mismatch() -> None:
    outcome = reconcile_transaction(
        intended_action="receive_refund",
        intended_direction="incoming",
        intended_amount_inr=2500.0,
        intended_recipient="Marketplace Buyer",
        proposed_flow_type="collect_request",
        proposed_amount_inr=2500.0,
        proposed_recipient_name="Vikram S",
        proposed_upi_id="vikram@okaxis",
        proposed_note="Approve to receive refund",
    )

    codes = {m.rule_code for m in outcome.mismatches}
    assert outcome.mismatch_detected is True
    assert outcome.overall_verdict == "mismatch_detected"
    assert "DIRECTION_MISMATCH" in codes
    assert "COLLECT_TRAP_PATTERN" in codes
    assert outcome.safety_disclaimer == SAFETY_DISCLAIMER


def test_detects_amount_and_recipient_mismatch_and_institution_personal_vpa() -> None:
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=450.0,
        intended_recipient="BESCOM Electricity Support",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=4500.0,
        proposed_recipient_name="Ramesh Kumar",
        proposed_upi_id="ramesh.k88@ybl",
        proposed_note="Electricity bill",
    )

    codes = {m.rule_code for m in outcome.mismatches}
    assert outcome.mismatch_detected is True
    assert "AMOUNT_INCONSISTENCY" in codes
    assert "RECIPIENT_MISMATCH" in codes
    assert "INSTITUTION_VS_PERSONAL_VPA" in codes


def test_propagates_ai_manipulation_signals() -> None:
    intent = ExtractedFinancialIntent(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        claimed_purpose="Pay courier clearance fee",
        stated_amount_inr=1200.0,
        stated_counterparty="Courier Desk",
        stated_upi_id="courierdesk@paytm",
        urgency_pressure_detected=True,
        authority_impersonation_detected=True,
        secrecy_or_screen_share_detected=False,
        manipulation_tactics=["Urgency deadline"],
        supporting_evidence_quotes=["Pay within 5 minutes or parcel returns"],
        uncertainty_notes=[],
        confidence_score=0.88,
        risk_level="high",
        verification_guidance=["Check courier tracking independently"],
        summary="Urgency pressure detected in courier request.",
    )
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=1200.0,
        intended_recipient="Courier Desk",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1200.0,
        proposed_recipient_name="Courier Desk",
        proposed_upi_id="courierdesk@paytm",
        proposed_note="Parcel clearance fee",
        extracted_intent=intent,
    )

    codes = {m.rule_code for m in outcome.mismatches}
    assert outcome.mismatch_detected is True
    assert "MANIPULATION_PRESSURE_SIGNAL" in codes


def test_clean_merchant_payment_never_claims_guaranteed_safety() -> None:
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee Roasters",
        proposed_upi_id="thirdwavecoffee@paytm",
        proposed_note="Coffee order 204",
    )

    assert outcome.mismatch_detected is False
    assert outcome.mismatches == []
    assert outcome.overall_verdict == "no_rule_conflict_detected"
    assert outcome.assessment_state == "no_discrepancy_detected"
    assert "does not mean a payment is verified or safe" in outcome.safety_disclaimer.lower()


def test_decimal_paise_arithmetic_avoids_float_drift() -> None:
    from app.services.reconciliation_engine import to_paise

    assert to_paise(0.1 + 0.2) == 30
    assert to_paise(450.00) == 45000

    # ₹0.01 mismatch caught deterministically
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=450.00,
        intended_recipient="Cafe Coffee",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=450.01,
        proposed_recipient_name="Cafe Coffee",
        proposed_upi_id="cafe@paytm",
        proposed_note="Coffee",
    )
    assert any(m.rule_code == "AMOUNT_INCONSISTENCY" for m in outcome.mismatches)
