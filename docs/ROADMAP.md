# Development Roadmap — zalo-smart-scheduler

> Consolidated development roadmap and architectural constraints.

## Phase 1 — Repository Cleanup & Reliability

| ID | Task | Priority | Dependencies | Status |
|----|------|----------|--------------|--------|
| `F09` | Harness Removal & Repository Cleanup | P0 | — | Completed |
| `F11` | Stable Conversation Identity | P0 | `F09` | Completed |
| `F12` | Safe Event Matching | P0 | `F11` | Completed |
| `F13` | Calendar Mutation Reliability | P0 | `F12` | Completed |

## Phase 2 — AI Quality & Intelligence

| ID | Task | Priority | Dependencies | Status |
|----|------|----------|--------------|--------|
| `F14` | Live AI Evaluation & Benchmark | P0 | `F09` | Completed |
| `F15` | Adaptive Conversation Context | P1 | `F11`, `F14` | Completed |
| `F16` | Semantic Event Lifecycle | P1 | `F12`, `F15` | Completed |

## Phase 3 — Message Ingestion Research

| ID | Task | Priority | Dependencies | Status |
|----|------|----------|--------------|--------|
| `F17` | Message Ingestion Coverage Research *(research-only)* | P1 | `F11` | Completed |

## Future Backlog (Not Scheduled)

- **`F18` — Platform-independent Message Adapter**: Design after `F17` establishes direction.
- **`F19` — Chrome Web Store Preparation**: Onboarding, privacy disclosures, permission justification, packaging, and release docs.
- **`F20` — Android Notification Adapter**: Investigate/implement only after ingestion strategy approval.

## Global Architectural Constraints
- Preserve Chrome Manifest V3, local-first BYOK architecture, zero mandatory backend server, mandatory redaction, explicit consent, per-chat opt-in, least-privilege permissions, human-in-the-loop approval, and deterministic validation.
- Do not introduce Agent Loops, Multi-Agent systems, RAG, vector databases, backend services, unofficial Zalo integrations, or large-scale rewrites without concrete evidence of necessity.

## Mandatory Verification (Per Task)
```bash
npm run check
npm run build
npm test
```
