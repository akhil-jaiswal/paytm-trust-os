"""Offline regression tests for MASTER 04.5B fixes (post-payment, replies, complaints, UPI)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.core.config import Settings
from app.models.trust import AnalysisRecord, ReconciliationRecord, RiskAlert, WorkspaceSession
from app.schemas.trust import TrustBotChatRequest
from app.services.incident_context import IncidentContextError, load_linked_incident_context
from app.services.trustbot_service import (
    GeminiTrustBotService,
    detect_complaint_request,
    detect_user_reported_payment,
)


def _mock_settings() -> Settings:
    return Settings(
        app_env="test",
        ai_provider="gemini",
        gemini_api_key="UNIT_TEST_FAKE_KEY",
        gemini_model="gemini-3.5-flash-lite",
        web_risk_api_key="",
    )


def _fake_ai(reply: str = "Looks fine.", tone: str = "green", claims_safe: bool = True) -> SimpleNamespace:
    return SimpleNamespace(
        parsed={
            "reply": reply,
            "suggested_risk_tone": tone,
            "claims_no_risk_or_safe": claims_safe,
            "suggested_workspace": "intent-firewall",
            "verification_steps": ["Check app"],
            "uncertainty_note": None,
        },
        text=None,
    )


def _seed_incident(
    db_session,
    *,
    sess: WorkspaceSession,
    action: str = "receive_payment",
    direction: str = "incoming",
    flow: str = "qr_scan",
    amount: float = 25000.0,
    intended_recipient: str = "OLX buyer",
    proposed_name: str = "Rahul Demo",
    proposed_upi: str = "rahul.demo@paytm",
    purpose: str = "Laptop sale payment",
    excerpt: str = "Buyer sent QR to receive payment",
    mismatches: list[dict] | None = None,
) -> tuple[AnalysisRecord, ReconciliationRecord]:
    a = AnalysisRecord(
        session_id=sess.id,
        input_mode="text",
        channel="conversation",
        language="hinglish",
        detected_language="hinglish",
        response_language="auto",
        consent_ai=True,
        consent_persist=True,
        redaction_applied=False,
        redacted_fields=[],
        input_excerpt=excerpt,
        ai_provider="gemini",
        ai_model="gemini-3.5-flash-lite",
        ai_latency_ms=120,
        extracted_intent={
            "intended_action": action,
            "intended_direction": direction,
            "claimed_purpose": purpose,
            "stated_amount_inr": amount,
            "stated_counterparty": intended_recipient,
            "manipulation_tactics": ["Pay-to-receive"] if direction == "incoming" else ["Coercion pressure"],
            "missing_information": ["Verify directly in bank app"],
        },
        risk_level="high",
        assessment_state="significant_discrepancy",
        flagged=True,
    )
    db_session.add(a)
    db_session.flush()
    r = ReconciliationRecord(
        session_id=sess.id,
        analysis_id=a.id,
        intended_action=action,
        intended_direction=direction,
        intended_amount_inr=amount,
        intended_recipient=intended_recipient,
        proposed_flow_type=flow,
        proposed_amount_inr=amount,
        proposed_recipient_name=proposed_name,
        proposed_upi_id=proposed_upi,
        proposed_note=purpose,
        mismatch_detected=True,
        mismatches=mismatches
        if mismatches is not None
        else [
            {
                "rule_code": "DIRECTION_MISMATCH",
                "category": "direction_mismatch",
                "severity": "high",
                "title": "Payment direction conflict",
                "explanation": "Expecting incoming money vs outgoing payment.",
            }
        ],
        overall_verdict="mismatch_detected",
        sandbox_user_decision="pending",
    )
    db_session.add(r)
    db_session.flush()
    db_session.add(
        RiskAlert(
            session_id=sess.id,
            analysis_id=a.id,
            reconciliation_id=r.id,
            severity="high",
            discrepancy_category="direction_mismatch",
            title="High risk warning",
            summary="Suspicious transaction pattern.",
            verification_guidance=["Pause and verify"],
            review_status="unreviewed",
        )
    )
    db_session.commit()
    return a, r


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("I already transferred the money.", True),
        ("I have made the payment.", True),
        ("The money has been deducted.", True),
        ("I sent him the money yesterday.", True),
        ("Maine paise bhej diye.", True),
        ("Mere account se paise kat gaye.", True),
        ("मैंने पैसे भेज दिए हैं।", True),
        ("ನಾನು ಹಣ ಕಳುಹಿಸಿದ್ದೇನೆ.", True),
        # Negations, hypotheticals, and future intentions MUST return False
        ("What if I already paid?", False),
        ("I have not paid yet.", False),
        ("I did not transfer any money.", False),
        ("I am going to transfer ₹5,000 now.", False),
        ("Agar maine paise bhej diye toh kya hoga?", False),
        ("Maine paise nahi bheje.", False),
        ("मैंने पैसे नहीं भेजे हैं।", False),
        ("ನಾನು ಹಣ ಕಳುಹಿಸಿಲ್ಲ.", False),
    ],
)
def test_multilingual_post_payment_detection_and_negation(text: str, expected: bool) -> None:
    assert detect_user_reported_payment(text) is expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Generate a complaint for this transaction.", True),
        ("Help me file a complaint.", True),
        ("Mere saath fraud hua hai, complaint bana do.", True),
        ("इस घटना की शिकायत तैयार कर दो।", True),
        ("What is UPI PIN?", False),
    ],
)
def test_complaint_request_detection(text: str, expected: bool) -> None:
    assert detect_complaint_request(text) is expected


@pytest.mark.asyncio
async def test_sc12_direct_hinglish_direction_answer_without_raw_codes(db_session) -> None:
    sess = WorkspaceSession(session_token_hash="sc12_tok", workspace_code="SC12")
    db_session.add(sess)
    db_session.flush()
    a, r = _seed_incident(db_session, sess=sess)

    svc = GeminiTrustBotService(_mock_settings())
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=_fake_ai())
        resp = await svc.chat(
            payload=TrustBotChatRequest(
                message=(
                    "Mujhe samajh nahi aaya, agar main approve karunga toh "
                    "paise mere account mein aayenge ya jayenge?"
                ),
                response_language="auto",
                consent_ai=True,
                include_session_context=True,
                analysis_id=a.id,
                reconciliation_id=r.id,
            ),
            session=sess,
            db=db_session,
        )

    assert resp.safety_state == "red"
    assert "₹25,000" in resp.reply
    assert "jayenge" in resp.reply.lower()
    assert "approve mat kijiye" in resp.reply.lower()
    for internal in ("DIRECTION_MISMATCH", "MANIPULATION_PRESSURE_SIGNAL", "qr_scan", "significant_discrepancy"):
        assert internal not in resp.reply


@pytest.mark.asyncio
async def test_sc13_already_transferred_triggers_post_payment_recovery_and_scenario_guidance(db_session) -> None:
    sess = WorkspaceSession(session_token_hash="sc13_tok", workspace_code="SC13")
    db_session.add(sess)
    db_session.flush()
    a, r = _seed_incident(
        db_session,
        sess=sess,
        action="account_verification",
        direction="outgoing",
        flow="pay_intent",
        amount=18000.0,
        intended_recipient="S. Kulkarni",
        proposed_name="S. Kulkarni",
        proposed_upi="skulkarni.clear@ybl",
        purpose="Account freeze verification call",
        mismatches=[
            {
                "rule_code": "MANIPULATION_PRESSURE_SIGNAL",
                "category": "manipulation_signal",
                "severity": "high",
                "title": "Authority coercion",
                "explanation": "Account freeze threat.",
            }
        ],
    )

    svc = GeminiTrustBotService(_mock_settings())
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=_fake_ai())
        resp = await svc.chat(
            payload=TrustBotChatRequest(
                message=(
                    "I already transferred the money because the caller said my bank account "
                    "would be frozen. What should I do now?"
                ),
                response_language="auto",
                consent_ai=True,
                include_session_context=True,
                analysis_id=a.id,
                reconciliation_id=r.id,
            ),
            session=sess,
            db=db_session,
        )

    assert resp.safety_state == "red"
    low = resp.reply.lower()
    assert "already sent" in low
    assert "user-reported" in low
    assert "1930" in resp.reply
    assert "cybercrime[.]gov[.]in" in resp.reply
    assert "complaint" in low
    assert "MANIPULATION_PRESSURE_SIGNAL" not in resp.reply
    assert "qr" not in low  # no generic QR boilerplate on police/freeze call


@pytest.mark.asyncio
async def test_complaint_generation_complete_missing_ambiguous_isolation_and_secret_redaction(db_session) -> None:
    alice = WorkspaceSession(session_token_hash="alice_cmp", workspace_code="ALIC")
    bob = WorkspaceSession(session_token_hash="bob_cmp", workspace_code="BOB0")
    db_session.add_all([alice, bob])
    db_session.flush()
    a1, r1 = _seed_incident(
        db_session,
        sess=alice,
        action="account_verification",
        direction="outgoing",
        flow="pay_intent",
        amount=18000.0,
        intended_recipient="S. Kulkarni",
        proposed_name="S. Kulkarni",
        proposed_upi="skulkarni.clear@ybl",
        purpose="Account freeze threat call OTP 492811",
        excerpt="Threatened account freeze password: Secret#12",
    )

    svc = GeminiTrustBotService(_mock_settings())
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=_fake_ai())
        # 1. Linked incident + secret stripping + UTR extraction + draft disclaimer
        draft_resp = await svc.chat(
            payload=TrustBotChatRequest(
                message=(
                    "I already transferred ₹18,000 UTR REF-2026-4418A, my PIN is 1234. "
                    "Generate a complaint for this transaction."
                ),
                response_language="en",
                consent_ai=True,
                include_session_context=True,
                analysis_id=a1.id,
                reconciliation_id=r1.id,
            ),
            session=alice,
            db=db_session,
        )
    assert draft_resp.suggested_workspace == "resolution"
    assert "EDITABLE COMPLAINT DRAFT" in draft_resp.reply
    assert "₹18,000" in draft_resp.reply
    assert "sk***@ybl" in draft_resp.reply
    assert "REF-2026-4418A" in draft_resp.reply
    assert "User-reported external payment" in draft_resp.reply
    assert "not acted on in simulation" in draft_resp.reply
    assert "proposed_unacted" not in draft_resp.reply
    assert "1930" in draft_resp.reply
    # Secrets strictly excluded
    for secret in ("492811", "Secret#12", "1234", "skulkarni.clear@ybl"):
        assert secret not in draft_resp.reply

    # 2. Missing data path (include_session_context=False) -> explicit placeholders, never fabricates
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=_fake_ai())
        missing_resp = await svc.chat(
            payload=TrustBotChatRequest(
                message="Help me file a complaint.",
                response_language="en",
                consent_ai=True,
                include_session_context=False,
            ),
            session=alice,
            db=db_session,
        )
    assert missing_resp.suggested_workspace == "resolution"
    assert "[MISSING: Amount in INR]" in missing_resp.reply
    assert "[MISSING: Transaction Reference / UTR Number]" in missing_resp.reply
    assert "[MISSING: Counterparty Name / Masked UPI ID]" in missing_resp.reply
    assert "Local simulation/checkpoint record only" in missing_resp.reply

    # 3. Ambiguous multi-incident session -> clarification without mixing + urgent 1930 advice
    _seed_incident(db_session, sess=alice, amount=40000.0, proposed_name="Suresh Patel", proposed_upi="sp@ybl")
    with patch("app.services.trustbot_service.genai.Client") as mock_client:
        mock_client.return_value.aio.models.generate_content = AsyncMock(return_value=_fake_ai())
        ambig_resp = await svc.chat(
            payload=TrustBotChatRequest(
                message="I already paid! Generate a complaint for this transaction.",
                response_language="en",
                consent_ai=True,
                include_session_context=True,
            ),
            session=alice,
            db=db_session,
        )
    assert ambig_resp.suggested_workspace == "resolution"
    assert "multiple payment records" in ambig_resp.reply.lower()
    assert "1930" in ambig_resp.reply
    assert "18,000" not in ambig_resp.reply and "40,000" not in ambig_resp.reply

    # 4. Cross-session isolation -> Bob blocked from Alice's incident
    with pytest.raises(IncidentContextError) as exc:
        load_linked_incident_context(
            db_session,
            session_id=bob.id,
            include_session_context=True,
            analysis_id=a1.id,
        )
    assert exc.value.status_code == 404
