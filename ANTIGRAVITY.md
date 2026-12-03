# ANTIGRAVITY.md — Antigravity + Neon Guidelines

> Platform-specific operating guide and runtime adapter reference for running Antigravity Harness V2 in Google Antigravity (Desktop App, IDE, or `agy` CLI) with the Neon model.

## Invoking the Neon Model

- **Antigravity App / IDE**: Select **Gemini Neon** in Settings / Model Selection before starting Maker or Checker sessions.
- **Antigravity CLI (`agy`)**: Set the default model in `~/.gemini/antigravity-cli/settings.json` or select Neon in the TUI.
- **Role Recording**: Always record the active role (`generator` vs `evaluator`) in `loop-state.md` and preserve independent fresh contexts between Maker and Checker.

## Skill Discovery (Progressive Disclosure)

- Skills live in `skills/<skill-name>/SKILL.md` with YAML frontmatter (`name`, `description`).
- Antigravity reads only skill names and descriptions at startup and loads full instructions on demand.
- This repository ships `skills/harness-creator/SKILL.md` for scaffolding V2 project harnesses.

## Platform Adapter & Capability Modes (`antigravity-harness`)

Node.js runtime code cannot directly invoke Antigravity's agent-layer `invoke_subagent` tool. `AntigravityRuntimeAdapter` (`harness capabilities`) explicitly detects and reports three honest delegation modes:

| Mode | When Active | Runtime Behavior |
|------|-------------|------------------|
| `programmatic` | Explicit `CheckerExecutor` injected (automated tests or custom bridge) | Executes Checker with timeout/`AbortSignal`, validates output containment |
| `agent_assisted` | `ANTIGRAVITY_SUBAGENT_AVAILABLE=1` or `ANTIGRAVITY_AGENT_TOOLS` includes `invoke_subagent` | Generates unbiased `CheckerInputPacket` (`harness handoff`) for agent-layer `invoke_subagent`; returns `fallback_required` if called programmatically without an executor |
| `manual_fresh_session` | No programmatic executor and no subagent tool declared | Returns `fallback_required` with explicit fresh-session instructions; **never** silently substitutes Maker self-evaluation |

## Spawning the Independent Evaluator

### Option A: Native `invoke_subagent` Delegation (Preferred in Antigravity)

1. Maker completes self-verification, records evidence in `feature_list.json`, runs `harness transition self_verifying` and `harness submit --json`, writes `evaluation-request.md`, updates `loop-state.md`, and stops editing source files.
2. Maker runs `harness handoff --json` to obtain the sanitized `CheckerInputPacket` (`makerHistoryIncluded: false`, `freshContextRequired: true`, bound `runId`, `iterationId`, `snapshotHash`, and expected artifact paths).
3. Maker immediately spawns an independent Evaluator via `invoke_subagent` with `checker-prompt.md` as its system prompt and a fresh context, passing **only** the handoff binding and required input paths (no Maker rationale).
4. Evaluator independently executes verification commands, inspects every diff, writes immutable `evaluations/evaluation-report-<feature-id>-iter-<N>.md` and `evaluations/evaluation-record-<feature-id>-iter-<N>.json`, applies the verdict strictly via `npx harness gate <record-path> --json`, and updates `loop-state.md`.

### Option B: Manual Fresh-Session Fallback

Only when `invoke_subagent` is unavailable on the current surface:
1. Maker completes `harness submit --json`, generates `harness handoff --json`, and stops editing code.
2. Open a **new Antigravity conversation** (fresh context), provide `checker-prompt.md` and the handoff packet, and run the Evaluator pass including `harness gate`.
3. Resume the Maker session (`harness recover --json`) to address `FAIL` feedback or execute Step 9 handoff on `PASS`.

## Trust Boundary & Platform Constraints

- **Honest Local Boundary**: Under `workspace: "inherit"`, Maker and Checker share one OS account, filesystem, and Git credentials. Local runtime guards (`harness gate`, snapshot hashing, path containment, role checks) are deterministic engineering guardrails, **not** cryptographic isolation. Stronger isolation comes from fresh-context `invoke_subagent` (or `workspace: "branch"`) combined with GitHub Actions CI (.github/workflows/harness-ci.yml) and human-configured branch protection.
- **Permission & Sandbox Policies**: Respect workspace boundaries and permission policies; never push to remotes or alter remote GitHub settings without explicit human approval.
- **Evaluator Edit Scope**: Evaluator never edits application code; it writes only immutable `evaluations/` report/record files, invokes `harness gate`, and updates `loop-state.md` and `evaluatorNotes`.
- **Context & File Hygiene**: Keep all source, test, script, and instruction files strictly `< 200` lines with pure LF (`\n`). Machine-readable state (`feature_list.json`, `.harness/*.json`, `.jsonl`) and immutable `evaluations/` artifacts are exempt from the 200-line cap.

## Cross-Platform Command Execution (`bash`, `npm`)

- **macOS / Linux**: Run `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh .`, `npm run check`, `npm test`.
- **Windows (PowerShell / Antigravity Terminal)**:
  - Run `.sh` scripts through Git Bash: `& "C:\Program Files\Git\bin\bash.exe" -c "bash init.sh"`.
  - Keep pure LF endings (`.gitattributes` enforces `eol=lf`) and `100755` executable mode (`git update-index --chmod=+x <script>`).

## Portability Across Coding Agents

| Area | Antigravity + Neon | Claude Code | Codex |
|------|--------------------|-------------|-------|
| Primary rule file | `AGENTS.md` / `GEMINI.md` | `CLAUDE.md` | `AGENTS.md` |
| Skills format | `skills/<name>/SKILL.md` | `.claude/skills/` | `skills/` |
| Subagent isolation | `define_subagent` / `invoke_subagent` | Task subagents | Thread / sandbox tasks |
| Runtime adapter | `AntigravityRuntimeAdapter` | Custom `PlatformAdapter` | Custom `PlatformAdapter` |

To port Harness V2 to another agent platform, keep `AGENTS.md`, the `antigravity-harness` runtime, and Maker-Checker prompts unchanged and implement a new `PlatformAdapter` plus platform guide.
