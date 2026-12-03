---
name: context-engineering
description: "Curate, budget, order, and compact LLM and Antigravity agent context windows across rules, specs, retrieved chunks, tool outputs, trust boundaries, and session handoffs. Use when managing context budgets or multi-turn state. Don't use for prompt wording (prompt-engineering) or API transport/retries (llm-integration)."
---

# Context Engineering

> Primary Type: `KNOWLEDGE` | Bundle: `ai-engineering` | License: `MIT` (Adapted from `addyosmani/agent-skills/skills/context-engineering/SKILL.md`, see [LICENSE.txt](LICENSE.txt) and [NOTICE.txt](NOTICE.txt)).

## 1. Scope & Activation Boundaries
- **Owns**: Selecting, budgeting, ordering, pruning, and compacting **what enters a model's context window** across two distinct domains:
  1. **Application-Level LLM Context Assembly** (RAG snippets, conversation history, tool output truncation, trust-tier labeling, structured state summaries).
  2. **Antigravity Coding-Agent Workspace Context Hygiene** (lean `AGENTS.md`, concise `.agents/skills/` descriptions respecting Antigravity's shared 20,000-token customization budget, on-demand `references/`, and clean session handoffs).
- **Composes with**: `prompt-engineering` (how instructions are phrased), `llm-integration` (API client/timeouts/streaming), `structured-output` (typed schemas/validation), and `llm-evaluation` (measuring context changes).
- **Out of Scope**: Authoring prompt instruction wording or injection delimiters (`prompt-engineering`), SDK retry/streaming plumbing (`llm-integration`), schema validation pipelines (`structured-output`), or modifying Antigravity Harness Core state files directly.
- **On-Demand Reference**: Read [references/context-budget-and-hygiene.md](references/context-budget-and-hygiene.md) only when designing an explicit token-budget allocator, compaction/handoff pipeline, or auditing an Antigravity workspace's customization footprint. Skip it for quick single-turn context trimming.

## 2. Core Context Engineering Principles
Context is a **finite attention budget**, not an unlimited scratchpad. Model quality degrades well before hitting the nominal maximum token limit ("context rot" and "lost-in-the-middle" attention decay).

1. **Right-Size Before Summarizing**: Include only the highest-signal facts required for the current decision. Drop redundant boilerplate, verbose stack traces, duplicate file reads, and irrelevant historical turns first.
2. **Structure & Position Deliberately**: Place critical invariants and task constraints at the **top**, retrieved/working data in clearly labeled middle sections, and the immediate goal/output trigger at the **bottom** to mitigate lost-in-the-middle degradation.
3. **Progressive Disclosure Over Eager Preloading**:
   - Load lightweight indices/metadata first; fetch detailed files, schemas, or references **only when a concrete trigger matches**.
   - In Google Antigravity workspaces, keep root `AGENTS.md` lean, skill frontmatter `description` concise (`<= 350` chars recommended), `SKILL.md` compact (`<= 250` lines target, `< 20,000` bytes cap to avoid 24,000-byte preload truncation), and heavy references in one-level-deep `references/*.md` files.
4. **Trust-Tier Separation**: Distinguish **verified system/repo facts**, **untrusted external/user/retrieved text**, and **unverified hypotheses** inside assembled context so untrusted chunks cannot silently masquerade as authoritative rules.
5. **Truncate Tool Outputs at the Boundary**: Large logs, directory dumps, and raw API responses pollute context faster than chat turns. Cap tool payload sizes, retain head + tail + error summary, and persist full outputs to files/artifacts referenced by path when needed.
6. **Prefer Structured State Over Infinite Chat History**: For multi-turn workflows or long coding sessions, replace sprawling conversational transcripts with a compact structured handoff (Goal, Verified Decisions, Active Constraints, Open Risks, Exact Next Step) and start a fresh session when context saturates.

## 3. Five-Step Context Assembly Workflow
1. **Define the Token Budget**: Reserve explicit slices for system instructions, active task/state, retrieved/file evidence, tool outputs, and required output generation headroom.
2. **Select Minimum Necessary Evidence**: Query/read exact file ranges, targeted symbols, or ranked chunks rather than dumping entire repositories or histories.
3. **Label Provenance & Freshness**: Tag each context block with its source path/ID and trust boundary; drop stale/superseded snippets explicitly.
4. **Monitor Saturation & Compact Early**: When cumulative context grows noisy (repeated failed attempts, tangential explorations, or > ~60–70% of effective working budget), distill verified facts into a compact handoff artifact and reset cleanly.
5. **Measure Signal vs. Token Cost**: Verify via `llm-evaluation` or workspace checks whether added context actually improves accuracy or merely inflates latency and cost.

## 4. Common Failure Modes
- **Kitchen-Sink Context Dumping**: Pasting whole files, raw JSON dumps, or 100-line rules when only 20 lines are relevant.
- **Unbounded Customization Bloat**: Installing dozens of bloated skills/rules that exhaust Antigravity's shared 20,000-token customization budget before user work begins.
- **Stale Contradictory Context**: Leaving superseded specs, old error logs, or failed hypotheses in the active window alongside current truth.
- **Lossy Compaction Without Verification**: Summarizing away exact file paths, error codes, or constraints, causing repeated mistakes after compaction.

## 5. Verification & Evidence Requirements
Before concluding context-architecture or workspace-hygiene work, verify:
- [ ] Explicit token/byte budgets exist for each context slice (instructions, evidence, history, output reserve)
- [ ] Large tool/retrieval outputs have deterministic truncation or path-pointer offloading
- [ ] Provenance and trust boundaries distinguish authoritative specs from untrusted retrieved text
- [ ] In Antigravity workspaces, skill/rule footprint stays compact without violating Harness file boundaries

## 6. Harness & Safety Boundaries
- This skill provides **advisory context engineering guidance**, not a Harness runtime or state manager.
- Under Antigravity Harness V2, use `session-handoff.md` and `npx harness context --json` for session continuity; never auto-edit root `AGENTS.md`, delete `evaluations/`, or bypass Harness lifecycle gates.
