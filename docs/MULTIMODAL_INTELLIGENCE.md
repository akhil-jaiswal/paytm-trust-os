# Multimodal Intelligence — Paytm Trust OS

## Supported Modalities (MASTER 02)
1. **Messages & Conversations (`input_mode="text"`)**: Multiline SMS, WhatsApp chats, call transcripts, or described scenarios in English, Hindi (Devanagari), Hinglish, and Kannada.
2. **Screenshots (`input_mode="screenshot"`)**: Drag-and-drop or file-selected PNG, JPEG, and WebP payment prompts up to `4 MB`. Validated via `Pillow` magic-byte verification, dimension capping (`<= 2048px`), and EXIF stripping before multimodal Gemini interpretation (`types.Part.from_bytes`). Requires explicit confirmation that the screenshot is synthetic or manually redacted.
3. **Voice Input (`input_mode="voice_transcript"`)**: Extensible speech interface using browser `SpeechRecognition` / `webkitSpeechRecognition` after explicit user click and microphone permission, surfacing editable transcription with mandatory user confirmation before AI analysis, plus automatic text-transcript fallback when browser speech APIs are unavailable.
4. **Manual Transaction Context (`input_mode="manual"`)**: Structured entry of expected INR amount, direction (`incoming`/`outgoing`/`none`), recipient display name, intended purpose, and contextual notes without requesting UPI PINs or OTPs.

## Multilingual Support
- Supports English (`en`), Hindi (`hi`), Hinglish (`hinglish`), and Kannada (`kn`) for input understanding, plus configurable `response_language` (`auto`, `en`, `hi`, `hinglish`, `kn`) for explanations and verification guidance.
- Tested directly against live `gemini-3.5-flash-lite` requests across English, Hindi, Hinglish, Kannada, and synthetic screenshots.
