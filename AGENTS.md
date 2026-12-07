# AGENTS.md — Repository Guide

> Operating instructions for AI agents and engineers working on `zalo-smart-scheduler`.

## Project Overview

Local-first Chrome Manifest V3 extension that detects Vietnamese scheduling intent in opted-in `https://chat.zalo.me` chats (and right-click context menu selections), redacts sensitive data locally, extracts structured event drafts via user-supplied Gemini API key (BYOK), and applies user-confirmed Google Calendar events idempotently.

## Development Workflow

Follow a lightweight sequential engineering flow:

**Analyze → Plan → Implement → Test → Review → Report**

- Inspect existing modules and tests before modifying code; prefer targeted changes and reuse existing helpers.
- Do not introduce orchestration frameworks, agent loops, multi-agent runtimes, RAG, vector databases, backend servers, or unofficial Zalo APIs unless concrete evidence demonstrates necessity.
- See `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/RELIABILITY.md`, and `docs/ROADMAP.md` for specs and roadmap dependencies.

## Architecture Conventions

- **Pure MV3 Runtime**: Service Worker (`src/background/`), classic IIFE Content Script (`src/content/`), React Popup/Options (`src/ui/`), shared domain/prefilter/LLM/Calendar modules (`src/domain/`, `src/prefilter/`, `src/llm/`, `src/calendar/`).
- **Stateless Extractor**: Gemini acts strictly as a structured JSON extractor (`responseJsonSchema`) with deterministic Stage 2 validation and grounding checks.
- **Explicit Approval**: External Google Calendar mutations (`POST`, `PATCH`, `DELETE`) always require explicit user confirmation; never auto-mutate externally.
- **Per-Conversation Isolation**: Message buffers, suggestions, and opt-in state are strictly scoped by conversation identity with zero cross-chat mixing.

## Coding Standards

- **TypeScript**: `"strict": true`, ESM, Node `>=22.13.0 <23.0.0`.
- **Exports & Types**: Named exports only in `src/` (no `export default`); zero `any` without a justifying inline comment.
- **Module Hygiene**: `kebab-case` filenames (except React `*App.tsx`, `Icons.tsx`, and uppercase root/doc specs), `< 200` lines per `src/` module, zero circular imports, pure LF (`\n`) line endings.

## Security & Privacy Constraints

- **Consent & Opt-In**: Automatic detection is OFF by default until explicit user consent and per-chat opt-in.
- **Mandatory Redaction**: Always redact OTP codes, credentials/tokens, and 9–19 digit account/card numbers before any LLM request; never add a bypass/disable flag.
- **Credential Isolation**: `chrome.storage.local` enforces `TRUSTED_CONTEXTS` via `TrustedStorageBarrier`; content scripts must never access `chrome.storage.*`, API keys, or OAuth tokens.
- **Least-Privilege Permissions & Allowlists**: Keep `calendar.events.owned` scope, profile `.id` pinning (never read/store/log `.email`), programmatic endpoint allowlists (`src/domain/endpoint-allowlist.ts`), closed Shadow DOM, `event.isTrusted`, and zero `innerHTML`/`eval`.
- **Secrets**: Never commit API keys, OAuth secrets, or `.env.local`.

## Testing Requirements

- Every behavior change requires targeted regression tests under `tests/`.
- Keep `npm test` 100% deterministic and offline (mocked `fetch`, in-memory `chrome.*` fakes, `jsdom`).
- Keep `eval/` synthetic evaluation datasets and runners separate from offline unit tests; live Gemini API evaluation must remain strictly opt-in with synthetic/authorized data only.
- Never claim real Chrome browser execution or live provider API runs succeeded unless actually executed; mark unexecuted checks honestly as `NOT_RUN`.

## Development Commands

```bash
npm ci            # Install lockfile-pinned dependencies
npm run check     # TypeScript type-check (tsc --noEmit)
npm run build     # Production MV3 bundle build into dist/
npm test          # Offline Vitest suite + MV3 security & hygiene audit
```

## Rules for Modifying Existing Functionality

- Preserve existing architectural invariants, lock ordering (`L1..L7`), and fail-closed error handling unless explicitly changing them for a scoped task.
- Do not relax security checks, redaction rules, schema validation, or MV3 audit assertions (`tests/e2e-hardening-security-audit.test.ts`).
- Do not commit, push, or publish releases without explicit user approval.
