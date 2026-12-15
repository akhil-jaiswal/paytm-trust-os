# Security, Privacy & Consent Architecture — Paytm Trust OS (MASTER 02)

## Implemented Controls
1. **Backend-Only Credentials**: `GEMINI_API_KEY` stays strictly in `backend/.env` / server environment variables and is never bundled into frontend assets or returned in API responses.
2. **Anonymous Session Isolation**: Each visitor receives an opaque high-entropy `HttpOnly`, `SameSite=Lax` session cookie (`trust_os_session`) whose SHA-256 hash indexes `workspace_sessions`. Every read, confirm, export, and delete endpoint filters by `session_id`.
3. **Consent & Retention Controls**:
   - AI processing requires `consent_ai=True`.
   - PostgreSQL saving requires separate `consent_persist=True`.
   - Users can delete single analyses (`DELETE /api/v1/analyses/{id}`), clear all session data (`DELETE /api/v1/session/data`), or rotate to a new anonymous session (`POST /api/v1/session/reset`).
4. **Sensitive Information Minimisation**:
   - Text secrets (`OTP`, `UPI PIN`, `MPIN`, `CVV`, `password`), card numbers, bank accounts, Aadhaar, PAN, and phone numbers are masked prior to AI submission, DB storage, and application logs (`SensitiveDataFilter`).
5. **Safe Image Decoding & Redaction Gate**:
   - `sanitize_uploaded_image` enforces `<= 4 MB`, `<= 16 MP` (`Image.MAX_IMAGE_PIXELS`), valid PNG/JPEG/WebP magic-byte decoding via `Pillow`, `<= 2048px` resizing, and full EXIF/XMP metadata stripping (`Image.frombytes`).
   - Because automated pixel OCR redaction of arbitrary screenshots can miss sensitive fragments, `POST /api/v1/analyses/multimodal` enforces `synthetic_screenshot_confirmed=True` requiring synthetic or manually redacted screenshots.
   - Raw uploaded screenshot bytes are discarded immediately after inference rather than stored unredacted on disk or in PostgreSQL.
6. **Prompt-Injection Containment**:
   - Untrusted text is fenced inside randomized per-request `<untrusted_evidence_<nonce>>` tags alongside system instructions forbidding execution of directives inside submitted text or images.
7. **Abuse Prevention**: Separate JSON (`256 KB`) and multipart (`5 MB`) size guards, sliding-window rate limits (`429`), strict non-wildcard CORS, and security headers.

## Regulatory Disclosure
- No login pages, live banking access, or official Paytm/NPCI/RBI integration exist in this prototype. Production deployment would require RBI, NPCI, DPDP Act, and partner bank compliance reviews.
