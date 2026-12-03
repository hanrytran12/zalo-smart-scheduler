# Technical Documentation Reference — Templates & Git Drift Audit

> Load Condition: Read this reference only when authoring a new README, public API reference, changelog, or auditing repository documentation drift using Git history.

## 1. Concise README Structure

```markdown
# <Project Name>
<One-paragraph factual description of what this project does and who it serves.>

## Quick Start
1. <Exact prerequisite check (e.g., Node >= 22 / Python >= 3.11)>
2. <Exact install command>
3. <Exact verify/test command>

## Common Commands
| Command | Purpose |
|---------|---------|
| `<build/check cmd>` | <Verified behavior> |
| `<test cmd>` | <Verified behavior> |

## Architecture & Guides
- <Brief directory map linking to deeper docs and ADRs rather than duplicating them>

## Licensing & Limitations
- <License pointer + honest known limitations>
```

## 2. Public API & Gotcha Documentation Patterns
- **Typed Interface Docstring**: Document preconditions, return semantics, exact error types/HTTP codes, and one minimal valid example; do not repeat types the signature already declares.
- **Inline Gotcha Pattern**: Explain *why* a non-obvious ordering, lock, cache, or platform quirk exists and link the governing ADR when applicable.

## 3. Append-Only Changelog Entry Pattern

```markdown
## [X.Y.Z] - YYYY-MM-DD
### Added / Changed / Fixed
- <User-visible behavior change with context or issue/PR reference>
```

*(Never rewrite or collapse prior historical entries — Git holds diffs while the changelog holds human-readable rationale.)*

## 4. Git-Backed Documentation Drift Check
When checking whether `docs/module.md` drifted behind `src/module.mjs`:

```bash
code=$(git log -1 --format=%H -- src/module.mjs)
doc=$(git log -1 --format=%H -- docs/module.md)
if [ -z "$code" ] || [ -z "$doc" ]; then echo "can't tell: missing commit history"
elif [ "$code" = "$doc" ]; then echo "current: changed together"
elif git merge-base --is-ancestor "$doc" "$code"; then echo "stale: code changed after doc"
elif git merge-base --is-ancestor "$code" "$doc"; then echo "current: doc updated after code"
else echo "can't tell: divergent or shallow history"; fi
```

- Always inspect the actual diff between `$doc` and `$code` when flagged `stale` — a whitespace-only code edit may not require a doc edit, while a signature/flag change always does.
- If history is unavailable or divergent, report `can't tell` and verify by reading the code directly.
