"""Tests for Resolution Stage 1-5 persistence, review invalidation, and auto language schema."""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient


def test_resolution_stage_4_and_5_lifecycle_and_review_invalidation(
    client_factory: Callable[[], TestClient],
) -> None:
    client = client_factory()
    # Stage 1 -> Create case starts at Stage 2 (Evidence check)
    create_resp = client.post(
        "/api/v1/resolutions",
        json={
            "incident_description": "Received urgent KYC alert asking verification code 482190 for INR 1999.",
        },
    )
    assert create_resp.status_code == 201
    case = create_resp.json()
    case_id = case["id"]
    assert case["workflow_stage"] == 2
    assert case["draft_reviewed_at"] is None
    assert "482190" not in case["incident_description"]
    assert "482190" not in case["complaint_draft"]
    assert "1999" in case["incident_description"]

    # Cannot jump directly to Stage 5 without completing Stage 4 review
    invalid_jump = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"workflow_stage": 5},
    )
    assert invalid_jump.status_code == 400
    assert invalid_jump.json()["error"]["code"] == "REVIEW_REQUIRED_BEFORE_STAGE_5"

    # Stage 2 -> Continue to Stage 3 (Prepare Draft)
    s3_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"workflow_stage": 3},
    )
    assert s3_resp.status_code == 200
    assert s3_resp.json()["workflow_stage"] == 3

    # Stage 3 -> Save edits and enter Stage 4 (Review Your Report)
    s4_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={
            "complaint_draft": "Edited local incident report draft for INR 1999 with OTP 994411 redacted.",
            "workflow_stage": 4,
        },
    )
    assert s4_resp.status_code == 200
    s4_data = s4_resp.json()
    assert s4_data["workflow_stage"] == 4
    assert s4_data["draft_reviewed_at"] is None
    assert "994411" not in s4_data["complaint_draft"]

    # Confirm Review & Save -> enters Stage 5, keeps status open until explicitly saved
    confirm_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"confirm_review": True},
    )
    assert confirm_resp.status_code == 200
    confirmed = confirm_resp.json()
    assert confirmed["workflow_stage"] == 5
    assert confirmed["draft_reviewed_at"] is not None
    assert confirmed["status"] == "open"

    # Stats should still show 0 resolved because status is open
    stats_before = client.get("/api/v1/dashboard/stats").json()
    assert stats_before["resolved_cases"] == 0
    assert stats_before["resolution_rate"] == 0.0

    # Editing reviewed draft invalidates prior review and steps back to Stage 3
    edit_after = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"complaint_draft": "Modified report draft requiring re-review before final status."},
    )
    assert edit_after.status_code == 200
    assert edit_after.json()["workflow_stage"] == 3
    assert edit_after.json()["draft_reviewed_at"] is None

    # Confirm review again, then explicitly save Stage 5 outcome
    client.patch(f"/api/v1/resolutions/{case_id}", json={"confirm_review": True})
    final_resp = client.patch(
        f"/api/v1/resolutions/{case_id}",
        json={"status": "avoided_unsafe_payment"},
    )
    assert final_resp.status_code == 200
    assert final_resp.json()["status"] == "avoided_unsafe_payment"
    assert final_resp.json()["workflow_stage"] == 5

    # Reload list to confirm persistence across refresh
    listed = client.get("/api/v1/resolutions").json()
    assert listed[0]["workflow_stage"] == 5
    assert listed[0]["status"] == "avoided_unsafe_payment"
    assert listed[0]["draft_reviewed_at"] is not None

    stats_after = client.get("/api/v1/dashboard/stats").json()
    assert stats_after["resolved_cases"] == 1
    assert stats_after["resolution_rate"] == 100.0


def test_prepare_report_email_consent_and_mocked_gemini(
    client_factory: Callable[[], TestClient],
    monkeypatch,
) -> None:
    from app.schemas.trust import ReportEmailPrepareResponse

    client = client_factory()

    no_consent = client.post(
        "/api/v1/resolutions/prepare-email",
        json={
            "source_type": "manual_real",
            "scam_category": "pay_to_receive",
            "story": "Caller sent QR claiming refund of INR 2500.",
            "money_lost": True,
            "consent_ai": False,
        },
    )
    assert no_consent.status_code == 400
    assert no_consent.json()["error"]["code"] == "CONSENT_REQUIRED"

    async def fake_prepare(**_kwargs):
        return ReportEmailPrepareResponse(
            detected_language="English",
            extracted_facts=["Caller sent a QR code claiming refund of INR 2500."],
            missing_information=["Transaction Reference / UTR number"],
            email_subject="Suspected Pay-to-Receive UPI Fraud Report — INR 2500",
            email_body=(
                "Dear Sir/Madam,\n\n"
                "I am reporting a suspected pay-to-receive fraud involving INR 2500.\n"
                "Transaction Reference: [INSERT UTR / REFERENCE NUMBER]\n\n"
                "Please investigate.\nRegards,\n[YOUR NAME]"
            ),
            official_recipient_guidance="Use only a verified email from your bank or Paytm app help section.",
            firewall_verdict_preserved=None,
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=110,
        )

    monkeypatch.setattr("app.api.routes_resolutions.prepare_fraud_complaint_email", fake_prepare)
    ok_resp = client.post(
        "/api/v1/resolutions/prepare-email",
        json={
            "source_type": "manual_real",
            "scam_category": "pay_to_receive",
            "story": "Caller sent QR claiming refund of INR 2500.",
            "money_lost": True,
            "amount_inr": "2500",
            "consent_ai": True,
        },
    )
    assert ok_resp.status_code == 200
    data = ok_resp.json()
    assert data["email_subject"].startswith("Suspected Pay-to-Receive")
    assert "[INSERT UTR" in data["email_body"]


def test_prepare_report_email_validates_linked_analysis_and_reconciliation(
    client_factory: Callable[[], TestClient],
    monkeypatch,
) -> None:
    from app.db.session import get_db
    from app.main import app
    from app.models.trust import AnalysisRecord, ReconciliationRecord, WorkspaceSession
    from app.schemas.trust import ReportEmailPrepareResponse

    client = client_factory()
    # Trigger session cookie creation
    assert client.get("/api/v1/dashboard/stats").status_code == 200

    db_gen = app.dependency_overrides[get_db]()
    db = next(db_gen)
    try:
        sess = db.query(WorkspaceSession).first()
        assert sess is not None
        a1 = AnalysisRecord(
            session_id=sess.id,
            input_mode="text",
            channel="conversation",
            language="en",
            detected_language="en",
            response_language="auto",
            consent_ai=True,
            consent_persist=True,
            redaction_applied=False,
            redacted_fields=[],
            input_excerpt="Fake refund link for INR 2500",
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=100,
            extracted_intent={"summary": "Customer expected INR 2500 refund."},
            risk_level="high",
            assessment_state="significant_discrepancy",
            flagged=True,
        )
        a2 = AnalysisRecord(
            session_id=sess.id,
            input_mode="text",
            channel="text",
            language="en",
            detected_language="en",
            response_language="auto",
            consent_ai=True,
            consent_persist=True,
            redaction_applied=False,
            redacted_fields=[],
            input_excerpt="Grocery payment INR 250",
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=90,
            extracted_intent={"summary": "Routine grocery purchase."},
            risk_level="low",
            assessment_state="no_discrepancy_detected",
            flagged=False,
        )
        db.add_all([a1, a2])
        db.flush()
        r1 = ReconciliationRecord(
            session_id=sess.id,
            analysis_id=a1.id,
            intended_action="receive_refund",
            intended_direction="incoming",
            intended_amount_inr=2500.0,
            proposed_flow_type="qr_scan",
            proposed_amount_inr=2500.0,
            mismatch_detected=True,
            mismatches=[],
            overall_verdict="mismatch_detected",
        )
        db.add(r1)
        db.commit()
        a1_id, a2_id, r1_id = str(a1.id), str(a2.id), str(r1.id)
    finally:
        db_gen.close()

    # Unrelated same-session pair (a2 + r1) MUST be rejected with 400 INCIDENT_LINK_MISMATCH
    mismatch_resp = client.post(
        "/api/v1/resolutions/prepare-email",
        json={
            "source_type": "session_analysis",
            "analysis_id": a2_id,
            "reconciliation_id": r1_id,
            "scam_category": "pay_to_receive",
            "story": "Testing mismatched analysis and reconciliation records.",
            "money_lost": False,
            "consent_ai": True,
        },
    )
    assert mismatch_resp.status_code == 400
    assert mismatch_resp.json()["error"]["code"] == "INCIDENT_LINK_MISMATCH"

    # Properly linked pair (a1 + r1) succeeds and preserves canonical HOLD verdict (no AttributeError!)
    captured: dict[str, object] = {}

    async def fake_prepare(**kwargs):
        captured.update(kwargs)
        return ReportEmailPrepareResponse(
            detected_language="English",
            extracted_facts=["Customer expected INR 2500 refund."],
            missing_information=["UTR"],
            email_subject="Suspected Pay-to-Receive Report",
            email_body="Dear Sir/Madam,\n\nReporting INR 2500 pay-to-receive issue [INSERT UTR].\nRegards,",
            official_recipient_guidance="Use official bank or Paytm help section.",
            firewall_verdict_preserved=kwargs.get("firewall_verdict"),
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=50,
        )

    monkeypatch.setattr("app.api.routes_resolutions.prepare_fraud_complaint_email", fake_prepare)
    ok_resp = client.post(
        "/api/v1/resolutions/prepare-email",
        json={
            "source_type": "session_analysis",
            "analysis_id": a1_id,
            "reconciliation_id": r1_id,
            "scam_category": "pay_to_receive",
            "story": "Caller sent QR claiming INR 2500 refund.",
            "money_lost": False,
            "consent_ai": True,
        },
    )
    assert ok_resp.status_code == 200
    assert "Customer expected INR 2500 refund." in str(captured.get("linked_analysis_summary"))
    assert "HOLD" in str(ok_resp.json()["firewall_verdict_preserved"])


@pytest.mark.asyncio
async def test_prepare_email_handles_mocked_gemini_failures_safely() -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock, patch

    from app.core.config import Settings
    from app.services.ai_provider import AIProviderError, genai_errors
    from app.services.report_email_service import prepare_fraud_complaint_email

    settings = Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        gemini_api_key="dummy-mock-only",
    )

    class _FakeApiErr(genai_errors.APIError):
        def __init__(self, code: int, message: str) -> None:
            Exception.__init__(self, message)
            self.code = code
            self.message = message
            self.response = SimpleNamespace(headers={})

    # 1. Unexpected SDK/network exception -> typed AI_UPSTREAM_ERROR (never raw 500)
    with patch("app.services.report_email_service.genai.Client") as mock_client_cls:
        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = RuntimeError("Socket closed")
        mock_client_cls.return_value = mock_client
        with pytest.raises(AIProviderError) as err:
            await prepare_fraud_complaint_email(
                settings=settings,
                source_type="manual_real",
                scam_category="accidental_transfer",
                story="Transferred INR 500 to wrong UPI ID.",
                money_lost=True,
                amount_inr="500",
                transaction_date=None,
                transaction_reference=None,
                payment_app="Paytm",
                recipient_details=None,
                linked_analysis_summary=None,
                firewall_verdict=None,
            )
        assert err.value.code == "AI_UPSTREAM_ERROR"
        assert err.value.status_code == 502

    # 2. Exhausted daily quota 429 halts on attempt 1 without wasted retries
    with (
        patch("app.services.report_email_service.asyncio.sleep", new=AsyncMock()) as sleep_mock,
        patch("app.services.report_email_service.genai.Client") as mock_client_cls,
    ):
        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = _FakeApiErr(
            429, "Quota exceeded for GenerateRequestsPerDayPerProjectPerModel"
        )
        mock_client_cls.return_value = mock_client
        with pytest.raises(AIProviderError) as q_err:
            await prepare_fraud_complaint_email(
                settings=settings,
                source_type="manual_real",
                scam_category="other",
                story="Transferred INR 500 to wrong UPI ID.",
                money_lost=False,
                amount_inr="500",
                transaction_date=None,
                transaction_reference=None,
                payment_app=None,
                recipient_details=None,
                linked_analysis_summary=None,
                firewall_verdict=None,
            )
        assert q_err.value.code == "AI_QUOTA_EXHAUSTED"
        assert mock_client.models.generate_content.call_count == 1
        assert sleep_mock.await_count == 0
