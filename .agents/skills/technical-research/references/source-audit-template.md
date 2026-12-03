# Technical Research — Source Audit & Comparative Report Template

> Load Condition: Read this reference only when auditing multiple OSS repositories, verifying licenses/provenance, or writing a persistent comparative technical research report.

## 1. Source Verification & License Ledger

| Candidate | Primary URL | Version / 40-Char SHA | Inspected Depth | License (Primary File) | Maintenance / Risk | Status |
|-----------|-------------|-----------------------|-----------------|------------------------|--------------------|--------|
| Standard Library (Baseline) | `<runtime docs>` | `<version>` | Direct docs | Host runtime | Zero extra deps | `VERIFIED` |
| `<Candidate A>` | `<url>` | `<tag / sha>` | Source + `LICENSE` | `MIT` / `Apache-2.0` | Active; low transitive count | `VERIFIED` |
| `<Candidate B>` | `<url>` | `<tag / sha>` | README only | Missing `LICENSE` | Unverified license text | `BLOCKED` |

## 2. Comparative Decision Matrix

| Criterion | Baseline (Stdlib / Existing) | Candidate A | Candidate B | Evidence / Notes |
|-----------|------------------------------|-------------|-------------|------------------|
| Functional Fit | <Honest rating> | <Rating> | <Rating> | <Cite exact API/docs> |
| Runtime & OS Parity | <Linux/macOS/Win> | <Parity> | <Parity> | <Native build / ESM caveats> |
| Security & License | <Status> | <Status> | <Status> | <SPDX + advisory check> |
| Footprint & Lock-In | <Low/Med/High> | <Level> | <Level> | <Transitive deps / exit cost> |

## 3. Epistemic Findings Summary
- **Verified Facts (`VERIFIED`)**: <Bullet list with exact URLs, versions/SHAs, and observed behavior>
- **Assumptions (`ASSUMPTION`)**: <Explicit unverified inferences that need runtime confirmation>
- **Unknowns (`UNKNOWN`)**: <Behavior not stated in docs and not yet measured in target environment>
- **Blockers (`BLOCKED`)**: <Missing licenses, auth walls, unsupported runtimes, or incompatible policies>

## 4. Recommendation & Next Action
- **Recommended Option**: `<Choice>` — <2–3 concrete sentences tied to criteria and constraints>.
- **Condition That Would Reverse Recommendation**: <Exact threshold or finding that flips the choice>.
- **Downstream Handoff**: Ready for `architecture-decision` (to record an immutable ADR) or a bounded POC spike if critical `UNKNOWN`s remain.
