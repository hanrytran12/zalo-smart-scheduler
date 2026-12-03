# Context Engineering — Budgets, Compaction & Antigravity Hygiene

> Read this reference only when designing an application token-budget allocator, a multi-turn compaction pipeline, or auditing an Antigravity workspace's customization footprint.

## 1. Track A — Application-Level LLM Context Allocator
Allocate a deterministic token budget **before** calling the LLM (`llm-integration`):

| Context Slice | Default Priority | Overflow Policy |
|---------------|------------------|-----------------|
| 1. System Rules & Output Contract | Fixed (never drop) | Fail fast at startup if over ceiling |
| 2. Current User Query / Task State | Fixed (never drop) | Reject or require user chunking if oversized |
| 3. Structured Working Memory / Decisions | High | Keep compact JSON/bullets; drop superseded keys |
| 4. Retrieved Evidence / Documents | Medium-High | Rank by relevance + diversity; deduplicate; cap per-chunk tokens; include source IDs |
| 5. Recent Conversation Turns | Medium | Keep last `N` turns verbatim; summarize older turns into structured state |
| 6. Tool Outputs | Bounded | Cap characters/lines at boundary; preserve exit status + error summary |
| 7. Output Reserve (`max_output_tokens`) | Fixed reserve | Always subtract from total window before allocating slices 3–6 |

- **Compaction Rule**: Preserve exact identifiers (IDs, file paths, numeric thresholds, constraints, and unresolved blockers) verbatim — never paraphrase identifiers into vague prose.

## 2. Track B — Google Antigravity Coding-Agent Context Hygiene
Keep workspace customizations fast and clean within Antigravity's verified constraints:
1. **Shared 20,000-Token Customization Ceiling**: Always-on rules (`AGENTS.md`, `.agents/rules/`) plus preloaded skill descriptions share a bounded context budget. Keep skill `description` `<= 350` chars and install only bundles relevant to the project.
2. **Preload vs. On-Demand Split**: Keep `SKILL.md` `< 250` lines and `<= 20,000` bytes (below Antigravity's verified 24,000-byte preload truncation limit). Move templates, matrices, and deep checklists into one-level-deep `references/*.md` files with explicit conditional load triggers.
3. **Subagent Context Isolation**: Delegate broad searches or independent verification to fresh-context subagents returning compact structured summaries instead of polluting the main conversation with raw search logs.
4. **Clean Session Reset**: After completing a milestone or recovering from a dead-end debugging loop, persist verified state in `session-handoff.md` (preserving exact hashes, file paths, and next steps) and start clean rather than dragging stale failure transcripts forward.
