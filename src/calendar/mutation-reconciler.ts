import type { AuthSessionRecord } from "../domain/account-binding.js";
import type { EventWriteEntry } from "../domain/storage-schemas.js";
import { getCalendarEventById, runWithSingleTokenRefresh, type CalendarGetOutcome, type TokenRefreshState } from "./calendar-http.js";
import { verifyFetchedEventMatchesIntent } from "./event-matcher.js";
import type { CalendarFetchLike, CalendarOAuthClient } from "./oauth-client.js";
import type { CalendarWriteLedger } from "./write-ledger.js";

export type MutationReconcileOutcome = "reconciled_saved" | "ready_for_retry" | "failed_closed" | "abandoned" | "unauthorized_break" | "skipped";

export async function reconcilePendingUpdateOrDeleteEntry(params: {
  readonly ledger: CalendarWriteLedger;
  readonly oauth: CalendarOAuthClient;
  readonly fetchFn: CalendarFetchLike;
  readonly timeoutMs: number;
  readonly nowMs: () => number;
  readonly wipeGeneration: number;
  readonly session: AuthSessionRecord;
  readonly entry: EventWriteEntry;
  readonly tokenState: TokenRefreshState;
  readonly signal?: AbortSignal;
}): Promise<MutationReconcileOutcome> {
  const { ledger, oauth, fetchFn, timeoutMs, nowMs, wipeGeneration, session, entry, tokenState, signal } = params;
  const outcome = await runWithSingleTokenRefresh<CalendarGetOutcome>(oauth, tokenState, (t) =>
    getCalendarEventById(fetchFn, { token: t, calendarEventId: entry.calendarEventId, timeoutMs, signal })
  );
  if (!outcome.ok) {
    if (outcome.kind === "unauthorized") return "unauthorized_break";
    if (outcome.kind !== "not_found") return "skipped";
    if (entry.pendingOperation === "delete") {
      const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
      const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "deleted", etag: null, updatedAt: nowMs() });
      return c.committed ? "reconciled_saved" : "abandoned";
    }
    const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
    const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "deleted", etag: null, updatedAt: nowMs() });
    return c.committed ? "failed_closed" : "abandoned";
  }

  const fetched = outcome.event;
  if (entry.pendingOperation === "delete") {
    if (fetched.status.toLowerCase() === "cancelled") {
      const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
      const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "deleted", etag: null, updatedAt: nowMs() });
      return c.committed ? "reconciled_saved" : "abandoned";
    }
    const snap = entry.previousSnapshot;
    const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
    const restored = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, {
      ...base, state: "saved", ...(snap ? { canonicalStartUtc: snap.canonicalStartUtc, canonicalEndUtc: snap.canonicalEndUtc, titleHash: snap.titleHash, htmlLink: snap.htmlLink } : {}),
      etag: fetched.etag ?? snap?.etag ?? entry.etag ?? null, updatedAt: nowMs()
    });
    return restored.committed ? "ready_for_retry" : "abandoned";
  }

  if (fetched.status.toLowerCase() === "cancelled") {
    const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
    const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "deleted", etag: null, updatedAt: nowMs() });
    return c.committed ? "failed_closed" : "abandoned";
  }
  const newCheck = await verifyFetchedEventMatchesIntent(fetched, entry);
  if (newCheck.match) {
    const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
    const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "saved", etag: newCheck.etag, htmlLink: newCheck.htmlLink ?? entry.htmlLink, updatedAt: nowMs() });
    return c.committed ? "reconciled_saved" : "abandoned";
  }
  const snap = entry.previousSnapshot;
  if (snap !== undefined) {
    const prevCheck = await verifyFetchedEventMatchesIntent(fetched, { calendarEventId: entry.calendarEventId, ...snap });
    if (prevCheck.match) {
      const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
      const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, {
        ...base, state: "saved", canonicalStartUtc: snap.canonicalStartUtc, canonicalEndUtc: snap.canonicalEndUtc,
        titleHash: snap.titleHash, etag: prevCheck.etag ?? snap.etag ?? null, htmlLink: prevCheck.htmlLink ?? snap.htmlLink, updatedAt: nowMs()
      });
      return c.committed ? "ready_for_retry" : "abandoned";
    }
  }
  const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
  const c = await ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "unknown_external_outcome", etag: fetched.etag ?? entry.etag ?? null, updatedAt: nowMs() });
  return c.committed ? "failed_closed" : "abandoned";
}
