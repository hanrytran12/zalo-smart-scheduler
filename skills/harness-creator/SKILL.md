---
name: harness-creator
description: Scaffold a deterministic, runtime-enforced Antigravity Harness V2 for a new TypeScript/Node.js project, including Maker-Checker lifecycle, quality gates, and CI.
---

# Harness Creator (V2)

## Description
Scaffold a runtime-enforced Antigravity Harness V2 for a new project or upgrade an existing V1 harness repository, including the 6 subsystems, deterministic CLI controller, snapshot-bound quality gates, crash recovery, and GitHub Actions CI.

## When to Use
- When bootstrapping a new TypeScript/Node.js repository with strict Maker-Checker governance.
- When upgrading an existing V1 prompt-only harness to Antigravity Harness V2 without losing historical evaluation reports or passed features.

## Scaffolding Procedure
1. **Recommended (npm devDependency + CLI)**:
   - Run `npm install -D github:hanrytran12/antigravity-harness`
   - Run `npx harness scaffold . --name <project-name>` (non-destructive; preserves existing user files, merges `.gitignore`, adapts prompts to `npx harness`, writes executable LF scripts and `.github/workflows/harness-ci.yml`).
   - Manual fallback (if embedding the runtime directly): copy the V2 skeleton files listed below with `100755` executable mode and LF endings on all `.sh` files.
2. Customize `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, and `feature_list.json` (`schemaVersion: "2.0.0"`, with concrete `priority`, `dependencies`, and `acceptanceCriteria`), and ensure `package.json` defines real `check` and `test` scripts.
3. Run verification:
   - `bash init.sh` (read-only verification; use `bash init.sh --setup` for lockfile-pinned `npm ci`)
   - `bash tools/audit-harness.sh .`
   - `bash tools/ci-verify.sh --static . && bash tools/ci-verify.sh --state .`
4. Start the first eligible feature through the V2 runtime controller:
   - `npx harness start <feature-id> --json`
   - Write `plans/<feature-id>.md` (`## Acceptance Criteria`, `## Planned Files`), then `transition implementing`, implement, self-verify, `submit`, `handoff`, spawn fresh-context Evaluator via `invoke_subagent` (`checker-prompt.md`), and apply verdict via `npx harness gate`.

## Canonical Files to Create (V2)
- **Root Instructions & Prompts**: `README.md`, `AGENTS.md`, `ANTIGRAVITY.md`, `maker-prompt.md`, `checker-prompt.md`, `evaluator-rubric.md`, `clean-state-checklist.md`, `quality-document.md`
- **State & Directories**: `feature_list.json`, `progress.md`, `session-handoff.md`, `loop-state.md`, `evaluations/` (immutable per-iteration `evaluation-report-<id>-iter-<N>.md` & `evaluation-record-<id>-iter-<N>.json`), `plans/.gitkeep`, `.harness/` (runtime-managed state/events/archives)
- **Docs**: `docs/ARCHITECTURE.md`, `docs/PRODUCT.md`, `docs/RELIABILITY.md`, `docs/CI-ENFORCEMENT.md`, `docs/E2E-VERIFICATION.md`
- **Runtime & Config**: `package.json`, `package-lock.json`, `tsconfig.json`, `.gitignore`, `.gitattributes`, `src/` (`shared/`, `domain/`, `runtime/`, `adapters/`, `cli/`)
- **Verification & CI**: `init.sh`, `tools/audit-harness.sh`, `tools/ci-verify.sh`, `.github/workflows/harness-ci.yml`, `skills/harness-creator/SKILL.md`

## Rules
- Never create a root `evaluation-report.md`; store every evaluation immutably under `evaluations/`.
- Keep all source, test, script, and human-facing instruction files strictly `< 200` lines with pure LF (`\n`).
- Never mark a feature `"pass"` directly as Maker; only an independent Evaluator verdict applied through `harness gate` may authorize `"pass"`.

## Example Usage
"Use harness-creator to scaffold Antigravity Harness V2 with runtime quality gates and GitHub Actions CI for my new Node.js service."
