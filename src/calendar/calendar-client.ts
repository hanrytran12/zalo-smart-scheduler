import { isVerifiedAccountBinding, type AccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import { buildDeterministicCalendarEventId } from "../domain/event-id.js";
import { CompleteEventDraftSchema, type CompleteEventDraft } from "../domain/schemas.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import type { TrustedStorageBarrier } from "../domain/storage-barrier.js";
import type { OrderedLockCoordinator } from "../domain/storage-locks.js";
import { resolveAccountBinding, type AccountIdentityProbe } from "./account-resolver.js";
import { executeCalendarCreate } from "./calendar-create.js";
import { DEFAULT_CALENDAR_RETRY_DELAY_MS } from "./calendar-http.js";
import { executeCalendarDelete, executeCalendarUpdate, type CalendarDeleteResult, type ExpectedPreviousSnapshot } from "./calendar-mutations.js";
import { CalendarOAuthClient, normalizeCalendarTimeoutMs, type CalendarFetchLike, type ChromeIdentityPort, type RevokeTokenResult } from "./oauth-client.js";
import { makeWriteFailure, reconcilePendingWritesBatch, type CalendarWriteResult, type ReconcilerDeps, type ReconciliationSummary } from "./reconciler.js";
import { buildCalendarTemplateUrl } from "./template-url.js";
import { CalendarWriteLedger } from "./write-ledger.js";

export type { CalendarDeleteResult, ExpectedPreviousSnapshot } from "./calendar-mutations.js";
export type { CalendarWriteResult, ReconciliationSummary } from "./reconciler.js";

export interface CreateCalendarEventInput { readonly suggestionId: string; readonly fingerprint: string; readonly draft: CompleteEventDraft; readonly interactive?: boolean; readonly signal?: AbortSignal }
export interface CalendarClientDeps {
  readonly local: KeyValueStorageArea; readonly barrier: TrustedStorageBarrier; readonly locks: OrderedLockCoordinator;
  readonly identity: ChromeIdentityPort; readonly identityProbe?: AccountIdentityProbe;
  readonly getProfileAccountId?: (signal?: AbortSignal) => Promise<string | null>;
  readonly fetchFn?: CalendarFetchLike; readonly nowMs?: () => number; readonly timeoutMs?: number; readonly retryDelayMs?: number;
}
export interface ConnectOutcome { readonly connected: boolean; readonly binding: AccountBinding; readonly abandonedCount: number; readonly stale?: boolean }

type InFlightMutation = { readonly op: "create" | "update" | "delete"; readonly promise: Promise<CalendarWriteResult | CalendarDeleteResult> };

export class GoogleCalendarClient {
  private readonly oauth: CalendarOAuthClient;
  private readonly ledger: CalendarWriteLedger;
  private readonly fetchFn: CalendarFetchLike;
  private readonly identityProbe: AccountIdentityProbe | undefined;
  private readonly getProfileAccountId: ((signal?: AbortSignal) => Promise<string | null>) | undefined;
  private readonly nowMs: () => number;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly inFlightMutations = new Map<string, InFlightMutation>();

  constructor(deps: CalendarClientDeps) {
    this.fetchFn = deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.timeoutMs = normalizeCalendarTimeoutMs(deps.timeoutMs);
    this.retryDelayMs = deps.retryDelayMs ?? DEFAULT_CALENDAR_RETRY_DELAY_MS;
    this.identityProbe = deps.identityProbe;
    this.getProfileAccountId = deps.getProfileAccountId;
    this.oauth = new CalendarOAuthClient({ identity: deps.identity, fetchFn: this.fetchFn, revokeTimeoutMs: this.timeoutMs });
    this.ledger = new CalendarWriteLedger({ local: deps.local, barrier: deps.barrier, locks: deps.locks, nowMs: this.nowMs });
  }

  private reconcilerDeps(): ReconcilerDeps {
    return { ledger: this.ledger, oauth: this.oauth, fetchFn: this.fetchFn, getProfileAccountId: this.getProfileAccountId, nowMs: this.nowMs, timeoutMs: this.timeoutMs, retryDelayMs: this.retryDelayMs };
  }
  private async safeGetProfileAccountId(signal?: AbortSignal): Promise<string | null> {
    if (this.getProfileAccountId === undefined || signal?.aborted) return null;
    try { const raw = await this.getProfileAccountId(signal); const t = typeof raw === "string" ? raw.trim() : ""; return t.length > 0 && t.length <= 128 ? t : null; }
    catch { return null; }
  }
  async getConnectedAccountIdHint(): Promise<string | undefined> {
    const snap = await this.ledger.readAuthAndGeneration();
    return snap.session !== null && isVerifiedAccountBinding(snap.session.binding) ? snap.session.binding.providerAccountId : undefined;
  }

  async connect(authEpochId: string, interactive = true, signal?: AbortSignal): Promise<ConnectOutcome> {
    await this.ledger.ensureBarrierReady("calendar-connect");
    const precondition = await this.ledger.beginConnectTransaction();
    const resolvedProfileId = this.getProfileAccountId !== undefined ? await this.safeGetProfileAccountId(signal) : undefined;
    let binding: AccountBinding;
    if (resolvedProfileId === null) binding = { status: "unverified", calendarId: "primary", reason: "identity_lookup_failed" };
    else {
      const token = await this.oauth.getToken(interactive, resolvedProfileId);
      if (token === null) binding = { status: "unverified", calendarId: "primary", reason: "disconnected" };
      else {
        const probe: AccountIdentityProbe | undefined = this.identityProbe !== undefined
          ? (resolvedProfileId === undefined ? this.identityProbe : { resolveVerifiedAccountId: async (t, s) => ((await this.identityProbe!.resolveVerifiedAccountId(t, s))?.trim() === resolvedProfileId ? resolvedProfileId : null) })
          : (resolvedProfileId !== undefined ? { resolveVerifiedAccountId: async () => resolvedProfileId } : undefined);
        binding = (await resolveAccountBinding({ token, nowMs: this.nowMs(), fetchFn: this.fetchFn, identityProbe: probe, timeoutMs: this.timeoutMs, signal })).binding;
      }
    }
    const commit = await this.ledger.commitConnectSessionIfCurrent(precondition, { schemaVersion: "1.0.0", authEpochId, binding, updatedAt: this.nowMs() });
    if (!commit.committed) return { connected: false, binding: { status: "unverified", calendarId: "primary", reason: "disconnected" }, abandonedCount: 0, stale: true };
    return { connected: isVerifiedAccountBinding(binding), binding, abandonedCount: commit.abandonedCount };
  }

  async disconnect(newAuthEpochId: string, signal?: AbortSignal, accountIdHint?: string): Promise<{ readonly abandonedCount: number; readonly revoke: RevokeTokenResult }> {
    await this.ledger.ensureBarrierReady("calendar-disconnect");
    const opSeq = await this.ledger.beginDisconnectOperation();
    const effectiveAccountId = accountIdHint ?? (await this.getConnectedAccountIdHint().catch(() => undefined)) ?? (await this.safeGetProfileAccountId(signal)) ?? undefined;
    const cachedToken = await this.oauth.getToken(false, effectiveAccountId);
    const { abandonedCount } = await this.ledger.rotateAuthSessionAndAbandonPending(newAuthEpochId, "disconnected", opSeq);
    return { abandonedCount, revoke: await this.oauth.revokeToken(cachedToken, signal) };
  }

  private async runCoalescedMutation<T extends CalendarWriteResult | CalendarDeleteResult>(
    op: "create" | "update" | "delete", calendarEventId: string, fallbackUrl: string | null, exec: () => Promise<T>
  ): Promise<T> {
    const key = `event:${calendarEventId}`;
    const existing = this.inFlightMutations.get(key);
    if (existing !== undefined) {
      if (existing.op === op) return existing.promise as Promise<T>;
      return { ok: false, error: { kind: "calendar_write", code: "PRECONDITION_FAILED", retryable: true, writeOutcome: "not_dispatched", calendarEventId, fallbackTemplateUrl: fallbackUrl, failedAt: this.nowMs() }, message: "Thao tác khác đang chạy trên cùng sự kiện — vui lòng thử lại sau giây lát." } as T;
    }
    const promise = exec();
    this.inFlightMutations.set(key, { op, promise });
    try { return await promise; } finally { this.inFlightMutations.delete(key); }
  }

  async createEventIdempotent(input: CreateCalendarEventInput): Promise<CalendarWriteResult> {
    const draft = CompleteEventDraftSchema.parse(input.draft);
    const fallbackTemplateUrl = buildCalendarTemplateUrl(draft);
    let snapshot: { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number };
    try { snapshot = await this.ledger.readAuthAndGeneration(); }
    catch { return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, "not_dispatched", null, fallbackTemplateUrl, this.nowMs(), "Storage barrier unavailable"); }
    if (snapshot.session === null || !isVerifiedAccountBinding(snapshot.session.binding)) return makeWriteFailure("UNVERIFIED_ACCOUNT", false, "not_dispatched", null, fallbackTemplateUrl, this.nowMs(), "Verified Google account binding required");
    const calendarEventId = await buildDeterministicCalendarEventId({ accountBinding: snapshot.session.binding, title: draft.title, startISO: draft.startISO, endISO: draft.endISO, location: draft.location, sourceFingerprint: input.fingerprint });
    return this.runCoalescedMutation("create", calendarEventId, fallbackTemplateUrl, () => executeCalendarCreate(this.reconcilerDeps(), {
      wipeGeneration: snapshot.wipeGeneration, session: snapshot.session!, calendarEventId, suggestionId: input.suggestionId, fingerprint: input.fingerprint,
      draft, interactive: input.interactive, signal: input.signal, fallbackTemplateUrl
    }));
  }

  updateExistingEvent(input: { readonly suggestionId: string; readonly fingerprint: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly expectedPrevious?: ExpectedPreviousSnapshot; readonly interactive?: boolean; readonly signal?: AbortSignal }): Promise<CalendarWriteResult> {
    const fallbackUrl = buildCalendarTemplateUrl(CompleteEventDraftSchema.parse(input.draft));
    return this.runCoalescedMutation("update", input.calendarEventId, fallbackUrl, () => executeCalendarUpdate(this.reconcilerDeps(), input));
  }

  deleteExistingEvent(input: { readonly calendarEventId: string; readonly expectedPrevious?: ExpectedPreviousSnapshot; readonly interactive?: boolean; readonly signal?: AbortSignal }): Promise<CalendarDeleteResult> {
    return this.runCoalescedMutation("delete", input.calendarEventId, null, () => executeCalendarDelete(this.reconcilerDeps(), input));
  }

  reconcilePendingWrites(signal?: AbortSignal): Promise<ReconciliationSummary> { return reconcilePendingWritesBatch(this.reconcilerDeps(), signal); }
}
