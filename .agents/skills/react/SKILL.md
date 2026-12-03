---
name: react
description: "Build and review idiomatic React 18/19 applications grounded in official react.dev docs: pure rendering, component composition, derived state, hook and Effect discipline, Transitions/Actions, and Server vs. Client boundaries. Use when writing React UI code. Don't use for TypeScript-only typing (typescript) or CSS-only design systems."
---

# React

> Primary Type: `KNOWLEDGE` | Bundle: `frontend` | License: `Apache-2.0` (Original research-driven AntiKit skill authored strictly from official `react.dev` documentation; zero material copied or adapted from `LICENSE_BLOCKED` sources per Gate A Decision A2).
> Grounded Standards (2026-12-03): [React Official Docs (`react.dev`)](https://react.dev/learn), [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect), [Rules of React](https://react.dev/reference/rules), and [React 19 Release Reference](https://react.dev/blog/2024/12/05/react-19).

## 1. Scope & Activation Boundaries
- **Owns**: React 18/19 component design, state ownership, derived-state discipline, Rules of Hooks, safe `useEffect` synchronization & cleanup, component composition, lists/keys, accessible forms & React 19 Transitions/Actions, Server vs. Client Component boundary placement, and measurement-driven rendering performance.
- **Composes with**: `typescript` (strict prop/state/event typing), `unit-testing` / `integration-testing` (component behavior tests), and `rest-api-design` (data fetching contracts).
- **Out of Scope**: Pure TypeScript compiler/ESM setup (`typescript`), Next.js App Router deployment specifics, backend API design (`rest-api-design`), or browser-extension manifest/MV3 architecture (`browser-extension-development`).
- **On-Demand References**:
  - Read [references/composition.md](references/composition.md) only when refactoring prop-drilling trees, designing reusable compound/slot components, or splitting Server vs. Client Component boundaries.
  - Read [references/hooks-and-rendering.md](references/hooks-and-rendering.md) only when auditing `useEffect` race conditions, React 19 form Actions/Transitions (`useActionState`, `useOptimistic`, `useTransition`), or profiling re-render bottlenecks.

## 2. Core React Invariants (Rules of React)
1. **Keep Rendering Pure**: Given the same props, state, and context, a component must return the same JSX without mutating objects/arrays in place, triggering network calls, or writing to external variables during render. Always create new copies when updating state (`setItems((prev) => [...prev, item])`).
2. **Minimize State — Derive Everything Computable During Render**:
   - Never store values in `useState` that can be computed directly from existing props or state (e.g., `filteredItems`, `fullName`, `totalPrice`).
   - Do **not** use `useEffect` to sync props into state or cascade state updates; either compute during render or reset child state cleanly via a changing `key` prop.
3. **Reserve `useEffect` Strictly for External Synchronization**:
   - Use `useEffect` only to synchronize with systems outside React (DOM APIs, browser subscriptions, timers, third-party widgets, or imperative data fetching when no framework/query cache is used).
   - Handle user events inside **event handlers** (not Effects).
   - Every async/subscription Effect must return a **cleanup function** (abort controller / `let ignore = false` guard / unsubscribe) so stale responses or StrictMode double-mounts never corrupt state or leak listeners.
4. **Obey Rules of Hooks & Honest Dependency Arrays**:
   - Call Hooks strictly at the top level of React function components or custom Hooks (never inside conditions, loops, or nested callbacks).
   - Never suppress `exhaustive-deps` lint warnings to hide stale closures; instead move functions inside the Effect, use updater functions `setCount((c) => c + 1)`, or restructure state.
5. **Use Stable Identity Keys on Lists**: Always pass a stable, unique domain ID as `key` (never array `index` when items can be inserted, deleted, filtered, or reordered, and never `Math.random()` during render which destroys component state on every render).
6. **Keep Server vs. Client Boundaries Minimal (When Using RSC)**: Default to Server Components for read-only data fetching/layout; push `"use client"` boundaries down to the smallest interactive leaf components and keep serialized props JSON-safe.
7. **Profile Before Memoizing**: Write clear, well-structured state boundaries (colocate state near consumers; pass `children` to isolate re-renders) before adding `React.memo`, `useMemo`, or `useCallback`. Only memoize when profiler evidence shows costly recalculation or referential stability is required by an Effect/memoized child.

## 3. Common Failure Modes
- **Effect Cascades & Race Conditions**: Fetching in `useEffect` without an `AbortController` / `ignore` cleanup lets slower earlier responses overwrite newer user selections.
- **Duplicate Source of Truth**: Copying `props.initialValue` into `useState` and then adding a `useEffect` to keep them in sync causes stale UI flashes and infinite loops.
- **Global State Overuse**: Lifting fast-changing form/modal state into top-level Context forces the entire subtree to re-render on every keystroke.
- **Non-Accessible Clickable `<div>`s**: Building interactive controls with `<div onClick>` instead of semantic `<button>`/`<a href>` breaks keyboard navigation and screen readers.

## 4. Verification & Evidence Requirements
Before concluding React UI work, verify:
- [ ] Component tests assert user-visible behavior (accessible roles/labels, loading/error/empty states, form submission) rather than internal Hook implementation details
- [ ] React StrictMode renders cleanly without leaked listeners, duplicate mutations, or stale-response races
- [ ] Type-check (`tsc --noEmit`) and lint (including `react-hooks` rules) pass with zero suppressed dependency warnings

## 5. Harness & Safety Boundaries
- This skill provides **advisory React engineering guidance** grounded in `react.dev`, not a UI test runner or Harness gate.
- Never install unapproved UI libraries or state frameworks without authorization; under Antigravity Harness V2, never self-authorize `feature_list.json` `status = "pass"`.
