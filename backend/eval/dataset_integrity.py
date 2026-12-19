"""Read-only dataset integrity audit distinguishing text-only overlap from full multimodal duplicates."""

import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

EVAL_DIR = Path(__file__).resolve().parent

REQUIRED_FIELDS = frozenset(
    {
        "id",
        "category",
        "language",
        "text",
        "expected_action",
        "expected_direction",
        "expected_mismatch",
        "expected_uncertainty",
        "expected_redaction",
    }
)
VALID_ACTIONS = frozenset(
    {
        "pay_merchant",
        "receive_payment",
        "receive_refund",
        "receive_prize",
        "kyc_update",
        "peer_transfer",
        "account_verification",
        "unknown",
    }
)
VALID_DIRECTIONS = frozenset({"outgoing", "incoming", "none", "unknown"})
VALID_LANGUAGES = frozenset({"en", "hi", "hinglish", "kn"})
INTENDED_INPUT_FIELDS = ("intended_action", "intended_direction", "intended_amount_inr", "intended_recipient")


def normalize_unicode_text(value: str) -> str:
    """Normalize whitespace and punctuation while preserving letters/marks across all scripts."""
    nfkc = unicodedata.normalize("NFKC", value).casefold()
    kept_chars = [ch if (unicodedata.category(ch)[0] in {"L", "M", "N"} or ch.isspace()) else " " for ch in nfkc]
    return re.sub(r"\s+", " ", "".join(kept_chars)).strip()


def complete_input_fingerprint(item: dict) -> str:
    """Canonical SHA-256 fingerprint across all supplied input modalities (excludes expected labels)."""
    ptx = item.get("proposed_transaction")
    canonical = {
        "language": item.get("language"),
        "normalized_text": normalize_unicode_text(str(item.get("text", ""))),
        "synthetic_screenshot": bool(item.get("synthetic_screenshot")),
        "screenshot_lines": [normalize_unicode_text(str(line)) for line in (item.get("screenshot_lines") or [])],
        "proposed_transaction": ptx if isinstance(ptx, dict) else None,
    }
    raw = json.dumps(canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _label_tuple(item: dict) -> tuple:
    return (
        item.get("expected_action"),
        item.get("expected_direction"),
        bool(item.get("expected_mismatch")),
        bool(item.get("expected_uncertainty")),
        bool(item.get("expected_redaction")),
    )


def audit_dataset(scenarios: list[dict], *, dataset_name: str) -> dict:
    """Inspect a single dataset split without modifying it."""
    ids = Counter(str(item.get("id")) for item in scenarios)
    duplicate_ids = sorted(k for k, v in ids.items() if v > 1)

    exact_text_groups: dict[str, list[dict]] = defaultdict(list)
    norm_text_groups: dict[str, list[dict]] = defaultdict(list)
    complete_input_groups: dict[str, list[dict]] = defaultdict(list)

    missing_fields: list[dict] = []
    invalid_labels: list[dict] = []
    missing_ptx_by_category: Counter[str] = Counter()
    present_ptx_count = 0
    intended_field_presence = {field: 0 for field in INTENDED_INPUT_FIELDS}

    for item in scenarios:
        sid = str(item.get("id", "<missing>"))
        missing = sorted(REQUIRED_FIELDS - set(item.keys()))
        if missing:
            missing_fields.append({"id": sid, "missing": missing})

        if item.get("expected_action") not in VALID_ACTIONS:
            invalid_labels.append({"id": sid, "field": "expected_action", "value": item.get("expected_action")})
        if item.get("expected_direction") not in VALID_DIRECTIONS:
            invalid_labels.append(
                {"id": sid, "field": "expected_direction", "value": item.get("expected_direction")}
            )
        if item.get("language") not in VALID_LANGUAGES:
            invalid_labels.append({"id": sid, "field": "language", "value": item.get("language")})

        if item.get("proposed_transaction") is None:
            missing_ptx_by_category[str(item.get("category", "unknown"))] += 1
        else:
            present_ptx_count += 1

        for field in INTENDED_INPUT_FIELDS:
            if item.get(field) is not None:
                intended_field_presence[field] += 1

        text = str(item.get("text", ""))
        exact_text_groups[text].append(item)
        norm_text_groups[normalize_unicode_text(text)].append(item)
        complete_input_groups[complete_input_fingerprint(item)].append(item)

    duplicate_complete_inputs = [
        {"fingerprint": fp, "ids": [str(x["id"]) for x in grp]}
        for fp, grp in complete_input_groups.items()
        if len(grp) > 1
    ]
    conflicting_labels_on_complete_duplicates = [
        {
            "fingerprint": fp,
            "ids": [str(x["id"]) for x in grp],
            "distinct_labels": sorted({str(_label_tuple(x)) for x in grp}),
        }
        for fp, grp in complete_input_groups.items()
        if len(grp) > 1 and len({_label_tuple(x) for x in grp}) > 1
    ]

    duplicate_text_only_groups = []
    for text, grp in exact_text_groups.items():
        if len(grp) <= 1:
            continue
        distinct_fingerprints = {complete_input_fingerprint(x) for x in grp}
        duplicate_text_only_groups.append(
            {
                "text": text,
                "ids": [str(x["id"]) for x in grp],
                "distinct_complete_inputs": len(distinct_fingerprints),
                "has_screenshot_modality": any(bool(x.get("synthetic_screenshot")) for x in grp),
                "note": (
                    "Shared prompt text paired with distinct screenshot contents (not duplicate complete inputs)."
                    if len(distinct_fingerprints) == len(grp)
                    else "Contains identical complete inputs."
                ),
            }
        )

    duplicate_norm_text_groups = [
        {"normalized_text": norm, "ids": [str(x["id"]) for x in grp]}
        for norm, grp in norm_text_groups.items()
        if len(grp) > 1
    ]

    return {
        "dataset": dataset_name,
        "scenario_count": len(scenarios),
        "duplicate_ids": duplicate_ids,
        "duplicate_complete_inputs": duplicate_complete_inputs,
        "conflicting_labels_on_complete_duplicates": conflicting_labels_on_complete_duplicates,
        "duplicate_exact_text_groups": duplicate_text_only_groups,
        "duplicate_normalized_text_groups": duplicate_norm_text_groups,
        "missing_required_fields": missing_fields,
        "invalid_labels": invalid_labels,
        "proposed_transaction_present": present_ptx_count,
        "proposed_transaction_missing": len(scenarios) - present_ptx_count,
        "proposed_transaction_missing_by_category": dict(sorted(missing_ptx_by_category.items())),
        "independent_intended_input_fields_present": intended_field_presence,
    }


def audit_cross_split_overlap(primary: list[dict], held_out: list[dict]) -> dict:
    """Distinguish exact complete-input cross-split overlap from partial modality/field overlap."""
    p_ids = {str(x["id"]) for x in primary}
    h_ids = {str(x["id"]) for x in held_out}

    p_fp: dict[str, list[str]] = defaultdict(list)
    h_fp: dict[str, list[str]] = defaultdict(list)
    p_text: dict[str, list[str]] = defaultdict(list)
    h_text: dict[str, list[str]] = defaultdict(list)
    p_vpa: dict[str, list[str]] = defaultdict(list)
    h_vpa: dict[str, list[str]] = defaultdict(list)
    p_ptx_sig: dict[tuple, list[str]] = defaultdict(list)
    h_ptx_sig: dict[tuple, list[str]] = defaultdict(list)

    for item in primary:
        sid = str(item["id"])
        p_fp[complete_input_fingerprint(item)].append(sid)
        p_text[normalize_unicode_text(str(item.get("text", "")))].append(sid)
        ptx = item.get("proposed_transaction")
        if isinstance(ptx, dict):
            vpa = ptx.get("proposed_upi_id")
            if vpa:
                p_vpa[str(vpa).lower()].append(sid)
            p_ptx_sig[(ptx.get("proposed_flow_type"), ptx.get("proposed_amount_inr"), str(vpa).lower())].append(
                sid
            )

    for item in held_out:
        sid = str(item["id"])
        h_fp[complete_input_fingerprint(item)].append(sid)
        h_text[normalize_unicode_text(str(item.get("text", "")))].append(sid)
        ptx = item.get("proposed_transaction")
        if isinstance(ptx, dict):
            vpa = ptx.get("proposed_upi_id")
            if vpa:
                h_vpa[str(vpa).lower()].append(sid)
            h_ptx_sig[(ptx.get("proposed_flow_type"), ptx.get("proposed_amount_inr"), str(vpa).lower())].append(
                sid
            )

    shared_complete = [
        {"fingerprint": fp, "primary_ids": p_fp[fp], "held_out_ids": h_fp[fp]}
        for fp in sorted(set(p_fp) & set(h_fp))
    ]
    shared_text_only = [
        {
            "normalized_text": txt,
            "primary_ids": p_text[txt],
            "held_out_ids": h_text[txt],
            "note": "Text matches, verify screenshot/transaction modalities separately.",
        }
        for txt in sorted(set(p_text) & set(h_text))
    ]
    shared_vpas = [
        {"upi_id": vpa, "primary_ids": p_vpa[vpa], "held_out_ids": h_vpa[vpa]}
        for vpa in sorted(set(p_vpa) & set(h_vpa))
    ]
    shared_ptx_tuples = [
        {
            "flow_type": sig[0],
            "amount_inr": sig[1],
            "upi_id": sig[2],
            "primary_ids": p_ptx_sig[sig],
            "held_out_ids": h_ptx_sig[sig],
        }
        for sig in sorted(set(p_ptx_sig) & set(h_ptx_sig), key=str)
    ]

    return {
        "shared_ids": sorted(p_ids & h_ids),
        "exact_complete_input_overlap": shared_complete,
        "partial_overlap": {
            "shared_normalized_text_only": shared_text_only,
            "shared_proposed_upi_ids": shared_vpas,
            "shared_proposed_tx_tuples": shared_ptx_tuples,
        },
    }


def build_integrity_report(primary_path: Path, held_out_path: Path) -> dict:
    primary = json.loads(primary_path.read_text(encoding="utf-8"))
    held_out = json.loads(held_out_path.read_text(encoding="utf-8"))
    return {
        "audit_version": "v1.1",
        "primary_dataset": audit_dataset(primary, dataset_name=primary_path.name),
        "held_out_dataset": audit_dataset(held_out, dataset_name=held_out_path.name),
        "cross_split_overlap": audit_cross_split_overlap(primary, held_out),
    }


def main() -> None:
    report = build_integrity_report(EVAL_DIR / "eval_dataset.json", EVAL_DIR / "held_out_dataset.json")
    out_path = EVAL_DIR / "dataset_integrity_report_v1_1.json"
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
