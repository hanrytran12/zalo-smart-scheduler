# Product Specification — zalo-smart-scheduler

> Current product behavior and constraints for `zalo-smart-scheduler` (MV3 Chrome Extension).

## 1. Overview & Target Users
- **Product**: Pure Manifest V3 Google Chrome Extension (BYOK, local-first, zero backend server).
- **Target Users**: Individuals and small teams exchanging Vietnamese schedule messages on Zalo Web (`https://chat.zalo.me`) who manage personal events in Google Calendar.
- **Core Goal**: Detect scheduling intent from opted-in chats (or explicit right-click text selection), extract structured event fields via Gemini API, and let the user confirm and save, update, or cancel events in Google Calendar without accidental or duplicate bookings.

## 2. Active Extraction Entry Points
1. **Automatic Detection (`automatic`)**: Observes newly arriving messages in explicitly opted-in Zalo Web chats after the user grants data-processing consent; filtered locally before calling Gemini.
2. **Context Menu (`context_menu`)**: Right-click `"Tạo lịch từ đoạn bôi đen"` on `chat.zalo.me`; bypasses chat opt-in and local intent filter while keeping consent and mandatory redaction.

## 3. Core User Journey & Confirmation Rules
- Automatic Detection is **OFF by default** until the user reviews the data-processing disclosure and grants explicit consent (revocable in 1 click).
- **Provider Privacy (`P0-08`)**: BYOK is **not** local processing; redacted text is sent to Google Gemini API. Per Gemini API Additional Terms, personal/confidential conversations must not be sent to Unpaid Services (Free Tier is restricted to synthetic or terms-compliant data); Paid Services are recommended for real chats.
- **Human-in-the-Loop Confirmation (`P0-10`)**: Gemini never mutates Google Calendar directly. Every suggestion appears in a closed Shadow DOM floating card with editable title/date/time/location, bounded queue (`<= 5`, `1 / N`), disabled Save on incomplete `ambiguous` drafts, explicit confirmation for creating (`POST`), updating (`PATCH`), or cancelling (`DELETE`) extension-tracked events, and a Google Calendar Template URL fallback when OAuth is unavailable.

## 4. Key Non-Functional Targets & Constraints
- **Local Pre-Filter**: `< 10ms` per message; zero Gemini calls for irrelevant chat; sliding context window strictly scoped by conversation identity.
- **Mandatory Redaction**: Always-on (non-disableable) redaction of OTP codes, explicit credentials/tokens, and 9–19 digit account/card numbers across all extraction paths.
- **Performance Target vs. CI Gate**: Gemini p95 `< 3s` is a **Runtime Performance Target** (not a hard CI gate). Network timeouts: `10s`/Gemini attempt (`<= 2` attempts, `18s` wall-clock cap), `8s`/Calendar call.
- **Confidence Calibration**: Initial display threshold `confidence >= 0.65` is a heuristic; default duration `60m` is user-configurable (`15–480m`), timezone defaults to browser timezone (fallback `Asia/Ho_Chi_Minh`).

## 5. Explicitly Out of Scope
- Backend proxy server, Agent Loop / Multi-Agent / RAG / Vector DB frameworks in app runtime.
- Microsoft Edge / Firefox support, unofficial Zalo API integrations, zero-click auto-create.
- Adding attendees, background two-way calendar sync, recurring `RRULE` schedules, free-busy conflict checks, and public Google OAuth Verification (`> 100` users).

## 6. Roadmap
See `docs/ROADMAP.md` for upcoming reliability, AI intelligence, and ingestion research tasks (`F11`–`F17`, backlog `F18`–`F20`).
