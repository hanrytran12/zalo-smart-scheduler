# Message Ingestion Coverage Research (`F17`)

> **Status**: Research Complete (Research-Only — Implementation Blocked Pending Human Review)
> **Inspection Date**: `2026-12-07`
> **Scope**: Feasibility, security, compliance, and architectural trade-offs for Zalo message ingestion beyond the active-chat DOM adapter.

---

## 1. Executive Summary

- **Current State `[VERIFIED]`**: `ZaloDomAdapter` provides strong per-conversation isolation, mandatory pre-redaction, and deterministic anti-history guards, **only** while the user has `https://chat.zalo.me` open in an active browser tab with a verified conversation identifier. Closed tabs, frozen/discarded background tabs, unselected sidebar chats, and mobile-only chats produce zero automatic scheduling detections.
- **What Does NOT Work Compliance- or Security-Wise `[VERIFIED]`**:
  - **Chrome MV3 Web Notification Interception**: `chrome.notifications` is extension-scoped (cannot read `chat.zalo.me` notifications), and MV3 cannot inject scripts into a site's Push Service Worker (`registration.showNotification()`). Page `MAIN`-world `window.Notification` hijacking is brittle, misses Service Worker push events, and weakens MV3 isolation.
  - **Unofficial Personal Zalo APIs (`zca-js`, cookie/IMEI extraction)**: Violates Zalo Terms of Service, carries high temporary/permanent account suspension risk, requires holding raw Zalo session cookies and IMEI secrets (incompatible with our least-privilege security model), and breaks on protocol updates.
  - **Official Zalo OA API (`developers.zalo.me`)**: Safe and compliant for business Official Accounts via OAuth/Webhooks, but cannot read personal or private group chats and requires a webhook backend server.
- **Recommended Next Direction**:
  1. **Short-Term Desktop MV3**: Retain the hardened active-chat DOM adapter + right-click context menu fallback as the primary compliant desktop path. Do **not** auto-extract truncated sidebar previews. An opt-in, metadata-only *unread nudge* (prompting the user to open an opted-in chat) may be evaluated only after a live `chat.zalo.me` DOM inspection.
  2. **Next Architecture Task (`F18`)**: Define a platform-independent `MessageIngestionAdapter` contract (`IngestedMessageEvent`, explicit `identityConfidence`, declared `capabilities`) so any approved future ingestion source feeds into the identical local redaction, prefilter, adaptive context, Gemini BYOK extraction, semantic lifecycle, and explicit user-confirmation Calendar pipeline.
  3. **Future Multi-Chat / Mobile Track (`F20`)**: Pursue a **local-first Android `NotificationListenerService` companion** as the sole compliant path for cross-chat, backgrounded, mobile Zalo coverage — **strictly gated** on human review, Google Play disclosure/policy review, and a live Android Zalo notification payload verification spike.

---

## 2. Epistemic Labeling Convention

| Label | Meaning |
|-------|---------|
| `[VERIFIED]` | Directly observed in local repository source files or primary/documented platform behavior retrieved on `2026-12-07`. |
| `[ASSUMPTION]` | Engineering inference from standard browser/mobile platform behavior; not yet tested against live production clients. |
| `[UNKNOWN]` | Empirical runtime detail (live Zalo Web DOM, live Zalo push path, Android Zalo extras, Play Console verdict, exact Zalo ToS clause) not verifiable offline (`NOT_RUN`). |

---

## 3. Verified Limitations of the Current Zalo Web DOM Adapter

Inspection of [zalo-dom-adapter.ts](../src/content/zalo-dom-adapter.ts), [conversation-resolver.ts](../src/content/conversation-resolver.ts), [dom-selectors.ts](../src/content/dom-selectors.ts), [content-controller.ts](../src/content/content-controller.ts), and [manifest-config.ts](../src/manifest-config.ts) establishes five structural boundaries:

1. **Single Active Tab & Active Conversation Only `[VERIFIED]`**
   - The MV3 content script runs solely on `https://chat.zalo.me/*` (`run_at: "document_idle"`) and attaches a `MutationObserver` to observe the currently mounted message container (`findMessageListElement`, `DEFAULT_ZALO_SELECTORS.messageListSelectors`).
   - Non-selected sidebar chats, closed browser windows, discarded/backgrounded tabs, and Zalo Mobile/Desktop-app chats generate zero DOM mutations.
2. **Fail-Closed Identity Coupling to DOM/URL Attributes `[VERIFIED]`**
   - `resolveActiveChatDescriptor` checks non-sidebar chat-root attributes (`DEFAULT_ID_ATTRS`: `data-chat-id`, `data-conversation-id`, `data-thread-id`, `data-peer-id`, `data-group-id`, `data-conv-id`), header/ancestor attributes, an unambiguous selected sidebar item matching the header title, or `https://chat.zalo.me` URL query/hash params (`convId`, `chatId`, `uid`, `gid`, `#/chat/...`).
   - If Zalo Web omits or renames these attributes, identity resolves to `identityStatus: "unresolved"` (`MISSING_STABLE_ID`, `UNRELIABLE_LEGACY_ID`, or `AMBIGUOUS_ACTIVE_ITEM`), and `ContentRuntimeController.handleNewMessageWindow` rejects automatic extraction fail-closed (preserving right-click context menu manual fallback).
3. **Intentional History & Initial Hydration Suppression `[VERIFIED]`**
   - `isHistoricalInsertion` (`scrollSuppressMs = 800`, `BOTTOM_PROXIMITY_PX = 80`, `HISTORICAL_TS_SKEW_MS = 5000`, `DOCUMENT_POSITION_FOLLOWING`), `collectPrependedNodes`, and `awaitingEmptyChatHydration` intentionally ignore initial chat-load nodes and upward scrolling so old chats are never re-processed as live scheduling requests.
   - Consequence: messages received while a conversation was inactive are **not** automatically backfilled when the user later opens that conversation.
4. **Ephemeral Single-Chat Ring Buffer `[VERIFIED]`**
   - On conversation switch (`syncActiveChat`), `ZaloDomAdapter` calls `windowBuffer.clearChat(prevId)` and clears in-flight debounces (`DEFAULT_AUTOMATIC_DEBOUNCE_MS = 2500`). Only the currently active chat keeps its redacted DOM window buffer in content memory (while per-chat compact event memory persists separately in trusted Service Worker storage).
5. **Selector Drift & Unverified Live Markup `[VERIFIED / UNKNOWN]`**
   - `DEFAULT_ZALO_SELECTORS` and `extractMessageFromElement` (which runs mandatory `redactSensitiveText` before UTF-16-safe `MAX_CONTEXT_CHARS` slicing) are verified against offline `jsdom` fixtures; live production `https://chat.zalo.me` selector/attribute stability remains `NOT_RUN` (`[UNKNOWN]`).

---

## 4. Detailed Findings Across the 8 Research Scope Areas

| # | Scope Area | Key Findings & Constraints |
|---|------------|----------------------------|
| **1** | **Current Zalo Web DOM Adapter** | High multi-turn fidelity (`24`-msg local ring buffer `[VERIFIED]` in offline tests, pre-redaction before slicing, recalled-message suppression). Requires `chat.zalo.me` to stay open with readable stable IDs. |
| **2** | **Active Conversation Coverage** | High coverage when `chat.zalo.me` tab is active and identity resolves to `"verified"`. Handles incremental expansions, message edits/removals, and burst debouncing (`2,500ms`). |
| **3** | **Inactive Conversation Coverage** | **0%** automatic coverage in DOM adapter. Unselected chats do not mount message nodes in `messageListSelectors`; opening them later treats loaded nodes as historical hydration (`awaitingEmptyChatHydration`). |
| **4** | **Conversation Sidebar Previews** | Left sidebar items (`[data-testid='conversation-item']`, `.conv-item`) expose at most a single truncated preview line and display title. `[ASSUMPTION]` Virtualized lists hide scrolled-out chats, rapid consecutive messages overwrite prior previews (destroying F15/F16 negotiation context), and per-item IDs may be missing or mismatched (`[UNKNOWN]`). Auto-extracting sidebar previews risks false positives (`UPDATE`/`CANCEL` on missing context) and identity collisions; at most, an **opt-in unread UI nudge** (no auto-LLM call) is worth checking after live DOM audit. |
| **5** | **Zalo Web Notifications** | `[ASSUMPTION / UNKNOWN]` Modern web apps deliver notifications via foreground `new Notification(...)` or a site Service Worker calling `registration.showNotification(...)` (Web Push). Both expose only transient single-message notification text/title (no conversation history) and drop content when users disable Zalo message previews; Zalo Web's exact delivery path is `NOT_RUN` (`[UNKNOWN]`). |
| **6** | **Browser Notification APIs (Chrome MV3)** | `[VERIFIED]` `chrome.notifications` is extension-scoped only (`create`, `getAll`, `onClicked` on the extension's own notifications); there is no API to read foreign website notifications, and declaring `"notifications"` adds a user-facing permission warning. Chrome MV3 also cannot inject scripts into another origin's Push Service Worker. Proxying `window.Notification` in page `MAIN` world misses SW push events, still needs an open tab, introduces CSP/isolated-world security risk, and lacks verified conversation IDs — **do not adopt**. |
| **7** | **Android `NotificationListenerService`** | `[VERIFIED]` OS service (`BIND_NOTIFICATION_LISTENER_SERVICE`) receives posted notifications in real time across active, inactive, and backgrounded chats on Android once the user explicitly enables access in `ACTION_NOTIFICATION_LISTENER_SETTINGS`. Local-first on-device processing (zero backend) is feasible. Android 15 restricts `RECEIVE_SENSITIVE_NOTIFICATIONS` to `signature\|role` apps, replacing OTP/sensitive notification content with `"Sensitive notification content hidden"` for standard third-party listeners — helpful for OTP privacy, though accidental date/number redaction on Zalo messages needs live testing (`[UNKNOWN]`). Payload is single-notification / recent `MessagingStyle` buffer only (no history backfill) and requires a native Android companion subject to strict Google Play disclosure & Data Safety review. |
| **8** | **Unofficial Zalo APIs (`zca-js`) & Official Zalo OA API** | `[VERIFIED]` `zca-js` (`RFS-ADRENO/zca-js`, MIT License) automates personal Zalo accounts via reverse-engineered Web/PC protocols (QR/cookie/IMEI credentials + WebSocket streams). **Hard Reject**: violates Zalo Terms of Service prohibiting personal account automation, risks account lock/permanent ban, requires handling raw session cookies/IMEI (violating credential-isolation & least-privilege invariants), and breaks on undocumented protocol changes. Official Zalo OA API (`developers.zalo.me`) is ToS-compliant via OAuth/Webhooks, but only supports verified business Official Accounts with user-initiated messaging rules and cannot access personal or private group chats (plus requires a webhook server). |

---

## 5. Comparative Evaluation Matrix (12 Required Criteria)

| Approach | 1. Message Coverage | 2. Real-Time Capability | 3. Identity Reliability | 4. History Availability | 5. Platform Compatibility | 6. Security & Privacy | 7. User Consent Model | 8. Platform Terms Compliance | 9. Account Restriction Risk | 10. Implementation Complexity | 11. Maintenance Cost | 12. Backend Requirements |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Current DOM Adapter (Active Chat + Context Menu)** | Active tab & active chat only (+ manual text highlight) | Real-time via `MutationObserver` (`2.5s` debounce) | High when DOM/URL IDs present; fails closed otherwise | Full visible window (24 redacted turns cached) | Chrome Desktop (`chat.zalo.me`) | Very high (isolated world, mandatory pre-redaction, no creds) | Explicit consent + per-chat opt-in | High (user-authorized local DOM accessibility, no auto-actions) | Very low | Low (already built & verified) | Medium (DOM selector updates when Zalo Web changes) | None (`0`) |
| **Sidebar Preview Auto-Extract** | Open tab, visible sidebar chats only | Near real-time on preview DOM mutation | Weak–Medium (depends on `[data-id]` vs title collision `[UNKNOWN]`) | Single truncated preview line only | Chrome Desktop (`chat.zalo.me`) | Lower (higher false-extraction & context-loss risk) | Per-chat opt-in hard to guarantee without stable IDs | Uncertain (background multi-chat scraping optics) | Low–Medium | Medium | High (virtualized list + selector churn) | None (`0`) |
| **Sidebar Unread Nudge Only (No Auto-LLM)** | Open tab unread status cue only | Real-time badge prompt | Requires verified stable ID match (`F11`) | None needed (prompts user to open chat) | Chrome Desktop (`chat.zalo.me`) | High (no off-chat text sent to LLM) | Opt-in chats only | High | Very low | Low | Medium (sidebar selector churn) | None (`0`) |
| **`chrome.notifications` / `MAIN`-World Hook** | `chrome.notifications`: **0%** for Zalo. `MAIN` hook: foreground tabs only | Only non-SW `new Notification()` calls | Very low (title/tag only, no verified `chatId`) | Single notification body only | Chrome Desktop only (breaks on SW push) | Weak (`MAIN` world injection weakens MV3 boundary) | `"notifications"` warning + page hook friction | Low–Medium (CWS review risk for page API hooking) | Low | Medium | High (breaks whenever Zalo switches to SW Push) | None (`0`) |
| **Android `NotificationListenerService`** | **High** (active + inactive + backgrounded chats when unmuted) | Real-time OS callback (`onNotificationPosted`) | Medium–High if `shortcutId`/`locusId` exposed; display-title fallback risky (`[UNKNOWN]`) | Current notification / recent `MessagingStyle` buffer only | Android OS only (no desktop Chrome / iOS) | High (OS sandboxing + Android 15 OTP masking + local pre-redaction) | Strong OS settings toggle (`ACTION_NOTIFICATION_LISTENER_SETTINGS`) + Play disclosure + per-chat opt-in | Compliant with Android API; standard OS accessibility/notification boundary | Very low | High (new native Kotlin/Android companion + Google Play review) | Medium (Android OS updates & Zalo notification format changes) | None (`0`, local BYOK on device) |
| **Unofficial Zalo API (`zca-js`)** | Complete (active, inactive, background, groups) | Real-time WebSocket stream | Native numeric thread/user IDs | Full server history sync | Cross-platform Node/client | **Critical Risk** (raw cookies, IMEI, secret key handling) | User must surrender full account session/QR | **Violates Zalo ToS** (prohibited personal automation/bot) | **Severe** (temporary lock or permanent ban) | Medium–High | **Very High** (reverse-engineered protocol breakage) | Optional (local Node runtime or server) |
| **Official Zalo OA API (`developers.zalo.me`)** | OA-to-subscriber business messages only (**0%** personal/group) | Real-time OAuth Webhooks | Official `user_id` per OA | API/webhook scoped to OA interactions | Cloud/Business | High (official OAuth & signed webhooks) | Business OA verification + user follower opt-in | Full official compliance | None | Medium (for OA), **N/A for personal chats** | Low | **Required** (public HTTPS webhook server) |

---

## 6. Architectural Trade-Offs

1. **Coverage vs. Semantic & Multi-Turn Context (`F15`/`F16`)**:
   - Capturing inactive conversations via notifications or sidebar previews sacrifices conversation history. A single `"Ok chốt 2h nhé"` notification cannot resolve which event is being confirmed, modified, or cancelled without prior turn memory or explicit user disambiguation.
   - Any notification-based adapter must therefore declare limited history capability and feed conservative, editable drafts (or prompt confirmation / `ambiguous` candidate selection) rather than high-confidence mutations.
2. **Coverage vs. Stable Conversation Identity (`F11`)**:
   - Outside the active Zalo Web DOM root/URL, conversation identifiers frequently degrade to display names. Blindly matching by display name violates `F11` fail-closed isolation (identical contact names or renamed group chats would leak consent and event memory).
   - Non-DOM adapters must explicitly flag `identityConfidence: "verified" | "display_label_only"` so `"display_label_only"` sources never silently trigger automatic LLM extraction across unverified threads.
3. **Coverage vs. Security & Account Safety**:
   - Protocol-level unofficial clients (`zca-js`) solve history and background coverage at an unacceptable cost: breaking Chrome MV3 least privilege, exposing raw account credentials/IMEI, violating Zalo ToS, and endangering user accounts. We preserve compliance and user account safety over background automation.
4. **Desktop MV3 vs. Mobile Usage Reality**:
   - Real-world Zalo scheduling often arrives while the user is away from desktop Chrome. Android `NotificationListenerService` is the only compliant mechanism capable of local-first real-time coverage across backgrounded/inactive chats — at the cost of maintaining a companion native Android app and clearing Google Play policy review.

---

## 7. Recommended Next Direction

Follow a staged, local-first roadmap without re-architecting the Chrome extension:

1. **Maintain Compliant Desktop Baseline (Now)**:
   - Keep `ZaloDomAdapter` + right-click context menu as the production Chrome MV3 ingestion path.
   - Defer any sidebar DOM feature until live `https://chat.zalo.me` DOM inspection verifies selector/attribute stability; if feasible later, limit it to an **opt-in unread UI nudge** without auto-sending sidebar text to Gemini.
2. **Implement `F18` — Platform-Independent `MessageIngestionAdapter` Interface (Next)**:
   - Extract a clean adapter interface above the redactor/prefilter pipeline (`IngestedMessageEvent`, explicit `ConversationIdentity` trust status, declared `IngestionCapabilities` such as `supportsHistory`, `supportsEdits`, `isBackgroundCapable`, `maxSnippetChars`).
   - Keep `src/prefilter/`, `src/llm/`, `src/domain/`, `src/background/extraction-consolidator.ts`, and Google Calendar concurrency/idempotency completely platform-agnostic and backend-free.
3. **Ship Desktop Cleanly (`F19` — Chrome Web Store Preparation)**:
   - Prepare onboarding, privacy disclosures (including `identity.email` `.id`-only rationale and Gemini Paid vs. Unpaid terms disclosure), permission justifications, and store packaging independently of mobile work.
4. **Evaluate & Prototype `F20` — Android `NotificationListenerService` Companion (Future, Post-Approval)**:
   - Build a minimal, local-first Kotlin prototype strictly gated behind `ACTION_NOTIFICATION_LISTENER_SETTINGS`, `com.zing.zalo` filtering, local OTP/secret redaction, and explicit human approval before Calendar writes.
5. **Explicit "Do Not Adopt" Guardrails**:
   - Reject `zca-js` or any unofficial Zalo personal API client, raw cookie/IMEI extraction, `MAIN`-world `window.Notification` monkey-patching, unverified sidebar auto-extraction, and mandatory intermediary backend servers.

---

## 8. Explicitly Identified Unknowns & Verification Spikes

Before coding `F18` extensions, sidebar nudges, or `F20`, resolve these `[UNKNOWN]` / `NOT_RUN` empirical questions:

| Unknown Item | Why It Matters | Required Pre-Implementation Spike |
|---|---|---|
| Live `https://chat.zalo.me` DOM attributes & sidebar virtualization | Determines whether `DEFAULT_ID_ATTRS` match production Zalo Web today and whether sidebar items expose stable non-colliding chat IDs. | Manual Chrome DevTools DOM inspection on a logged-in synthetic/test Zalo Web session (`NOT_RUN`). |
| Live Zalo Web notification delivery path | Confirms whether `chat.zalo.me` uses Web Push SW `registration.showNotification()` vs foreground `Notification`. | Chrome DevTools (`Application -> Service Workers` & permission logs) on `https://chat.zalo.me` (`NOT_RUN`). |
| Android Zalo (`com.zing.zalo`) `StatusBarNotification` payload structure | Determines presence/stability of `MessagingStyle` (`EXTRA_MESSAGES`), `shortcutId`/`locusId` vs display-name-only `EXTRA_TITLE`, group chat sender attribution, and whether Android 15 `RECEIVE_SENSITIVE_NOTIFICATIONS` false-redacts Vietnamese dates/times. | Local Android debug logger (`ADB` test device with synthetic messages only; no Play upload). |
| Google Play review outcome for `BIND_NOTIFICATION_LISTENER_SERVICE` | Play Console enforces strict purpose limits and in-app Data Safety disclosures for notification listeners. | Draft privacy/disclosure copy and validate against Google Play Notification Listener policy checklists before full `F20` buildout. |
| Current Zalo Terms of Service exact wording | Confirms boundaries for read-only local accessibility/DOM extensions vs automated personal API clients. | Direct review of live Zalo Terms of Service documentation. |

---

## 9. Evidence & References

### Repository Files Inspected (`2026-12-07`)
- [src/content/zalo-dom-adapter.ts](../src/content/zalo-dom-adapter.ts) (`ZaloDomAdapter`, scroll/hydration suppression, single-chat ring buffer clearing)
- [src/content/conversation-resolver.ts](../src/content/conversation-resolver.ts) (`resolveActiveChatDescriptor`, `verified` vs `unresolved` fail-closed states)
- [src/content/dom-selectors.ts](../src/content/dom-selectors.ts) (`DEFAULT_ZALO_SELECTORS`, `extractMessageFromElement` mandatory pre-redaction)
- [src/content/content-controller.ts](../src/content/content-controller.ts) (`ContentRuntimeController`, `isTrustworthyConversationId` gate, debouncing)
- [src/manifest-config.ts](../src/manifest-config.ts) (MV3 `permissions`, `host_permissions`, `content_scripts` match pattern)

### External Documentation & Package References (`2026-12-07`)
> *Note on Access Boundary*: External findings below come from web search documentation summaries executed on `2026-12-07`, not full raw HTML/source-code downloads of external sites. Exact URL endpoints should be inspected directly during verification spikes.
- Chrome for Developers — `chrome.notifications` API & MV3 Service Worker Event Registration (`https://developer.chrome.com/docs/extensions/reference/api/notifications`)
- Android Developers — `NotificationListenerService` & Android 15 `RECEIVE_SENSITIVE_NOTIFICATIONS` Behavior Changes (`https://developer.android.com/reference/android/service/notification/NotificationListenerService`, `https://developer.android.com/about/versions/15/behavior-changes-all`)
- `zca-js` Unofficial Zalo Personal API (`RFS-ADRENO/zca-js` on GitHub / npm, MIT License — cited via search summary strictly as a negative architectural reference)
- Zalo Official Developer Portal / OA OpenAPI (`https://developers.zalo.me`)
