"""MASTER 02 tests for multimodal uploads, image sanitization, confirmation, and stateless preview."""

import io

from PIL import Image

from app.api.deps import get_ai_provider
from app.main import app
from app.schemas.trust import (
    ChannelType,
    ExtractedFinancialIntent,
    InputMode,
    LanguageCode,
    ResponseLanguage,
    TokenUsage,
)
from app.services.ai_provider import AIAnalysisResult
from app.services.data_minimizer import ImageValidationError, sanitize_uploaded_image


class FakeMultimodalAIProvider:
    async def analyze_text(self, **kwargs) -> AIAnalysisResult:  # type: ignore[no-untyped-def]
        return await self.analyze_multimodal(
            minimized_text=kwargs["minimized_text"],
            image_bytes=None,
            image_mime=None,
            input_mode="text",
            channel=kwargs["channel"],
            language=kwargs["language"],
            response_language="auto",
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
        has_img = image_bytes is not None
        return AIAnalysisResult(
            provider="gemini",
            model="gemini-3.5-flash-lite",
            latency_ms=215,
            token_usage=TokenUsage(input_tokens=320, output_tokens=140, total_tokens=460),
            extracted_intent=ExtractedFinancialIntent(
                intended_action="receive_refund",
                intended_direction="incoming",
                claimed_purpose="Refund via UPI Collect screenshot",
                expected_outcome="Receive INR 2,500 refund",
                stated_amount_inr=2500.0,
                stated_counterparty="Vikram S.",
                stated_upi_id="vikram.pay91@okaxis",
                detected_language="en",
                urgency_pressure_detected=True,
                authority_impersonation_detected=False,
                secrecy_or_screen_share_detected=False,
                observed_facts=[
                    "Screenshot attached" if has_img else "Text message provided",
                    "Collect request amount INR 2,500",
                ],
                ai_interpretations=["Message claims refund while prompting outgoing UPI approval."],
                manipulation_tactics=["Urgency deadline"],
                supporting_evidence_quotes=["Approve collect request to receive refund"],
                missing_information=["Verified merchant invoice"],
                uncertainty_notes=["Sender identity not independently verified"],
                uncertainty_status="partial",
                confidence_score=0.9,
                risk_level="high",
                assessment_state="significant_discrepancy",
                verification_guidance=["Do not enter UPI PIN to receive money."],
                summary="High-risk collect trap detected from multimodal evidence.",
            ),
        )


def _make_png_bytes(with_exif: bool = False) -> bytes:
    img = Image.new("RGB", (320, 200), (10, 20, 40))
    buf = io.BytesIO()
    if with_exif:
        exif = Image.Exif()
        exif[0x010F] = "SecretPhoneManufacturer"
        img.save(buf, format="JPEG", exif=exif)
    else:
        img.save(buf, format="PNG")
    return buf.getvalue()


def test_sanitize_uploaded_image_strips_exif_and_rejects_corrupt_files() -> None:
    jpeg_bytes = _make_png_bytes(with_exif=True)
    clean = sanitize_uploaded_image(jpeg_bytes, declared_mime="image/jpeg")
    assert clean.mime_type == "image/jpeg"
    with Image.open(io.BytesIO(clean.clean_bytes)) as reloaded:
        assert len(reloaded.getexif()) == 0

    try:
        sanitize_uploaded_image(b"not-a-real-image", declared_mime="image/png")
        raise AssertionError("Expected ImageValidationError for invalid image bytes")
    except ImageValidationError as exc:
        assert exc.code == "INVALID_IMAGE"
        assert exc.status_code == 400


def test_multimodal_upload_requires_synthetic_confirmation_and_persists_cleanly(client_factory) -> None:
    client = client_factory()
    app.dependency_overrides[get_ai_provider] = lambda: FakeMultimodalAIProvider()
    png = _make_png_bytes()

    # Missing redaction confirmation -> 400
    unconfirmed = client.post(
        "/api/v1/analyses/multimodal",
        data={"consent_ai": "true", "synthetic_screenshot_confirmed": "false", "text": "Synthetic check"},
        files={"screenshot": ("sample.png", png, "image/png")},
    )
    assert unconfirmed.status_code == 400
    assert unconfirmed.json()["error"]["code"] == "SCREENSHOT_REDACTION_CONFIRMATION_REQUIRED"

    # Confirmed synthetic screenshot + proposed tx -> 201 with enriched alert & timings
    ok = client.post(
        "/api/v1/analyses/multimodal",
        data={
            "consent_ai": "true",
            "consent_persist": "true",
            "synthetic_screenshot_confirmed": "true",
            "input_mode": "screenshot",
            "language": "en",
            "response_language": "en",
            "text": "Uploaded synthetic UPI collect screenshot",
            "proposed_transaction_json": (
                '{"proposed_flow_type":"collect_request","proposed_amount_inr":2500,'
                '"proposed_recipient_name":"Vikram S.","proposed_upi_id":"vikram.pay91@okaxis",'
                '"proposed_note":"Refund"}'
            ),
        },
        files={"screenshot": ("sample.png", png, "image/png")},
    )
    assert ok.status_code == 201
    body = ok.json()
    assert body["has_image"] is True
    assert body["image_mime_type"] == "image/png"
    assert body["assessment_state"] == "significant_discrepancy"
    assert body["token_usage"]["total_tokens"] == 460
    assert body["stage_timings_ms"]["ai_inference_ms"] == 215
    assert body["reconciliation"]["mismatch_detected"] is True

    # Confirm user details in Evidence workspace
    confirm_resp = client.patch(
        f"/api/v1/analyses/{body['id']}/confirm",
        json={"confirmed_direction": "incoming", "confirmed_amount_inr": 2500.0, "user_notes": "Confirmed test"},
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["user_confirmed_details"]["user_notes"] == "Confirmed test"

    alerts = client.get("/api/v1/alerts").json()
    assert len(alerts) == 1
    assert alerts[0]["discrepancy_category"] == "direction_mismatch"
    assert alerts[0]["evidence_reference"] is not None


def test_stateless_reconciliation_evaluate_does_not_change_dashboard_stats(client_factory) -> None:
    client = client_factory()
    eval_resp = client.post(
        "/api/v1/reconciliations/evaluate",
        json={
            "intended_action": "receive_refund",
            "intended_direction": "incoming",
            "intended_amount_inr": 2500,
            "intended_recipient": "Buyer",
            "proposed_flow_type": "collect_request",
            "proposed_amount_inr": 2500,
            "proposed_recipient_name": "Vikram",
            "proposed_upi_id": "vikram@okaxis",
            "proposed_note": "Refund",
        },
    )
    assert eval_resp.status_code == 200
    assert eval_resp.json()["id"] is None
    assert eval_resp.json()["mismatch_detected"] is True
    assert eval_resp.json()["assessment_state"] == "significant_discrepancy"

    stats = client.get("/api/v1/dashboard/stats").json()
    assert stats["intent_mismatches"] == 0
    assert stats["total_reconciliations"] == 0
