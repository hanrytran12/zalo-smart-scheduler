# Plan: e2e-hardening (Fixture Integration Tests, MV3 Security Audit & Golden Eval)

## Acceptance Criteria
1. End-to-end offline fixture integration suite verifies `automatic`, `context_menu`, and `manual_input` flows end-to-end across `ZaloDomAdapter` + `ContentRuntimeController` + Shadow DOM card + `ServiceWorkerOrchestrator` + `GeminiExtractor` (mock HTTP) + `GoogleCalendarClient` (mock Chrome Identity/HTTP) + React `PopupApp`/`OptionsApp`, including failure/recovery paths (irrelevant zero-call suppression, scroll/chat-switch suppression, OAuth failure Template URL fallback, ambiguous partialTemporal completion, cross-tab confirmation rejection, consent revocation/wipe, and scoped `N1` opt-out `CLEAR_SUGGESTIONS`).
2. MV3 security audit suite verifies least-privilege manifest (`identity.email` ID-only, `calendar.events.owned`, 4 origin-only `host_permissions`), strict `extension_pages` CSP & zero remote code/`eval`, isolated classic IIFE content bundle (`0` ES `import`/`export`, `0` `chrome.storage`, `0` `innerHTML`, closed Shadow DOM), `TRUSTED_CONTEXTS` fail-closed barrier & secret-free status/bundles, and strict TS hygiene (`0` `any`, `0` default exports in `src/`, `0` circular imports, `< 200` lines, pure LF).
3. Deterministic 40-case synthetic Vietnamese golden dataset (`eval/golden-vietnamese-synthetic.json`) & runner (`src/eval/golden-runner.ts`) evaluate offline (precision/recall, `0.65` calibration, zero secret leakage), with an opt-in synthetic-only live evaluation CLI (`src/eval/live-eval-cli.ts`) and honest `NOT_RUN` Chrome MV3 unpacked manual checklist documented in `README.md`.

## Planned Files
- `src/content/suggestion-queue.ts`
- `src/content/content-controller.ts`
- `src/content/content-entry.ts`
- `src/background/orchestrator.ts`
- `src/eval/golden-runner.ts`
- `src/eval/live-eval-cli.ts`
- `eval/golden-vietnamese-synthetic.json`
- `tests/e2e-hardening-integration.test.ts`
- `tests/e2e-hardening-security-audit.test.ts`
- `tests/e2e-hardening-golden-eval.test.ts`
- `docs/ARCHITECTURE.md`
- `README.md`

## Verification Plan
1. `npm run check` (`tsc --noEmit`) exits `0` with `0` errors.
2. `npm run build` (`vite build`) exits `0` with `0` warnings across 2 consecutive runs, producing deterministic MV3 bundles.
3. `npm test` (`vitest run`) executes all offline deterministic tests (`0` failures, `0` skipped) including cross-module E2E integration, MV3 security audit (hermetic Vite temp build so CI without pre-built `dist/` passes), and 40-case synthetic golden evaluation.
4. `bash init.sh`, `bash tools/audit-harness.sh .`, `bash tools/ci-verify.sh --static .`, `bash tools/ci-verify.sh --state .`, `npx harness scope-check --json`, and `npx harness verify --json` exit `0`.
5. Every created/modified source, test, eval, doc, and plan file is strictly `< 200` lines with pure LF (`0` CR bytes).
