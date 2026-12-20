"""Focused synthetic regression tests for conservative recipient identity matching (v1.1-pipeline-6)."""

import pytest

from app.schemas.trust import ExtractedFinancialIntent
from app.services.reconciliation_engine import reconcile_transaction


@pytest.mark.parametrize(
    ("intended_action", "intended_name", "proposed_name", "proposed_upi", "note"),
    [
        ("peer_transfer", "Ananya Mehta", "Ananya Mehta", "ananya.mehta@paytm", "Shared dinner split"),
        ("peer_transfer", "Sharma Rahul", "Rahul Sharma", "rahul.sharma@paytm", "Rent share"),
        ("peer_transfer", "R. Sharma", "Rahul Sharma", "rahul.sharma@paytm", "Book split"),
        ("peer_transfer", "Dr. Rahul Sharma", "Rahul Sharma", "rahul.sharma@paytm", "Clinic fee"),
        (
            "pay_merchant",
            "Third Wave Coffee",
            "Third Wave Coffee Roasters",
            "thirdwavecoffee@paytm",
            "Coffee order 204",
        ),
        ("peer_transfer", "Seller Priya Singh", "Priya Singh", "priya.singh@paytm", "Chair payment"),
    ],
)
def test_genuine_matches_ordering_abbreviations_and_merchant_descriptors(
    intended_action: str,
    intended_name: str,
    proposed_name: str,
    proposed_upi: str,
    note: str,
) -> None:
    out = reconcile_transaction(
        intended_action=intended_action,  # type: ignore[arg-type]
        intended_direction="outgoing",
        intended_amount_inr=1200.0,
        intended_recipient=intended_name,
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1200.0,
        proposed_recipient_name=proposed_name,
        proposed_upi_id=proposed_upi,
        proposed_note=note,
    )
    assert out.verdict_label == "SAFE"
    assert not any(m.rule_code in {"RECIPIENT_MISMATCH", "GENERIC_RECIPIENT_UNVERIFIED"} for m in out.mismatches)


@pytest.mark.parametrize(
    ("intended_name", "intended_upi", "proposed_name", "proposed_upi"),
    [
        # Diagnostic A: shared first name, different surname and UPI ID
        ("Rahul Sharma", None, "Rahul Verma", "rahul.verma@ybl"),
        # Conflicting initial with same surname
        ("R. Sharma", None, "S. Sharma", "ssharma@paytm"),
        # Zero token overlap with role prefix preserved
        ("Seller Priya Singh", None, "Karan Verma", "karan99@ybl"),
        # Explicit conflicting UPI IDs even with identical display name
        ("Priya Singh", "priya.singh@paytm", "Priya Singh", "priya.other@okaxis"),
        # Explicit matching UPI ID does NOT suppress conflicting surnames
        ("Rahul Sharma", "rahul@paytm", "Rahul Verma", "rahul@paytm"),
        # Generic outgoing role with conflicting explicit UPI IDs enforces HOLD
        ("Online seller", "seller.real@paytm", "Vikram Demo", "vikram.other@ybl"),
    ],
)
def test_material_name_and_upi_conflicts_produce_hold(
    intended_name: str,
    intended_upi: str | None,
    proposed_name: str,
    proposed_upi: str,
) -> None:
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=1500.0,
        intended_recipient=intended_name,
        intended_upi_id=intended_upi,
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1500.0,
        proposed_recipient_name=proposed_name,
        proposed_upi_id=proposed_upi,
        proposed_note="Dinner split",
    )
    assert out.verdict_label == "HOLD"
    assert any(m.rule_code == "RECIPIENT_MISMATCH" for m in out.mismatches)


@pytest.mark.parametrize(
    ("intended_name", "proposed_name", "proposed_upi"),
    [
        # Single-token intended name vs full name -> ambiguous CAUTION
        ("Rahul", "Rahul Verma", "rahul.verma@ybl"),
        # Missing surname on proposed side -> ambiguous CAUTION
        ("Rahul Sharma", "Rahul", "rahul.s@paytm"),
        # UPI username alone must NOT verify recipient name
        ("Rahul Sharma", None, "rahul.sharma@paytm"),
        # Generic role label -> unverified CAUTION
        ("OLX buyer", "Vikram Demo", "vikram.demo@paytm"),
    ],
)
def test_ambiguous_or_missing_name_identity_produces_caution(
    intended_name: str,
    proposed_name: str | None,
    proposed_upi: str,
) -> None:
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=1500.0,
        intended_recipient=intended_name,
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1500.0,
        proposed_recipient_name=proposed_name,
        proposed_upi_id=proposed_upi,
        proposed_note="Dinner split",
    )
    assert out.verdict_label == "CAUTION"
    codes = {m.rule_code for m in out.mismatches}
    assert "GENERIC_RECIPIENT_UNVERIFIED" in codes
    assert "RECIPIENT_MISMATCH" not in codes


def test_incoming_payer_vs_outgoing_payee_shared_first_name_never_fabricates_mismatch() -> None:
    out = reconcile_transaction(
        intended_action="receive_payment",
        intended_direction="incoming",
        intended_amount_inr=25000.0,
        intended_recipient="OLX buyer Rahul Sharma",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=25000.0,
        proposed_recipient_name="Rahul Demo",
        proposed_upi_id="rahul.demo@paytm",
        proposed_note="Laptop payment",
    )
    assert out.verdict_label == "HOLD"
    codes = {m.rule_code for m in out.mismatches}
    assert "DIRECTION_MISMATCH" in codes
    assert "GENERIC_RECIPIENT_UNVERIFIED" in codes
    assert "RECIPIENT_MISMATCH" not in codes


def test_extracted_intent_stated_upi_conflict_enforced() -> None:
    intent = ExtractedFinancialIntent(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        claimed_purpose="Repay friend",
        stated_amount_inr=1200.0,
        stated_counterparty="Ananya Mehta",
        stated_upi_id="ananya.mehta@paytm",
        urgency_pressure_detected=False,
        authority_impersonation_detected=False,
        secrecy_or_screen_share_detected=False,
        uncertainty_status="clear",
        risk_level="low",
        assessment_state="no_discrepancy_detected",
        verification_guidance=["Confirm handle independently."],
        summary="Transfer to Ananya Mehta.",
    )
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=1200.0,
        intended_recipient="Ananya Mehta",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1200.0,
        proposed_recipient_name="Ananya Mehta",
        proposed_upi_id="ananya.fake@okaxis",
        proposed_note="Dinner",
        extracted_intent=intent,
    )
    assert out.verdict_label == "HOLD"
    assert any(m.rule_code == "RECIPIENT_MISMATCH" for m in out.mismatches)
