# AGENTS.md — Operating Manual

> Concise operating manual for AI coding agents working in this repository (Antigravity Harness V2).
> Read this file completely before taking any action. Detailed references live in linked files (progressive disclosure).

## Startup Rules

Execute these steps in exact order at the start of every session:

1. Read this file (`AGENTS.md`) completely.
2. Read `ANTIGRAVITY.md` for Antigravity + Neon platform rules and adapter boundaries.
3. Read `docs/ARCHITECTURE.md`, `docs/PRODUCT.md`, and `docs/RELIABILITY.md`.
4. Run `bash init.sh` (read-only verification; use `bash init.sh --setup` only for initial lockfile `npm ci`).
5. Run `npx harness recover --json` and `npx harness context --json` to check crash recovery and startup context.
6. Read `feature_list.json`, `session-handoff.md`, and `loop-state.md` (`progress.md` on demand).
7. Run `git log --oneline -10` to inspect recent commits.

## Harness Overview

This repository implements a deterministic runtime-enforced 6-subsystem harness framework:

1. **Instructions** — `AGENTS.md`, `ANTIGRAVITY.md`, `README.md`, `docs/`, and `skills/` define rules, architecture, and reliability standards.
2. **State** — Canonical runtime state (`.harness/runtime-state.json`, `.harness/lock.json`, `feature_list.json` v2.0.0) plus human projections (`progress.md`, `session-handoff.md`, `loop-state.md`).
3. **Verification** — Read-only `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`, `.github/workflows/harness-ci.yml`, `clean-state-checklist.md`, `evaluator-rubric.md`, and automated unit/E2E/shell tests.
4. **Scope** — `feature_list.json` dependencies + `plans/<feature-id>.md` + `harness scope-check` enforce one feature at a time without scope drift.
5. **Session Lifecycle** — Initialize via `init.sh`, recover via `harness recover`, verify via `clean-state-checklist.md`, archive events via `harness events --archive`, and hand off via `session-handoff.md`.
6. **Maker-Checker Loop** — `maker-prompt.md`, `checker-prompt.md`, `harness submit/handoff/gate`, immutable `evaluations/`, and `loop-state.md` enforce independent verification before any feature passes.

## Maker-Checker Loop

Every feature must pass through the runtime-enforced Maker-Checker Loop before completion:

```text
[1] GENERATOR (Maker) -> see maker-prompt.md
    - Runs `harness start <feature-id>` (enforces single active run & dependencies)
    - Creates `plans/<feature-id>.md`, runs `harness transition implementing`
    - Implements feature & runs self-verification (check, tests, init.sh, audit-harness.sh, scope-check)
    - Records specific evidence in feature_list.json, runs `harness transition self_verifying` & `harness submit` (`status = "pending-review"`)
    - Writes evaluation-request.md, updates loop-state.md, stops editing code (never marks "pass")
    - Immediately spawns fresh-context Evaluator via `invoke_subagent` with `harness handoff` packet
                 |
                 v
[2] EVALUATOR (Checker) -> see checker-prompt.md
    - Reads handoff packet, evaluation-request.md, code, feature_list.json, evaluator-rubric.md
    - Runs INDEPENDENT verification (init.sh, check, tests, audit-harness.sh, snapshot, code review)
    - Rejects vague evidence; demands file paths, exact test names, command output, verbatim hashes
    - Writes immutable `evaluations/evaluation-report-<feature-id>-iter-<N>.md`
      and bound `evaluations/evaluation-record-<feature-id>-iter-<N>.json`
    - Applies verdict via `harness gate <record-path> --json` and updates loop-state.md
                 |
                 v
[3] FEEDBACK LOOP
    - If FAIL: Generator reads report, runs `harness transition implementing`, fixes issues within
      configured retry budget (default 3 iterations; runtime escalates to Human when exhausted)
    - If PASS: Generator updates progress.md & session-handoff.md, completes clean-state-checklist.md,
               removes transient evaluation-request.md, archives events, commits cleanly
```

### Non-Negotiable Loop Rules

- Generator **CANNOT** mark a feature `"pass"` by itself; only independent Evaluator approval via `harness gate` can authorize `"pass"`.
- Evaluator must run independent verification; never trust Generator's self-reported claims.
- Evaluator must reject vague evidence (`"works fine"`, `"looks good"`) and require specific proof (file paths, exact test names, command output, verbatim snapshot/git hashes).
- Generator must **NOT** override the Evaluator's verdict or bypass `harness gate`; escalate disagreements or exhausted budgets to the human.
- Every loop iteration must be recorded in `loop-state.md` and preserve all prior `evaluations/` files immutably.
- Generator MUST use native Antigravity `invoke_subagent` to spawn the Evaluator when available (or explicit fresh-session fallback if unavailable; never substitute Maker self-evaluation).

## Workflow (Per Feature)

1. Run `harness start <feature-id> --json` for **ONE** eligible `"pending"` or `"failed"` feature.
2. Create `plans/<feature-id>.md` with acceptance criteria and planned files, then run `harness transition implementing`.
3. Implement strictly within declared scope following `docs/` and repository conventions.
4. Run self-verification (`npm run check`, `npm test`, `bash init.sh`, `bash tools/audit-harness.sh .`, `harness scope-check --json`).
5. Record specific evidence in `feature_list.json`, run `harness transition self_verifying` and `harness submit --json`, write `evaluation-request.md`, and update `loop-state.md`.
6. **DO NOT STOP.** Immediately run `harness handoff --json` and invoke an independent Evaluator via `invoke_subagent` (`checker-prompt.md`, fresh context, no Maker history).
7. **Wait** for the Evaluator verdict and read `evaluations/evaluation-report-<feature-id>-iter-<N>.md`.
8. If **FAIL**: run `harness transition implementing`, fix every listed issue, and return to step 3 (escalate if retry budget exhausted).
9. If **PASS**: update `progress.md` and `session-handoff.md`, complete `clean-state-checklist.md`, remove transient `evaluation-request.md`, run `harness events --archive` and `harness context --persist`, verify clean state, and commit cleanly.
10. Proceed to the next eligible feature.

## Scope Rules

- Work on **one feature at a time**. Never combine unrelated features in one run.
- Never modify `feature_list.json` to delete, hide, or weaken unfinished work or acceptance criteria.
- Never set `status` to `"pass"` without independent Evaluator approval through `harness gate`.
- Keep diffs minimal; material scope expansion requires explicit human/evaluator approval (`harness scope-approve`).

## Conventions

- **TypeScript**: Strict mode enabled (`"strict": true`), ESM, zero unnecessary runtime dependencies.
- **Types**: No `any` without an inline comment justifying why it is unavoidable.
- **Exports**: Named exports only (no default exports).
- **Filenames**: `kebab-case` for source, test, script, and plan files (except standard uppercase root/spec docs).
- **File Length Policy**: Strictly `< 200` lines for all source modules, test files, shell scripts, and human-facing instruction docs. Machine-readable state (`feature_list.json`, `.harness/*.json`, `.jsonl`), immutable `evaluations/`, and `.harness/archive/` are exempt so correctness is never harmed by truncation.
- **Line Endings**: Pure LF (`\n`, zero CR bytes) everywhere; executable mode (`100755`) on `.sh` scripts.

## Definition of Done

A feature is done **only** when all 8 criteria are satisfied:

1. Type-check, build, unit/E2E/shell tests, and `harness verify --json` pass with zero errors.
2. Independent Evaluator verdict is `PASS` in both `evaluations/evaluation-report-<feature-id>-iter-<N>.md` and `evaluations/evaluation-record-<feature-id>-iter-<N>.json`.
3. V2 quality gate (`harness gate`) authorized `status = "pass"`, `verifiedBy = "evaluator"`, bound `snapshotHash`, and matching `evidencePath`/`evaluationRecordPath` in `feature_list.json`.
4. `progress.md` and `session-handoff.md` are updated.
5. `clean-state-checklist.md` is fully checked and transient `evaluation-request.md` is removed.
6. `loop-state.md` is updated with the final iteration outcome and immutable report/record links.
7. Completed run event logs are archived cleanly via `harness events --archive`.
8. Both immutable evaluation artifacts are committed under `evaluations/` (never overwritten).

## References

See [ANTIGRAVITY.md](ANTIGRAVITY.md) for platform adapter boundaries and run `npx harness --help` for the full CLI contract.
