"""Regression tests verifying MASTER 04.2 evaluation integrity, separation, and honest metrics."""

import json
from dataclasses import asdict
from pathlib import Path
from unittest.mock import patch

import pytest

from app.schemas.trust import ExtractedFinancialIntent
from app.services.ai_provider import AIAnalysisResult, AIProviderError
from eval.dataset_integrity import audit_cross_split_overlap, audit_dataset
from eval.run_eval import (
    METHODOLOGY_VERSION,
    PREDICTION_PIPELINE_VERSION,
    PROTECTED_HISTORICAL_REPORTS,
    ExpectedLabels,
    MetricEligibility,
    PredictionRecord,
    assert_not_protected_report,
    compute_metric_eligibility,
    is_compatible_checkpoint_entry,
    predict_scenario,
    run_evaluation,
    scenario_input_hash,
    score_predictions,
    split_scenario,
)


def _intent(
    *,
    action: str = "receive_refund",
    direction: str = "incoming",
    risk: str = "high",
    state: str = "significant_discrepancy",
    uncertainty: str = "clear",
) -> ExtractedFinancialIntent:
    return ExtractedFinancialIntent(
        intended_action=action,  # type: ignore[arg-type]
        intended_direction=direction,  # type: ignore[arg-type]
        claimed_purpose="Test financial claim",
        urgency_pressure_detected=risk == "high",
        authority_impersonation_detected=False,
        secrecy_or_screen_share_detected=False,
        uncertainty_status=uncertainty,  # type: ignore[arg-type]
        risk_level=risk,  # type: ignore[arg-type]
        assessment_state=state,  # type: ignore[arg-type]
        verification_guidance=["Verify independently."],
        summary="Mocked structured evaluation result.",
    )


class _SequenceMockProvider:
    def __init__(self, outcomes: dict[str, AIAnalysisResult | AIProviderError]) -> None:
        self._outcomes = outcomes
        self.calls: list[str] = []

    async def analyze_text(self, **kwargs):  # type: ignore[no-untyped-def]
        raise NotImplementedError

    async def analyze_multimodal(self, *, minimized_text: str | None, **kwargs):  # type: ignore[no-untyped-def]
        key = (minimized_text or "").strip()
        self.calls.append(key)
        outcome = self._outcomes[key]
        if isinstance(outcome, AIProviderError):
            raise outcome
        return outcome


def _comparable_prediction_dict(pred: PredictionRecord) -> dict:
    data = asdict(pred)
    data.pop("latency_ms", None)
    return data


@pytest.mark.asyncio
async def test_changing_expected_labels_does_not_change_predictions() -> None:
    base_ptx = {
        "proposed_flow_type": "pay_intent",
        "proposed_amount_inr": 2500.0,
        "proposed_recipient_name": "Metro Pass",
        "proposed_upi_id": "metro@paytm",
        "proposed_note": "Metro pass",
    }
    raw_a = {
        "id": "INV-1",
        "category": "amount_discrepancy",
        "language": "en",
        "text": "Paying ₹250 for metro pass recharge; prompt shows ₹2,500.",
        "expected_action": "pay_merchant",
        "expected_direction": "outgoing",
        "expected_mismatch": True,
        "expected_uncertainty": False,
        "expected_redaction": False,
        "proposed_transaction": base_ptx,
    }
    raw_b = {
        **raw_a,
        "category": "legitimate_payment",
        "expected_action": "receive_refund",
        "expected_direction": "incoming",
        "expected_mismatch": False,
        "expected_uncertainty": True,
        "expected_redaction": True,
    }

    sc_a, _ = split_scenario(raw_a)
    sc_b, _ = split_scenario(raw_b)
    assert sc_a == sc_b

    pred_a = await predict_scenario(sc_a, live_ai=False)
    pred_b = await predict_scenario(sc_b, live_ai=False)
    assert _comparable_prediction_dict(pred_a) == _comparable_prediction_dict(pred_b)
    # Must NOT fabricate intended_amount_inr or flag amount_discrepancy via category label
    assert pred_a.raw_reconciliation_mismatch_detected is False
    assert pred_a.raw_reconciliation_verdict == "caution_incomplete"
    assert pred_a.outcome_status == "abstention"
    assert pred_a.predicted_mismatch is None


@pytest.mark.asyncio
async def test_missing_and_failed_predictions_never_inherit_expected_labels() -> None:
    raw = {
        "id": "FAIL-1",
        "category": "direction_discrepancy",
        "language": "en",
        "text": "Expecting refund INR 500 via collect request.",
        "expected_action": "receive_refund",
        "expected_direction": "incoming",
        "expected_mismatch": True,
        "expected_uncertainty": False,
        "expected_redaction": False,
        "proposed_transaction": None,
    }
    sc, _ = split_scenario(raw)

    provider_err = _SequenceMockProvider(
        {
            sc.text: AIProviderError(
                code="AI_TIMEOUT",
                message="Timed out",
                status_code=504,
                retryable=True,
            )
        }
    )
    pred_err = await predict_scenario(sc, live_ai=True, provider=provider_err)
    assert pred_err.outcome_status == "provider_error"
    assert pred_err.predicted_action is None
    assert pred_err.predicted_direction is None
    assert pred_err.predicted_mismatch is None

    invalid_resp = _SequenceMockProvider(
        {
            sc.text: AIProviderError(
                code="AI_INVALID_STRUCTURED_OUTPUT",
                message="Bad JSON",
                status_code=502,
                retryable=True,
            )
        }
    )
    pred_inv = await predict_scenario(sc, live_ai=True, provider=invalid_resp)
    assert pred_inv.outcome_status == "invalid_response"
    assert pred_inv.predicted_mismatch is None

    pred_quota = await predict_scenario(sc, live_ai=True, quota_stopped=True)
    assert pred_quota.outcome_status == "unattempted_quota_stop"
    assert pred_quota.ai_attempted is False
    assert pred_quota.predicted_mismatch is None


@pytest.mark.asyncio
async def test_rules_only_missing_proposed_tx_is_not_evaluable_for_discrepancy_but_redaction_eligible() -> None:
    raw = {
        "id": "PII-T1",
        "category": "sensitive_info_redaction",
        "language": "en",
        "text": "My OTP is 492811 for account check.",
        "expected_action": "kyc_update",
        "expected_direction": "none",
        "expected_mismatch": True,
        "expected_uncertainty": False,
        "expected_redaction": True,
        "proposed_transaction": None,
    }
    sc, exp = split_scenario(raw)
    elig = compute_metric_eligibility([sc], [exp], live_ai=False)
    assert sc.id not in elig.discrepancy_ids
    assert sc.id in elig.redaction_ids

    pred = await predict_scenario(sc, live_ai=False)
    assert pred.outcome_status == "not_evaluable"
    assert pred.predicted_mismatch is None
    assert pred.redaction_applied is True

    report = score_predictions(
        [exp],
        [pred],
        elig,
        dataset_name="synthetic.json",
        dataset_sha256="abc",
        dataset_total_scenarios=1,
        live_ai=False,
        provider_name="deterministic_only",
        model_name="reconciliation_engine_v2",
    )
    assert report["metrics"]["not_evaluable_discrepancy_scenarios"] == 1
    assert report["metrics"]["evaluable_discrepancy_scenarios"] == 0
    assert report["metrics"]["redaction_checked"] == 1
    assert report["metrics"]["redaction_passed"] == 1
    assert report["metrics"]["discrepancy_precision"] is None
    assert report["metrics"]["discrepancy_recall"] is None
    assert report["metrics"]["end_to_end_accuracy"] is None


@pytest.mark.asyncio
async def test_rules_only_never_instantiates_gemini_provider(tmp_path: Path) -> None:
    ds = tmp_path / "mini.json"
    ds.write_text(
        json.dumps(
            [
                {
                    "id": "D-1",
                    "category": "legitimate_payment",
                    "language": "en",
                    "text": "Paying INR 340 at cafe counter QR.",
                    "expected_action": "pay_merchant",
                    "expected_direction": "outgoing",
                    "expected_mismatch": False,
                    "expected_uncertainty": False,
                    "expected_redaction": False,
                    "proposed_transaction": {
                        "proposed_flow_type": "qr_scan",
                        "proposed_amount_inr": 340.0,
                        "proposed_recipient_name": "Cafe",
                        "proposed_upi_id": "cafe@paytm",
                        "proposed_note": "Coffee",
                    },
                }
            ]
        )
    )
    with patch("eval.run_eval.GeminiProvider", side_effect=AssertionError("Must not instantiate Gemini")):
        res = await run_evaluation(ds, live_ai=False)

    # Unknown intent yields abstention rather than a fake TN!
    assert res["metrics"]["abstention_count"] == 1
    assert res["metrics"]["confusion_matrix"] == {"tp": 0, "fp": 0, "tn": 0, "fn": 0}
    assert res["metrics"]["raw_rule_outputs"]["mismatch_detected_false"] == 1
    assert res["metrics"]["raw_rule_outputs"]["verdicts"] == {"caution_incomplete": 1}
    assert res["metrics"]["end_to_end_accuracy"] == 0.0
    assert res["metrics"]["prediction_coverage"] == 0.0


def test_metrics_math_failures_uncertainty_and_zero_denominators() -> None:
    expected = [
        ExpectedLabels("S1", "dir", "receive_refund", "incoming", True),
        ExpectedLabels("S2", "dir", "receive_refund", "incoming", True),
        ExpectedLabels("S3", "leg", "pay_merchant", "outgoing", False),
        ExpectedLabels("S4", "leg", "pay_merchant", "outgoing", False),
        ExpectedLabels("S5", "unc", "unknown", "unknown", False, expected_uncertainty=True),
        ExpectedLabels("S6", "unc", "unknown", "unknown", False, expected_uncertainty=True),
    ]
    preds = [
        # TP
        PredictionRecord(
            "S1",
            "success",
            False,
            (),
            True,
            True,
            None,
            100,
            _intent(),
            "receive_refund",
            "incoming",
            True,
            True,
            "mismatch_detected",
            "significant_discrepancy",
        ),
        # Provider error on expected positive (must stay in end-to-end denominators!)
        PredictionRecord(
            "S2",
            "provider_error",
            False,
            (),
            True,
            False,
            {"id": "S2", "code": "AI_TIMEOUT"},
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        ),
        # FP
        PredictionRecord(
            "S3",
            "success",
            False,
            (),
            True,
            True,
            None,
            120,
            _intent(
                action="pay_merchant",
                direction="outgoing",
                risk="high",
                state="significant_discrepancy",
            ),
            "pay_merchant",
            "outgoing",
            True,
            True,
            "mismatch_detected",
            "significant_discrepancy",
        ),
        # TN
        PredictionRecord(
            "S4",
            "success",
            False,
            (),
            True,
            True,
            None,
            110,
            _intent(
                action="pay_merchant",
                direction="outgoing",
                risk="low",
                state="no_discrepancy_detected",
            ),
            "pay_merchant",
            "outgoing",
            False,
            False,
            "no_rule_conflict_detected",
            "no_discrepancy_detected",
        ),
        # Strict abstention (credited!)
        PredictionRecord(
            "S5",
            "abstention",
            False,
            (),
            True,
            True,
            None,
            90,
            _intent(
                action="unknown",
                direction="unknown",
                risk="uncertain",
                state="insufficient_information",
                uncertainty="insufficient",
            ),
            "unknown",
            "unknown",
            False,
            None,
            None,
            None,
        ),
        # Generic verification_recommended ONLY (must NOT be credited as strict abstention!)
        PredictionRecord(
            "S6",
            "success",
            False,
            (),
            True,
            True,
            None,
            95,
            _intent(
                action="pay_merchant",
                direction="outgoing",
                risk="medium",
                state="verification_recommended",
                uncertainty="partial",
            ),
            "pay_merchant",
            "outgoing",
            False,
            None,
            None,
            None,
        ),
    ]
    elig = MetricEligibility(
        discrepancy_ids=frozenset({"S1", "S2", "S3", "S4", "S5", "S6"}),
        action_ids=frozenset({"S1", "S2", "S3", "S4", "S5", "S6"}),
        direction_ids=frozenset({"S1", "S2", "S3", "S4", "S5", "S6"}),
        structured_output_ids=frozenset({"S1", "S2", "S3", "S4", "S5", "S6"}),
        uncertainty_ids=frozenset({"S5", "S6"}),
        redaction_ids=frozenset(),
    )
    report = score_predictions(
        expected,
        preds,
        elig,
        dataset_name="math.json",
        dataset_sha256="deadbeef",
        dataset_total_scenarios=6,
        live_ai=True,
        provider_name="gemini",
        model_name="mock",
    )
    m = report["metrics"]
    assert m["confusion_matrix"] == {"tp": 1, "fp": 1, "tn": 3, "fn": 0}
    assert m["provider_failures"] == 1
    assert m["discrepancy_precision"] == 0.5
    assert m["discrepancy_recall"] == 1.0
    assert m["discrepancy_end_to_end_recall"] == 0.5  # 1 TP / 2 eligible expected positives (S2 failed!)
    assert m["false_positive_rate"] == 0.25  # 1 FP / 4 expected negatives
    assert m["false_negative_rate"] == 0.0
    assert m["prediction_coverage"] == round(5 / 6, 4)
    assert m["successful_response_accuracy"] == round(4 / 5, 4)
    assert m["end_to_end_accuracy"] == round(4 / 6, 4)
    assert m["uncertainty_abstention_strict_count"] == 1
    assert m["uncertainty_abstention_strict_rate"] == 0.5
    assert m["redaction_rate"] is None  # zero denominator -> None


@pytest.mark.asyncio
async def test_quota_exhaustion_tracks_unattempted_scenarios_separately(tmp_path: Path) -> None:
    items = [
        {
            "id": "Q1",
            "category": "direction_discrepancy",
            "language": "en",
            "text": "First prompt",
            "expected_action": "receive_refund",
            "expected_direction": "incoming",
            "expected_mismatch": True,
            "expected_uncertainty": False,
            "expected_redaction": False,
        },
        {
            "id": "Q2",
            "category": "direction_discrepancy",
            "language": "en",
            "text": "Second prompt",
            "expected_action": "receive_refund",
            "expected_direction": "incoming",
            "expected_mismatch": True,
            "expected_uncertainty": False,
            "expected_redaction": False,
        },
    ]
    ds = tmp_path / "quota.json"
    ds.write_text(json.dumps(items))
    provider = _SequenceMockProvider(
        {
            "First prompt": AIProviderError(
                code="AI_QUOTA_EXHAUSTED",
                message="Daily quota reached",
                status_code=429,
                retryable=False,
            )
        }
    )
    res = await run_evaluation(ds, live_ai=True, concurrency=1, ai_provider=provider)
    assert res["attempted_scenarios"] == 1
    assert res["unattempted_quota_scenarios"] == 1
    assert res["metrics"]["provider_failures"] == 1
    assert res["metrics"]["evaluable_discrepancy_scenarios"] == 2
    assert res["metrics"]["end_to_end_accuracy"] == 0.0
    assert res["metrics"]["prediction_coverage"] == 0.0


def test_checkpoint_compatibility_rejects_legacy_and_mismatched_entries() -> None:
    raw = {
        "id": "C1",
        "category": "direction_discrepancy",
        "language": "en",
        "text": "Sample text",
        "expected_action": "receive_refund",
        "expected_direction": "incoming",
        "expected_mismatch": True,
        "expected_uncertainty": False,
        "expected_redaction": False,
    }
    sc, _ = split_scenario(raw)
    valid_entry = {
        "id": "C1",
        "methodology_version": METHODOLOGY_VERSION,
        "prediction_pipeline_version": PREDICTION_PIPELINE_VERSION,
        "dataset_sha256": "ds-hash",
        "input_sha256": scenario_input_hash(sc),
        "provider": "gemini",
        "model": "gemini-3.5-flash-lite",
        "ai_ok": True,
        "extracted": _intent().model_dump(),
    }
    assert is_compatible_checkpoint_entry(
        valid_entry, scenario=sc, dataset_sha256="ds-hash", provider="gemini", model="gemini-3.5-flash-lite"
    )
    # Legacy entry missing metadata
    assert not is_compatible_checkpoint_entry(
        {"id": "C1", "ai_ok": True, "extracted": _intent().model_dump()},
        scenario=sc,
        dataset_sha256="ds-hash",
        provider="gemini",
        model="gemini-3.5-flash-lite",
    )
    # Stale prediction_pipeline_version (e.g. after MASTER 04.3)
    assert not is_compatible_checkpoint_entry(
        {**valid_entry, "prediction_pipeline_version": "old-pipeline"},
        scenario=sc,
        dataset_sha256="ds-hash",
        provider="gemini",
        model="gemini-3.5-flash-lite",
    )
    # Different model or input hash
    assert not is_compatible_checkpoint_entry(
        {**valid_entry, "model": "other-model"},
        scenario=sc,
        dataset_sha256="ds-hash",
        provider="gemini",
        model="gemini-3.5-flash-lite",
    )
    assert not is_compatible_checkpoint_entry(
        {**valid_entry, "input_sha256": "tampered"},
        scenario=sc,
        dataset_sha256="ds-hash",
        provider="gemini",
        model="gemini-3.5-flash-lite",
    )


def test_protected_historical_reports_cannot_be_overwritten() -> None:
    for name in PROTECTED_HISTORICAL_REPORTS:
        with pytest.raises(ValueError, match="protected historical report"):
            assert_not_protected_report(Path("backend/eval") / name)


def test_dataset_integrity_distinguishes_screenshot_text_reuse_from_complete_duplicates() -> None:
    primary = [
        {
            "id": "IMG-1",
            "category": "synthetic_screenshot",
            "language": "en",
            "text": "Inspect attached screenshot.",
            "synthetic_screenshot": True,
            "screenshot_lines": ["Refund INR 2500"],
            "expected_action": "receive_refund",
            "expected_direction": "incoming",
            "expected_mismatch": True,
            "expected_uncertainty": False,
            "expected_redaction": False,
            "proposed_transaction": {
                "proposed_flow_type": "collect_request",
                "proposed_amount_inr": 2500,
                "proposed_upi_id": "a@okaxis",
            },
        },
        {
            "id": "IMG-2",
            "category": "synthetic_screenshot",
            "language": "en",
            "text": "Inspect attached screenshot.",
            "synthetic_screenshot": True,
            "screenshot_lines": ["Coffee INR 340"],
            "expected_action": "pay_merchant",
            "expected_direction": "outgoing",
            "expected_mismatch": False,
            "expected_uncertainty": False,
            "expected_redaction": False,
            "proposed_transaction": {
                "proposed_flow_type": "qr_scan",
                "proposed_amount_inr": 340,
                "proposed_upi_id": "cafe@paytm",
            },
        },
    ]
    held_out = [
        {
            **primary[0],
            "id": "IMG-3",
            "screenshot_lines": ["Prize INR 5000"],
            "proposed_transaction": {
                "proposed_flow_type": "collect_request",
                "proposed_amount_inr": 5000,
                "proposed_upi_id": "a@okaxis",
            },
        }
    ]
    audit = audit_dataset(primary, dataset_name="p.json")
    assert audit["duplicate_complete_inputs"] == []
    assert audit["conflicting_labels_on_complete_duplicates"] == []
    assert len(audit["duplicate_exact_text_groups"]) == 1

    overlap = audit_cross_split_overlap(primary, held_out)
    assert overlap["exact_complete_input_overlap"] == []
    assert len(overlap["partial_overlap"]["shared_normalized_text_only"]) == 1
    assert len(overlap["partial_overlap"]["shared_proposed_upi_ids"]) == 1
