import { createWriteAccountScope, isVerifiedAccountBinding, type AccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import { buildDeterministicCalendarEventId } from "../domain/event-id.js";
import { CompleteEventDraftSchema, type CompleteEventDraft } from "../domain/schemas.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import type { TrustedStorageBarrier } from "../domain/storage-barrier.js";
import type { OrderedLockCoordinator } from "../domain/storage-locks.js";
import type { EventWriteEntry } from "../domain/storage-schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { resolveAccountBinding, type AccountIdentityProbe } from "./account-resolver.js";
import { insertCalendarEvent, type CalendarInsertOutcome } from "./calendar-http.js";
import { hashNormalizedTitle } from "./event-matcher.js";
import { CalendarOAuthClient, normalizeCalendarTimeoutMs, type CalendarFetchLike, type ChromeIdentityPort, type RevokeTokenResult } from "./oauth-client.js";
import {
  makeWriteFailure, reconcilePendingWritesBatch, runWithSingleTokenRefresh, verifyConflictOrResumedEntry,
  type CalendarWriteResult, type ReconcilerDeps, type ReconciliationSummary, type TokenRefreshState
} from "./reconciler.js";
import { buildCalendarTemplateUrl } from "./template-url.js";
import { CalendarWriteLedger, isSameVerifiedAccountCalendar } from "./write-ledger.js";

export type { CalendarWriteResult, ReconciliationSummary } from "./reconciler.js";

export interface CreateCalendarEventInput {
  readonly suggestionId: string;
  readonly fingerprint: string;
  readonly draft: CompleteEventDraft;
  readonly interactive?: boolean;
  readonly signal?: AbortSignal;
}

export interface CalendarClientDeps {
  readonly local: KeyValueStorageArea;
  readonly barrier: TrustedStorageBarrier;
  readonly locks: OrderedLockCoordinator;
  readonly identity: ChromeIdentityPort;
  readonly identityProbe?: AccountIdentityProbe;
  readonly fetchFn?: CalendarFetchLike;
  readonly nowMs?: () => number;
  readonly timeoutMs?: number;
}

export class GoogleCalendarClient {
  private readonly oauth: CalendarOAuthClient;
  private readonly ledger: CalendarWriteLedger;
  private readonly fetchFn: CalendarFetchLike;
  private readonly identityProbe: AccountIdentityProbe | undefined;
  private readonly nowMs: () => number;
  private readonly timeoutMs: number;
  private readonly inFlightWrites = new Map<string, Promise<CalendarWriteResult>>();

  constructor(deps: CalendarClientDeps) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.timeoutMs = normalizeCalendarTimeoutMs(deps.timeoutMs);
    this.identityProbe = deps.identityProbe;
    this.oauth = new CalendarOAuthClient({ identity: deps.identity, fetchFn: this.fetchFn, revokeTimeoutMs: this.timeoutMs });
    this.ledger = new CalendarWriteLedger({ local: deps.local, barrier: deps.barrier, locks: deps.locks, nowMs: this.nowMs });
  }

  private reconcilerDeps(): ReconcilerDeps {
    return { ledger: this.ledger, oauth: this.oauth, fetchFn: this.fetchFn, nowMs: this.nowMs, timeoutMs: this.timeoutMs };
  }

  async connect(authEpochId: string, interactive = true, signal?: AbortSignal): Promise<{ readonly connected: boolean; readonly binding: AccountBinding; readonly abandonedCount: number }> {
    await this.ledger.ensureBarrierReady("calendar-connect");
    const token = await this.oauth.getToken(interactive);
    const binding: AccountBinding =
      token === null
        ? { status: "unverified", calendarId: "primary", reason: "disconnected" }
        : (await resolveAccountBinding({ token, nowMs: this.nowMs(), fetchFn: this.fetchFn, identityProbe: this.identityProbe, timeoutMs: this.timeoutMs, signal })).binding;
    const { abandonedCount } = await this.ledger.saveAuthSessionAndAbandonIneligible({
      schemaVersion: "1.0.0", authEpochId, binding, updatedAt: this.nowMs()
    });
    return { connected: isVerifiedAccountBinding(binding), binding, abandonedCount };
  }

  async disconnect(newAuthEpochId: string, signal?: AbortSignal): Promise<{ readonly abandonedCount: number; readonly revoke: RevokeTokenResult }> {
    await this.ledger.ensureBarrierReady("calendar-disconnect");
    const cachedToken = await this.oauth.getToken(false);
    const { abandonedCount } = await this.ledger.rotateAuthSessionAndAbandonPending(newAuthEpochId, "disconnected");
    const revoke = await this.oauth.revokeToken(cachedToken, signal);
    return { abandonedCount, revoke };
  }

  async createEventIdempotent(input: CreateCalendarEventInput): Promise<CalendarWriteResult> {
    const draft = CompleteEventDraftSchema.parse(input.draft);
    const fallbackTemplateUrl = buildCalendarTemplateUrl(draft);
    let snapshot: { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number };
    try {
      snapshot = await this.ledger.readAuthAndGeneration();
    } catch {
      return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, "not_dispatched", null, fallbackTemplateUrl, this.nowMs(), "Storage barrier unavailable");
    }
    const session = snapshot.session;
    if (session === null || !isVerifiedAccountBinding(session.binding)) {
      return makeWriteFailure("UNVERIFIED_ACCOUNT", false, "not_dispatched", null, fallbackTemplateUrl, this.nowMs(), "Verified Google account binding required");
    }
    const calendarEventId = await buildDeterministicCalendarEventId({
      accountBinding: session.binding, title: draft.title, startISO: draft.startISO,
      endISO: draft.endISO, location: draft.location, sourceFingerprint: input.fingerprint
    });
    const inFlightKey = `${session.binding.providerAccountId}:${calendarEventId}`;
    const existingFlight = this.inFlightWrites.get(inFlightKey);
    if (existingFlight !== undefined) return existingFlight;
    const promise = this.executeIdempotentWrite(snapshot.wipeGeneration, session, calendarEventId, draft, input, fallbackTemplateUrl);
    this.inFlightWrites.set(inFlightKey, promise);
    try {
      return await promise;
    } finally {
      this.inFlightWrites.delete(inFlightKey);
    }
  }

  private async executeIdempotentWrite(
    wipeGeneration: number, session: AuthSessionRecord, calendarEventId: string,
    draft: CompleteEventDraft, input: CreateCalendarEventInput, fallbackTemplateUrl: string
  ): Promise<CalendarWriteResult> {
    let dispatched = false;
    try {
      const existing = await this.ledger.readEntry(calendarEventId);
      if (existing !== null && existing.state === "saved" && isSameVerifiedAccountCalendar(existing.accountScope, session)) {
        return { ok: true, calendarEventId, htmlLink: existing.htmlLink, reconciled: true, deduplicated: true };
      }
      const token = await this.oauth.getToken(input.interactive ?? false);
      if (token === null) {
        return makeWriteFailure("AUTH_REQUIRED", true, "not_dispatched", calendarEventId, fallbackTemplateUrl, this.nowMs(), "Google Calendar authorization required");
      }
      const now = this.nowMs();
      const candidateEntry: EventWriteEntry = {
        calendarEventId, suggestionId: input.suggestionId, fingerprint: input.fingerprint,
        accountScope: createWriteAccountScope(session), state: "saving",
        canonicalStartUtc: normalizeToCanonicalUtcInstant(draft.startISO), canonicalEndUtc: normalizeToCanonicalUtcInstant(draft.endISO),
        titleHash: await hashNormalizedTitle(draft.title), htmlLink: null, attemptCount: 1, startedAt: now, updatedAt: now
      };
      const prepared = await this.ledger.persistSavingBeforeCall(wipeGeneration, session, candidateEntry);
      if (prepared.action === "already_saved") {
        return { ok: true, calendarEventId, htmlLink: prepared.entry.htmlLink, reconciled: true, deduplicated: true };
      }
      if (prepared.action === "wipe_mismatch" || prepared.action === "account_switched") {
        return makeWriteFailure("ACCOUNT_SWITCHED", false, "not_dispatched", calendarEventId, fallbackTemplateUrl, this.nowMs(), "Write cancelled before dispatch");
      }
      dispatched = true;
      const tokenState: TokenRefreshState = { token, refreshed: false };
      if (prepared.resumedFromSaving) {
        const resumed = await verifyConflictOrResumedEntry(this.reconcilerDeps(), {
          tokenState, expectedGeneration: wipeGeneration, session, entry: prepared.entry, fallbackTemplateUrl, signal: input.signal
        });
        if (resumed !== "NOT_FOUND_ON_REMOTE") return resumed;
      }
      const outcome = await runWithSingleTokenRefresh<CalendarInsertOutcome>(this.oauth, tokenState, (t) =>
        insertCalendarEvent(this.fetchFn, { token: t, calendarEventId, draft, timeoutMs: this.timeoutMs, signal: input.signal })
      );
      if (outcome.ok) {
        const committed = await this.ledger.commitOutcomeIfEpochAndGenerationMatch(wipeGeneration, session.authEpochId, {
          ...prepared.entry, state: "saved", htmlLink: outcome.htmlLink, updatedAt: this.nowMs()
        });
        return committed.committed
          ? { ok: true, calendarEventId, htmlLink: outcome.htmlLink, reconciled: false, deduplicated: false }
          : makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, this.nowMs(), "External event may exist; local session/generation rotated");
      }
      if (outcome.kind === "conflict") {
        const verified = await verifyConflictOrResumedEntry(this.reconcilerDeps(), {
          tokenState, expectedGeneration: wipeGeneration, session, entry: prepared.entry, fallbackTemplateUrl, signal: input.signal
        });
        return verified === "NOT_FOUND_ON_REMOTE"
          ? makeWriteFailure("PROVIDER_ERROR", true, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, this.nowMs(), "HTTP 409 followed by 404")
          : verified;
      }
      if (outcome.kind === "unauthorized" || outcome.httpStatus === 403) {
        if (!prepared.resumedFromSaving && prepared.entry.attemptCount === 1) {
          await this.ledger.removeFreshSavingEntryIfMatches(calendarEventId, wipeGeneration, session.authEpochId);
        }
        return makeWriteFailure("AUTH_REQUIRED", true, "confirmed_not_created", calendarEventId, fallbackTemplateUrl, this.nowMs(), outcome.message);
      }
      const code = outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : "PROVIDER_ERROR";
      return makeWriteFailure(code, true, "unknown_external_outcome", calendarEventId, fallbackTemplateUrl, this.nowMs(), outcome.message);
    } catch {
      return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, dispatched ? "unknown_external_outcome" : "not_dispatched", calendarEventId, fallbackTemplateUrl, this.nowMs(), "Storage barrier or ledger operation failed");
    }
  }

  async reconcilePendingWrites(signal?: AbortSignal): Promise<ReconciliationSummary> {
    return reconcilePendingWritesBatch(this.reconcilerDeps(), signal);
  }
}
