# Product Specification — zalo-smart-scheduler

> Scope, core deliverables, and engineering constraints for `zalo-smart-scheduler`.

## Overview
- **Project**: `zalo-smart-scheduler`
- **Delivery Model**: Feature-by-feature execution tracked in `feature_list.json` (`schemaVersion: "2.0.0"`) with independent Maker-Checker review.

## Engineering Standards
- Every feature requires an explicit plan (`plans/<feature-id>.md`), passing `npm run check` / `npm test`, and an independent Evaluator `PASS` via `npx harness gate`.
- Update this document during `initial-setup` with concrete user journeys, requirements, and performance targets.
