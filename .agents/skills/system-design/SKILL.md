---
name: system-design
description: "Design pragmatic component architecture, data models, API boundaries, state/consistency flows, security, and failure handling from concrete requirements. Use before building or evolving non-trivial systems. Don't use for raw ideation, clarifying requirements, single ADRs, or task-level coding plans."
---

# System Design

> Primary Type: `PROCESS` | Bundle: `core` | License: `Apache-2.0` (Original research-driven AntiKit skill).
> Grounded Principles (2026-12-03): Pragmatic modular architecture, simplicity-first design, explicit failure-mode analysis, and evolutionary boundaries (synthesized from established software architecture practices and [AWS Well-Architected](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) / [Google SRE](https://sre.google/sre-book/table-of-contents/) reliability fundamentals).

## 1. Scope, Simplicity Bias & Progressive Reference
- **Owns**: Translating validated requirements into component boundaries, data/storage models, API/integration contracts, state & concurrency flows, security/trust boundaries, failure modes, and operational/observability design.
- **Applies Broadly**: Works for traditional CRUD/business apps, backend APIs, frontend SPAs, AI-enabled systems, CLIs, browser extensions, infrastructure tools, and brownfield codebases alike.
- **Explicit Simplicity Bias (Mandatory)**: Start with the **simplest architecture that satisfies verified constraints** (typically a well-structured modular monolith, single database, and synchronous request-response). Never introduce microservices, CQRS, event sourcing, Kafka/message brokers, Clean Architecture layers, Kubernetes, or AI/RAG pipelines unless a verified scale, team-autonomy, latency, or fault-isolation requirement demands it — and explicitly justify the complexity cost if you do.
- **Out of Scope**: Discovering vague product ideas (`project-ideation`), gathering user requirements (`requirement-analysis`), authoring a standalone single-topic ADR (`architecture-decision`), or writing file-by-file coding tasks (`implementation-planning`).
- **On-Demand Reference**: Read [references/architecture-tradeoff-checklist.md](references/architecture-tradeoff-checklist.md) only when designing distributed/multi-service systems, high-throughput data flows, complex state machines, or formal design docs needing a full failure-mode & capacity checklist. Skip it for straightforward single-module designs.

## 2. Core System Design Process

### Step 1 — Anchor in Verified Constraints & Existing Codebase
1. Read the requirements/spec and inspect existing codebase architecture, runtime versions, storage engines, and deployment constraints first.
2. Record hard drivers explicitly: expected workload (requests/sec, data volume, growth horizon), latency/availability goals, consistency needs, security/compliance boundaries, team size, and operational capacity.
3. Mark missing drivers as `ASSUMPTION` (confirm with the human before locking in irreversible choices).

### Step 2 — Define Component & Trust Boundaries
1. Decompose by **cohesive domain responsibility** and **rate of change**, keeping dependency arrows strictly acyclic.
2. Draw explicit **trust boundaries** (untrusted client/browser/external webhook → validated edge/API → domain logic → persistence/third-party providers).
3. Define clean interfaces at module boundaries (typed contracts, schemas, error envelopes) while keeping internal implementation details encapsulated.
4. For brownfield systems, integrate with existing canonical patterns rather than introducing a parallel competing architecture in one corner of the repo.

### Step 3 — Model Data, State & Consistency
- Choose the simplest durable store fitting access patterns (e.g., relational PostgreSQL/SQLite for transactional domain state; avoid polyglot persistence without concrete query/scale proof).
- Identify source-of-truth entities, primary keys/indexes, idempotency keys for retried writes, and schema migration/backward-compatibility paths.
- Specify concurrency and consistency semantics explicitly (transactions, optimistic locking, rate limits, cache invalidation strategy — or justify why caching is unnecessary in v1).

### Step 4 — Analyze Failure Modes & Non-Functional Hygiene
For every external dependency, network hop, or stateful transition, answer:
1. **What fails?** (timeout, 429/5xx, partial write, duplicate delivery, process crash, memory spike)
2. **What is the blast radius and fallback?** (bounded timeouts, retries with jitter only on idempotent ops, graceful degradation, dead-letter/manual recovery)
3. **How do operators observe it?** (structured logs without secrets/PII, correlation IDs, health/readiness probes, key latency/error metrics)
4. **How is it secured?** (least-privilege credentials, authn/authz enforcement at every boundary, input validation, secret isolation)

### Step 5 — Evaluate Alternatives & Emit Design Output
- Compare at least **2 viable designs** (including the simplest baseline) with honest pros, cons, operational cost, and migration triggers (when to revisit the design later).
- Flag any expensive-to-reverse decision (e.g., DB engine, auth model, protocol) for a companion `architecture-decision` ADR.
- Produce a concise design document covering: Context & Drivers, Architecture Overview (text/Mermaid diagram), Components & Interfaces, Data/State Model, Failure Modes & Security, Alternatives & Complexity Justification, and Verification Strategy.

## 3. Completion & Human Authorization Boundaries
- Present the proposed architecture, explicit assumptions, and any high-impact trade-offs to the human before implementation planning or coding.
- Never silently add new infrastructure services, paid cloud dependencies, databases, or major frameworks without explicit approval.

## 4. Verification & Evidence Requirements
Confirm the design artifact satisfies:
- [ ] Every architectural component traces to a stated requirement or verified constraint (zero speculative layers)
- [ ] Simplest viable baseline was evaluated and any added complexity is explicitly justified
- [ ] Data ownership, boundaries, idempotency, error handling, and security trust boundaries are explicit
- [ ] Failure modes have concrete mitigations and observability hooks
- [ ] Unverified capacity/scale numbers are labeled `ASSUMPTION` rather than presented as measured facts

## 5. Harness & Safety Boundaries
- This skill provides **advisory architecture-design guidance**, not a runtime governance layer.
- Under Antigravity Harness V2, keep designs aligned with the approved feature scope, never modify `AGENTS.md` or `.harness/**`, and never self-authorize `feature_list.json` `status = "pass"`.
