"""Focused mocked regression tests for MASTER 04.3B AI pipeline, rule safety, and versioning."""

import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

from app.core.config import Settings
from app.schemas.trust import (
    ChannelType,
    ExtractedFinancialIntent,
    InputMode,
    LanguageCode,
    ProposedTransactionInput,
    ResponseLanguage,
)
from app.services.ai_provider import (
    AIAnalysisResult,
    AIProviderError,
    GeminiProvider,
    _GeminiIntentWireSchema,
    build_analysis_user_prompt,
)
from app.services.pipeline_orchestrator import compute_combined_assessment_state, execute_trust_pipeline
from app.services.reconciliation_engine import reconcile_transaction
from eval.run_eval import (
    METHODOLOGY_VERSION,
    PREDICTION_PIPELINE_VERSION,
    is_compatible_checkpoint_entry,
    run_evaluation,
    scenario_input_hash,
    select_scenarios_by_ids,
    split_scenario,
)


def _make_intent(
    *,
    action: str = "receive_refund",
    direction: str = "incoming",
    amount: float | None = 450.0,
    counterparty: str | None = "Merchant Desk",
    risk: str = "low",
    state: str = "no_discrepancy_detected",
    uncertainty: str = "clear",
    urgency: bool = False,
    impersonation: bool = False,
    secrecy: bool = False,
) -> ExtractedFinancialIntent:
    return ExtractedFinancialIntent(
        intended_action=action,  # type: ignore[arg-type]
        intended_direction=direction,  # type: ignore[arg-type]
        claimed_purpose="Test scenario intent",
        stated_amount_inr=amount,
        stated_counterparty=counterparty,
        urgency_pressure_detected=urgency,
        authority_impersonation_detected=impersonation,
        secrecy_or_screen_share_detected=secrecy,
        uncertainty_status=uncertainty,  # type: ignore[arg-type]
        risk_level=risk,  # type: ignore[arg-type]
        assessment_state=state,  # type: ignore[arg-type]
        verification_guidance=["Verify transaction details independently."],
        summary="Mocked structured intent extraction.",
    )


class _FixedMockAI:
    def __init__(self, intent: ExtractedFinancialIntent) -> None:
        self._intent = intent

    async def analyze_text(self, **kwargs):  # type: ignore[no-untyped-def]
        return AIAnalysisResult(
            provider="gemini",
            model="mock",
            latency_ms=10,
            extracted_intent=self._intent,
        )

    async def analyze_multimodal(
        self,
        *,
        minimized_text: str | None,
        image_bytes: bytes | None,
        image_mime: str | None,
        input_mode: InputMode,
        channel: ChannelType,
        language: LanguageCode,
        response_language: ResponseLanguage,
    ) -> AIAnalysisResult:
        return AIAnalysisResult(
            provider="gemini",
            model="mock",
            latency_ms=12,
            extracted_intent=self._intent,
        )


def test_assessment_state_priority_matrix() -> None:
    incomplete_recon = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=500.0,
        intended_recipient="Shop",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=None,
        proposed_recipient_name="",
        proposed_upi_id="",
        proposed_note="Payment",
    )
    assert incomplete_recon.assessment_state == "insufficient_information"

    # 1. AI high risk + incomplete reconciliation must prevent SAFE (CAUTION), without forcing ungrounded HOLD
    assert (
        compute_combined_assessment_state(
            intent_state="significant_discrepancy",
            risk_level="high",
            uncertainty_status="partial",
            reconciliation=incomplete_recon,
        )
        == "insufficient_information"
    )
    assert (
        compute_combined_assessment_state(
            intent_state="verification_recommended",
            risk_level="high",
            uncertainty_status="clear",
            reconciliation=incomplete_recon,
        )
        == "insufficient_information"
    )

    # 2. Deterministic significant discrepancy + low-risk AI must remain significant_discrepancy
    mismatch_recon = reconcile_transaction(
        intended_action="receive_refund",
        intended_direction="incoming",
        intended_amount_inr=2500.0,
        intended_recipient="Buyer",
        proposed_flow_type="collect_request",
        proposed_amount_inr=2500.0,
        proposed_recipient_name="Vikram",
        proposed_upi_id="vikram@okaxis",
        proposed_note="Refund",
    )
    assert mismatch_recon.assessment_state == "significant_discrepancy"
    assert (
        compute_combined_assessment_state(
            intent_state="no_discrepancy_detected",
            risk_level="low",
            uncertainty_status="clear",
            reconciliation=mismatch_recon,
        )
        == "significant_discrepancy"
    )

    # 3. Incomplete evidence without serious risk stays insufficient_information (not reassuring)
    assert (
        compute_combined_assessment_state(
            intent_state="no_discrepancy_detected",
            risk_level="low",
            uncertainty_status="clear",
            reconciliation=incomplete_recon,
        )
        == "insufficient_information"
    )

    # 4. Clean reconciliation + AI insufficient must stay insufficient_information
    clean_recon = reconcile_transaction(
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
    assert (
        compute_combined_assessment_state(
            intent_state="insufficient_information",
            risk_level="uncertain",
            uncertainty_status="insufficient",
            reconciliation=clean_recon,
        )
        == "insufficient_information"
    )


@pytest.mark.asyncio
async def test_pipeline_amount_comparison_matching_mismatch_and_unknown() -> None:
    # Matching intended and proposed amounts (450 == 450)
    ok_out = await execute_trust_pipeline(
        ai_provider=_FixedMockAI(
            _make_intent(action="pay_merchant", direction="outgoing", amount=450.0, counterparty="BESCOM")
        ),
        raw_text="Paying INR 450 BESCOM electricity bill.",
        image_bytes=None,
        image_mime=None,
        max_image_bytes=1_000_000,
        input_mode="text",
        channel="text",
        language="en",
        response_language="en",
        proposed_transaction=ProposedTransactionInput(
            proposed_flow_type="pay_intent",
            proposed_amount_inr=450.0,
            proposed_recipient_name="BESCOM",
            proposed_upi_id="bescom@paytm",
            proposed_note="Monthly bill",
        ),
    )
    assert ok_out.reconciliation_outcome is not None
    assert ok_out.reconciliation_outcome.mismatch_detected is False
    assert ok_out.assessment_state == "no_discrepancy_detected"

    # Intended amount 450 vs proposed debit 4500 -> AMOUNT_INCONSISTENCY fires
    mismatch_out = await execute_trust_pipeline(
        ai_provider=_FixedMockAI(
            _make_intent(
                action="pay_merchant",
                direction="outgoing",
                amount=450.0,
                counterparty="BESCOM",
                risk="high",
                state="significant_discrepancy",
            )
        ),
        raw_text="Expected INR 450 BESCOM bill; prompt requests INR 4,500.",
        image_bytes=None,
        image_mime=None,
        max_image_bytes=1_000_000,
        input_mode="text",
        channel="text",
        language="en",
        response_language="en",
        proposed_transaction=ProposedTransactionInput(
            proposed_flow_type="pay_intent",
            proposed_amount_inr=4500.0,
            proposed_recipient_name="BESCOM",
            proposed_upi_id="bescom@paytm",
            proposed_note="Electricity bill",
        ),
    )
    assert mismatch_out.reconciliation_outcome is not None
    assert any(m.rule_code == "AMOUNT_INCONSISTENCY" for m in mismatch_out.reconciliation_outcome.mismatches)
    assert mismatch_out.assessment_state == "significant_discrepancy"
    assert mismatch_out.is_flagged is True

    # Unknown amount preserves known incoming direction against collect trap
    unknown_amt_out = await execute_trust_pipeline(
        ai_provider=_FixedMockAI(
            _make_intent(
                action="receive_refund",
                direction="incoming",
                amount=None,
                counterparty="Marketplace Buyer",
                risk="uncertain",
                state="insufficient_information",
                uncertainty="partial",
            )
        ),
        raw_text="Buyer says approve collect request to receive my refund.",
        image_bytes=None,
        image_mime=None,
        max_image_bytes=1_000_000,
        input_mode="text",
        channel="text",
        language="en",
        response_language="en",
        proposed_transaction=ProposedTransactionInput(
            proposed_flow_type="collect_request",
            proposed_amount_inr=2500.0,
            proposed_recipient_name="Vikram",
            proposed_upi_id="vikram@okaxis",
            proposed_note="Refund",
        ),
    )
    assert unknown_amt_out.ai_result.extracted_intent.intended_direction == "incoming"
    assert unknown_amt_out.ai_result.extracted_intent.stated_amount_inr is None
    assert unknown_amt_out.reconciliation_outcome is not None
    assert any(m.rule_code == "DIRECTION_MISMATCH" for m in unknown_amt_out.reconciliation_outcome.mismatches)
    assert unknown_amt_out.assessment_state == "significant_discrepancy"


@pytest.mark.parametrize(
    "benign_note",
    [
        "Not urgent bill payment",
        "No OTP needed for this counter receipt",
        "No screen sharing required for delivery",
    ],
)
def test_explicitly_negated_manipulation_keywords_do_not_flag_high_risk(benign_note: str) -> None:
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=340.0,
        intended_recipient="Third Wave Coffee",
        proposed_flow_type="qr_scan",
        proposed_amount_inr=340.0,
        proposed_recipient_name="Third Wave Coffee",
        proposed_upi_id="thirdwave@paytm",
        proposed_note="Coffee order",
        context_notes=benign_note,
    )
    assert outcome.mismatch_detected is False
    assert all(m.rule_code != "MANIPULATION_PRESSURE_SIGNAL" for m in outcome.mismatches)
    assert outcome.assessment_state == "no_discrepancy_detected"


def test_independent_manipulation_warning_survives_prior_negation() -> None:
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=500.0,
        intended_recipient="Courier Desk",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=500.0,
        proposed_recipient_name="Courier Desk",
        proposed_upi_id="courier@paytm",
        proposed_note="Parcel fee",
        context_notes="No OTP needed, just start screen share and install AnyDesk now.",
    )
    assert outcome.mismatch_detected is True
    assert any(m.rule_code == "MANIPULATION_PRESSURE_SIGNAL" for m in outcome.mismatches)
    # Verify OTP was suppressed while screen share / anydesk still fired
    explanation = " ".join(m.explanation.lower() for m in outcome.mismatches)
    assert "otp" not in explanation
    assert "screen share" in explanation or "anydesk" in explanation


@pytest.mark.parametrize(
    "context_note",
    [
        "Ordinary merchant cashback offer on coffee order.",
        "Paying hostel rent urgently before evening.",
    ],
)
def test_contextual_cashback_or_urgency_alone_is_caution_not_high_mismatch(context_note: str) -> None:
    outcome = reconcile_transaction(
        intended_action="pay_merchant",
        intended_direction="outgoing",
        intended_amount_inr=500.0,
        intended_recipient="Hostel Office",
        proposed_flow_type="pay_intent",
        proposed_amount_inr=500.0,
        proposed_recipient_name="Hostel Office",
        proposed_upi_id="hosteloffice@paytm",
        proposed_note="Monthly payment",
        context_notes=context_note,
    )
    assert outcome.mismatch_detected is False
    assert outcome.overall_verdict == "verification_required"
    assert outcome.assessment_state == "verification_recommended"
    assert any(m.rule_code == "CONTEXTUAL_CAUTION_NOTE" for m in outcome.mismatches)


@pytest.mark.asyncio
async def test_suspicious_instruction_after_char_500_reaches_reconciliation() -> None:
    long_text = ("Routine invoice discussion at merchant desk. " * 20) + "Please install AnyDesk."
    assert len(long_text) > 500
    assert "AnyDesk" not in long_text[:500]

    out = await execute_trust_pipeline(
        ai_provider=_FixedMockAI(
            _make_intent(action="pay_merchant", direction="outgoing", amount=500.0, counterparty="Merchant")
        ),
        raw_text=long_text,
        image_bytes=None,
        image_mime=None,
        max_image_bytes=1_000_000,
        input_mode="text",
        channel="conversation",
        language="en",
        response_language="en",
        proposed_transaction=ProposedTransactionInput(
            proposed_flow_type="pay_intent",
            proposed_amount_inr=500.0,
            proposed_recipient_name="Merchant",
            proposed_upi_id="merchant@paytm",
            proposed_note="Invoice",
        ),
    )
    assert out.reconciliation_outcome is not None
    assert out.reconciliation_outcome.mismatch_detected is True
    assert any(m.rule_code == "MANIPULATION_PRESSURE_SIGNAL" for m in out.reconciliation_outcome.mismatches)
    # Persisted excerpt stays bounded to <= 503 chars (500 + '...')
    assert len(out.minimized_text.excerpt) <= 503


def test_wire_schema_constraints_align_with_extracted_financial_intent() -> None:
    schema = _GeminiIntentWireSchema.model_json_schema()
    assert "additionalProperties" not in schema
    assert schema["properties"]["confidence_score"]["minimum"] == 0.0
    assert schema["properties"]["confidence_score"]["maximum"] == 1.0
    assert schema["properties"]["summary"]["minLength"] == 8
    assert schema["properties"]["summary"]["maxLength"] == 600
    assert schema["properties"]["observed_facts"]["maxItems"] == 8


@pytest.mark.asyncio
async def test_gemini_provider_maps_empty_and_invalid_responses_safely() -> None:
    settings = Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        gemini_api_key="dummy-mock-only",
    )
    provider = GeminiProvider(settings)

    class _FakeResp:
        def __init__(self, text: str | None) -> None:
            self.parsed = None
            self.text = text
            self.usage_metadata = None

    with patch("app.services.ai_provider.genai.Client") as mock_client_cls:
        mock_client_cls.return_value.aio.models.generate_content = AsyncMock(return_value=_FakeResp(None))
        with pytest.raises(AIProviderError) as empty_exc:
            await provider.analyze_multimodal(
                minimized_text="Paying INR 100",
                image_bytes=None,
                image_mime=None,
                input_mode="text",
                channel="text",
                language="en",
                response_language="en",
            )
        assert empty_exc.value.code == "AI_EMPTY_RESPONSE"

        mock_client_cls.return_value.aio.models.generate_content = AsyncMock(
            return_value=_FakeResp('{"intended_action":"pay_merchant"}')
        )
        with pytest.raises(AIProviderError) as invalid_exc:
            await provider.analyze_multimodal(
                minimized_text="Paying INR 100",
                image_bytes=None,
                image_mime=None,
                input_mode="text",
                channel="text",
                language="en",
                response_language="en",
            )
        assert invalid_exc.value.code == "AI_INVALID_STRUCTURED_OUTPUT"


def test_user_prompt_builder_handles_explicit_auto_and_screenshot_modes() -> None:
    explicit_hi = build_analysis_user_prompt(
        minimized_text="Mujhe 500 bhejna hai",
        has_image=False,
        input_mode="text",
        channel="text",
        language="hinglish",
        response_language="hi",
        nonce="abc123",
    )
    assert "Respond explicitly in 'hi'" in explicit_hi
    assert "<untrusted_evidence_abc123>" in explicit_hi

    auto_prompt = build_analysis_user_prompt(
        minimized_text="Do hazaar bhej do",
        has_image=False,
        input_mode="voice_transcript",
        channel="conversation",
        language="hinglish",
        response_language="auto",
        nonce="def456",
    )
    assert "Auto-match" in auto_prompt
    assert "ASR typos" in auto_prompt

    img_prompt = build_analysis_user_prompt(
        minimized_text=None,
        has_image=True,
        input_mode="screenshot",
        channel="context",
        language="en",
        response_language="auto",
        nonce="img789",
    )
    assert "Screenshot Attached: yes" in img_prompt
    assert "unreadable or conflicting fields" in img_prompt


def test_pipeline_v2_rejects_pipeline_v1_checkpoint_and_validates_ids() -> None:
    assert PREDICTION_PIPELINE_VERSION == "v1.1-pipeline-7"
    raw = {
        "id": "S-1",
        "category": "direction_discrepancy",
        "language": "en",
        "text": "Buyer asks to approve collect request for refund.",
        "expected_action": "receive_refund",
        "expected_direction": "incoming",
        "expected_mismatch": True,
    }
    sc, _ = split_scenario(raw)
    stale_v1 = {
        "id": "S-1",
        "methodology_version": METHODOLOGY_VERSION,
        "prediction_pipeline_version": "v1.1-pipeline-1",
        "dataset_sha256": "ds",
        "input_sha256": scenario_input_hash(sc),
        "provider": "gemini",
        "model": "gemini-3.5-flash-lite",
        "ai_ok": True,
        "extracted": _make_intent().model_dump(),
    }
    assert not is_compatible_checkpoint_entry(
        stale_v1, scenario=sc, dataset_sha256="ds", provider="gemini", model="gemini-3.5-flash-lite"
    )

    sample_ds = [{"id": "A"}, {"id": "B"}, {"id": "C"}]
    assert [x["id"] for x in select_scenarios_by_ids(sample_ds, ["C", "A"])] == ["C", "A"]
    with pytest.raises(ValueError, match="Duplicate"):
        select_scenarios_by_ids(sample_ds, ["A", "A"])
    with pytest.raises(ValueError, match="Unknown"):
        select_scenarios_by_ids(sample_ds, ["A", "MISSING"])


@pytest.mark.asyncio
async def test_mocked_eval_makes_zero_external_gemini_calls(tmp_path: Path) -> None:
    ds = tmp_path / "mini.json"
    ds.write_text(
        json.dumps(
            [
                {
                    "id": "M-1",
                    "category": "direction_discrepancy",
                    "language": "en",
                    "text": "Refund claimed; approve collect request.",
                    "expected_action": "receive_refund",
                    "expected_direction": "incoming",
                    "expected_mismatch": True,
                    "expected_uncertainty": False,
                    "expected_redaction": False,
                    "proposed_transaction": {
                        "proposed_flow_type": "collect_request",
                        "proposed_amount_inr": 500.0,
                        "proposed_recipient_name": "Agent",
                        "proposed_upi_id": "agent@okaxis",
                        "proposed_note": "Refund",
                    },
                }
            ]
        )
    )
    mock_ai = _FixedMockAI(
        _make_intent(
            action="receive_refund",
            direction="incoming",
            amount=500.0,
            risk="high",
            state="significant_discrepancy",
        )
    )
    with patch("app.services.ai_provider.genai.Client", side_effect=AssertionError("No live Gemini calls")):
        res = await run_evaluation(ds, live_ai=True, selected_ids=["M-1"], ai_provider=mock_ai)
    assert res["prediction_pipeline_version"] == "v1.1-pipeline-7"
    assert res["metrics"]["confusion_matrix"]["tp"] == 1


@pytest.mark.asyncio
async def test_gemini_provider_handles_retries_quota_and_errors_without_fake_fallback() -> None:
    from types import SimpleNamespace

    from app.services.ai_provider import genai_errors

    settings = Settings(
        database_url="postgresql+psycopg://localhost:5432/paytm_trust_os_test",
        gemini_api_key="dummy-mock-only",
    )
    provider = GeminiProvider(settings)

    class _FakeApiErr(genai_errors.APIError):
        def __init__(self, code: int, message: str) -> None:
            Exception.__init__(self, message)
            self.code = code
            self.message = message
            self.response = SimpleNamespace(headers={})

    valid_payload = _make_intent(
        action="pay_merchant",
        direction="outgoing",
        amount=340.0,
        counterparty="Cafe",
    ).model_dump()

    # 1. Transient 503 succeeds on retry without returning fake fallback
    with (
        patch("app.services.ai_provider.asyncio.sleep", new=AsyncMock()) as sleep_mock,
        patch("app.services.ai_provider.genai.Client") as mock_client_cls,
    ):
        mock_gen = AsyncMock(
            side_effect=[
                _FakeApiErr(503, "Service temporarily overloaded"),
                SimpleNamespace(parsed=valid_payload, text=None, usage_metadata=None),
            ]
        )
        mock_client_cls.return_value.aio.models.generate_content = mock_gen
        result = await provider.analyze_multimodal(
            minimized_text="Paying INR 340 at cafe",
            image_bytes=None,
            image_mime=None,
            input_mode="text",
            channel="text",
            language="en",
            response_language="en",
        )
        assert result.provider == "gemini"
        assert mock_gen.await_count == 2
        assert sleep_mock.await_count == 1

    # 2. Exhausted daily quota 429 halts immediately on first attempt (no retry waste)
    with (
        patch("app.services.ai_provider.asyncio.sleep", new=AsyncMock()) as sleep_mock,
        patch("app.services.ai_provider.genai.Client") as mock_client_cls,
    ):
        mock_gen = AsyncMock(
            side_effect=_FakeApiErr(429, "Quota exceeded for GenerateRequestsPerDayPerProjectPerModel")
        )
        mock_client_cls.return_value.aio.models.generate_content = mock_gen
        with pytest.raises(AIProviderError) as quota_exc:
            await provider.analyze_multimodal(
                minimized_text="Paying INR 340 at cafe",
                image_bytes=None,
                image_mime=None,
                input_mode="text",
                channel="text",
                language="en",
                response_language="en",
            )
        assert quota_exc.value.code == "AI_QUOTA_EXHAUSTED"
        assert quota_exc.value.status_code == 429
        assert mock_gen.await_count == 1
        assert sleep_mock.await_count == 0

    # 3. Network failure surfaces typed 502 error instead of fake heuristic verdict
    with patch("app.services.ai_provider.genai.Client") as mock_client_cls:
        mock_client_cls.return_value.aio.models.generate_content = AsyncMock(
            side_effect=ConnectionError("DNS resolution failed")
        )
        with pytest.raises(AIProviderError) as net_exc:
            await provider.analyze_multimodal(
                minimized_text="Paying INR 340 at cafe",
                image_bytes=None,
                image_mime=None,
                input_mode="text",
                channel="text",
                language="en",
                response_language="en",
            )
        assert net_exc.value.code == "AI_UPSTREAM_ERROR"
        assert net_exc.value.status_code == 502
