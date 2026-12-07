import { createWriteAccountScope, isVerifiedAccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import type { CompleteEventDraft } from "../domain/schemas.js";
import type { EventWriteEntry } from "../domain/storage-schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { DEFAULT_CALENDAR_RETRY_DELAY_MS, insertCalendarEvent, runWithBoundedServerRetry, type CalendarInsertOutcome } from "./calendar-http.js";
import { hashNormalizedTitle } from "./event-matcher.js";
import {
  makeWriteFailure, runWithSingleTokenRefresh, verifyConflictOrResumedEntry,
  type CalendarWriteResult, type ReconcilerDeps, type TokenRefreshState
} from "./reconciler.js";
import { isSameVerifiedAccountCalendar } from "./write-ledger.js";

export async function executeCalendarCreate(
  deps: ReconcilerDeps,
  params: {
    readonly wipeGeneration: number;
    readonly session: AuthSessionRecord;
    readonly calendarEventId: string;
    readonly suggestionId: string;
    readonly fingerprint: string;
    readonly draft: CompleteEventDraft;
    readonly interactive?: boolean;
    readonly signal?: AbortSignal;
    readonly fallbackTemplateUrl: string;
  }
): Promise<CalendarWriteResult> {
  const { wipeGeneration, session, calendarEventId, suggestionId, fingerprint, draft, interactive, signal, fallbackTemplateUrl } = params;
  let dispatched = false;
  try {
    const accountId = isVerifiedAccountBinding(session.binding) ? session.binding.providerAccountId : "";
    if (deps.getProfileAccountId !== undefined) {
      let liveProfileId: string | null = null;
      try { liveProfileId = (await deps.getProfileAccountId(signal))?.trim() || null; } catch { liveProfileId = null; }
      if (liveProfileId === null) return makeWriteFailure("AUTH_REQUIRED", true, "not_dispatched", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Chrome profile identity unavailable");
      if (liveProfileId !== accountId) return makeWriteFailure("ACCOUNT_SWITCHED", false, "not_dispatched", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Chrome profile changed since authorization");
    }
    const existing = await deps.ledger.readEntry(calendarEventId);
    if (existing !== null && existing.state === "saved" && isSameVerifiedAccountCalendar(existing.accountScope, session)) {
      return { ok: true, calendarEventId, htmlLink: existing.htmlLink, reconciled: true, deduplicated: true };
    }
    const token = await deps.oauth.getToken(interactive ?? false, accountId);
    if (token === null) return makeWriteFailure("AUTH_REQUIRED", true, "not_dispatched", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Google Calendar authorization required");
    const now = deps.nowMs();
    const candidateEntry: EventWriteEntry = {
      calendarEventId, suggestionId, fingerprint, accountScope: createWriteAccountScope(session), state: "saving",
      canonicalStartUtc: normalizeToCanonicalUtcInstant(draft.startISO), canonicalEndUtc: normalizeToCanonicalUtcInstant(draft.endISO),
      titleHash: await hashNormalizedTitle(draft.title), pendingOperation: "create", htmlLink: null, attemptCount: 1, startedAt: now, updatedAt: now
    };
    const prepared = await deps.ledger.persistSavingBeforeCall(wipeGeneration, session, candidateEntry);
    if (prepared.action === "already_saved") return { ok: true, calendarEventId, htmlLink: prepared.entry.htmlLink, reconciled: true, deduplicated: true };
    if (prepared.action === "wipe_mismatch" || prepared.action === "account_switched") return makeWriteFailure("ACCOUNT_SWITCHED", false, "not_dispatched", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Write cancelled before dispatch");
    dispatched = true;
    const tokenState: TokenRefreshState = { token, refreshed: false, accountId };
    if (prepared.resumedFromSaving) {
      const resumed = await verifyConflictOrResumedEntry(deps, { tokenState, expectedGeneration: wipeGeneration, session, entry: prepared.entry, fallbackTemplateUrl, signal });
      if (resumed !== "NOT_FOUND_ON_REMOTE") return resumed;
    }
    const { outcome } = await runWithBoundedServerRetry(
      () => runWithSingleTokenRefresh<CalendarInsertOutcome>(deps.oauth, tokenState, (t) => insertCalendarEvent(deps.fetchFn, { token: t, calendarEventId, draft, timeoutMs: deps.timeoutMs, signal })),
      { retryDelayMs: deps.retryDelayMs ?? DEFAULT_CALENDAR_RETRY_DELAY_MS, signal }
    );
    if (outcome.ok) {
      const { pendingOperation: _op, previousSnapshot: _ps, ...base } = prepared.entry;
      const committed = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, { ...base, state: "saved", etag: outcome.etag, htmlLink: outcome.htmlLink, updatedAt: deps.nowMs() });
      return committed.committed
        ? { ok: true, calendarEventId, htmlLink: outcome.htmlLink, reconciled: false, deduplicated: false }
        : makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "External event may exist; local session/generation rotated");
    }
    if (outcome.kind === "conflict") {
      const verified = await verifyConflictOrResumedEntry(deps, { tokenState, expectedGeneration: wipeGeneration, session, entry: prepared.entry, fallbackTemplateUrl, signal });
      return verified === "NOT_FOUND_ON_REMOTE" ? makeWriteFailure("PROVIDER_ERROR", true, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "HTTP 409 followed by 404") : verified;
    }
    if (outcome.kind === "unauthorized" || outcome.kind === "forbidden" || outcome.kind === "rate_limited") {
      if (!prepared.resumedFromSaving && prepared.entry.attemptCount === 1) await deps.ledger.removeFreshSavingEntryIfMatches(calendarEventId, wipeGeneration, session.authEpochId);
      const code = outcome.kind === "forbidden" ? "FORBIDDEN" : outcome.kind === "rate_limited" ? "RATE_LIMITED" : "AUTH_REQUIRED";
      return makeWriteFailure(code, outcome.kind !== "forbidden", "confirmed_not_created", calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
    }
    const code = outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : "PROVIDER_ERROR";
    return makeWriteFailure(code, true, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
  } catch {
    return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, dispatched ? "unknown_external_outcome" : "not_dispatched", calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Storage barrier or ledger operation failed");
  }
}
