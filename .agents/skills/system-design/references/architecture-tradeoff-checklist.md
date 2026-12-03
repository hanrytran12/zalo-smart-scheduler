# System Design Reference — Complexity Gates, Failure Modes & Design Template

> Load Condition: Read this reference only when designing multi-component/distributed systems, stateful workflows, high-throughput services, or authoring a full formal system design document.

## 1. Complexity Justification Gates (Say "No" First)
Before introducing any pattern below, require a **verified concrete driver**:

| Pattern | Default Posture | Valid Justification Threshold |
|---------|-----------------|-------------------------------|
| Microservices / separate deployables | **Avoid** (use modular monolith) | Independent scaling bottlenecks, strict compliance isolation, or multiple autonomous teams shipping separately |
| Message broker / event bus | **Avoid** (use sync call or DB outbox) | Verified spike absorption, durable cross-service fan-out, or long-running async work that must survive crashes |
| Distributed cache (Redis, etc.) | **Avoid** (optimize queries/indexes first) | Measured read bottleneck or shared ephemeral state (rate limits/sessions) that DB cannot serve within latency SLO |
| CQRS / Event Sourcing | **Avoid** (use standard transactional tables + audit log) | Strict temporal replay / regulatory event ledger or extreme asymmetric read/write scale proven by measurements |
| AI / LLM / RAG pipeline | **Avoid** (use deterministic code/search first) | Unstructured natural-language task where deterministic rules/FTS demonstrably fail quality bar |

## 2. Failure-Mode & Resilience Checklist
- **Timeouts**: Every outbound HTTP/DB/RPC call has explicit connect + read timeouts (zero unbounded waits).
- **Idempotency**: Write endpoints/jobs subject to retries carry idempotency keys or natural unique constraints.
- **Partial Failure**: Multi-step mutations define atomic transactions, compensating actions, or transactional outbox recovery.
- **Backpressure**: Queues, batch sizes, pagination limits, and payload sizes enforce explicit upper bounds.
- **Startup & Shutdown**: Graceful shutdown drains in-flight requests and closes pools/handles cleanly.
- **Migration Safety**: Schema and API changes follow expand-and-contract so zero-downtime rollouts/rollbacks remain possible.

## 3. Concise System Design Document Template

```markdown
# System Design: <System / Feature Name>

## 1. Context, Goals & Verified Constraints
- **Source Spec**: <link or summary>
- **Hard Drivers**: <Scale, latency, consistency, budget, team, security>
- **Explicit Assumptions**: <Unverified estimates needing confirmation>

## 2. High-Level Architecture & Trust Boundaries
<ASCII or Mermaid diagram showing untrusted edges, modules, stores, and external deps>

## 3. Components & Boundary Contracts
| Component | Responsibility | Owned Data | Dependencies | Interface Contract |
|-----------|----------------|------------|--------------|--------------------|

## 4. Data Model & State Transitions
- **Entities & Keys**: <Core tables/collections, primary/foreign keys, critical indexes>
- **Consistency & Concurrency**: <Transaction boundaries, idempotency, locking>

## 5. Failure Modes, Security & Observability
| Failure Scenario | Detection | Mitigation / Fallback | Blast Radius |
|------------------|-----------|-----------------------|--------------|
- **Security Controls**: <Authn/Authz checks, secret isolation, boundary validation>
- **Observability**: <Structured logs, correlation IDs, health/readiness endpoints>

## 6. Alternatives Considered & Revisit Triggers
- **Baseline (Simplest)**: <Description + why chosen or outgrown>
- **Alternative**: <Description + trade-offs>
- **Revisit Trigger**: <Concrete metric/event justifying future re-architecture>
```
