# Plan: initial-setup (Initial Project Setup & MV3 Toolchain)

## Acceptance Criteria
1. `package.json` defines passing non-placeholder `check`, `build`, and `test` scripts using strict TypeScript (`strict: true`, ESM), Vite (MV3 multi-entry build), React, Zod, and Vitest (offline deterministic tests).
2. `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, and `docs/RELIABILITY.md` reflect the approved Rev 3 V1 architecture, scope, trust boundaries, provider privacy/consent policy, and verification strategy (all `< 200` lines, pure LF).
3. `feature_list.json` preserves `initial-setup` acceptance criteria verbatim and defines the full acyclic 8-feature V1 roadmap with P0 security, privacy, idempotency, and functional acceptance criteria.
4. `.env.example` documents `VITE_GOOGLE_OAUTH_CLIENT_ID` (public identifier) and `VITE_EXTENSION_PUBLIC_KEY` (dev Extension ID pin), with zero real credentials and zero `client_secret`.
5. Baseline MV3 manifest config (`src/manifest-config.ts`) enforces least-privilege permissions (`storage`, `identity`, `contextMenus`), path-narrowed host permissions (including `https://oauth2.googleapis.com/revoke`), OAuth scope `calendar.events.owned`, and strict MV3 CSP; minimal MV3 entry points compile cleanly with `npm run check` and bundle cleanly with `npm run build`.
6. Deterministic offline tests in `tests/initial-setup.test.ts` pass using synthetic data only (`npm test`), and `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `npx harness scope-check --json`, and `npx harness verify --json` all exit `0`.

## Planned Files
- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `vite.config.ts`
- `vitest.config.ts`
- `.env.example`
- `docs/PRODUCT.md`
- `docs/ARCHITECTURE.md`
- `docs/RELIABILITY.md`
- `quality-document.md`
- `src/manifest-config.ts`
- `src/background/service-worker.ts`
- `src/content/content-entry.ts`
- `src/ui/popup/index.html`
- `src/ui/popup/main.tsx`
- `src/ui/options/index.html`
- `src/ui/options/main.tsx`
- `tests/initial-setup.test.ts`

## Verification Plan
1. `npm run check` — `tsc --noEmit` passes with `0` errors under strict ESM config.
2. `npm run build` — Vite bundles MV3 background, content script (standalone without ESM chunk imports), popup, options, and emits `dist/manifest.json`.
3. `npm test` — Vitest runs `tests/initial-setup.test.ts` offline with synthetic fixtures only (`0` failed, `0` skipped).
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .` — all exit `0` via Git Bash.
5. `npx harness scope-check --json` and `npx harness verify --json` — report `inScope: true` and `valid: true`.
