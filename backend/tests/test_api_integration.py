"""End-to-end API integration tests against PostgreSQL for sessions, AI error handling, and metrics."""

from app.api.deps import get_ai_provider
from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.trust import ChannelType, ExtractedFinancialIntent, LanguageCode
from app.services.ai_provider import AIAnalysisResult, AIProviderError


class FakeSuccessAIProvider:
    async def analyze_text(
        self,
        *,
        minimized_text: str,
        channel: ChannelType,
        language: LanguageCode,
    ) -> AIAnalysisResult:
        return AIAnalysisResult(
            provider="gemini",
            model="gemini-3.5-flash-lite",
            latency_ms=142,
            extracted_intent=ExtractedFinancialIntent(
                intended_action="receive_refund",
                intended_direction="incoming",
                claimed_purpose="Buyer refund claim",
                stated_amount_inr=2500.0,
                stated_counterparty="Marketplace Buyer",
                stated_upi_id="buyer99@okaxis",
                urgency_pressure_detected=True,
                authority_impersonation_detected=False,
                secrecy_or_screen_share_detected=True,
                manipulation_tactics=["Urgency pressure", "PIN requested for credit"],
                supporting_evidence_quotes=["Click Approve and enter your UPI PIN to receive"],
                uncertainty_notes=["Counterparty identity unverified"],
                confidence_score=0.92,
                risk_level="high",
                verification_guidance=["Never enter a UPI PIN to receive money."],
                summary="High-risk refund collect trap requesting UPI PIN to receive funds.",
            ),
        )


class FakeFailingAIProvider:
    async def analyze_text(
        self,
        *,
        minimized_text: str,
        channel: ChannelType,
        language: LanguageCode,
    ) -> AIAnalysisResult:
        raise AIProviderError(
            code="AI_TIMEOUT",
            message="Upstream Gemini call timed out.",
            status_code=504,
            retryable=True,
        )


def test_health_and_initial_zero_stats(client_factory) -> None:
    client = client_factory()
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["database_connected"] is True

    stats = client.get("/api/v1/dashboard/stats")
    assert stats.status_code == 200
    body = stats.json()
    assert body["total_analyses"] == 0
    assert body["flagged_cases"] == 0
    assert body["intent_mismatches"] == 0
    assert body["resolution_rate"] is None


def test_missing_ai_credentials_returns_transparent_error(client_factory) -> None:
    client = client_factory()
    app.dependency_overrides[get_settings] = lambda: Settings(gemini_api_key=None)

    resp = client.post(
        "/api/v1/analyses",
        json={
            "text": "Please approve INR 2500 collect request to receive your refund immediately.",
            "channel": "text",
            "language": "en",
            "consent_ai": True,
            "consent_persist": True,
        },
    )
    assert resp.status_code == 503
    err = resp.json()["error"]
    assert err["code"] == "AI_PROVIDER_NOT_CONFIGURED"


def test_provider_failure_returns_504_without_fake_fallback(client_factory) -> None:
    client = client_factory()
    app.dependency_overrides[get_ai_provider] = lambda: FakeFailingAIProvider()

    resp = client.post(
        "/api/v1/analyses",
        json={
            "text": "Urgent KYC alert click link and share code immediately.",
            "channel": "text",
            "language": "en",
            "consent_ai": True,
            "consent_persist": True,
        },
    )
    assert resp.status_code == 504
    assert resp.json()["error"]["code"] == "AI_TIMEOUT"
    assert resp.json()["error"]["retryable"] is True


def test_full_ai_reconciliation_alerts_resolution_and_session_isolation(client_factory) -> None:
    client_a = client_factory()
    client_b = client_factory()
    app.dependency_overrides[get_ai_provider] = lambda: FakeSuccessAIProvider()

    # 1. Consent enforcement
    no_consent = client_a.post(
        "/api/v1/analyses",
        json={
            "text": "Click approve to receive INR 2500 immediately.",
            "channel": "text",
            "language": "en",
            "consent_ai": False,
            "consent_persist": True,
        },
    )
    assert no_consent.status_code == 400

    # 2. Ephemeral analysis (consent_persist=False) does not save DB row
    ephemeral = client_a.post(
        "/api/v1/analyses",
        json={
            "text": "Approve INR 2500 request and OTP 991122 to receive refund.",
            "channel": "text",
            "language": "en",
            "consent_ai": True,
            "consent_persist": False,
        },
    )
    assert ephemeral.status_code == 201
    assert ephemeral.json()["persisted"] is False
    assert ephemeral.json()["redaction_applied"] is True
    assert client_a.get("/api/v1/dashboard/stats").json()["total_analyses"] == 0

    # 3. Persisted analysis + inline reconciliation
    created = client_a.post(
        "/api/v1/analyses",
        json={
            "text": "Approve INR 2500 collect request and enter UPI PIN 1234 to receive refund.",
            "channel": "conversation",
            "language": "en",
            "consent_ai": True,
            "consent_persist": True,
            "proposed_transaction": {
                "proposed_flow_type": "collect_request",
                "proposed_amount_inr": 2500.0,
                "proposed_recipient_name": "Vikram S",
                "proposed_upi_id": "vikram@okaxis",
                "proposed_note": "Refund claim",
            },
        },
    )
    assert created.status_code == 201
    data = created.json()
    analysis_id = data["id"]
    recon_id = data["reconciliation"]["id"]
    assert data["persisted"] is True
    assert data["flagged"] is True
    assert data["reconciliation"]["mismatch_detected"] is True

    # Stats reflect real records
    stats_a = client_a.get("/api/v1/dashboard/stats").json()
    assert stats_a["total_analyses"] == 1
    assert stats_a["flagged_cases"] == 1
    assert stats_a["intent_mismatches"] == 1
    assert stats_a["resolution_rate"] == 0.0

    # 4. Strict session isolation: Client B sees 0 records and 404 on Client A's IDs
    stats_b = client_b.get("/api/v1/dashboard/stats").json()
    assert stats_b["total_analyses"] == 0
    assert client_b.get("/api/v1/analyses").json() == []
    assert client_b.get(f"/api/v1/analyses/{analysis_id}").status_code == 404
    assert client_b.delete(f"/api/v1/analyses/{analysis_id}").status_code == 404

    # 5. Sandbox decision updates resolution rate cleanly
    dec = client_a.patch(
        f"/api/v1/reconciliations/{recon_id}/decision",
        json={"decision": "paused_to_verify"},
    )
    assert dec.status_code == 200
    assert dec.json()["sandbox_user_decision"] == "paused_to_verify"

    stats_after = client_a.get("/api/v1/dashboard/stats").json()
    assert stats_after["resolution_rate"] == 100.0

    # 6. Alerts & Resolution export work cleanly
    alerts_a = client_a.get("/api/v1/alerts").json()
    assert len(alerts_a) == 1
    res_list = client_a.get("/api/v1/resolutions").json()
    assert len(res_list) == 1
    export_resp = client_a.get(f"/api/v1/resolutions/{res_list[0]['id']}/export")
    assert export_resp.status_code == 200
    assert "1930" in " ".join(export_resp.json()["official_guidance"])


def test_request_size_limit_enforced(client_factory) -> None:
    client = client_factory()
    oversized = "A" * 300_000
    resp = client.post(
        "/api/v1/reconciliations",
        content=oversized,
        headers={"Content-Type": "application/json"},
    )
    assert resp.status_code == 413


def test_separate_linked_reconciliation_updates_resolution_on_sandbox_decision(client_factory) -> None:
    client = client_factory()
    app.dependency_overrides[get_ai_provider] = lambda: FakeSuccessAIProvider()

    analysis_resp = client.post(
        "/api/v1/analyses",
        json={
            "text": "Buyer says click approve on INR 2500 collect request to receive refund.",
            "channel": "conversation",
            "language": "en",
            "consent_ai": True,
            "consent_persist": True,
        },
    )
    assert analysis_resp.status_code == 201
    assert analysis_resp.json()["verdict_label"] is None
    assert analysis_resp.json()["assessment_authority"] == "ai_assessment"
    analysis_id = analysis_resp.json()["id"]

    recon_resp = client.post(
        "/api/v1/reconciliations",
        json={
            "analysis_id": analysis_id,
            "intended_action": "receive_refund",
            "intended_direction": "incoming",
            "intended_amount_inr": 2500.0,
            "intended_recipient": "Buyer",
            "proposed_flow_type": "collect_request",
            "proposed_amount_inr": 2500.0,
            "proposed_recipient_name": "Vikram S",
            "proposed_upi_id": "vikram@okaxis",
            "proposed_note": "Refund",
        },
    )
    assert recon_resp.status_code == 201
    recon_id = recon_resp.json()["id"]

    dec_resp = client.patch(
        f"/api/v1/reconciliations/{recon_id}/decision",
        json={"decision": "paused_to_verify"},
    )
    assert dec_resp.status_code == 200
    stats = client.get("/api/v1/dashboard/stats").json()
    assert stats["resolution_rate"] == 100.0
    assert stats["resolved_cases"] == 1
