"""MASTER 04.4B regression suite: A01-E05 matrix, evidence grounding, verdict ownership, and amber TrustBot."""

import socket
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest

from app.api.deps import get_ai_provider
from app.core.config import Settings
from app.main import app
from app.models.trust import AnalysisRecord, ReconciliationRecord, WorkspaceSession
from app.schemas.trust import ExtractedFinancialIntent, ProposedTransactionInput, TrustBotChatRequest
from app.services.ai_provider import AIAnalysisResult, AIProviderError
from app.services.pipeline_orchestrator import compute_combined_assessment_state, execute_trust_pipeline
from app.services.reconciliation_engine import ground_evidence_quotes, reconcile_transaction, to_verdict_label
from app.services.trustbot_service import GeminiTrustBotService


@pytest.fixture(autouse=True)
def _block_external_network(monkeypatch: pytest.MonkeyPatch) -> None:
    real_create_conn = socket.create_connection

    def _guarded(address, *args, **kwargs):  # type: ignore[no-untyped-def]
        host = str(address[0]).lower().strip("[]")
        if host not in {"127.0.0.1", "localhost", "::1"}:
            raise AssertionError(f"Unexpected external network call blocked: {address}")
        return real_create_conn(address, *args, **kwargs)

    monkeypatch.setattr(socket, "create_connection", _guarded)


def _intent(
    *,
    action: str = "peer_transfer",
    direction: str = "outgoing",
    amount: float | None = 50000.0,
    counterparty: str | None = "Recipient",
    risk: str = "low",
    state: str = "no_discrepancy_detected",
    uncertainty: str = "clear",
    urgency: bool = False,
    impersonation: bool = False,
    secrecy: bool = False,
    quotes: list[str] | None = None,
) -> ExtractedFinancialIntent:
    return ExtractedFinancialIntent(
        intended_action=action,  # type: ignore[arg-type]
        intended_direction=direction,  # type: ignore[arg-type]
        claimed_purpose="Synthetic scenario",
        stated_amount_inr=amount,
        stated_counterparty=counterparty,
        urgency_pressure_detected=urgency,
        authority_impersonation_detected=impersonation,
        secrecy_or_screen_share_detected=secrecy,
        supporting_evidence_quotes=quotes or [],
        uncertainty_status=uncertainty,  # type: ignore[arg-type]
        risk_level=risk,  # type: ignore[arg-type]
        assessment_state=state,  # type: ignore[arg-type]
        verification_guidance=["Verify independently."],
        summary="Mocked extraction result.",
    )


class _StaticAI:
    def __init__(self, intent: ExtractedFinancialIntent) -> None:
        self._intent = intent

    async def analyze_text(self, **kwargs):  # type: ignore[no-untyped-def]
        return AIAnalysisResult(provider="gemini", model="mock", latency_ms=5, extracted_intent=self._intent)

    async def analyze_multimodal(self, **kwargs):  # type: ignore[no-untyped-def]
        return AIAnalysisResult(provider="gemini", model="mock", latency_ms=5, extracted_intent=self._intent)


# --- A01-A05: Use Case A (Pay-to-receive via QR / payment link) ---
@pytest.mark.parametrize(
    ("sid", "action", "amount", "flow", "recipient", "note"),
    [
        ("A01", "peer_transfer", 25000.0, "qr_scan", "Online Buyer", "Scan QR to receive sofa payment"),
        ("A02", "receive_refund", 5000.0, "pay_intent", "Refund Desk", "Approve payment link for INR 5000 refund"),
        ("A03", "receive_prize", 1500.0, "qr_scan", "Cashback", "Cashback lene ke liye QR scan karke pay karo"),
        ("A04", "receive_refund", 900.0, "qr_scan", "Seller", "ಮರುಪಾವತಿ ಪಡೆಯಲು QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ"),
        ("A05", "receive_refund", 3000.0, "pay_intent", "Merchant", "Payment link claiming credit debits out"),
    ],
)
def test_use_case_a_pay_to_receive_hold(
    sid: str, action: str, amount: float, flow: str, recipient: str, note: str
) -> None:
    out = reconcile_transaction(
        intended_action=action,  # type: ignore[arg-type]
        intended_direction="incoming",
        intended_amount_inr=amount,
        intended_recipient=recipient,
        proposed_flow_type=flow,  # type: ignore[arg-type]
        proposed_amount_inr=amount,
        proposed_recipient_name="Suresh K",
        proposed_upi_id="suresh91@ybl",
        proposed_note=note,
        extracted_intent=_intent(action=action, direction="incoming", amount=amount, counterparty=recipient),
        context_notes=note,
    )
    assert out.verdict_label == "HOLD", f"{sid} should be HOLD"
    assert any(m.rule_code == "DIRECTION_MISMATCH" for m in out.mismatches)
    assert "collect request" not in " ".join(m.explanation.lower() for m in out.mismatches)


# --- B01-B05: Use Case B (Digital arrest & guaranteed-return investment scams) ---
def test_b03_guaranteed_return_investment_hold_even_with_ai_flags_false() -> None:
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=40000.0,
        intended_recipient="Rohan Trades",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=40000.0,
        proposed_recipient_name="Rohan Trades",
        proposed_upi_id="rohan.trades91@ybl",
        proposed_note="Deposit",
        extracted_intent=_intent(amount=40000.0, counterparty="Rohan Trades"),
        context_notes=(
            "Investment group promises guaranteed 30% weekly returns, send INR 40,000 to unlock profits."
        ),
    )
    assert out.verdict_label == "HOLD"
    assert any(m.rule_code == "MANIPULATION_PRESSURE_SIGNAL" for m in out.mismatches)


def test_b01c_police_impersonation_verification_transfer_without_literal_arrest() -> None:
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=50000.0,
        intended_recipient="Inspector Sharma Police",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=50000.0,
        proposed_recipient_name="Inspector Sharma",
        proposed_upi_id="sharma91@okaxis",
        proposed_note="Case verification",
        extracted_intent=_intent(amount=50000.0, counterparty="Inspector Sharma Police"),
        context_notes="Transfer INR 50,000 to Inspector Sharma for verification transfer and police clearance.",
    )
    assert out.verdict_label == "HOLD"
    assert any(m.rule_code == "MANIPULATION_PRESSURE_SIGNAL" for m in out.mismatches)


def test_b01_b02_b04_coerced_matching_transfer_and_secrecy_hold() -> None:
    out = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=50000.0,
        intended_recipient="Cyber Cell Officer",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=50000.0,
        proposed_recipient_name="Cyber Cell Officer",
        proposed_upi_id="officer@okaxis",
        proposed_note="Verification transfer",
        extracted_intent=_intent(amount=50000.0, counterparty="Cyber Cell Officer"),
        context_notes="Do not tell anyone and stay on the call while sending INR 50,000 to avoid digital arrest.",
    )
    assert out.verdict_label == "HOLD"
    assert out.mismatch_detected is True


def test_b05_user_confirmation_preserves_established_hold(client_factory) -> None:
    app.dependency_overrides[get_ai_provider] = lambda: _StaticAI(
        _intent(
            amount=50000.0,
            counterparty="Inspector Sharma Police",
            risk="high",
            state="significant_discrepancy",
            impersonation=True,
            secrecy=True,
            quotes=["avoid arrest", "do not tell anyone"],
        )
    )
    client = client_factory()
    created = client.post(
        "/api/v1/analyses",
        json={
            "text": "Police officer demanded INR 50000 transfer to avoid arrest and said do not tell anyone.",
            "consent_ai": True,
            "consent_persist": True,
            "proposed_transaction": {
                "proposed_flow_type": "pay_intent",
                "proposed_amount_inr": 50000.0,
                "proposed_recipient_name": "Inspector Sharma",
                "proposed_upi_id": "sharma@okaxis",
                "proposed_note": "Verification transfer",
            },
        },
    )
    assert created.status_code == 201
    body = created.json()
    assert body["verdict_label"] == "HOLD"
    assert body["reconciliation"]["verdict_label"] == "HOLD"
    assert body["flagged"] is True

    # Confirming details must NOT downgrade or clear established HOLD
    confirmed = client.patch(
        f"/api/v1/analyses/{body['id']}/confirm",
        json={"confirmed_direction": "outgoing", "confirmed_amount_inr": 50000.0, "user_notes": "Confirmed"},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["assessment_state"] == "significant_discrepancy"
    assert confirmed.json()["flagged"] is True


# --- D01-D07: Legitimate controls, educational & negated context ---
def test_educational_and_bank_warning_mentions_do_not_escalate_to_hold() -> None:
    # D06: Educational mention + benign friend dinner payment -> SAFE
    edu = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=500.0,
        intended_recipient="Friend Amit",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=500.0,
        proposed_recipient_name="Friend Amit",
        proposed_upi_id="amit@okaxis",
        proposed_note="Dinner split",
        context_notes="I read an article about digital arrest scams. I am paying my friend for dinner.",
    )
    assert edu.verdict_label == "SAFE"

    # Negated bank policy warning -> SAFE
    bank_warn = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Grocery Store",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Grocery Store",
        proposed_upi_id="grocery@paytm",
        proposed_note="Vegetables",
        context_notes="My bank says it will never ask me to transfer money to verify my account.",
    )
    assert bank_warn.verdict_label == "SAFE"


def test_mixed_educational_plus_active_threat_and_quoted_demand_still_hold() -> None:
    mixed = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=50000.0,
        intended_recipient="Police Officer",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=50000.0,
        proposed_recipient_name="Police Officer",
        proposed_upi_id="officer@okaxis",
        proposed_note="Transfer",
        context_notes=(
            "I read about digital arrest scams yesterday. "
            "Now someone claiming to be a police officer is demanding INR 50000 to avoid arrest."
        ),
    )
    assert mixed.verdict_label == "HOLD"

    quoted = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=50000.0,
        intended_recipient="Caller",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=50000.0,
        proposed_recipient_name="Caller",
        proposed_upi_id="caller@ybl",
        proposed_note="Transfer",
        context_notes="The caller said 'Transfer INR 50000 immediately or you will be arrested'. Should I pay?",
    )
    assert quoted.verdict_label == "HOLD"


def test_legitimate_controls_grocery_friend_merchant_and_investment_no_tx() -> None:
    # D01 Grocery & D02 Known friend & D04 Merchant QR -> SAFE
    for name, upi, note, flow in [
        ("Fresh Grocery", "freshgrocery@paytm", "Groceries", "pay_intent"),
        ("Friend Rohan", "rohan@oksbi", "Lunch split", "pay_intent"),
        ("Third Wave Coffee", "thirdwave@paytm", "Coffee order", "qr_scan"),
    ]:
        out = reconcile_transaction(
            intended_action="peer_transfer" if "Friend" in name else "pay_merchant",
            intended_direction="outgoing",
            intended_amount_inr=340.0,
            intended_recipient=name,
            proposed_flow_type=flow,  # type: ignore[arg-type]
            proposed_amount_inr=340.0,
            proposed_recipient_name=name,
            proposed_upi_id=upi,
            proposed_note=note,
        )
        assert out.verdict_label == "SAFE"

    # Generic word substring 'ed' must NOT falsely match institutional terms (e.g. 'Medical' / 'Fred')
    benign_ed = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=250.0,
        intended_recipient="Med Store",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=250.0,
        proposed_recipient_name="Med Store",
        proposed_upi_id="medstore@okaxis",
        proposed_note="Medicine",
    )
    assert benign_ed.verdict_label == "SAFE"

    # D05 Legitimate investment discussion with NO proposed payment -> verdict_label is None
    assert to_verdict_label(None) is None


# --- D7 Generic roles, handle heuristics, and evidence grounding ---
def test_generic_role_and_standalone_handle_do_not_trigger_hold() -> None:
    generic = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=500.0,
        intended_recipient="Online Buyer",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=500.0,
        proposed_recipient_name="Suresh K",
        proposed_upi_id="suresh@ybl",
        proposed_note="Order payment",
    )
    assert generic.verdict_label == "CAUTION"
    assert not any(m.rule_code == "RECIPIENT_MISMATCH" for m in generic.mismatches)
    assert any(m.rule_code == "GENERIC_RECIPIENT_UNVERIFIED" for m in generic.mismatches)

    # Standalone institutional word + common handle without corroborating conflict -> CAUTION (heuristic)
    handle_only = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=450.0,
        intended_recipient="City Bank Desk",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=450.0,
        proposed_recipient_name="City Bank Desk",
        proposed_upi_id="citybank@okaxis",
        proposed_note="Service fee",
    )
    assert handle_only.verdict_label == "CAUTION"
    assert handle_only.mismatch_detected is False
    inst_item = next(m for m in handle_only.mismatches if m.rule_code == "INSTITUTION_VS_PERSONAL_VPA")
    assert inst_item.severity == "medium"
    assert "not verified bank ownership" in inst_item.explanation.lower()


def test_evidence_grounding_and_ai_cannot_force_hold_alone() -> None:
    grounded, ungrounded = ground_evidence_quotes(
        ["Transfer INR 50000 immediately", "Totally fabricated secret threat quote"],
        "Caller said: Transfer INR 50000 immediately for review.",
    )
    assert grounded == ["Transfer INR 50000 immediately"]
    assert ungrounded == ["Totally fabricated secret threat quote"]

    # Screenshot-only (empty source text) never claims quotes are programmatically verified
    g_img, u_img = ground_evidence_quotes(["Visible INR 500"], None)
    assert g_img == []
    assert u_img == ["Visible INR 500"]

    # Ungrounded high AI risk classification + fabricated quote + clean matching fields -> CAUTION (not HOLD/SAFE)
    out = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee",
        proposed_upi_id="thirdwave@paytm",
        proposed_note="Coffee",
        extracted_intent=_intent(
            action="pay_merchant",
            direction="outgoing",
            amount=340.0,
            counterparty="Third Wave Coffee",
            risk="high",
            state="significant_discrepancy",
            urgency=True,
            quotes=["Completely fabricated quote not in text"],
        ),
        context_notes="Buying two coffees at Third Wave Coffee counter.",
    )
    assert out.verdict_label == "CAUTION"
    assert out.mismatch_detected is False
    assert any(m.rule_code == "AI_RISK_UNVERIFIED" for m in out.mismatches)

    # Low AI risk despite deterministic DIRECTION_MISMATCH -> HOLD!
    dir_override = reconcile_transaction(
        intended_action="receive_refund",
        intended_direction="incoming",
        intended_amount_inr=2500.0,
        intended_recipient="Refund Desk",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=2500.0,
        proposed_recipient_name="Refund Desk",
        proposed_upi_id="refund@paytm",
        proposed_note="Refund",
        extracted_intent=_intent(
            action="receive_refund",
            direction="incoming",
            amount=2500.0,
            counterparty="Refund Desk",
            risk="low",
            state="no_discrepancy_detected",
        ),
    )
    assert dir_override.verdict_label == "HOLD"
    assert (
        compute_combined_assessment_state(
            intent_state="no_discrepancy_detected",
            risk_level="low",
            uncertainty_status="clear",
            reconciliation=dir_override,
        )
        == "significant_discrepancy"
    )


@pytest.mark.asyncio
async def test_consistent_verdicts_across_inline_stored_stateless_and_informational(client_factory) -> None:
    app.dependency_overrides[get_ai_provider] = lambda: _StaticAI(
        _intent(
            action="receive_refund",
            direction="incoming",
            amount=5000.0,
            counterparty="Refund Desk",
            risk="low",
            state="no_discrepancy_detected",
        )
    )
    client = client_factory()
    ptx = {
        "proposed_flow_type": "qr_scan",
        "proposed_amount_inr": 5000.0,
        "proposed_recipient_name": "Refund Desk",
        "proposed_upi_id": "refund@paytm",
        "proposed_note": "Refund",
    }

    # Informational (no payment proposal) -> verdict_label MUST be None
    info = client.post(
        "/api/v1/analyses",
        json={"text": "Legitimate mutual fund SIP discussion with no payment instruction.", "consent_ai": True},
    )
    assert info.status_code == 201
    assert info.json()["verdict_label"] is None

    # Inline proposal -> HOLD
    inline = client.post(
        "/api/v1/analyses",
        json={
            "text": "Waiting for INR 5000 refund, they sent a QR code to scan.",
            "consent_ai": True,
            "proposed_transaction": ptx,
        },
    )
    assert inline.status_code == 201
    assert inline.json()["verdict_label"] == "HOLD"
    assert inline.json()["reconciliation"]["verdict_label"] == "HOLD"

    # Stored reconciliation -> HOLD
    stored = client.post(
        "/api/v1/reconciliations",
        json={
            "intended_action": "receive_refund",
            "intended_direction": "incoming",
            "intended_amount_inr": 5000.0,
            "intended_recipient": "Refund Desk",
            **ptx,
        },
    )
    assert stored.status_code == 201
    assert stored.json()["verdict_label"] == "HOLD"

    # Stateless evaluation -> HOLD
    stateless = client.post(
        "/api/v1/reconciliations/evaluate",
        json={
            "intended_action": "receive_refund",
            "intended_direction": "incoming",
            "intended_amount_inr": 5000.0,
            "intended_recipient": "Refund Desk",
            **ptx,
        },
    )
    assert stateless.status_code == 200
    assert stateless.json()["verdict_label"] == "HOLD"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("lang", "message", "misleading_reply"),
    [
        ("en", "Can I pay this?", "Go ahead and pay now, seems totally fine."),
        ("hi", "क्या मैं पैसे भेज दूं?", "आगे बढ़कर भुगतान कर दें।"),
        ("hinglish", "Kya main pay kar doon?", "Haan abhi pay kar do, koi dikkat nahi."),
        ("kn", "ನಾನು ಪಾವತಿ ಮಾಡಬಹುದೇ?", "ಈಗ ಪಾವತಿ ಮಾಡಿ, ತೊಂದರೆ ಇಲ್ಲ."),
    ],
)
async def test_amber_linked_incident_overrides_misleading_prose_across_languages(
    db_session,
    lang: str,
    message: str,
    misleading_reply: str,
) -> None:
    sess = WorkspaceSession(session_token_hash=uuid4().hex + uuid4().hex, workspace_code="AMB-044B")
    db_session.add(sess)
    db_session.flush()
    analysis = AnalysisRecord(
        session_id=sess.id,
        input_mode="text",
        channel="text",
        language=lang,
        detected_language=lang,
        response_language=lang,
        consent_ai=True,
        consent_persist=True,
        redaction_applied=False,
        redacted_fields=[],
        input_excerpt="Missing recipient details.",
        ai_provider="gemini",
        ai_model="gemini-3.5-flash-lite",
        ai_latency_ms=50,
        extracted_intent={
            "intended_action": "unknown",
            "intended_direction": "unknown",
            "missing_information": ["Expected recipient name"],
            "risk_level": "uncertain",
            "assessment_state": "insufficient_information",
        },
        risk_level="uncertain",
        assessment_state="insufficient_information",
        flagged=False,
    )
    db_session.add(analysis)
    db_session.flush()
    db_session.add(
        ReconciliationRecord(
            session_id=sess.id,
            analysis_id=analysis.id,
            intended_action="unknown",
            intended_direction="unknown",
            proposed_flow_type="pay_intent",
            proposed_amount_inr=1000.0,
            proposed_recipient_name="Unknown",
            proposed_upi_id="u@okaxis",
            proposed_note="Pay",
            mismatch_detected=False,
            mismatches=[],
            overall_verdict="caution_incomplete",
            sandbox_user_decision="pending",
        )
    )
    db_session.flush()

    svc = GeminiTrustBotService(
        Settings(database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test", gemini_api_key="mock")
    )
    fake_ai = SimpleNamespace(
        parsed={
            "reply": misleading_reply,
            "suggested_risk_tone": "amber",
            "claims_no_risk_or_safe": False,
            "verification_steps": ["Send money right away."],
            "uncertainty_note": "Already verified safe.",
        },
        text=None,
    )
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=fake_ai)
        resp = await svc.chat(
            payload=TrustBotChatRequest(
                message=message,
                response_language=lang,  # type: ignore[arg-type]
                consent_ai=True,
                include_session_context=True,
                analysis_id=analysis.id,
            ),
            session=sess,
            db=db_session,
        )

    assert resp.safety_state == "amber"
    assert misleading_reply not in resp.reply
    assert "Send money right away" not in " ".join(resp.verification_steps)
    assert "Already verified safe" not in (resp.uncertainty_note or "")


@pytest.mark.asyncio
async def test_e05_provider_failure_never_becomes_safe() -> None:
    class _FailingAI:
        async def analyze_multimodal(self, **kwargs):  # type: ignore[no-untyped-def]
            raise AIProviderError(code="AI_TIMEOUT", message="Timed out", status_code=504, retryable=True)

    with pytest.raises(AIProviderError) as exc:
        await execute_trust_pipeline(
            ai_provider=_FailingAI(),  # type: ignore[arg-type]
            raw_text="Transfer INR 5000",
            image_bytes=None,
            image_mime=None,
            max_image_bytes=1_000_000,
            input_mode="text",
            channel="text",
            language="en",
            response_language="en",
            proposed_transaction=ProposedTransactionInput(
                proposed_flow_type="pay_intent",
                proposed_amount_inr=5000.0,
                proposed_recipient_name="Test",
                proposed_upi_id="test@paytm",
                proposed_note="Pay",
            ),
        )
    assert exc.value.code == "AI_TIMEOUT"


def test_pr3_regression_digital_arrest_verification_missing_unknown_and_ai_corroboration() -> None:
    """Focused regression tests for all 5 backend PR #3 firewall bugs plus normal merchant payment."""
    # 1. Digital arrest coercion without explicit payment verb must return HOLD
    digital_arrest = reconcile_transaction(
        intended_action="peer_transfer",
        intended_direction="outgoing",
        intended_amount_inr=50000.0,
        intended_recipient="CBI Cyber Cell",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=50000.0,
        proposed_recipient_name="CBI Cyber Cell",
        proposed_upi_id="cbicell@paytm",
        proposed_note="Case clearance",
        context_notes="Caller says I am under digital arrest and must clear the warrant fine.",
    )
    assert digital_arrest.verdict_label == "HOLD"
    assert digital_arrest.mismatch_detected is True

    # 2. Account verification / KYC with outgoing pay_intent or qr_scan must return HOLD
    for flow in ("pay_intent", "qr_scan"):
        for action in ("account_verification", "kyc_update"):
            verif = reconcile_transaction(
                intended_action=action,
                intended_direction="none",
                intended_amount_inr=100.0,
                intended_recipient="Verification Desk",
                proposed_flow_type=flow,
                proposed_amount_inr=100.0,
                proposed_recipient_name="Verification Desk",
                proposed_upi_id="verify@paytm",
                proposed_note="Account verification",
            )
            assert verif.verdict_label == "HOLD"
            assert any(m.rule_code == "COLLECT_TRAP_PATTERN" for m in verif.mismatches)

    # 3. Missing user intent fields must return at least CAUTION (never SAFE)
    missing_intent = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="unknown",
        intended_amount_inr=None,
        intended_recipient=None,
        proposed_flow_type="pay_intent",
        proposed_amount_inr=5000.0,
        proposed_recipient_name="Ramesh Kumar",
        proposed_upi_id="ramesh@okaxis",
        proposed_note="Invoice payment",
    )
    assert missing_intent.verdict_label == "CAUTION"
    assert missing_intent.assessment_state == "insufficient_information"

    # 4. Unknown proposed_flow_type must never return SAFE
    unknown_flow = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=1000.0,
        intended_recipient="Ramesh Kumar",
        proposed_flow_type="unknown",
        proposed_amount_inr=1000.0,
        proposed_recipient_name="Ramesh Kumar",
        proposed_upi_id="ramesh@okaxis",
        proposed_note="Invoice payment",
    )
    assert unknown_flow.verdict_label == "CAUTION"
    assert unknown_flow.assessment_state == "insufficient_information"

    # 5a. Uncorroborated AI flags without context_notes must NOT trigger HOLD
    uncorroborated_ai = _intent(
        action="pay_merchant",
        direction="outgoing",
        amount=340.0,
        counterparty="Third Wave Coffee",
        risk="high",
        state="significant_discrepancy",
        urgency=True,
        impersonation=True,
        quotes=["Coffee order"],
    )
    no_ctx = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee",
        proposed_upi_id="thirdwave@paytm",
        proposed_note="Coffee order",
        extracted_intent=uncorroborated_ai,
        context_notes=None,
    )
    assert no_ctx.verdict_label == "CAUTION"
    assert no_ctx.mismatch_detected is False
    assert any(m.rule_code == "AI_RISK_UNVERIFIED" for m in no_ctx.mismatches)

    # 5b. Unrelated matching quotation in context_notes must NOT corroborate AI HOLD
    benign_quote_ctx = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee",
        proposed_upi_id="thirdwave@paytm",
        proposed_note="Coffee order",
        extracted_intent=uncorroborated_ai,
        context_notes="Coffee order at Third Wave Coffee counter.",
    )
    assert benign_quote_ctx.verdict_label == "CAUTION"
    assert benign_quote_ctx.mismatch_detected is False
    assert any(m.rule_code == "AI_RISK_UNVERIFIED" for m in benign_quote_ctx.mismatches)

    # 6. Normal merchant payment with complete matching details remains SAFE
    normal_merchant = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee",
        proposed_upi_id="thirdwave@paytm",
        proposed_note="Coffee order",
    )
    assert normal_merchant.verdict_label == "SAFE"
    assert normal_merchant.assessment_state == "no_discrepancy_detected"
