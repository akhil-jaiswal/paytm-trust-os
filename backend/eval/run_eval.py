"""Reproducible evaluation runner for Paytm Trust OS (MASTER 04.2 integrity-hardened v1.1).

Enforces strict separation between ScenarioInput (passed to prediction), PredictionRecord
(actual system output with zero expected-label fallbacks), and ExpectedLabels (scoring only).
"""

import argparse
import asyncio
import copy
import hashlib
import io
import json
import math
import statistics
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

from PIL import Image, ImageDraw

from app.core.config import get_settings
from app.schemas.trust import ExtractedFinancialIntent
from app.services.ai_provider import AIProvider, AIProviderError, GeminiProvider
from app.services.data_minimizer import minimize_input_text, sanitize_uploaded_image
from app.services.reconciliation_engine import reconcile_transaction

EVAL_DIR = Path(__file__).resolve().parent

METHODOLOGY_VERSION = "v1.1"
# Bump PREDICTION_PIPELINE_VERSION whenever AI prompts, extraction schemas, or prediction logic change.
PREDICTION_PIPELINE_VERSION = "v1.1-pipeline-7"

INVALID_RESPONSE_ERROR_CODES = frozenset({"AI_EMPTY_RESPONSE", "AI_INVALID_STRUCTURED_OUTPUT"})
PROTECTED_HISTORICAL_REPORTS = frozenset(
    {
        "deterministic_eval_report.json",
        "deterministic_heldout_report.json",
        "live_eval_report.json",
        "live_heldout_report.json",
        "live_audit_smoke_report.json",
    }
)

OutcomeStatus = Literal[
    "success",
    "abstention",
    "provider_error",
    "invalid_response",
    "missing_prediction",
    "unattempted_quota_stop",
    "not_evaluable",
]


@dataclass(frozen=True)
class ScenarioInput:
    """Inputs supplied to the prediction pipeline (must never contain expected labels or category)."""

    id: str
    language: str
    text: str
    synthetic_screenshot: bool = False
    screenshot_lines: tuple[str, ...] = ()
    proposed_transaction: dict | None = None


@dataclass(frozen=True)
class ExpectedLabels:
    """Ground-truth labels accessed exclusively by the scoring stage."""

    id: str
    category: str
    expected_action: str
    expected_direction: str
    expected_mismatch: bool
    expected_uncertainty: bool = False
    expected_redaction: bool = False


@dataclass(frozen=True)
class PredictionRecord:
    """Actual output emitted by the prediction pipeline with zero label leakage."""

    scenario_id: str
    outcome_status: OutcomeStatus
    redaction_applied: bool
    redacted_fields: tuple[str, ...]
    ai_attempted: bool
    ai_ok: bool
    ai_error: dict | None
    latency_ms: int | None
    extracted_intent: ExtractedFinancialIntent | None
    predicted_action: str | None
    predicted_direction: str | None
    predicted_mismatch: bool | None
    raw_reconciliation_mismatch_detected: bool | None
    raw_reconciliation_verdict: str | None
    raw_reconciliation_assessment_state: str | None
    not_evaluable_reason: str | None = None
    checkpoint_reused: bool = False


@dataclass(frozen=True)
class MetricEligibility:
    """Pre-prediction structural eligibility determined independently per metric."""

    discrepancy_ids: frozenset[str]
    action_ids: frozenset[str]
    direction_ids: frozenset[str]
    structured_output_ids: frozenset[str]
    uncertainty_ids: frozenset[str]
    redaction_ids: frozenset[str]


def _sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def scenario_input_hash(scenario: ScenarioInput) -> str:
    """Canonical hash of all ScenarioInput fields (excludes expected labels)."""
    canonical = json.dumps(asdict(scenario), sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return _sha256_text(canonical)


def split_scenario(raw: dict) -> tuple[ScenarioInput, ExpectedLabels]:
    """Separate a raw dataset entry into isolated ScenarioInput and ExpectedLabels."""
    sid = str(raw["id"])
    raw_ptx = raw.get("proposed_transaction")
    ptx_copy = copy.deepcopy(raw_ptx) if isinstance(raw_ptx, dict) else None
    lines = tuple(str(line) for line in (raw.get("screenshot_lines") or ()))

    scenario = ScenarioInput(
        id=sid,
        language=str(raw.get("language", "en")),
        text=str(raw["text"]),
        synthetic_screenshot=bool(raw.get("synthetic_screenshot")),
        screenshot_lines=lines,
        proposed_transaction=ptx_copy,
    )
    expected = ExpectedLabels(
        id=sid,
        category=str(raw["category"]),
        expected_action=str(raw["expected_action"]),
        expected_direction=str(raw["expected_direction"]),
        expected_mismatch=bool(raw["expected_mismatch"]),
        expected_uncertainty=bool(raw.get("expected_uncertainty", False)),
        expected_redaction=bool(raw.get("expected_redaction", False)),
    )
    return scenario, expected


def compute_metric_eligibility(
    scenarios: list[ScenarioInput],
    expected_items: list[ExpectedLabels],
    *,
    live_ai: bool,
) -> MetricEligibility:
    """Compute structural eligibility per metric BEFORE prediction runs."""
    expected_by_id = {e.id: e for e in expected_items}
    discrepancy_ids: set[str] = set()
    action_ids: set[str] = set()
    direction_ids: set[str] = set()
    structured_output_ids: set[str] = set()
    uncertainty_ids: set[str] = set()
    redaction_ids: set[str] = set()

    for sc in scenarios:
        exp = expected_by_id[sc.id]
        if exp.expected_redaction:
            redaction_ids.add(sc.id)
        if live_ai:
            structured_output_ids.add(sc.id)
            action_ids.add(sc.id)
            direction_ids.add(sc.id)
            discrepancy_ids.add(sc.id)
            if exp.expected_uncertainty:
                uncertainty_ids.add(sc.id)
        elif sc.proposed_transaction is not None:
            discrepancy_ids.add(sc.id)

    return MetricEligibility(
        discrepancy_ids=frozenset(discrepancy_ids),
        action_ids=frozenset(action_ids),
        direction_ids=frozenset(direction_ids),
        structured_output_ids=frozenset(structured_output_ids),
        uncertainty_ids=frozenset(uncertainty_ids),
        redaction_ids=frozenset(redaction_ids),
    )


def build_checkpoint_entry(
    *,
    scenario: ScenarioInput,
    dataset_sha256: str,
    provider: str,
    model: str,
    prediction: PredictionRecord,
) -> dict:
    """Serialize a prediction entry with full compatibility metadata."""
    return {
        "id": scenario.id,
        "methodology_version": METHODOLOGY_VERSION,
        "prediction_pipeline_version": PREDICTION_PIPELINE_VERSION,
        "dataset_sha256": dataset_sha256,
        "input_sha256": scenario_input_hash(scenario),
        "provider": provider,
        "model": model,
        "ai_ok": prediction.ai_ok,
        "ai_err": prediction.ai_error,
        "latency_ms": prediction.latency_ms,
        "extracted": prediction.extracted_intent.model_dump() if prediction.extracted_intent else None,
    }


def is_compatible_checkpoint_entry(
    entry: object,
    *,
    scenario: ScenarioInput,
    dataset_sha256: str,
    provider: str,
    model: str,
) -> bool:
    """Accept a cached checkpoint entry only when all compatibility keys match exactly."""
    if not isinstance(entry, dict):
        return False
    expected_keys = {
        "id": scenario.id,
        "methodology_version": METHODOLOGY_VERSION,
        "prediction_pipeline_version": PREDICTION_PIPELINE_VERSION,
        "dataset_sha256": dataset_sha256,
        "input_sha256": scenario_input_hash(scenario),
        "provider": provider,
        "model": model,
    }
    for key, expected_val in expected_keys.items():
        if entry.get(key) != expected_val:
            return False
    return bool(entry.get("ai_ok")) and isinstance(entry.get("extracted"), dict)


def _render_synthetic_screenshot(lines: tuple[str, ...]) -> bytes:
    img = Image.new("RGB", (680, 380), (8, 16, 34))
    draw = ImageDraw.Draw(img)
    draw.rectangle([(18, 18), (662, 362)], outline=(0, 186, 242), width=2)
    y = 42
    for idx, line in enumerate(lines):
        color = (0, 186, 242) if idx == 0 else (247, 250, 252)
        draw.text((38, y), line, fill=color)
        y += 58
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _percentile_95(values: list[int]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, math.ceil(0.95 * len(ordered)) - 1))
    return float(ordered[idx])


def _safe_ratio(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round(numerator / denominator, 4)


def _metric_entry(numerator: int, denominator: int, definition: str) -> dict:
    return {
        "value": _safe_ratio(numerator, denominator),
        "numerator": numerator,
        "denominator": denominator,
        "definition": definition,
    }


def _is_explicit_abstention(extracted: ExtractedFinancialIntent) -> bool:
    """Credit abstention only on explicit unknown/insufficient-information outputs."""
    return (
        extracted.assessment_state == "insufficient_information"
        and extracted.intended_action == "unknown"
        and extracted.intended_direction == "unknown"
    ) or extracted.uncertainty_status == "insufficient"


def assert_not_protected_report(output_path: Path) -> None:
    """Prevent overwriting historical evaluation reports."""
    if output_path.name in PROTECTED_HISTORICAL_REPORTS:
        raise ValueError(
            f"Refusing to overwrite protected historical report '{output_path.name}'. "
            "Write v1.1 reports to a distinct filename."
        )


def _reconcile_without_ai(scenario: ScenarioInput, minimized_text: str) -> PredictionRecord:
    """Run real deterministic reconciliation using only supplied inputs and unknown intent."""
    ptx = scenario.proposed_transaction
    if ptx is None:
        return PredictionRecord(
            scenario_id=scenario.id,
            outcome_status="not_evaluable",
            redaction_applied=False,
            redacted_fields=(),
            ai_attempted=False,
            ai_ok=False,
            ai_error=None,
            latency_ms=None,
            extracted_intent=None,
            predicted_action=None,
            predicted_direction=None,
            predicted_mismatch=None,
            raw_reconciliation_mismatch_detected=None,
            raw_reconciliation_verdict=None,
            raw_reconciliation_assessment_state=None,
            not_evaluable_reason=(
                "No proposed_transaction input supplied and AI extraction is disabled in rules-only mode."
            ),
        )

    outcome = reconcile_transaction(
        intended_action="unknown",
        intended_direction="unknown",
        intended_amount_inr=None,
        intended_recipient=None,
        proposed_flow_type=ptx["proposed_flow_type"],
        proposed_amount_inr=ptx["proposed_amount_inr"],
        proposed_recipient_name=ptx["proposed_recipient_name"],
        proposed_upi_id=ptx["proposed_upi_id"],
        proposed_note=ptx["proposed_note"],
        extracted_intent=None,
        context_notes=minimized_text,
    )
    # Preserve raw production rule outputs verbatim while flagging insufficient-evidence abstention.
    is_insufficient = (
        not outcome.mismatch_detected
        and outcome.overall_verdict == "caution_incomplete"
        and outcome.assessment_state == "insufficient_information"
    )
    return PredictionRecord(
        scenario_id=scenario.id,
        outcome_status="abstention" if is_insufficient else "success",
        redaction_applied=False,
        redacted_fields=(),
        ai_attempted=False,
        ai_ok=False,
        ai_error=None,
        latency_ms=None,
        extracted_intent=None,
        predicted_action=None,
        predicted_direction=None,
        predicted_mismatch=None if is_insufficient else outcome.mismatch_detected,
        raw_reconciliation_mismatch_detected=outcome.mismatch_detected,
        raw_reconciliation_verdict=outcome.overall_verdict,
        raw_reconciliation_assessment_state=outcome.assessment_state,
    )


async def predict_scenario(
    scenario: ScenarioInput,
    *,
    live_ai: bool,
    provider: AIProvider | None = None,
    provider_name: str = "deterministic_only",
    model_name: str = "reconciliation_engine_v2",
    dataset_sha256: str = "",
    cached_entry: dict | None = None,
    quota_stopped: bool = False,
) -> PredictionRecord:
    """Generate a single prediction strictly from ScenarioInput (no ExpectedLabels accepted)."""
    minimized = minimize_input_text(scenario.text)
    redacted_fields = tuple(minimized.redacted_fields)

    if not live_ai:
        base = _reconcile_without_ai(scenario, minimized.cleaned_text)
        return PredictionRecord(
            **{
                **asdict(base),
                "redaction_applied": minimized.redaction_applied,
                "redacted_fields": redacted_fields,
            }
        )

    image_bytes = None
    image_mime = None
    if scenario.synthetic_screenshot and scenario.screenshot_lines:
        raw_png = _render_synthetic_screenshot(scenario.screenshot_lines)
        sanitized = sanitize_uploaded_image(raw_png, declared_mime="image/png")
        image_bytes = sanitized.clean_bytes
        image_mime = sanitized.mime_type

    extracted: ExtractedFinancialIntent | None = None
    ai_ok = False
    ai_err: dict | None = None
    latency_ms: int | None = None
    checkpoint_reused = False
    ai_attempted = True

    if cached_entry is not None and is_compatible_checkpoint_entry(
        cached_entry,
        scenario=scenario,
        dataset_sha256=dataset_sha256,
        provider=provider_name,
        model=model_name,
    ):
        extracted = ExtractedFinancialIntent.model_validate(cached_entry["extracted"])
        ai_ok = True
        latency_ms = cached_entry.get("latency_ms")
        checkpoint_reused = True
    elif quota_stopped:
        return PredictionRecord(
            scenario_id=scenario.id,
            outcome_status="unattempted_quota_stop",
            redaction_applied=minimized.redaction_applied,
            redacted_fields=redacted_fields,
            ai_attempted=False,
            ai_ok=False,
            ai_error={
                "id": scenario.id,
                "code": "AI_QUOTA_EXHAUSTED_SKIPPED",
                "message": "Stopped early to preserve remaining API quota.",
            },
            latency_ms=None,
            extracted_intent=None,
            predicted_action=None,
            predicted_direction=None,
            predicted_mismatch=None,
            raw_reconciliation_mismatch_detected=None,
            raw_reconciliation_verdict=None,
            raw_reconciliation_assessment_state=None,
        )
    elif provider is None:
        return PredictionRecord(
            scenario_id=scenario.id,
            outcome_status="missing_prediction",
            redaction_applied=minimized.redaction_applied,
            redacted_fields=redacted_fields,
            ai_attempted=False,
            ai_ok=False,
            ai_error={"id": scenario.id, "code": "AI_PROVIDER_MISSING", "message": "No AI provider supplied."},
            latency_ms=None,
            extracted_intent=None,
            predicted_action=None,
            predicted_direction=None,
            predicted_mismatch=None,
            raw_reconciliation_mismatch_detected=None,
            raw_reconciliation_verdict=None,
            raw_reconciliation_assessment_state=None,
        )
    else:
        try:
            lang = scenario.language if scenario.language in {"en", "hi", "hinglish", "kn"} else "en"
            res = await provider.analyze_multimodal(
                minimized_text=minimized.cleaned_text,
                image_bytes=image_bytes,
                image_mime=image_mime,
                input_mode="screenshot" if image_bytes else "text",
                channel="text",
                language=lang,  # type: ignore[arg-type]
                response_language="en",
            )
            extracted = res.extracted_intent
            ai_ok = True
            latency_ms = res.latency_ms
        except AIProviderError as exc:
            status: OutcomeStatus = (
                "invalid_response" if exc.code in INVALID_RESPONSE_ERROR_CODES else "provider_error"
            )
            return PredictionRecord(
                scenario_id=scenario.id,
                outcome_status=status,
                redaction_applied=minimized.redaction_applied,
                redacted_fields=redacted_fields,
                ai_attempted=ai_attempted,
                ai_ok=False,
                ai_error={"id": scenario.id, "code": exc.code, "message": exc.message},
                latency_ms=None,
                extracted_intent=None,
                predicted_action=None,
                predicted_direction=None,
                predicted_mismatch=None,
                raw_reconciliation_mismatch_detected=None,
                raw_reconciliation_verdict=None,
                raw_reconciliation_assessment_state=None,
            )

    if extracted is None:
        return PredictionRecord(
            scenario_id=scenario.id,
            outcome_status="missing_prediction",
            redaction_applied=minimized.redaction_applied,
            redacted_fields=redacted_fields,
            ai_attempted=ai_attempted,
            ai_ok=False,
            ai_error=ai_err,
            latency_ms=latency_ms,
            extracted_intent=None,
            predicted_action=None,
            predicted_direction=None,
            predicted_mismatch=None,
            raw_reconciliation_mismatch_detected=None,
            raw_reconciliation_verdict=None,
            raw_reconciliation_assessment_state=None,
            checkpoint_reused=checkpoint_reused,
        )

    raw_mismatch: bool | None = None
    raw_verdict: str | None = None
    raw_state: str | None = None
    ptx = scenario.proposed_transaction
    if ptx is not None:
        outcome = reconcile_transaction(
            intended_action=extracted.intended_action,
            intended_direction=extracted.intended_direction,
            intended_amount_inr=extracted.stated_amount_inr,
            intended_recipient=extracted.stated_counterparty,
            proposed_flow_type=ptx["proposed_flow_type"],
            proposed_amount_inr=ptx["proposed_amount_inr"],
            proposed_recipient_name=ptx["proposed_recipient_name"],
            proposed_upi_id=ptx["proposed_upi_id"],
            proposed_note=ptx["proposed_note"],
            extracted_intent=extracted,
            context_notes=minimized.cleaned_text,
        )
        raw_mismatch = outcome.mismatch_detected
        raw_verdict = outcome.overall_verdict
        raw_state = outcome.assessment_state
        predicted_mismatch = outcome.mismatch_detected or extracted.assessment_state == "significant_discrepancy"
    else:
        predicted_mismatch = (
            extracted.assessment_state == "significant_discrepancy" or extracted.risk_level == "high"
        )

    outcome_status: OutcomeStatus = "abstention" if _is_explicit_abstention(extracted) else "success"
    return PredictionRecord(
        scenario_id=scenario.id,
        outcome_status=outcome_status,
        redaction_applied=minimized.redaction_applied,
        redacted_fields=redacted_fields,
        ai_attempted=ai_attempted,
        ai_ok=ai_ok,
        ai_error=ai_err,
        latency_ms=latency_ms,
        extracted_intent=extracted,
        predicted_action=extracted.intended_action,
        predicted_direction=extracted.intended_direction,
        predicted_mismatch=predicted_mismatch,
        raw_reconciliation_mismatch_detected=raw_mismatch,
        raw_reconciliation_verdict=raw_verdict,
        raw_reconciliation_assessment_state=raw_state,
        checkpoint_reused=checkpoint_reused,
    )


def score_predictions(
    expected_items: list[ExpectedLabels],
    predictions: list[PredictionRecord],
    eligibility: MetricEligibility,
    *,
    dataset_name: str,
    dataset_sha256: str,
    dataset_total_scenarios: int,
    live_ai: bool,
    provider_name: str,
    model_name: str,
) -> dict:
    """Compare PredictionRecords against ExpectedLabels and compute honest metrics."""
    pred_by_id = {p.scenario_id: p for p in predictions}
    total = len(expected_items)
    attempted = sum(1 for p in predictions if p.outcome_status != "unattempted_quota_stop")
    unattempted_quota = sum(1 for p in predictions if p.outcome_status == "unattempted_quota_stop")

    provider_failures = sum(1 for p in predictions if p.outcome_status == "provider_error")
    invalid_responses = sum(1 for p in predictions if p.outcome_status == "invalid_response")
    missing_predictions = sum(1 for p in predictions if p.outcome_status == "missing_prediction")
    abstention_count = sum(1 for p in predictions if p.outcome_status == "abstention")
    not_evaluable_discrepancy = total - len(eligibility.discrepancy_ids)

    tp = fp = tn = fn = 0
    abstained_pos_expected = 0
    abstained_neg_expected = 0
    raw_rule_positive = 0
    raw_rule_negative = 0
    raw_verdicts: dict[str, int] = {}

    action_correct = 0
    action_successful = 0
    direction_correct = 0
    direction_successful = 0
    structured_valid = 0
    uncertainty_strict_correct = 0
    uncertainty_successful = 0
    redaction_passed = 0
    latencies_ms: list[int] = []
    ai_errors: list[dict] = []
    per_category: dict[str, dict] = {}
    checkpoints_reused = 0

    for exp in expected_items:
        pred = pred_by_id[exp.id]
        cat_bucket = per_category.setdefault(
            exp.category,
            {
                "total": 0,
                "discrepancy_eligible": 0,
                "decisive_predictions": 0,
                "abstentions": 0,
                "not_evaluable": 0,
                "provider_or_invalid_errors": 0,
                "missing_or_unattempted": 0,
                "tp": 0,
                "fp": 0,
                "tn": 0,
                "fn": 0,
            },
        )
        cat_bucket["total"] += 1

        if pred.checkpoint_reused:
            checkpoints_reused += 1
        if pred.ai_error and pred.outcome_status != "unattempted_quota_stop":
            ai_errors.append(pred.ai_error)
        if pred.ai_ok and pred.latency_ms is not None:
            latencies_ms.append(pred.latency_ms)

        if exp.id in eligibility.redaction_ids and pred.redaction_applied:
            redaction_passed += 1

        if exp.id in eligibility.structured_output_ids and pred.ai_ok and pred.extracted_intent is not None:
            structured_valid += 1

        if exp.id in eligibility.action_ids and pred.predicted_action is not None:
            action_successful += 1
            if pred.predicted_action == exp.expected_action:
                action_correct += 1

        if exp.id in eligibility.direction_ids and pred.predicted_direction is not None:
            direction_successful += 1
            if pred.predicted_direction == exp.expected_direction:
                direction_correct += 1

        if exp.id in eligibility.uncertainty_ids and pred.extracted_intent is not None:
            uncertainty_successful += 1
            if _is_explicit_abstention(pred.extracted_intent):
                uncertainty_strict_correct += 1

        if exp.id not in eligibility.discrepancy_ids:
            cat_bucket["not_evaluable"] += 1
            continue

        cat_bucket["discrepancy_eligible"] += 1

        if pred.raw_reconciliation_mismatch_detected is not None:
            if pred.raw_reconciliation_mismatch_detected:
                raw_rule_positive += 1
            else:
                raw_rule_negative += 1
            v = pred.raw_reconciliation_verdict or "unknown"
            raw_verdicts[v] = raw_verdicts.get(v, 0) + 1

        if pred.outcome_status in {"provider_error", "invalid_response"}:
            cat_bucket["provider_or_invalid_errors"] += 1
            continue
        if pred.outcome_status in {"missing_prediction", "unattempted_quota_stop"}:
            cat_bucket["missing_or_unattempted"] += 1
            continue

        if pred.predicted_mismatch is None:
            cat_bucket["abstentions"] += 1
            if exp.expected_mismatch:
                abstained_pos_expected += 1
            else:
                abstained_neg_expected += 1
            continue

        cat_bucket["decisive_predictions"] += 1
        if exp.expected_mismatch and pred.predicted_mismatch:
            tp += 1
            cat_bucket["tp"] += 1
        elif not exp.expected_mismatch and not pred.predicted_mismatch:
            tn += 1
            cat_bucket["tn"] += 1
        elif not exp.expected_mismatch and pred.predicted_mismatch:
            fp += 1
            cat_bucket["fp"] += 1
        else:
            fn += 1
            cat_bucket["fn"] += 1

    discrepancy_eligible = len(eligibility.discrepancy_ids)
    decisive_count = tp + fp + tn + fn
    expected_pos_eligible = sum(
        1 for e in expected_items if e.id in eligibility.discrepancy_ids and e.expected_mismatch
    )
    successful_predictions = sum(1 for p in predictions if p.outcome_status in {"success", "abstention"})
    correct_predictions = tp + tn
    incorrect_predictions = fp + fn

    unsupported_metrics: list[dict] = []
    if not live_ai:
        unsupported_metrics.extend(
            [
                {
                    "metric": "structured_output_validity_rate",
                    "reason": "AI extraction disabled in deterministic_only mode.",
                },
                {
                    "metric": "action_extraction_accuracy",
                    "reason": "Deterministic engine does not extract user intent action from free text.",
                },
                {
                    "metric": "payment_direction_accuracy",
                    "reason": "Deterministic engine does not infer intended payment direction from free text.",
                },
                {
                    "metric": "uncertainty_abstention_strict_rate",
                    "reason": (
                        "No AI extraction performed; deterministic unknown-intent abstentions "
                        "are tracked separately."
                    ),
                },
                {
                    "metric": "amount_discrepancy_intent_comparison",
                    "reason": "Existing datasets lack independent intended_amount_inr input fields.",
                },
                {
                    "metric": "screenshot_content_interpretation",
                    "reason": "Deterministic engine cannot read attached synthetic screenshot images.",
                },
            ]
        )

    metric_denominators = {
        "prediction_coverage": _metric_entry(
            decisive_count,
            discrepancy_eligible,
            (
                "Decisive discrepancy predictions (TP+FP+TN+FN) divided by structurally eligible "
                "discrepancy scenarios."
            ),
        ),
        "discrepancy_precision": _metric_entry(
            tp,
            tp + fp,
            "True positives divided by all decisive positive predictions (TP+FP).",
        ),
        "discrepancy_recall": _metric_entry(
            tp,
            tp + fn,
            "True positives divided by decisive expected-positive scenarios (TP+FN).",
        ),
        "discrepancy_end_to_end_recall": _metric_entry(
            tp,
            expected_pos_eligible,
            (
                "True positives divided by all structurally eligible expected-positive scenarios "
                "(includes abstentions and failures)."
            ),
        ),
        "false_positive_rate": _metric_entry(
            fp,
            fp + tn,
            "False positives divided by decisive expected-negative scenarios (FP+TN).",
        ),
        "false_negative_rate": _metric_entry(
            fn,
            tp + fn,
            "False negatives divided by decisive expected-positive scenarios (TP+FN).",
        ),
        "successful_response_accuracy": _metric_entry(
            correct_predictions,
            decisive_count,
            "Correct decisive discrepancy predictions (TP+TN) divided by decisive predictions (TP+FP+TN+FN).",
        ),
        "end_to_end_accuracy": _metric_entry(
            correct_predictions,
            discrepancy_eligible,
            (
                "Discrepancy classification end-to-end accuracy: (TP+TN) divided by structurally "
                "eligible discrepancy scenarios (includes provider errors, invalid responses, "
                "missing predictions, unattempted quota stops, and insufficient-evidence abstentions)."
            ),
        ),
        "structured_output_validity_rate": _metric_entry(
            structured_valid,
            len(eligibility.structured_output_ids),
            "Valid structured AI outputs divided by scenarios eligible for AI extraction.",
        ),
        "action_accuracy_successful": _metric_entry(
            action_correct,
            action_successful,
            "Exact action matches divided by scenarios with non-null predicted action.",
        ),
        "action_accuracy_end_to_end": _metric_entry(
            action_correct,
            len(eligibility.action_ids),
            "Exact action matches divided by all scenarios eligible for action extraction.",
        ),
        "direction_accuracy_successful": _metric_entry(
            direction_correct,
            direction_successful,
            "Exact payment direction matches divided by scenarios with non-null predicted direction.",
        ),
        "direction_accuracy_end_to_end": _metric_entry(
            direction_correct,
            len(eligibility.direction_ids),
            "Exact payment direction matches divided by all scenarios eligible for direction extraction.",
        ),
        "uncertainty_abstention_strict_rate": _metric_entry(
            uncertainty_strict_correct,
            len(eligibility.uncertainty_ids),
            (
                "Explicit unknown/insufficient-information abstentions divided by all "
                "expected_uncertainty scenarios eligible for AI extraction (generic "
                "verification_recommended alone is not credited)."
            ),
        ),
        "uncertainty_abstention_successful_rate": _metric_entry(
            uncertainty_strict_correct,
            uncertainty_successful,
            (
                "Explicit unknown/insufficient-information abstentions divided by successful "
                "AI responses on expected_uncertainty scenarios."
            ),
        ),
        "redaction_rate": _metric_entry(
            redaction_passed,
            len(eligibility.redaction_ids),
            "Scenarios where minimize_input_text redacted sensitive data divided by expected_redaction scenarios.",
        ),
    }

    return {
        "methodology_version": METHODOLOGY_VERSION,
        "prediction_pipeline_version": PREDICTION_PIPELINE_VERSION,
        "dataset": dataset_name,
        "dataset_sha256": dataset_sha256,
        "dataset_total_scenarios": dataset_total_scenarios,
        "total_scenarios": total,
        "attempted_scenarios": attempted,
        "unattempted_quota_scenarios": unattempted_quota,
        "live_ai_enabled": live_ai,
        "provider": provider_name,
        "model": model_name,
        "checkpoints_reused": checkpoints_reused,
        "executed_at_unix": int(time.time()),
        "metrics": {
            "evaluable_discrepancy_scenarios": discrepancy_eligible,
            "not_evaluable_discrepancy_scenarios": not_evaluable_discrepancy,
            "successful_predictions": successful_predictions,
            "decisive_discrepancy_predictions": decisive_count,
            "abstention_count": abstention_count,
            "abstained_expected_positive": abstained_pos_expected,
            "abstained_expected_negative": abstained_neg_expected,
            "correct_predictions": correct_predictions,
            "incorrect_predictions": incorrect_predictions,
            "provider_failures": provider_failures,
            "invalid_responses": invalid_responses,
            "missing_predictions": missing_predictions,
            "unattempted_quota_scenarios": unattempted_quota,
            "prediction_coverage": metric_denominators["prediction_coverage"]["value"],
            "discrepancy_precision": metric_denominators["discrepancy_precision"]["value"],
            "discrepancy_recall": metric_denominators["discrepancy_recall"]["value"],
            "discrepancy_end_to_end_recall": metric_denominators["discrepancy_end_to_end_recall"]["value"],
            "false_positive_rate": metric_denominators["false_positive_rate"]["value"],
            "false_negative_rate": metric_denominators["false_negative_rate"]["value"],
            "successful_response_accuracy": metric_denominators["successful_response_accuracy"]["value"],
            "end_to_end_accuracy": metric_denominators["end_to_end_accuracy"]["value"],
            "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
            "raw_rule_outputs": {
                "mismatch_detected_true": raw_rule_positive,
                "mismatch_detected_false": raw_rule_negative,
                "verdicts": dict(sorted(raw_verdicts.items())),
            },
            "ai_valid_structured_outputs": structured_valid,
            "structured_output_validity_rate": metric_denominators["structured_output_validity_rate"]["value"],
            "action_accuracy_successful": metric_denominators["action_accuracy_successful"]["value"],
            "action_accuracy_end_to_end": metric_denominators["action_accuracy_end_to_end"]["value"],
            "direction_accuracy_successful": metric_denominators["direction_accuracy_successful"]["value"],
            "direction_accuracy_end_to_end": metric_denominators["direction_accuracy_end_to_end"]["value"],
            "uncertainty_expected_count": len(eligibility.uncertainty_ids),
            "uncertainty_abstention_strict_count": uncertainty_strict_correct,
            "uncertainty_abstention_strict_rate": metric_denominators["uncertainty_abstention_strict_rate"][
                "value"
            ],
            "redaction_checked": len(eligibility.redaction_ids),
            "redaction_passed": redaction_passed,
            "redaction_rate": metric_denominators["redaction_rate"]["value"],
            "avg_latency_ms": round(statistics.mean(latencies_ms), 1) if latencies_ms else None,
            "p95_latency_ms": _percentile_95(latencies_ms),
        },
        "metric_denominators": metric_denominators,
        "eligible_scenario_ids": {
            "discrepancy": sorted(eligibility.discrepancy_ids),
            "action": sorted(eligibility.action_ids),
            "direction": sorted(eligibility.direction_ids),
            "structured_output": sorted(eligibility.structured_output_ids),
            "uncertainty": sorted(eligibility.uncertainty_ids),
            "redaction": sorted(eligibility.redaction_ids),
        },
        "unsupported_metrics": unsupported_metrics,
        "limitations": [
            (
                "Existing datasets lack independent intended_action, intended_direction, "
                "intended_amount_inr, and intended_recipient input fields."
            ),
            (
                "In deterministic_only mode, unknown intent returning caution_incomplete/"
                "insufficient_information is recorded as an abstention rather than credited "
                "as a true negative."
            ),
            "Synthetic benchmark results do not constitute real-world fraud-prevention efficacy claims.",
        ],
        "per_category": per_category,
        "ai_errors_sample": ai_errors[:10],
    }


def select_scenarios_by_ids(raw_scenarios: list[dict], selected_ids: list[str]) -> list[dict]:
    """Filter scenarios explicitly by ID, rejecting duplicates and unknown IDs."""
    cleaned_ids = [sid.strip() for sid in selected_ids if sid.strip()]
    if not cleaned_ids:
        raise ValueError("--ids must include at least one non-empty scenario ID.")
    if len(cleaned_ids) != len(set(cleaned_ids)):
        seen: set[str] = set()
        dups: list[str] = []
        for sid in cleaned_ids:
            if sid in seen and sid not in dups:
                dups.append(sid)
            seen.add(sid)
        raise ValueError(f"Duplicate scenario IDs in --ids: {', '.join(dups)}")

    by_id = {str(item["id"]): item for item in raw_scenarios}
    unknown = [sid for sid in cleaned_ids if sid not in by_id]
    if unknown:
        raise ValueError(f"Unknown scenario IDs in --ids: {', '.join(unknown)}")
    return [by_id[sid] for sid in cleaned_ids]


async def run_evaluation(
    dataset_path: Path,
    *,
    live_ai: bool,
    live_limit: int | None = None,
    selected_ids: list[str] | None = None,
    concurrency: int = 1,
    pace_seconds: float = 0.0,
    checkpoint_path: Path | None = None,
    ai_provider: AIProvider | None = None,
) -> dict:
    """Execute evaluation cleanly separating ScenarioInput, PredictionRecord, and ExpectedLabels."""
    raw_bytes = dataset_path.read_text(encoding="utf-8")
    dataset_sha256 = _sha256_text(raw_bytes)
    raw_scenarios = json.loads(raw_bytes)
    dataset_total = len(raw_scenarios)
    if selected_ids is not None:
        raw_scenarios = select_scenarios_by_ids(raw_scenarios, selected_ids)
    if live_limit is not None:
        raw_scenarios = raw_scenarios[:live_limit]

    pairs = [split_scenario(raw) for raw in raw_scenarios]
    scenario_inputs = [pair[0] for pair in pairs]
    expected_items = [pair[1] for pair in pairs]
    eligibility = compute_metric_eligibility(scenario_inputs, expected_items, live_ai=live_ai)

    if live_ai:
        settings = get_settings()
        provider = ai_provider if ai_provider is not None else GeminiProvider(settings)
        provider_name = settings.ai_provider
        model_name = settings.gemini_model
    else:
        provider = None
        provider_name = "deterministic_only"
        model_name = "reconciliation_engine_v2"

    cached_by_id: dict[str, dict] = {}
    if live_ai and checkpoint_path and checkpoint_path.exists():
        for line in checkpoint_path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            try:
                entry = json.loads(stripped)
            except json.JSONDecodeError:
                continue
            if isinstance(entry, dict) and isinstance(entry.get("id"), str):
                cached_by_id[entry["id"]] = entry

    sem = asyncio.Semaphore(max(1, concurrency))
    checkpoint_lock = asyncio.Lock()
    quota_exhausted_flag = False

    async def _run_one(sc: ScenarioInput) -> PredictionRecord:
        nonlocal quota_exhausted_flag
        cached = cached_by_id.get(sc.id)
        if not live_ai:
            return await predict_scenario(
                sc,
                live_ai=False,
                provider_name=provider_name,
                model_name=model_name,
                dataset_sha256=dataset_sha256,
            )

        if cached is not None and is_compatible_checkpoint_entry(
            cached,
            scenario=sc,
            dataset_sha256=dataset_sha256,
            provider=provider_name,
            model=model_name,
        ):
            return await predict_scenario(
                sc,
                live_ai=True,
                provider=None,
                provider_name=provider_name,
                model_name=model_name,
                dataset_sha256=dataset_sha256,
                cached_entry=cached,
            )

        async with sem:
            pred = await predict_scenario(
                sc,
                live_ai=True,
                provider=provider,
                provider_name=provider_name,
                model_name=model_name,
                dataset_sha256=dataset_sha256,
                cached_entry=None,
                quota_stopped=quota_exhausted_flag,
            )
            if pred.ai_error and pred.ai_error.get("code") == "AI_QUOTA_EXHAUSTED":
                quota_exhausted_flag = True
            if checkpoint_path and pred.ai_ok and pred.extracted_intent is not None:
                async with checkpoint_lock:
                    checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
                    entry = build_checkpoint_entry(
                        scenario=sc,
                        dataset_sha256=dataset_sha256,
                        provider=provider_name,
                        model=model_name,
                        prediction=pred,
                    )
                    with checkpoint_path.open("a", encoding="utf-8") as fh:
                        fh.write(json.dumps(entry) + "\n")
            if pace_seconds > 0 and pred.ai_attempted and not quota_exhausted_flag:
                await asyncio.sleep(pace_seconds)
            return pred

    predictions = list(await asyncio.gather(*(_run_one(sc) for sc in scenario_inputs)))
    return score_predictions(
        expected_items,
        predictions,
        eligibility,
        dataset_name=dataset_path.name,
        dataset_sha256=dataset_sha256,
        dataset_total_scenarios=dataset_total,
        live_ai=live_ai,
        provider_name=provider_name,
        model_name=model_name,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Paytm Trust OS evaluation suite (v1.1).")
    parser.add_argument("--dataset", default=str(EVAL_DIR / "eval_dataset.json"))
    parser.add_argument(
        "--live", action="store_true", help="Execute live Gemini API calls (defaults to 20 limit unless --all)"
    )
    parser.add_argument(
        "--all", action="store_true", help="Run all scenarios when --live is set (disables 20-scenario quota cap)"
    )
    parser.add_argument("--limit", type=int, default=None, help="Limit number of scenarios")
    parser.add_argument(
        "--ids",
        default=None,
        help="Comma-separated explicit scenario IDs to evaluate (rejects duplicates/unknown IDs)",
    )
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--pace", type=float, default=2.0, help="Seconds to wait between live requests")
    parser.add_argument(
        "--checkpoint", default=None, help="Optional JSONL checkpoint file to resume/save completed live results"
    )
    parser.add_argument("--out", default=str(EVAL_DIR / "latest_eval_report_v1_1.json"))
    args = parser.parse_args()

    out_path = Path(args.out)
    assert_not_protected_report(out_path)

    selected_ids = [s for s in args.ids.split(",")] if args.ids is not None else None
    effective_limit = args.limit
    if args.live and effective_limit is None and not args.all:
        effective_limit = 20

    default_ckpt = Path(f"{out_path}.checkpoint.jsonl") if args.live else None
    ckpt_path = Path(args.checkpoint) if args.checkpoint else default_ckpt

    result = asyncio.run(
        run_evaluation(
            Path(args.dataset),
            live_ai=args.live,
            live_limit=effective_limit,
            selected_ids=selected_ids,
            concurrency=args.concurrency,
            pace_seconds=args.pace,
            checkpoint_path=ckpt_path,
        )
    )
    out_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
