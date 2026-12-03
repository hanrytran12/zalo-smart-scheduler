# TypeScript — Strict TSConfig, Narrowing & ESM Resolution

> Read this reference only when configuring strict `tsconfig.json` baselines, writing type predicates/branded IDs, or resolving Node ESM vs. Bundler module issues.

## 1. Recommended Strict `tsconfig.json` Baseline
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "skipLibCheck": true
  }
}
```
- **Node.js ESM (`"type": "module"`)**: Set `"module": "NodeNext"` and `"moduleResolution": "NodeNext"`; use `.js` extensions on relative imports in `.ts` source files so emitted ESM runs directly on Node without bundler rewrites.
- **Vite / Next.js / Bundled Web Apps**: Set `"module": "ESNext"`, `"moduleResolution": "Bundler"`, and `"noEmit": true` (let `tsc --noEmit` type-check while the bundler emits).

## 2. Exhaustiveness & Boundary Narrowing Patterns
```ts
export function assertNever(value: never, context = "Unexpected variant"): never {
  throw new Error(`${context}: ${JSON.stringify(value)}`);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
```
- **Catch Blocks**: With `useUnknownInCatchVariables` (enabled by `strict`), narrow caught errors safely (`err instanceof Error ? err.message : String(err)`) instead of assuming `err.message` exists.
- **`satisfies` Operator**: Use `const routes = { ... } satisfies Record<string, RouteConfig>` to validate shape while preserving exact literal keys (unlike type annotations that widen keys to `string`).

## 3. Prefer Literal Unions / `as const` Over `enum`
```ts
export const ORDER_STATUSES = ["draft", "paid", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
```
- Zero runtime enum emit overhead, native JSON serialization clarity, and trivially iterable for runtime validation (`ORDER_STATUSES.includes(val)`).
