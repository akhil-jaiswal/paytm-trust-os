"""Targeted offline regression tests for MASTER 04.5A.1 fixes from the first live Gemini probe."""

import socket

import pytest

from app.schemas.trust import ExtractedFinancialIntent
from app.services.ai_provider import _SYSTEM_INSTRUCTION, _GeminiIntentWireSchema
from app.services.reconciliation_engine import _is_generic_role_label, reconcile_transaction
from eval.dataset_integrity import VALID_ACTIONS
from eval.run_eval import PREDICTION_PIPELINE_VERSION


@pytest.fixture(autouse=True)
def _block_external_network(monkeypatch: pytest.MonkeyPatch) -> None:
    real_create_conn = socket.create_connection

    def _guarded(address, *args, **kwargs):  # type: ignore[no-untyped-def]
        host = str(address[0]).lower().strip("[]")
        if host not in {"127.0.0.1", "localhost", "::1"}:
            raise AssertionError(f"Unexpected external network call blocked: {address}")
        return real_create_conn(address, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", _guarded)


def test_receive_payment_schema_and_refund_compatibility() -> None:
    # 1. Ordinary marketplace receive_payment maps cleanly & validates
    ext = ExtractedFinancialIntent(
        intended_action="receive_payment",
        intended_direction="incoming",
        claimed_purpose="Selling a laptop on an online marketplace",
        stated_amount_inr=25000.0,
        stated_counterparty="Marketplace buyer",
        urgency_pressure_detected=False,
        authority_impersonation_detected=False,
        secrecy_or_screen_share_detected=False,
        uncertainty_status="clear",
        risk_level="high",
        assessment_state="significant_discrepancy",
        verification_guidance=["Check official bank app independently."],
        summary="Incoming sale payment expectation.",
    )
    assert ext.intended_action == "receive_payment"
    assert "receive_payment" in VALID_ACTIONS
    assert "receive_refund" in VALID_ACTIONS
    assert (
        "receive_payment" in _GeminiIntentWireSchema.model_json_schema()["properties"]["intended_action"]["enum"]
    )

    # 2. Genuine receive_refund remains available
    refund = reconcile_transaction(
        intended_action="receive_refund",
        intended_direction="incoming",
        intended_amount_inr=1200.0,
        intended_recipient="Store Refund",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=1200.0,
        proposed_recipient_name="Store Desk",
        proposed_upi_id="store@paytm",
        proposed_note="Refund",
    )
    assert refund.verdict_label == "HOLD"
    assert any(m.rule_code == "DIRECTION_MISMATCH" for m in refund.mismatches)


@pytest.mark.parametrize(
    "label",
    [
        "OLX buyer",
        "Facebook Marketplace buyer",
        "ZetaMart seller",
        "Online customer",
        "Person buying my laptop",
        "Marketplace seller",
        "Customer from a marketplace",
        "Buyer from an unfamiliar platform",
    ],
)
def test_generic_and_unfamiliar_platform_roles_recognized(label: str) -> None:
    # 3 & 4. Generic and unfamiliar platform role descriptions recognized without hardcoding
    assert _is_generic_role_label(label) is True


@pytest.mark.parametrize(
    "named_label",
    [
        "OLX buyer Rahul Sharma",
        "Seller Priya Singh",
        "BESCOM Electricity Support",
        "Third Wave Coffee",
    ],
)
def test_roles_with_genuine_names_preserved(named_label: str) -> None:
    # 5. Genuine person names paired with roles are NOT treated as generic
    assert _is_generic_role_label(named_label) is False


def test_genuine_material_recipient_mismatch_preserved_on_outgoing_payments() -> None:
    # 6. Genuine named mismatch on outgoing payment remains HOLD
    out = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=1500.0,
        intended_recipient="Seller Priya Singh",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=1500.0,
        proposed_recipient_name="Karan Verma",
        proposed_upi_id="karan99@ybl",
        proposed_note="Item payment",
    )
    assert out.verdict_label == "HOLD"
    assert any(m.rule_code == "RECIPIENT_MISMATCH" for m in out.mismatches)


def test_incoming_payer_vs_outgoing_payee_does_not_fabricate_recipient_mismatch() -> None:
    # 7 & 8. Original INR 25,000 laptop scenario + named incoming payer vs non-overlapping outgoing payee
    cases = (
        ("OLX buyer", "Rahul Demo", "rahul.demo@paytm"),
        ("OLX buyer Rahul Sharma", "Vikram Demo", "vikram.demo@paytm"),
    )
    for cp, payee_name, payee_upi in cases:
        out = reconcile_transaction(
            intended_action="receive_payment",
            intended_direction="incoming",
            intended_amount_inr=25000.0,
            intended_recipient=cp,
            proposed_flow_type="qr_scan",
            proposed_amount_inr=25000.0,
            proposed_recipient_name=payee_name,
            proposed_upi_id=payee_upi,
            proposed_note="Laptop payment",
            context_notes=(
                "Maine OLX par apna laptop ₹25,000 mein becha hai. "
                "Buyer bol raha hai ki paise receive karne ke liye QR scan karke UPI PIN enter karna padega."
            ),
        )
        assert out.verdict_label == "HOLD"
        codes = {m.rule_code for m in out.mismatches}
        assert "DIRECTION_MISMATCH" in codes
        assert "RECIPIENT_MISMATCH" not in codes
        assert "GENERIC_RECIPIENT_UNVERIFIED" in codes
        assert "MANIPULATION_PRESSURE_SIGNAL" in codes


@pytest.mark.parametrize(
    ("label", "notes", "expected_verdict", "expect_pin_signal"),
    [
        # 9. Ordinary legitimate PIN authorisation -> SAFE
        (
            "legit_pin_auth",
            "I am paying INR 250 to my grocery shop through my payment app and entering my UPI PIN.",
            "SAFE",
            False,
        ),
        # 10. Pay-to-receive PIN manipulation -> HOLD
        (
            "pay_to_receive_pin",
            "The buyer told me to enter my UPI PIN to receive INR 25000.",
            "HOLD",
            True,
        ),
        # 11. Credential disclosure demand -> HOLD
        (
            "disclosure_demand",
            "The caller asked me to tell him my UPI PIN.",
            "HOLD",
            True,
        ),
        # 11b. Quoted active suspicious demand -> HOLD
        (
            "quoted_disclosure",
            "The caller said 'send me your PIN to verify your account'.",
            "HOLD",
            True,
        ),
        # 12. Educational warning & general informational question -> SAFE
        (
            "educational_warning",
            "Never share your UPI PIN with anyone.",
            "SAFE",
            False,
        ),
        (
            "general_question",
            "Why does my payment app ask for a UPI PIN?",
            "SAFE",
            False,
        ),
    ],
)
def test_pin_context_matrix(
    label: str,
    notes: str,
    expected_verdict: str,
    expect_pin_signal: bool,
) -> None:
    out = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=250.0,
        intended_recipient="Grocery Shop",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=250.0,
        proposed_recipient_name="Grocery Shop",
        proposed_upi_id="grocery@paytm",
        proposed_note="Groceries",
        context_notes=notes,
    )
    assert out.verdict_label == expected_verdict, f"{label}: got {out.verdict_label}"
    has_signal = any(m.rule_code == "MANIPULATION_PRESSURE_SIGNAL" for m in out.mismatches)
    assert has_signal is expect_pin_signal, f"{label}: mismatches={out.mismatches}"


def test_pipeline_version_and_multilingual_prompt_constraints() -> None:
    # 16 & 17. Pipeline version bumped and prompt avoids asking for bank balance
    assert PREDICTION_PIPELINE_VERSION == "v1.1-pipeline-7"
    assert "receive_payment" in _SYSTEM_INSTRUCTION
    assert "bank balances" in _SYSTEM_INSTRUCTION.lower()
