# Zalo Smart Scheduler (MV3 Chrome Extension)

Local-first Google Chrome Manifest V3 extension that detects Vietnamese scheduling intent in opted-in `https://chat.zalo.me` conversations, redacts sensitive secrets locally, extracts structured event drafts via user-supplied Gemini API key (BYOK), and creates, updates, or deletes user-confirmed Google Calendar events idempotently.

## Key Architecture & Privacy Guarantees
- **Pure MV3 Browser Runtime**: Zero backend proxy server, zero Agent Loop / RAG / Multi-Agent frameworks in runtime.
- **Provider Terms Disclosure (`P0-08`)**: BYOK is **not** local processing; redacted snippets are sent directly to `generativelanguage.googleapis.com`. Automatic Detection stays **OFF** until explicit user consent and per-chat opt-in. Unpaid/Free Tier Gemini keys must only be used with synthetic or terms-compliant text; Paid Services are recommended for real conversations.
- **Least-Privilege Credentials**: `chrome.storage.local` enforces `TRUSTED_CONTEXTS` fail-closed barrier; `identity.email` reads only the opaque primary Chrome profile `.id` (never reading, storing, or logging email) to pin `chrome.identity.getAuthToken({ account: { id } })` under the sole OAuth scope `https://www.googleapis.com/auth/calendar.events.owned`.

## Setup, Check, Build & Offline CI Tests
```bash
npm ci
npm run check     # tsc --noEmit (strict: true)
npm run build     # emits dist/ (SW + classic IIFE content script + Popup/Options)
npm test          # 100% deterministic offline Vitest suite & MV3 security audit
```

Optional build-time env vars (`.env.example`):
- `VITE_GOOGLE_OAUTH_CLIENT_ID`: Public Google OAuth 2.0 Chrome Extension client ID (never commit `client_secret`).
- `VITE_EXTENSION_PUBLIC_KEY`: Optional Base64 manifest public key for a stable unpacked local Extension ID.

## Documentation
- [Product Specification](docs/PRODUCT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Reliability & Verification](docs/RELIABILITY.md)
- [AI Evaluation & Benchmark](docs/EVALUATION.md)
- [Message Ingestion Coverage Research](docs/RESEARCH-MESSAGE-INGESTION.md)
- [Development Roadmap](docs/ROADMAP.md)

## Optional Synthetic-Only Live Gemini Evaluation (Manual Opt-In)
Evaluates only synthetic datasets (240-case stratified `eval/benchmark-vietnamese-synthetic.json` by default, or legacy 40-case `eval/golden-vietnamese-synthetic.json` via `--dataset`, IDs `syn-*`) against the Gemini API (`p95 < 3,000ms` runtime target; **not** part of default CI; without `GEMINI_API_KEY` it safely outputs `NOT_RUN_MISSING_KEY`):
```bash
GEMINI_API_KEY="your-key" node --input-type=module -e "import { createServer } from 'vite'; const s = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } }); try { await (await s.ssrLoadModule('./src/eval/live-eval-cli.ts')).runLiveEvalCli(); } finally { await s.close(); }"
```
Optional CLI flags: `--dataset <path>`, `--split=all|calibration|held_out`, `--model <id>`, `--threshold <0..1>`, `--calibrate`.

## Real Google Chrome MV3 Unpacked Verification (`NOT_RUN` Offline)
Real browser execution and live Google OAuth/Gemini API calls remain `NOT_RUN` in this automated offline workspace. Run this manual checklist in Chrome after `npm run build`:
1. Configure a valid public Google OAuth Chrome Extension `VITE_GOOGLE_OAUTH_CLIENT_ID` and run `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`. Verify `0` manifest/CSP errors and confirm Inspector shows `"permissions": ["storage", "identity", "identity.email", "contextMenus"]`.
3. Open Extension **Service Worker DevTools**: confirm `chrome.storage.local` access level is `TRUSTED_CONTEXTS`, and in Content Script DevTools on `https://chat.zalo.me` verify `chrome.storage` is inaccessible and the injected card host uses a `closed` Shadow DOM.
4. Open **Options** (full tab): enter BYOK Gemini key (`type="password"`), run **Kiểm tra kết nối Gemini**, review Paid/Unpaid disclosure, and confirm key never renders in plaintext or URL query strings.
5. Open **Popup**: verify Automatic Detection is **OFF** before consent, grant consent, click **Kết nối Google**, confirm verified status without stored email, and test missing/denied OAuth degradation to a UTC `https://calendar.google.com/calendar/render?action=TEMPLATE` link.
6. On `https://chat.zalo.me`: opt in one chat, verify historical scroll-up produces `0` suggestions, send a synthetic Vietnamese schedule + OTP message, verify closed Shadow DOM card redacts OTP and edits/saves once; terminate SW in `chrome://service-worker-internals` mid-save and verify boot recovery.
7. Test right-click **Context Menu** fallback on selected text, reschedule/cancel confirmation flows (`PATCH`/`DELETE`) on the Zalo suggestion card, and all 4 **Xóa dữ liệu cục bộ** scopes / consent revocation.
