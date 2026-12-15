# Payment Intent Firewall — Paytm Trust OS

## Design Principle
Probabilistic AI interprets messy human context; **deterministic code** enforces financial invariants. An AI response can never override a deterministic discrepancy finding.

## Exact Financial Arithmetic
To avoid IEEE-754 floating-point comparison issues (`0.1 + 0.2 != 0.3`), [reconciliation_engine.py](file:///Users/akhiljaiswal/Desktop/paytm-trust-os/backend/app/services/reconciliation_engine.py) converts every monetary value into **integer paise** via `Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) * 100`. Even a ₹0.01 discrepancy is detected deterministically.

## Supported Discrepancy Rules
1. **Direction Mismatch (`DIRECTION_MISMATCH`, `COLLECT_TRAP_PATTERN`)**: Detects when customer expects incoming funds (`receive_refund`, `receive_prize`, `incoming`) or pure verification (`kyc_update`, `account_verification`), yet the proposed UPI flow (`collect_request`, `pay_intent`, `qr_scan`, `mandate`) debits the customer's account.
2. **Amount Mismatch (`AMOUNT_INCONSISTENCY`)**: Compares integer paise between stated intent and proposed transaction; classifies `>= 2x` or `> 10%` variance as `high` severity and smaller variance as `medium`.
3. **Recipient Mismatch (`RECIPIENT_MISMATCH`, `INSTITUTION_VS_PERSONAL_VPA`)**: Compares normalized counterparty tokens against proposed recipient display name and UPI local-part, and flags institutional claims paired with consumer handles (`@okaxis`, `@okicici`, `@ybl`, `@oksbi`). Does **not** claim authoritative bank identity verification.
4. **Purpose Ambiguity (`AMBIGUOUS_PURPOSE`)**: Flags missing, generic (`"test"`, `"ok"`), or unknown financial purpose.
5. **Missing Verification (`MISSING_VERIFICATION_FIELDS`, `MALFORMED_UPI_HANDLE`)**: Flags absent recipient name, missing/malformed UPI handle, or missing amount.
6. **Manipulation Signals (`MANIPULATION_PRESSURE_SIGNAL`)**: Propagates AI-detected urgency, authority impersonation, secrecy/screen-share requests, or remote-access keywords (`AnyDesk`, `TeamViewer`, `RustDesk`).

## Honest Assessment States
- `significant_discrepancy`
- `verification_recommended`
- `insufficient_information`
- `no_discrepancy_detected` — Always accompanied by: *"No discrepancy detected does not mean a payment is verified or safe — always confirm the recipient independently before approving any real payment."*
