# Architecture — zalo-smart-scheduler

> High-level architecture and module boundaries for `zalo-smart-scheduler` governed by Antigravity Harness V2.

## Directory Layout
- Application source code lives in your project directories (e.g. `src/`, `tests/`), isolated from `node_modules/antigravity-harness`.
- Harness governance files live at root (`AGENTS.md`, `ANTIGRAVITY.md`, `feature_list.json`, `docs/`, `plans/`, `evaluations/`, `tools/`, `.harness/`).

## Governance Boundaries
- Lifecycle state, workspace locking, snapshot-bound quality gates, scope checks, and observability run via `npx harness <command>`.
- Keep source modules, tests, shell scripts, and human-facing docs strictly `< 200` lines with pure LF endings.
