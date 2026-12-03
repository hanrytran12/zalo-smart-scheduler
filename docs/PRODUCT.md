# Product Specification — zalo-smart-scheduler (V1)

> Approved V1 Scope (Rev 3) for `zalo-smart-scheduler` governed by Antigravity Harness V2.

## 1. Overview & Target Users
- **Product**: Pure Manifest V3 Google Chrome Extension (BYOK, local-first, zero backend server in V1).
- **Target Users**: Individuals and small teams exchanging Vietnamese schedule messages on Zalo Web (`https://chat.zalo.me`) who manage personal events in Google Calendar.
- **Core Goal**: Detect scheduling intent from opted-in chats (or explicit user text selection / manual input), extract structured event fields via Gemini API, and let the user confirm and save to their personal Google Calendar in 1 click without accidental or duplicate bookings.

## 2. Extraction Entry Points (3 Authoritative Sources)
1. **Automatic Detection (`automatic`)**: Observes newly arriving messages in explicitly opted-in Zalo Web chats after the user grants data-processing consent; filtered locally before calling Gemini.
2. **Context Menu (`context_menu`)**: Right-click `"Tạo lịch từ đoạn bôi đen"` on `chat.zalo.me`; bypasses chat opt-in and local intent filter while keeping consent and mandatory redaction.
3. **Manual Input Failsafe (`manual_input`)**: Text box inside the Extension Popup (`<= 1,500` chars) with session draft recovery when the Popup closes; works even if Zalo DOM selectors change.

## 3. Core User Journey & Confirmation Rules
- Automatic Detection is **OFF by default** until the user reviews the data-processing disclosure and grants explicit consent (revocable in 1 click).
- **Provider Privacy (`P0-08`)**: BYOK is **not** local processing; redacted text is sent to Google Gemini API. Per Gemini API Additional Terms, personal/confidential conversations must not be sent to Unpaid Services (Free Tier is restricted to synthetic or terms-compliant data); Paid Services are recommended for real chats.
- **1-Click Confirmation (`P0-10`)**: Gemini never calls Google Calendar directly. Every suggestion appears in a Shadow DOM floating card (or Popup for manual input) with editable title/date/time, bounded queue (`<= 5`, `1 / N`), disabled Save on incomplete `ambiguous` drafts, and a Google Calendar Template URL fallback when OAuth is unavailable.

## 4. Key Non-Functional Targets & Constraints
- **Local Pre-Filter**: `< 10ms` per message; zero Gemini calls for irrelevant chat; sliding context window `<= 5` messages and `<= 1,500` chars strictly scoped to a single `chatId`.
- **Mandatory Redaction**: Always-on (non-disableable) redaction of OTP codes, explicit credentials/tokens, and 9–19 digit account/card numbers across all 3 sources.
- **Performance Target vs. CI Gate**: Gemini p95 `< 3s` is a **Runtime Performance Target** (not a hard CI gate). Network timeouts: `10s`/Gemini attempt (`<= 2` attempts, `18s` wall-clock cap), `8s`/Calendar call.
- **Confidence Calibration**: Initial display threshold `confidence >= 0.65` is a heuristic calibrated via synthetic golden evaluation; default duration `60m` is user-configurable (`15–480m`), timezone defaults to browser timezone (fallback `Asia/Ho_Chi_Minh`).

## 5. Explicitly Out of Scope (V2+)
- Backend proxy server, Agent Loop / Multi-Agent / RAG / Agent Frameworks in app runtime.
- Microsoft Edge / Firefox support, Zalo Desktop/Mobile/OA webhooks, zero-click auto-create.
- Adding attendees, two-way calendar sync/edits, recurring `RRULE` schedules, free-busy conflict checks, and public Google OAuth Verification (`> 100` users).

## 6. Delivery Model (8-Feature Acyclic Roadmap)
Tracked in `feature_list.json` (`schemaVersion: "2.0.0"`): `initial-setup` -> `domain-contracts` -> (`local-prefilter`, `gemini-extractor`, `calendar-client`) -> `zalo-dom-observer` -> `extension-runtime` -> `e2e-hardening`. Every feature requires `plans/<feature-id>.md`, P0 security/idempotency/functional tests, and independent Evaluator `PASS` via `npx harness gate`.
