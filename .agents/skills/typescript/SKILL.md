---
name: typescript
description: "Write strict, type-safe TypeScript across frontend and backend codebases using discriminated unions, exhaustive narrowing, validated unknown boundaries, constrained generics, and clean ESM/CJS module resolution. Use when designing or reviewing TypeScript code. Don't use for React UI composition (react) or REST endpoint semantics (rest-api-design)."
---

# TypeScript

> Primary Type: `KNOWLEDGE` | Bundle: `frontend` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Standards (2026-12-03): [TypeScript Official Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [TSConfig Reference](https://www.typescriptlang.org/tsconfig/), and [TypeScript ESM / Module Resolution Docs](https://www.typescriptlang.org/docs/handbook/modules/reference.html).

## 1. Scope & Activation Boundaries
- **Owns**: Type-level architecture, strict `tsconfig.json` baselines, narrowing & discriminated unions, exhaustive checks, runtime boundary validation from `unknown`, constrained generics, branded domain IDs, error modeling, and ESM/CJS module resolution hygiene across frontend, Node.js, and shared packages.
- **Composes with**: `react` (React component/hook patterns), `rest-api-design` (HTTP/REST API contracts), `structured-output` (Zod/JSON Schema validation for LLM outputs), and `unit-testing` (testing type guards and runtime parsers).
- **Out of Scope**: React rendering/hooks (`react`), HTTP/REST endpoint semantics (`rest-api-design`), or framework-specific backend routing (`fastapi`).
- **On-Demand Reference**: Read [references/tsconfig-narrowing-and-esm.md](references/tsconfig-narrowing-and-esm.md) only when configuring strict `tsconfig.json` options (`NodeNext` vs. `Bundler`), writing custom type guards/branded types, or debugging ESM/CJS dual-package resolution issues. Skip it for straightforward local typing.

## 2. Core TypeScript Invariants
1. **Strict Compiler Baseline**: Always enable `"strict": true` (which turns on `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`). Add `"noUncheckedIndexedAccess": true` and `"verbatimModuleSyntax": true` on new projects to catch undefined array/map lookups and strip type-only imports cleanly.
2. **Zero Unjustified `any` & Zero Blind `as` Casts**:
   - Use `unknown` for external/untrusted payloads (`JSON.parse`, HTTP bodies, `localStorage`, `process.env`, caught errors) and narrow via runtime schema parsers (e.g., Zod) or explicit type guards before passing into typed domain logic.
   - Never silence compiler errors with `as unknown as Target` or `!` non-null assertions without proving the invariant at runtime. If `any` is genuinely unavoidable (e.g., third-party interop), isolate it to one line with an inline justification comment.
3. **Model States with Discriminated Unions, Not Boolean Soup**:
   - Replace mutually dependent booleans (`{ loading, error, data }`) with explicit tagged unions (`{ status: "idle" } | { status: "loading" } | { status: "ok"; data: T } | { status: "error"; error: E }`).
   - Enforce exhaustiveness in `switch` branches via an `assertNever(x: never): never` helper so adding a new union member becomes a compile-time error everywhere it must be handled.
4. **Keep Generics Minimal & Constrained**: Introduce a generic type parameter only when it connects at least two positions (e.g., input to return type). Constrain generics (`<T extends { id: string }>`) rather than leaving unconstrained `<T>` that hides requirements; prefer readable named helper types over nested conditional-type gymnastics.
5. **Distinguish Domain Identifiers with Branded Types (When Risk Justifies It)**: When functions accept multiple string IDs (`userId`, `orderId`, `tenantId`), use lightweight nominal brands (`type UserId = string & { readonly __brand: "UserId" }`) constructed only through a validating factory to prevent argument swaps at compile time.
6. **Respect Module Resolution & `import type`**: Use `import type { ... }` for type-only imports (enforced by `verbatimModuleSyntax`), keep ESM/CJS settings aligned with `package.json` `"type": "module"`, and prefer named exports over default exports for reliable refactoring and tree-shaking.

## 3. Common Failure Modes
- **Type Assertions Masquerading as Validation**: Writing `const cfg = JSON.parse(raw) as AppConfig;` compiles cleanly and crashes at runtime on missing keys.
- **Unchecked Index Access**: Indexing `arr[0]` or `record[key]` without `noUncheckedIndexedAccess` silently treats `undefined` as `T`.
- **Enum Footguns**: TypeScript numeric `enum`s emit runtime reverse-mapping code and allow arbitrary numbers; prefer `as const` object maps or string literal unions (`type Role = "admin" | "member"`).
- **Broken Node ESM Imports**: Omitting `.js` extensions in relative imports when compiling with `"moduleResolution": "NodeNext"` causes runtime `ERR_MODULE_NOT_FOUND`.

## 4. Verification & Evidence Requirements
Before concluding TypeScript work, verify:
- [ ] `tsc --noEmit` (or repo type-check command) exits `0` under strict settings with zero new `@ts-ignore` / `@ts-expect-error` bypasses
- [ ] External inputs (`JSON.parse`, HTTP, env, storage) are typed `unknown` and validated at the boundary
- [ ] Discriminated unions have exhaustive handling tested on all variants and invalid/malformed inputs

## 5. Harness & Safety Boundaries
- This skill provides **advisory TypeScript engineering guidance**, not a compiler or Harness gate.
- Never weaken `tsconfig.json` strictness or silence type errors with `any`/`@ts-ignore` to make a build appear green; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
