# React — Component Composition & Server/Client Boundaries

> Read this reference only when refactoring prop-drilling trees, designing reusable compound/slot components, or splitting Server vs. Client Component boundaries.

## 1. Prefer Composition (`children` / Slots) Over Prop Drilling
Before reaching for Context or a global store, pass already-constructed JSX down via `children` or named slot props (`header`, `sidebar`, `actions`):
- **Benefit 1 (Decoupling)**: Layout containers do not need to know or forward inner business props.
- **Benefit 2 (Render Isolation)**: When a wrapper component updates local state (e.g., scroll position or hover), React reuses its `children` element reference without re-rendering expensive child subtrees.

## 2. State Ownership Placement Rules
| Scope of State | Preferred Location |
|----------------|--------------------|
| Single input / popover / hover | Local `useState` inside that leaf component |
| Two sibling components needing sync | Lift to nearest common parent (and pass value + callback) |
| URL-shareable filter, search, pagination, active tab | URL query params / router state (single source of truth) |
| Remote server entity cache | Dedicated server-state / data-fetching layer (not raw `useState` mirrored across components) |
| Low-frequency app-wide theme / locale / auth user | Focused React Context split by update frequency (separate state context from stable dispatch context when needed) |

## 3. Server vs. Client Component Boundary Discipline (RSC Frameworks)
1. **Push `"use client"` to the Leaves**: Keep page shells, layouts, and data-loading wrappers as Server Components; extract only the interactive widget (form, modal, chart controls) into a small Client Component.
2. **Interleave via `children`**: A Client Component wrapper (e.g., `<Modal>` or `<Tabs>`) can render Server Components passed to it via `children` without converting those children into Client Components.
3. **Never Leak Server Secrets**: Never import server-only DB clients, secrets, or filesystem helpers into a module marked `"use client"`, and never pass raw sensitive objects across the RSC serialization boundary.
