"""Modular pipeline orchestrator separating minimization, AI extraction, reconciliation, and timing."""

import time
from dataclasses import dataclass

from app.schemas.trust import (
    AssessmentState,
    ChannelType,
    InputMode,
    LanguageCode,
    ProposedTransactionInput,
    ResponseLanguage,
    StageTimings,
)
from app.services.ai_provider import AIAnalysisResult, AIProvider
from app.services.data_minimizer import (
    MinimizedInput,
    SanitizedImage,
    minimize_input_text,
    sanitize_uploaded_image,
)
from app.services.reconciliation_engine import ReconciliationOutcome, reconcile_transaction


@dataclass(frozen=True)
class PipelineExecutionOutput:
    """Complete output of the Trust OS multimodal intelligence pipeline."""

    minimized_text: MinimizedInput
    sanitized_image: SanitizedImage | None
    ai_result: AIAnalysisResult
    reconciliation_outcome: ReconciliationOutcome | None
    assessment_state: AssessmentState
    is_flagged: bool
    stage_timings: StageTimings


def compute_combined_assessment_state(
    *,
    intent_state: AssessmentState,
    risk_level: str,
    uncertainty_status: str,
    reconciliation: ReconciliationOutcome | None,
) -> AssessmentState:
    """Determine final evidence-based assessment state under deterministic firewall authority.

    When reconciliation ran, HOLD (`significant_discrepancy`) requires a deterministic finding
    inside reconciliation. An uncorroborated high-risk AI classification prevents SAFE by
    elevating to CAUTION (`verification_recommended`) without directly forcing HOLD.
    """
    ai_serious = intent_state == "significant_discrepancy" or risk_level == "high"
    ai_verification = intent_state == "verification_recommended" or risk_level == "medium"
    ai_insufficient = (
        intent_state == "insufficient_information"
        or risk_level == "uncertain"
        or uncertainty_status == "insufficient"
    )

    if reconciliation is not None:
        if reconciliation.assessment_state == "significant_discrepancy":
            return "significant_discrepancy"
        if reconciliation.assessment_state == "insufficient_information":
            return "insufficient_information"
        if reconciliation.assessment_state == "verification_recommended":
            return "verification_recommended"
        # Reconciliation found no rule conflict; AI signals still prevent an unconditional SAFE.
        if ai_insufficient:
            return "insufficient_information"
        if ai_serious or ai_verification or uncertainty_status == "partial":
            return "verification_recommended"
        return "no_discrepancy_detected"

    if ai_serious:
        return "significant_discrepancy"
    if ai_insufficient:
        return "insufficient_information"
    if ai_verification or uncertainty_status == "partial":
        return "verification_recommended"
    return "no_discrepancy_detected"


async def execute_trust_pipeline(
    *,
    ai_provider: AIProvider,
    raw_text: str,
    image_bytes: bytes | None,
    image_mime: str | None,
    max_image_bytes: int,
    input_mode: InputMode,
    channel: ChannelType,
    language: LanguageCode,
    response_language: ResponseLanguage,
    proposed_transaction: ProposedTransactionInput | None,
) -> PipelineExecutionOutput:
    """Execute: minimization -> multimodal AI extraction -> deterministic reconciliation -> assessment."""
    t_total_start = time.perf_counter()

    t_min_start = time.perf_counter()
    minimized = (
        minimize_input_text(raw_text)
        if raw_text.strip()
        else MinimizedInput("", "[Screenshot Evidence]", False, [])
    )
    sanitized_image = (
        sanitize_uploaded_image(image_bytes, declared_mime=image_mime, max_bytes=max_image_bytes)
        if image_bytes is not None
        else None
    )
    minimization_ms = max(1, int((time.perf_counter() - t_min_start) * 1000))

    if hasattr(ai_provider, "analyze_multimodal"):
        ai_result = await ai_provider.analyze_multimodal(
            minimized_text=minimized.cleaned_text or None,
            image_bytes=sanitized_image.clean_bytes if sanitized_image else None,
            image_mime=sanitized_image.mime_type if sanitized_image else None,
            input_mode=input_mode,
            channel=channel,
            language=language,
            response_language=response_language,
        )
    else:
        ai_result = await ai_provider.analyze_text(
            minimized_text=minimized.cleaned_text,
            channel=channel,
            language=language,
        )

    intent = ai_result.extracted_intent
    sanitized_intent = intent.model_copy(
        update={
            "claimed_purpose": minimize_input_text(intent.claimed_purpose, max_excerpt_chars=300).cleaned_text,
            "expected_outcome": (
                minimize_input_text(intent.expected_outcome, max_excerpt_chars=300).cleaned_text
                if intent.expected_outcome
                else None
            ),
            "observed_facts": [
                minimize_input_text(item, max_excerpt_chars=240).cleaned_text for item in intent.observed_facts
            ],
            "ai_interpretations": [
                minimize_input_text(item, max_excerpt_chars=240).cleaned_text for item in intent.ai_interpretations
            ],
            "supporting_evidence_quotes": [
                minimize_input_text(item, max_excerpt_chars=240).cleaned_text
                for item in intent.supporting_evidence_quotes
            ],
            "verification_guidance": [
                minimize_input_text(item, max_excerpt_chars=240).cleaned_text
                for item in intent.verification_guidance
            ],
            "summary": minimize_input_text(intent.summary, max_excerpt_chars=600).cleaned_text,
        }
    )
    ai_result = AIAnalysisResult(
        provider=ai_result.provider,
        model=ai_result.model,
        latency_ms=ai_result.latency_ms,
        extracted_intent=sanitized_intent,
        token_usage=ai_result.token_usage,
    )
    intent = sanitized_intent

    t_recon_start = time.perf_counter()
    recon_outcome: ReconciliationOutcome | None = None
    if proposed_transaction is not None:
        recon_outcome = reconcile_transaction(
            intended_action=intent.intended_action,
            intended_direction=intent.intended_direction,
            intended_amount_inr=intent.stated_amount_inr,
            intended_recipient=intent.stated_counterparty,
            proposed_flow_type=proposed_transaction.proposed_flow_type,
            proposed_amount_inr=proposed_transaction.proposed_amount_inr,
            proposed_recipient_name=proposed_transaction.proposed_recipient_name,
            proposed_upi_id=proposed_transaction.proposed_upi_id,
            proposed_note=proposed_transaction.proposed_note,
            extracted_intent=intent,
            context_notes=minimized.cleaned_text,
        )
    reconciliation_ms = max(0, int((time.perf_counter() - t_recon_start) * 1000))

    final_state = compute_combined_assessment_state(
        intent_state=intent.assessment_state,
        risk_level=intent.risk_level,
        uncertainty_status=intent.uncertainty_status,
        reconciliation=recon_outcome,
    )

    is_flagged = (
        final_state in {"significant_discrepancy", "verification_recommended"}
        or intent.risk_level in {"high", "medium"}
        or any(
            [
                intent.urgency_pressure_detected,
                intent.authority_impersonation_detected,
                intent.secrecy_or_screen_share_detected,
            ]
        )
    )

    total_ms = max(1, int((time.perf_counter() - t_total_start) * 1000))
    timings = StageTimings(
        validation_ms=1,
        minimization_ms=minimization_ms,
        ai_inference_ms=ai_result.latency_ms,
        reconciliation_ms=reconciliation_ms,
        total_ms=total_ms,
    )

    return PipelineExecutionOutput(
        minimized_text=minimized,
        sanitized_image=sanitized_image,
        ai_result=ai_result,
        reconciliation_outcome=recon_outcome,
        assessment_state=final_state,
        is_flagged=is_flagged,
        stage_timings=timings,
    )
