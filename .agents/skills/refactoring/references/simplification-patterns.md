# Refactoring Reference — Structural Moves & Language Idioms

> Load Condition: Read this reference only when choosing concrete structural refactoring moves or applying TypeScript/JavaScript, Python, or React simplification patterns.

## 1. Structural Signal-to-Move Catalog

| Signal | Concrete Refactoring Move | Watch-Out (Behavior Check) |
|--------|---------------------------|----------------------------|
| `3+` nested `if` levels | Invert checks into guard clauses with early returns | Preserve exact exception/return order when multiple conditions fail |
| Nested ternaries (`a ? b : c ? d : e`) | Replace with explicit `if/return` helper or `const` lookup table | Keep exhaustive fallback behavior identical |
| Boolean parameter flags (`run(true, false)`) | Replace with named options object or two explicit functions | Update all callers atomically or keep exported signature stable |
| Duplicated `5+`-line logic | Extract one canonical helper in the owning module | Do not force unrelated concepts together if their rules will diverge |
| Pass-through wrapper / single-impl factory | Inline wrapper and call underlying function directly | Confirm wrapper is not a deliberate test seam or public API boundary |
| Oversized module (`>200` lines in strict repos) | Split cohesive responsibilities into sibling modules + thin orchestrator | Avoid circular imports; preserve public re-exports |

## 2. Concise Language Idioms

### TypeScript / JavaScript
- Drop redundant `async`/`await` pass-throughs (`return await svc.find(id)` outside `try/catch` → `return svc.find(id)`), **except** inside `try/catch` where `await` is required to catch rejections!
- Replace verbose boolean `if (cond) return true; return false;` with `return Boolean(cond);`.
- Replace dense `.reduce()` object-spread chains with a clear `Map` or `for...of` loop when mutation stays local.

### Python
- Replace deeply nested `if data is not None: if data.is_valid(): ...` with flat guard clauses raising specific exceptions early.
- Use simple list/dict comprehensions when 1-line readable; keep explicit `for` loops when logic needs branching or side effects.

### React / JSX
- Flatten duplicate JSX return branches that differ only in props (`variant`, `label`) into local variables before a single `return`, while leaving structurally distinct states (loading/error/empty) clearly separated.
- Flag deep prop drilling for discussion rather than unilaterally introducing global context.
