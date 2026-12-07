import { evaluateReconciliationEligibility, isVerifiedAccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import type { CalendarWriteFailureMeta } from "../domain/lifecycle.js";
import type { EventWriteEntry } from "../domain/storage-schemas.js";
import { getCalendarEventById, runWithSingleTokenRefresh, type CalendarGetOutcome, type TokenRefreshState } from "./calendar-http.js";
import { verifyFetchedEventMatchesIntent } from "./event-matcher.js";
import { reconcilePendingUpdateOrDeleteEntry } from "./mutation-reconciler.js";
import type { CalendarFetchLike, CalendarOAuthClient } from "./oauth-client.js";
import type { CalendarWriteLedger } from "./write-ledger.js";

export { runWithSingleTokenRefresh, type TokenRefreshState };

export type CalendarWriteResult =
  | { readonly ok: true; readonly calendarEventId: string; readonly htmlLink: string | null; readonly reconciled: boolean; readonly deduplicated: boolean }
  | { readonly ok: false; readonly error: CalendarWriteFailureMeta; readonly message: string };

export interface ReconciliationSummary {
  readonly reconciledSaved: number;
  readonly abandonedAccountSwitch: number;
  readonly failedClosed: number;
  readonly skippedUnverifiedOrAuth: number;
  readonly readyForRetry: number;
  readonly barrierUnavailable: boolean;
}

export interface ReconcilerDeps {
  readonly ledger: CalendarWriteLedger;
  readonly oauth: CalendarOAuthClient;
  readonly fetchFn: CalendarFetchLike;
  readonly getProfileAccountId?: (signal?: AbortSignal) => Promise<string | null>;
  readonly nowMs: () => number;
  readonly timeoutMs: number;
  readonly retryDelayMs?: number;
}

export function makeWriteFailure(
  code: CalendarWriteFailureMeta["code"], retryable: boolean, writeOutcome: CalendarWriteFailureMeta["writeOutcome"],
  calendarEventId: string | null, fallbackTemplateUrl: string, failedAt: number, message: string
): CalendarWriteResult {
  return { ok: false, error: { kind: "calendar_write", code, retryable, writeOutcome, calendarEventId, fallbackTemplateUrl, failedAt }, message };
}

export async function verifyConflictOrResumedEntry(
  deps: ReconcilerDeps,
  params: { readonly tokenState: TokenRefreshState; readonly expectedGeneration: number; readonly session: AuthSessionRecord; readonly entry: EventWriteEntry; readonly fallbackTemplateUrl: string; readonly signal?: AbortSignal }
): Promise<CalendarWriteResult | "NOT_FOUND_ON_REMOTE"> {
  const live = await deps.ledger.readAuthAndGeneration();
  if (live.wipeGeneration !== params.expectedGeneration) {
    return makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", params.entry.calendarEventId, params.fallbackTemplateUrl, deps.nowMs(), "Wipe generation changed; halted reconciliation");
  }
  if (live.session === null || !evaluateReconciliationEligibility(params.entry.accountScope, live.session).allowed) {
    await deps.ledger.markSavingEntryAbandonedIfMatches(params.entry.calendarEventId, params.expectedGeneration, params.entry.accountScope.authEpochId);
    return makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", params.entry.calendarEventId, params.fallbackTemplateUrl, deps.nowMs(), "Account switched; halted reconciliation");
  }
  const outcome = await runWithSingleTokenRefresh<CalendarGetOutcome>(deps.oauth, params.tokenState, (t) =>
    getCalendarEventById(deps.fetchFn, { token: t, calendarEventId: params.entry.calendarEventId, timeoutMs: deps.timeoutMs, signal: params.signal })
  );
  if (!outcome.ok) {
    if (outcome.kind === "not_found") return "NOT_FOUND_ON_REMOTE";
    return makeWriteFailure(outcome.kind === "unauthorized" ? "AUTH_REQUIRED" : outcome.kind === "forbidden" ? "FORBIDDEN" : "NETWORK_LOST", outcome.kind !== "forbidden", "unknown_external_outcome", params.entry.calendarEventId, params.fallbackTemplateUrl, deps.nowMs(), outcome.message);
  }
  const check = await verifyFetchedEventMatchesIntent(outcome.event, params.entry);
  if (!check.match) {
    const writeOutcome = check.code === "EVENT_PREVIOUSLY_CANCELLED" ? "confirmed_not_created" : "unknown_external_outcome";
    await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(params.expectedGeneration, params.session.authEpochId, { ...params.entry, state: "unknown_external_outcome", updatedAt: deps.nowMs() });
    return makeWriteFailure(check.code, false, writeOutcome, params.entry.calendarEventId, params.fallbackTemplateUrl, deps.nowMs(), `Calendar reconciliation failed closed: ${check.code}`);
  }
  const { pendingOperation: _op, previousSnapshot: _ps, ...base } = params.entry;
  const savedCommit = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(params.expectedGeneration, params.session.authEpochId, { ...base, state: "saved", etag: check.etag, htmlLink: check.htmlLink, updatedAt: deps.nowMs() });
  if (!savedCommit.committed) {
    return makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", params.entry.calendarEventId, params.fallbackTemplateUrl, deps.nowMs(), "Session or wipe generation changed before local commit");
  }
  return { ok: true, calendarEventId: params.entry.calendarEventId, htmlLink: check.htmlLink, reconciled: true, deduplicated: false };
}

async function resolveLiveProfileId(deps: ReconcilerDeps, signal?: AbortSignal): Promise<string | null | undefined> {
  if (deps.getProfileAccountId === undefined) return undefined;
  try {
    const raw = await deps.getProfileAccountId(signal);
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
  } catch { return null; }
}

export async function reconcilePendingWritesBatch(deps: ReconcilerDeps, signal?: AbortSignal): Promise<ReconciliationSummary> {
  const summary = { reconciledSaved: 0, abandonedAccountSwitch: 0, failedClosed: 0, skippedUnverifiedOrAuth: 0, readyForRetry: 0, barrierUnavailable: false };
  let pending: readonly EventWriteEntry[];
  let initial: { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number };
  try { initial = await deps.ledger.readAuthAndGeneration(); pending = await deps.ledger.listSavingEntries(); }
  catch { return { ...summary, barrierUnavailable: true }; }
  if (pending.length === 0) return summary;
  if (initial.session === null || !isVerifiedAccountBinding(initial.session.binding)) {
    for (const entry of pending) {
      if (initial.session !== null && entry.accountScope.authEpochId !== initial.session.authEpochId &&
          await deps.ledger.markSavingEntryAbandonedIfMatches(entry.calendarEventId, initial.wipeGeneration, entry.accountScope.authEpochId)) summary.abandonedAccountSwitch += 1;
      else summary.skippedUnverifiedOrAuth += 1;
    }
    return summary;
  }
  const accountId = initial.session.binding.providerAccountId;
  const liveProfile = await resolveLiveProfileId(deps, signal);
  if (liveProfile === null) return { ...summary, skippedUnverifiedOrAuth: pending.length };
  if (liveProfile !== undefined && liveProfile !== accountId) {
    for (const entry of pending) if (await deps.ledger.markSavingEntryAbandonedIfMatches(entry.calendarEventId, initial.wipeGeneration, entry.accountScope.authEpochId)) summary.abandonedAccountSwitch += 1;
    return summary;
  }
  const initialToken = await deps.oauth.getToken(false, accountId);
  if (initialToken === null) return { ...summary, skippedUnverifiedOrAuth: pending.length };
  const tokenState: TokenRefreshState = { token: initialToken, refreshed: false, accountId };
  for (let i = 0; i < pending.length; i += 1) {
    const entry = pending[i]!;
    const live = await deps.ledger.readAuthAndGeneration();
    if (live.wipeGeneration !== initial.wipeGeneration || live.session?.authEpochId !== initial.session.authEpochId) { summary.skippedUnverifiedOrAuth += pending.length - i; break; }
    if (live.session === null) { summary.skippedUnverifiedOrAuth += 1; continue; }
    const elig = evaluateReconciliationEligibility(entry.accountScope, live.session);
    if (!elig.allowed) {
      if ((elig.reason === "ACCOUNT_MISMATCH" || elig.reason === "AUTH_EPOCH_ROTATED") && await deps.ledger.markSavingEntryAbandonedIfMatches(entry.calendarEventId, live.wipeGeneration, entry.accountScope.authEpochId)) summary.abandonedAccountSwitch += 1;
      else summary.skippedUnverifiedOrAuth += 1;
      continue;
    }
    if (entry.pendingOperation === "update" || entry.pendingOperation === "delete") {
      const res = await reconcilePendingUpdateOrDeleteEntry({ ledger: deps.ledger, oauth: deps.oauth, fetchFn: deps.fetchFn, timeoutMs: deps.timeoutMs, nowMs: deps.nowMs, wipeGeneration: live.wipeGeneration, session: live.session, entry, tokenState, signal });
      if (res === "reconciled_saved") summary.reconciledSaved += 1;
      else if (res === "ready_for_retry") summary.readyForRetry += 1;
      else if (res === "failed_closed") summary.failedClosed += 1;
      else if (res === "abandoned") summary.abandonedAccountSwitch += 1;
      else if (res === "unauthorized_break") { summary.skippedUnverifiedOrAuth += pending.length - i; break; }
      else summary.skippedUnverifiedOrAuth += 1;
      continue;
    }
    const outcome = await runWithSingleTokenRefresh<CalendarGetOutcome>(deps.oauth, tokenState, (t) => getCalendarEventById(deps.fetchFn, { token: t, calendarEventId: entry.calendarEventId, timeoutMs: deps.timeoutMs, signal }));
    if (!outcome.ok) {
      if (outcome.kind === "not_found") {
        const c = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(live.wipeGeneration, live.session.authEpochId, { ...entry, state: "unknown_external_outcome", updatedAt: deps.nowMs() });
        if (c.committed) summary.readyForRetry += 1; else summary.abandonedAccountSwitch += 1;
      } else if (outcome.kind === "unauthorized") { summary.skippedUnverifiedOrAuth += pending.length - i; break; }
      else summary.skippedUnverifiedOrAuth += 1;
      continue;
    }
    const check = await verifyFetchedEventMatchesIntent(outcome.event, entry);
    const { pendingOperation: _op, previousSnapshot: _ps, ...base } = entry;
    const commit = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(live.wipeGeneration, live.session.authEpochId, {
      ...base, state: check.match ? "saved" : "unknown_external_outcome", ...(check.match ? { etag: check.etag, htmlLink: check.htmlLink } : {}), updatedAt: deps.nowMs()
    });
    if (!commit.committed) summary.abandonedAccountSwitch += 1; else if (check.match) summary.reconciledSaved += 1; else summary.failedClosed += 1;
  }
  return summary;
}
