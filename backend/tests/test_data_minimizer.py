"""Unit tests for data minimization and log redaction."""

from app.core.logging import redact_log_text
from app.services.data_minimizer import minimize_input_text


def test_redacts_otp_pin_card_pan_aadhaar_and_phone() -> None:
    raw = (
        "My OTP is 492811 and UPI PIN: 1234. Card 4532 1234 5678 9012, "
        "PAN ABCDE1234F, Aadhaar 2345 6789 0123, call +91 9876543210 for INR 2500 refund."
    )
    result = minimize_input_text(raw)

    assert result.redaction_applied is True
    assert "492811" not in result.cleaned_text
    assert "1234" not in result.cleaned_text
    assert "9012" not in result.cleaned_text
    assert "ABCDE1234F" not in result.cleaned_text
    assert "2345 6789 0123" not in result.cleaned_text
    assert "9876543210" not in result.cleaned_text
    assert "2500" in result.cleaned_text
    assert set(result.redacted_fields) >= {
        "otp_or_pin",
        "card_number",
        "aadhaar",
        "pan",
        "phone_number",
    }


def test_preserves_benign_merchant_text_without_false_redaction() -> None:
    raw = "Paying INR 340 at Third Wave Coffee Indiranagar for two filter coffees."
    result = minimize_input_text(raw)

    assert result.redaction_applied is False
    assert result.redacted_fields == []
    assert result.cleaned_text == raw


def test_log_redaction_strips_api_keys_and_bearer_tokens() -> None:
    sample = "Error calling Gemini with key AIzaSyAbcDef1234567890XYZ and Bearer secret_tok_987654"
    masked = redact_log_text(sample)

    assert "AIzaSyAbcDef" not in masked
    assert "secret_tok_987654" not in masked
    assert "[REDACTED_API_KEY]" in masked
    assert "Bearer [REDACTED_TOKEN]" in masked


def test_redacts_verification_codes_and_preserves_currency_amounts() -> None:
    raw = (
        "Paytm KYC Support Alert: Aapka wallet 2 ghante mein block ho jayega. "
        "Turant AnyDesk download karein aur verification code 482190 share karein "
        "ya ₹1,999 verification charge rahul.support99@okaxis par approve karein. "
        "Link: https://paytm-kyc.example/?otp=773311&token=xyz999 and 661122 is your OTP."
    )
    result = minimize_input_text(raw)

    assert result.redaction_applied is True
    assert "482190" not in result.cleaned_text
    assert "773311" not in result.cleaned_text
    assert "xyz999" not in result.cleaned_text
    assert "661122" not in result.cleaned_text
    assert "1,999" in result.cleaned_text
    assert "[REDACTED_SECRET]" in result.cleaned_text
    assert "otp_or_pin" in result.redacted_fields
