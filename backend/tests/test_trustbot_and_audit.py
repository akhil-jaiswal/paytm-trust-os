"""Comprehensive tests for TrustBot assistant, SSRF-safe URL inspector, and security audit fixes."""

import httpx
import pytest

from app.api.deps import get_ai_provider, get_trustbot_service
from app.core.config import Settings, get_settings
from app.main import app
from app.schemas.trust import (
    ChannelType,
    ExtractedFinancialIntent,
    LanguageCode,
    TrustBotChatRequest,
    TrustBotChatResponse,
    UrlCheckRequest,
    UrlCheckResponse,
)
from app.services.ai_provider import AIAnalysisResult, AIProviderError
from app.services.url_inspector import (
    URL_SAFETY_CAVEAT,
    check_url_reputation,
    extract_urls_from_text,
    parse_and_inspect_url,
)


class FakeTrustBotBackend:
    def __init__(self, state: str = "amber", fail: bool = False) -> None:
        self.state = state
        self.fail = fail

    async def chat(self, *, payload: TrustBotChatRequest, session, db) -> TrustBotChatResponse:  # type: ignore[no-untyped-def]
        if self.fail:
            raise AIProviderError(
                code="AI_TIMEOUT",
                message="Upstream Gemini call timed out.",
                status_code=504,
                retryable=True,
            )
        return TrustBotChatResponse(
            reply="Verify payment direction in your official app before approving any UPI PIN prompt.",
            safety_state=self.state,  # type: ignore[arg-type]
            status_label="Verification recommended" if self.state == "amber" else "Potential danger detected",
            suggested_workspace="intent-firewall",
            verification_steps=["Check incoming vs outgoing flow before approving."],
            uncertainty_note="Independent counterparty verification still required.",
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=112,
        )

    async def inspect_url(self, *, payload: UrlCheckRequest) -> UrlCheckResponse:
        if self.fail:
            raise AIProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Gemini temporarily unavailable.",
                status_code=503,
                retryable=True,
            )
        parsed = parse_and_inspect_url(payload.url)
        return UrlCheckResponse(
            submitted_url_redacted=parsed.redacted_url,
            domain=parsed.domain,
            scheme=parsed.scheme,
            ssrf_blocked=parsed.ssrf_blocked,
            safety_state="red" if parsed.has_strong_suspicion else self.state,  # type: ignore[arg-type]
            status_label="Potential danger detected"
            if parsed.has_strong_suspicion
            else "Verification recommended",
            reputation_status="clean" if self.state == "green" else "unavailable",
            reputation_provider="mock_reputation" if self.state == "green" else "unconfigured",
            reputation_message=(
                "Mocked clean reputation result."
                if self.state == "green"
                else "Reputation verification unavailable."
            ),
            indicators=parsed.indicators,
            ai_explanation="Lexical analysis inspected without opening the link.",
            missing_information=["Reputation verification unavailable."] if self.state != "green" else [],
            verification_guidance=["Never enter UPI PIN via unverified links."],
            safety_caveat=URL_SAFETY_CAVEAT,
            ai_provider="gemini",
            ai_model="gemini-3.5-flash-lite",
            ai_latency_ms=98,
        )


class FakeAIProviderForAudit:
    async def analyze_text(self, *, minimized_text: str, channel: ChannelType, language: LanguageCode):
        return AIAnalysisResult(
            provider="gemini",
            model="gemini-3.5-flash-lite",
            latency_ms=105,
            extracted_intent=ExtractedFinancialIntent(
                intended_action="receive_refund",
                intended_direction="incoming",
                claimed_purpose="Refund claim with link",
                stated_amount_inr=2500.0,
                stated_counterparty="Buyer",
                urgency_pressure_detected=True,
                authority_impersonation_detected=False,
                secrecy_or_screen_share_detected=False,
                risk_level="high",
                assessment_state="significant_discrepancy",
                verification_guidance=["Verify directly inside official app."],
                summary="High-risk refund prompt containing link and urgency.",
            ),
        )

    async def analyze_multimodal(self, **kwargs):  # type: ignore[no-untyped-def]
        return await self.analyze_text(minimized_text="", channel="context", language="en")


def test_url_inspector_blocks_ssrf_redacts_secrets_and_flags_phishing() -> None:
    ssrf_urls = [
        "http://127.0.0.1:8000/api/v1/health",
        "http://localhost:5432/postgres",
        "http://169.254.169.254/latest/meta-data/",
        "javascript:alert(1)",
        "file:///etc/passwd",
    ]
    for bad in ssrf_urls:
        res = parse_and_inspect_url(bad)
        assert res.ssrf_blocked is True
        assert res.has_strong_suspicion is True

    phish = parse_and_inspect_url(
        "http://paytm-kyc-refund.support.example.com/claim?otp=459102&token=secret99&ref=abc"
    )
    assert phish.ssrf_blocked is False
    assert "REDACTED" in phish.redacted_url
    assert "459102" not in phish.redacted_url
    assert "secret99" not in phish.redacted_url
    codes = {i.code for i in phish.indicators}
    assert {"INSECURE_HTTP_SCHEME", "POTENTIAL_BRAND_IMPERSONATION"}.issubset(codes)

    idn = parse_and_inspect_url("https://xn--pytm-1qa.example.com")
    assert any(i.code == "IDN_PUNYCODE_AMBIGUITY" for i in idn.indicators)

    short = parse_and_inspect_url("https://bit.ly/3xDemoLink")
    assert short.is_shortener is True
    assert any(i.code == "URL_SHORTENER_UNCERTAINTY" for i in short.indicators)

    extracted = extract_urls_from_text("Pay via https://paytm-kyc.example.org/?pin=1234 immediately!")
    assert len(extracted) == 1
    assert "1234" not in extracted[0]


@pytest.mark.asyncio
async def test_url_reputation_unconfigured_vs_mocked_responses() -> None:
    unconf = Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        web_risk_api_key=None,
    )
    res_unconf = await check_url_reputation(
        clean_url="https://example.com",
        ssrf_blocked=False,
        settings=unconf,
    )
    assert res_unconf.status == "unavailable"
    assert "unavailable" in res_unconf.message.lower()

    conf = Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        web_risk_api_key="dummy-test-key",
    )
    mal_client = httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"threat": {"threatTypes": ["SOCIAL_ENGINEERING"]}})
        )
    )
    res_mal = await check_url_reputation(
        clean_url="https://phishing.example",
        ssrf_blocked=False,
        settings=conf,
        http_client=mal_client,
    )
    await mal_client.aclose()
    assert res_mal.status == "malicious"

    clean_client = httpx.AsyncClient(transport=httpx.MockTransport(lambda _req: httpx.Response(200, json={})))
    res_clean = await check_url_reputation(
        clean_url="https://merchant.example",
        ssrf_blocked=False,
        settings=conf,
        http_client=clean_client,
    )
    await clean_client.aclose()
    assert res_clean.status == "clean"


def test_trustbot_routes_consent_states_failures_and_status(client_factory) -> None:
    app.dependency_overrides[get_trustbot_service] = lambda: FakeTrustBotBackend(state="amber")
    try:
        client = client_factory()
        status_resp = client.get("/api/v1/trustbot/status")
        assert status_resp.status_code == 200
        assert status_resp.json()["reputation_configured"] is False

        no_consent = client.post(
            "/api/v1/trustbot/chat",
            json={"message": "Should I enter UPI PIN for refund?", "consent_ai": False},
        )
        assert no_consent.status_code == 400
        assert no_consent.json()["error"]["code"] == "CONSENT_REQUIRED"

        chat_ok = client.post(
            "/api/v1/trustbot/chat",
            json={
                "message": "Buyer sent collect request to give me refund",
                "active_workspace": "intent-firewall",
                "consent_ai": True,
            },
        )
        assert chat_ok.status_code == 200
        assert chat_ok.json()["safety_state"] == "amber"
        assert chat_ok.json()["suggested_workspace"] == "intent-firewall"

        url_red = client.post(
            "/api/v1/trustbot/url-check",
            json={"url": "http://paytm-refund-help.example/login", "consent_ai": True},
        )
        assert url_red.status_code == 200
        assert url_red.json()["safety_state"] == "red"

        url_amber = client.post(
            "/api/v1/trustbot/url-check",
            json={"url": "https://example.org/invoice/101", "consent_ai": True},
        )
        assert url_amber.status_code == 200
        assert url_amber.json()["safety_state"] == "amber"
        assert url_amber.json()["reputation_status"] == "unavailable"

        # Simulate upstream failure -> 503 retryable error (never fake response)
        app.dependency_overrides[get_trustbot_service] = lambda: FakeTrustBotBackend(fail=True)
        fail_chat = client.post(
            "/api/v1/trustbot/chat",
            json={"message": "Help check this link", "consent_ai": True},
        )
        assert fail_chat.status_code == 504
        assert fail_chat.json()["error"]["code"] == "AI_TIMEOUT"
    finally:
        app.dependency_overrides.clear()


def test_resolution_idor_delete_alert_dedup_and_upload_validation(client_factory) -> None:
    app.dependency_overrides[get_ai_provider] = lambda: FakeAIProviderForAudit()
    app.dependency_overrides[get_settings] = lambda: Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        gemini_api_key="test-key-in-memory",
    )
    try:
        alice = client_factory()
        bob = client_factory()

        # Submit text containing URL -> detected_urls returned safely
        a_res = alice.post(
            "/api/v1/analyses",
            json={
                "text": "Claim refund at https://paytm-kyc.example/?otp=999111 urgently.",
                "consent_ai": True,
                "consent_persist": True,
            },
        )
        assert a_res.status_code == 201
        analysis_id = a_res.json()["id"]
        assert len(a_res.json()["detected_urls"]) == 1
        assert "999111" not in a_res.json()["detected_urls"][0]

        # Bob cannot link Alice's analysis_id into a resolution case (IDOR fix)
        idor_attempt = bob.post(
            "/api/v1/resolutions",
            json={
                "analysis_id": analysis_id,
                "incident_description": "Attempting cross-session analysis reference.",
            },
        )
        assert idor_attempt.status_code == 404

        # Running same mismatch twice against linked analysis deduplicates unreviewed alert
        recon_payload = {
            "analysis_id": analysis_id,
            "intended_action": "receive_refund",
            "intended_direction": "incoming",
            "intended_amount_inr": 2500,
            "intended_recipient": "Buyer",
            "proposed_flow_type": "collect_request",
            "proposed_amount_inr": 2500,
            "proposed_recipient_name": "Vikram",
            "proposed_upi_id": "vikram@okaxis",
            "proposed_note": "Refund",
        }
        r1 = alice.post("/api/v1/reconciliations", json=recon_payload)
        r2 = alice.post("/api/v1/reconciliations", json=recon_payload)
        assert r1.status_code == 201 and r2.status_code == 201
        alerts = alice.get("/api/v1/alerts").json()
        mismatch_alerts = [al for al in alerts if al["title"] == "Intent Firewall Mismatch Detected"]
        assert len(mismatch_alerts) == 1

        # Create & delete manual resolution case cleanly
        created = alice.post(
            "/api/v1/resolutions",
            json={"incident_description": "Manual test case to verify single case deletion."},
        )
        assert created.status_code == 201
        case_id = created.json()["id"]
        assert bob.delete(f"/api/v1/resolutions/{case_id}").status_code == 404
        assert alice.delete(f"/api/v1/resolutions/{case_id}").status_code == 204

        # Upload validation: empty upload & unsupported file type rejected cleanly
        empty_up = alice.post(
            "/api/v1/analyses/multimodal",
            data={"consent_ai": "true", "synthetic_screenshot_confirmed": "true", "input_mode": "screenshot"},
            files={"screenshot": ("empty.png", b"", "image/png")},
        )
        assert empty_up.status_code == 400
        assert empty_up.json()["error"]["code"] == "EMPTY_IMAGE"

        txt_up = alice.post(
            "/api/v1/analyses/multimodal",
            data={"consent_ai": "true", "synthetic_screenshot_confirmed": "true", "input_mode": "screenshot"},
            files={"screenshot": ("notes.txt", b"hello world", "text/plain")},
        )
        assert txt_up.status_code == 415
    finally:
        app.dependency_overrides.clear()


def test_classify_gemini_quota_exhaustion_vs_transient_rate_limit() -> None:
    from types import SimpleNamespace

    from app.services.ai_provider import classify_gemini_api_error

    transient = SimpleNamespace(
        code=429,
        message="Rate limit exceeded; retry in 4s",
        response=SimpleNamespace(headers={"Retry-After": "4"}),
    )
    should_retry, wait_s, mapped_transient = classify_gemini_api_error(transient, "gemini-3.5-flash-lite")  # type: ignore[arg-type]
    assert should_retry is True
    assert wait_s == 4.0
    assert mapped_transient.code == "AI_PROVIDER_UNAVAILABLE"
    assert mapped_transient.retryable is True

    exhausted = SimpleNamespace(
        code=429,
        message="Quota exceeded for quota metric 'GenerateRequestsPerDayPerProjectPerModel-FreeTier'",
        response=SimpleNamespace(headers={}),
    )
    should_retry_ex, wait_ex, mapped_ex = classify_gemini_api_error(exhausted, "gemini-3.5-flash-lite")  # type: ignore[arg-type]
    assert should_retry_ex is False
    assert wait_ex == 0.0
    assert mapped_ex.code == "AI_QUOTA_EXHAUSTED"
    assert mapped_ex.retryable is False
    assert mapped_ex.status_code == 429


@pytest.mark.asyncio
async def test_eval_checkpoint_resume_without_live_calls(tmp_path) -> None:  # type: ignore[no-untyped-def]
    import hashlib
    import json
    from pathlib import Path

    from eval.run_eval import (
        METHODOLOGY_VERSION,
        PREDICTION_PIPELINE_VERSION,
        run_evaluation,
        scenario_input_hash,
        split_scenario,
    )

    settings = get_settings()
    ds = Path(tmp_path / "mini_eval.json")
    raw_items = [
        {
            "id": "CKPT-1",
            "category": "direction_discrepancy",
            "language": "en",
            "text": "Expecting refund INR 500.",
            "expected_action": "receive_refund",
            "expected_direction": "incoming",
            "expected_mismatch": True,
            "expected_uncertainty": False,
            "expected_redaction": False,
            "proposed_transaction": {
                "proposed_flow_type": "collect_request",
                "proposed_amount_inr": 500,
                "proposed_recipient_name": "Agent",
                "proposed_upi_id": "agent@okaxis",
                "proposed_note": "Refund",
            },
        }
    ]
    ds_text = json.dumps(raw_items)
    ds.write_text(ds_text)
    ds_hash = hashlib.sha256(ds_text.encode("utf-8")).hexdigest()
    sc_input, _ = split_scenario(raw_items[0])

    ckpt = Path(tmp_path / "ckpt.jsonl")
    ckpt.write_text(
        json.dumps(
            {
                "id": "CKPT-1",
                "methodology_version": METHODOLOGY_VERSION,
                "prediction_pipeline_version": PREDICTION_PIPELINE_VERSION,
                "dataset_sha256": ds_hash,
                "input_sha256": scenario_input_hash(sc_input),
                "provider": settings.ai_provider,
                "model": settings.gemini_model,
                "ai_ok": True,
                "ai_err": None,
                "latency_ms": 123,
                "extracted": {
                    "intended_action": "receive_refund",
                    "intended_direction": "incoming",
                    "claimed_purpose": "Receive INR 500 refund",
                    "detected_language": "en",
                    "urgency_pressure_detected": True,
                    "authority_impersonation_detected": False,
                    "secrecy_or_screen_share_detected": False,
                    "uncertainty_status": "clear",
                    "risk_level": "high",
                    "assessment_state": "significant_discrepancy",
                    "verification_guidance": ["Do not approve collect requests for refunds."],
                    "summary": "Cached checkpoint result.",
                },
            }
        )
        + "\n"
    )
    res = await run_evaluation(ds, live_ai=True, checkpoint_path=ckpt)
    assert res["metrics"]["ai_valid_structured_outputs"] == 1
    assert res["metrics"]["confusion_matrix"]["tp"] == 1
