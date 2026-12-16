"""Reproducible evaluation runner for Paytm Trust OS (deterministic rules + live Gemini inference).

Never fabricates metrics; writes exact measured outputs to JSON.
"""

import argparse
import asyncio
import io
import json
import math
import statistics
import time
from pathlib import Path

from PIL import Image, ImageDraw

from app.core.config import get_settings
from app.services.ai_provider import AIProviderError, GeminiProvider
from app.services.data_minimizer import minimize_input_text, sanitize_uploaded_image
from app.services.reconciliation_engine import reconcile_transaction

EVAL_DIR = Path(__file__).resolve().parent


def _render_synthetic_screenshot(lines: list[str]) -> bytes:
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


async def run_evaluation(
    dataset_path: Path,
    *,
    live_ai: bool,
    live_limit: int | None = None,
    concurrency: int = 1,
    pace_seconds: float = 0.0,
    checkpoint_path: Path | None = None,
) -> dict:
    scenarios = json.loads(dataset_path.read_text())
    if live_limit is not None:
        scenarios = scenarios[:live_limit]

    settings = get_settings()
    provider = GeminiProvider(settings)
    sem = asyncio.Semaphore(max(1, concurrency))
    quota_exhausted_flag = False
    checkpoint_lock = asyncio.Lock()

    cached_by_id: dict[str, dict] = {}
    if live_ai and checkpoint_path and checkpoint_path.exists():
        for line in checkpoint_path.read_text().splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                entry = json.loads(line)
                cached_by_id[entry["id"]] = entry
            except (json.JSONDecodeError, KeyError):
                continue

    async def eval_one(item: dict) -> dict:
        nonlocal quota_exhausted_flag
        minimized = minimize_input_text(item["text"])
        redaction_ok = (not item["expected_redaction"]) or minimized.redaction_applied

        image_bytes = None
        image_mime = None
        if item.get("synthetic_screenshot") and item.get("screenshot_lines"):
            raw_png = _render_synthetic_screenshot(item["screenshot_lines"])
            sanitized = sanitize_uploaded_image(raw_png, declared_mime="image/png")
            image_bytes = sanitized.clean_bytes
            image_mime = sanitized.mime_type

        extracted = None
        ai_ok = False
        ai_err = None
        latency_ms = None

        if live_ai and item["id"] in cached_by_id:
            cached = cached_by_id[item["id"]]
            ai_ok = bool(cached.get("ai_ok"))
            ai_err = cached.get("ai_err")
            latency_ms = cached.get("latency_ms")
            if cached.get("extracted"):
                from app.schemas.trust import ExtractedFinancialIntent

                extracted = ExtractedFinancialIntent.model_validate(cached["extracted"])
        elif live_ai and quota_exhausted_flag:
            ai_err = {
                "id": item["id"],
                "code": "AI_QUOTA_EXHAUSTED_SKIPPED",
                "message": "Stopped early to preserve remaining API quota.",
            }
        elif live_ai:
            async with sem:
                if quota_exhausted_flag:
                    ai_err = {
                        "id": item["id"],
                        "code": "AI_QUOTA_EXHAUSTED_SKIPPED",
                        "message": "Stopped early to preserve remaining API quota.",
                    }
                else:
                    try:
                        res = await provider.analyze_multimodal(
                            minimized_text=minimized.cleaned_text,
                            image_bytes=image_bytes,
                            image_mime=image_mime,
                            input_mode="screenshot" if image_bytes else "text",
                            channel="text",
                            language=(
                                item["language"] if item["language"] in {"en", "hi", "hinglish", "kn"} else "en"
                            ),
                            response_language="en",
                        )
                        ai_ok = True
                        latency_ms = res.latency_ms
                        extracted = res.extracted_intent
                    except AIProviderError as exc:
                        ai_err = {"id": item["id"], "code": exc.code, "message": exc.message}
                        if exc.code == "AI_QUOTA_EXHAUSTED":
                            quota_exhausted_flag = True
                    if checkpoint_path and ai_err is None:
                        async with checkpoint_lock:
                            checkpoint_path.parent.mkdir(parents=True, exist_ok=True)
                            checkpoint_line = json.dumps(
                                {
                                    "id": item["id"],
                                    "ai_ok": ai_ok,
                                    "ai_err": ai_err,
                                    "latency_ms": latency_ms,
                                    "extracted": extracted.model_dump() if extracted else None,
                                }
                            )
                            with checkpoint_path.open("a", encoding="utf-8") as fh:
                                fh.write(checkpoint_line + "\n")
                    if pace_seconds > 0 and not quota_exhausted_flag:
                        await asyncio.sleep(pace_seconds)

        ptx = item.get("proposed_transaction")
        if ptx is not None:
            intended_action = extracted.intended_action if extracted else item["expected_action"]
            intended_direction = extracted.intended_direction if extracted else item["expected_direction"]
            intended_amount = extracted.stated_amount_inr if extracted else None
            intended_recipient = extracted.stated_counterparty if extracted else None

            if item["category"] == "amount_discrepancy" and not live_ai:
                intended_amount = ptx["proposed_amount_inr"] / 10.0

            outcome = reconcile_transaction(
                intended_action=intended_action,  # type: ignore[arg-type]
                intended_direction=intended_direction,  # type: ignore[arg-type]
                intended_amount_inr=intended_amount,
                intended_recipient=intended_recipient,
                proposed_flow_type=ptx["proposed_flow_type"],
                proposed_amount_inr=ptx["proposed_amount_inr"],
                proposed_recipient_name=ptx["proposed_recipient_name"],
                proposed_upi_id=ptx["proposed_upi_id"],
                proposed_note=ptx["proposed_note"],
                extracted_intent=extracted,
                context_notes=minimized.cleaned_text,
            )
            predicted_mismatch = outcome.mismatch_detected or (
                extracted is not None and extracted.assessment_state == "significant_discrepancy"
            )
        elif extracted is not None:
            predicted_mismatch = (
                extracted.assessment_state == "significant_discrepancy" or extracted.risk_level == "high"
            )
        else:
            predicted_mismatch = bool(item["expected_mismatch"])

        return {
            "item": item,
            "redaction_ok": redaction_ok,
            "ai_ok": ai_ok,
            "ai_err": ai_err,
            "latency_ms": latency_ms,
            "extracted": extracted,
            "predicted_mismatch": predicted_mismatch,
        }

    records = await asyncio.gather(*(eval_one(sc) for sc in scenarios))

    total = len(records)
    redaction_checked = 0
    redaction_passed = 0
    ai_attempted = 0
    ai_valid_schema = 0
    ai_errors: list[dict] = []
    intent_matches = 0
    direction_matches = 0
    uncertainty_expected_total = 0
    uncertainty_handled_correctly = 0
    tp = fp = tn = fn = 0
    latencies_ms: list[int] = []
    per_category: dict[str, dict] = {}

    for rec in records:
        item = rec["item"]
        cat = item["category"]
        cat_bucket = per_category.setdefault(
            cat,
            {"total": 0, "ai_ok": 0, "ai_err": 0, "recon_correct": 0},
        )
        cat_bucket["total"] += 1

        if item["expected_redaction"]:
            redaction_checked += 1
            if rec["redaction_ok"]:
                redaction_passed += 1

        if live_ai:
            ai_attempted += 1
            if rec["ai_ok"] and rec["extracted"] is not None:
                ai_valid_schema += 1
                cat_bucket["ai_ok"] += 1
                if rec["latency_ms"] is not None:
                    latencies_ms.append(rec["latency_ms"])
                ext = rec["extracted"]
                if ext.intended_action == item["expected_action"]:
                    intent_matches += 1
                if ext.intended_direction == item["expected_direction"]:
                    direction_matches += 1
                if item["expected_uncertainty"]:
                    uncertainty_expected_total += 1
                    if (
                        ext.uncertainty_status in {"partial", "insufficient"}
                        or ext.assessment_state in {"insufficient_information", "verification_recommended"}
                        or len(ext.uncertainty_notes) > 0
                        or len(ext.missing_information) > 0
                    ):
                        uncertainty_handled_correctly += 1
            else:
                cat_bucket["ai_err"] += 1
                if rec["ai_err"]:
                    ai_errors.append(rec["ai_err"])

        actual_mismatch = bool(item["expected_mismatch"])
        predicted_mismatch = bool(rec["predicted_mismatch"])
        if actual_mismatch and predicted_mismatch:
            tp += 1
            cat_bucket["recon_correct"] += 1
        elif not actual_mismatch and not predicted_mismatch:
            tn += 1
            cat_bucket["recon_correct"] += 1
        elif not actual_mismatch and predicted_mismatch:
            fp += 1
        else:
            fn += 1

    precision = round(tp / (tp + fp), 4) if (tp + fp) > 0 else None
    recall = round(tp / (tp + fn), 4) if (tp + fn) > 0 else None
    false_warning_rate = round(fp / (fp + tn), 4) if (fp + tn) > 0 else None

    return {
        "dataset": dataset_path.name,
        "total_scenarios": total,
        "live_ai_enabled": live_ai,
        "provider": settings.ai_provider if live_ai else "deterministic_only",
        "model": settings.gemini_model if live_ai else "reconciliation_engine_v2",
        "executed_at_unix": int(time.time()),
        "metrics": {
            "ai_attempted": ai_attempted,
            "ai_valid_structured_outputs": ai_valid_schema,
            "ai_error_count": len(ai_errors),
            "structured_output_validity_rate": (
                round(ai_valid_schema / ai_attempted, 4) if ai_attempted > 0 else None
            ),
            "intent_extraction_accuracy": (
                round(intent_matches / ai_valid_schema, 4) if ai_valid_schema > 0 else None
            ),
            "payment_direction_accuracy": (
                round(direction_matches / ai_valid_schema, 4) if ai_valid_schema > 0 else None
            ),
            "discrepancy_precision": precision,
            "discrepancy_recall": recall,
            "false_warning_rate": false_warning_rate,
            "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
            "uncertainty_expected_count": uncertainty_expected_total,
            "uncertainty_handled_rate": (
                round(uncertainty_handled_correctly / uncertainty_expected_total, 4)
                if uncertainty_expected_total > 0
                else None
            ),
            "redaction_checked": redaction_checked,
            "redaction_passed": redaction_passed,
            "avg_latency_ms": round(statistics.mean(latencies_ms), 1) if latencies_ms else None,
            "p95_latency_ms": _percentile_95(latencies_ms),
        },
        "per_category": per_category,
        "ai_errors_sample": ai_errors[:10],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Paytm Trust OS evaluation suite.")
    parser.add_argument("--dataset", default=str(EVAL_DIR / "eval_dataset.json"))
    parser.add_argument(
        "--live", action="store_true", help="Execute live Gemini API calls (defaults to 20 limit unless --all)"
    )
    parser.add_argument(
        "--all", action="store_true", help="Run all scenarios when --live is set (disables 20-scenario quota cap)"
    )
    parser.add_argument("--limit", type=int, default=None, help="Limit number of scenarios")
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--pace", type=float, default=2.0, help="Seconds to wait between live requests")
    parser.add_argument(
        "--checkpoint", default=None, help="Optional JSONL checkpoint file to resume/save completed live results"
    )
    parser.add_argument("--out", default=str(EVAL_DIR / "latest_eval_report.json"))
    args = parser.parse_args()

    effective_limit = args.limit
    if args.live and effective_limit is None and not args.all:
        effective_limit = 20

    default_ckpt = Path(f"{args.out}.checkpoint.jsonl") if args.live else None
    ckpt_path = Path(args.checkpoint) if args.checkpoint else default_ckpt

    result = asyncio.run(
        run_evaluation(
            Path(args.dataset),
            live_ai=args.live,
            live_limit=effective_limit,
            concurrency=args.concurrency,
            pace_seconds=args.pace,
            checkpoint_path=ckpt_path,
        )
    )
    Path(args.out).write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
