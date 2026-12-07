import { AuthSessionRecordSchema, createWriteAccountScope, evaluateReconciliationEligibility, isVerifiedAccountBinding, type AuthSessionRecord, type UnverifiedAccountReason } from "../domain/account-binding.js";
import { pruneEventWriteEntries } from "../domain/retention.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import type { TrustedStorageBarrier } from "../domain/storage-barrier.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "../domain/storage-locks.js";
import { ConsentRecordSchema, createDefaultConsent, EventWriteEntrySchema, EventWriteStoreSchema, STORAGE_KEYS, type EventWriteEntry, type EventWriteStore, type PreviousWriteSnapshot } from "../domain/storage-schemas.js";

export interface AuthAndGenerationSnapshot { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number }
export interface ConnectPrecondition { readonly startWipeGeneration: number; readonly startAuthEpochId: string | null; readonly startAuthUpdatedAt: number | null; readonly startAuthOpSeq: number }
export type PrepareWriteOutcome =
  | { readonly action: "already_saved"; readonly entry: EventWriteEntry }
  | { readonly action: "proceed"; readonly entry: EventWriteEntry; readonly resumedFromSaving: boolean }
  | { readonly action: "wipe_mismatch" }
  | { readonly action: "account_switched"; readonly entry: EventWriteEntry };
export type PrepareMutationOutcome =
  | { readonly action: "proceed"; readonly entry: EventWriteEntry; readonly etag: string | null }
  | { readonly action: "already_deleted" | "account_switched" | "stale_suggestion" | "wipe_mismatch" };

export function isSameVerifiedAccountCalendar(scope: EventWriteEntry["accountScope"], session: AuthSessionRecord): boolean {
  return isVerifiedAccountBinding(session.binding) && scope.bindingStatus === "verified" && scope.providerAccountId === session.binding.providerAccountId && scope.calendarId === session.binding.calendarId;
}

export class CalendarWriteLedger {
  private readonly local: KeyValueStorageArea;
  private readonly barrier: TrustedStorageBarrier;
  private readonly locks: OrderedLockCoordinator;
  private readonly nowMs: () => number;
  private authOpSeq = 0;

  constructor(deps: { readonly local: KeyValueStorageArea; readonly barrier: TrustedStorageBarrier; readonly locks: OrderedLockCoordinator; readonly nowMs?: () => number }) {
    this.local = deps.local; this.barrier = deps.barrier; this.locks = deps.locks; this.nowMs = deps.nowMs ?? (() => Date.now());
  }

  ensureBarrierReady(operationName: string): Promise<void> { return this.barrier.ensureReady(operationName); }
  private async readAuthUnlocked(): Promise<AuthSessionRecord | null> { const r = (await this.local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION]; return r === undefined ? null : AuthSessionRecordSchema.parse(r); }
  private async readGenerationUnlocked(): Promise<number> { const r = (await this.local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT]; return (r === undefined ? createDefaultConsent(this.nowMs()) : ConsentRecordSchema.parse(r)).wipeGeneration; }
  private async readWriteStoreUnlocked(): Promise<EventWriteStore> { const r = (await this.local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES]; return r === undefined ? { schemaVersion: "1.0.0", entries: {} } : EventWriteStoreSchema.parse(r); }
  private writeEntriesUnlocked(entries: Record<string, EventWriteEntry>, now: number): Promise<void> { return this.local.set({ [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: pruneEventWriteEntries(entries, now) } }); }

  private async withWriteTransaction<T>(op: string, fn: (liveSession: AuthSessionRecord | null, wipeGen: number, store: EventWriteStore) => Promise<T>): Promise<T> {
    await this.barrier.ensureReady(op);
    return this.locks.withLock(LOCK_NAMES.L1_AUTH, async (ctx1) => {
      const liveSession = await this.readAuthUnlocked();
      return ctx1.withNestedLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx2) => {
        const wipeGen = await this.readGenerationUnlocked();
        return ctx2.withNestedLock(LOCK_NAMES.L6_EVENT_WRITES, async () => fn(liveSession, wipeGen, await this.readWriteStoreUnlocked()));
      });
    });
  }

  private async applyAuthSessionUnlocked(validated: AuthSessionRecord, store: EventWriteStore): Promise<{ readonly abandonedCount: number }> {
    await this.local.set({ [STORAGE_KEYS.AUTH_SESSION]: validated });
    const now = this.nowMs();
    let abandonedCount = 0;
    const nextEntries: Record<string, EventWriteEntry> = {};
    for (const [id, entry] of Object.entries(store.entries)) {
      if (entry.state === "saving" && !evaluateReconciliationEligibility(entry.accountScope, validated).allowed) {
        abandonedCount += 1;
        nextEntries[id] = EventWriteEntrySchema.parse({ ...entry, state: "abandoned_account_switch", updatedAt: now });
      } else nextEntries[id] = entry;
    }
    if (abandonedCount > 0) await this.writeEntriesUnlocked(nextEntries, now);
    return { abandonedCount };
  }

  async readAuthAndGeneration(): Promise<AuthAndGenerationSnapshot> {
    await this.barrier.ensureReady("calendar-read-auth");
    return this.locks.withLock(LOCK_NAMES.L1_AUTH, async (ctx) => ({ session: await this.readAuthUnlocked(), wipeGeneration: await ctx.withNestedLock(LOCK_NAMES.L2_SETTINGS_CONSENT, () => this.readGenerationUnlocked()) }));
  }
  async readEntry(calendarEventId: string): Promise<EventWriteEntry | null> {
    await this.barrier.ensureReady("calendar-read-entry");
    return this.locks.withLock(LOCK_NAMES.L6_EVENT_WRITES, async () => (await this.readWriteStoreUnlocked()).entries[calendarEventId] ?? null);
  }
  async beginConnectTransaction(): Promise<ConnectPrecondition> {
    await this.barrier.ensureReady("calendar-begin-connect");
    return this.locks.withLock(LOCK_NAMES.L1_AUTH, async (ctx) => {
      const session = await this.readAuthUnlocked();
      const wipeGeneration = await ctx.withNestedLock(LOCK_NAMES.L2_SETTINGS_CONSENT, () => this.readGenerationUnlocked());
      this.authOpSeq += 1;
      return { startWipeGeneration: wipeGeneration, startAuthEpochId: session?.authEpochId ?? null, startAuthUpdatedAt: session?.updatedAt ?? null, startAuthOpSeq: this.authOpSeq };
    });
  }
  async beginDisconnectOperation(): Promise<number> {
    await this.barrier.ensureReady("calendar-begin-disconnect");
    return this.locks.withLock(LOCK_NAMES.L1_AUTH, async () => { this.authOpSeq += 1; return this.authOpSeq; });
  }
  commitConnectSessionIfCurrent(pre: ConnectPrecondition, session: AuthSessionRecord): Promise<{ readonly committed: true; readonly abandonedCount: number } | { readonly committed: false }> {
    const validated = AuthSessionRecordSchema.parse(session);
    return this.withWriteTransaction("calendar-commit-connect", async (liveSession, liveGen, store) => {
      if (this.authOpSeq !== pre.startAuthOpSeq || liveGen !== pre.startWipeGeneration) return { committed: false };
      if ((liveSession?.authEpochId ?? null) !== pre.startAuthEpochId || (liveSession?.updatedAt ?? null) !== pre.startAuthUpdatedAt) return { committed: false };
      return { committed: true, ...(await this.applyAuthSessionUnlocked(validated, store)) };
    });
  }
  saveAuthSessionAndAbandonIneligible(session: AuthSessionRecord): Promise<{ readonly abandonedCount: number }> {
    const validated = AuthSessionRecordSchema.parse(session);
    return this.withWriteTransaction("calendar-write-auth", async (_l, _g, store) => { this.authOpSeq += 1; return this.applyAuthSessionUnlocked(validated, store); });
  }
  rotateAuthSessionAndAbandonPending(newAuthEpochId: string, reason: UnverifiedAccountReason, expectedAuthOpSeq?: number): Promise<{ readonly abandonedCount: number }> {
    const validated = AuthSessionRecordSchema.parse({ schemaVersion: "1.0.0", authEpochId: newAuthEpochId, binding: { status: "unverified", calendarId: "primary", reason }, updatedAt: this.nowMs() });
    return this.withWriteTransaction("calendar-rotate-auth", async (_l, _g, store) => {
      if (expectedAuthOpSeq !== undefined) { if (this.authOpSeq !== expectedAuthOpSeq) return { abandonedCount: 0 }; } else this.authOpSeq += 1;
      return this.applyAuthSessionUnlocked(validated, store);
    });
  }

  persistSavingBeforeCall(expectedGeneration: number, currentSession: AuthSessionRecord, candidate: EventWriteEntry): Promise<PrepareWriteOutcome> {
    return this.withWriteTransaction("calendar-persist-saving", async (liveSession, wipeGen, store) => {
      if (liveSession === null || !isVerifiedAccountBinding(liveSession.binding) || liveSession.authEpochId !== currentSession.authEpochId) return { action: "account_switched", entry: candidate };
      if (wipeGen !== expectedGeneration) return { action: "wipe_mismatch" };
      const existing = store.entries[candidate.calendarEventId];
      const now = this.nowMs();
      if (existing !== undefined) {
        if (!isSameVerifiedAccountCalendar(existing.accountScope, liveSession)) return { action: "account_switched", entry: existing };
        if (existing.state === "saved") return { action: "already_saved", entry: existing };
      }
      const resumedFromSaving = existing !== undefined && existing.state === "saving" && existing.accountScope.authEpochId === liveSession.authEpochId;
      const nextEntry = EventWriteEntrySchema.parse({ ...candidate, state: "saving", pendingOperation: "create", attemptCount: existing !== undefined ? existing.attemptCount + 1 : 1, startedAt: existing !== undefined ? existing.startedAt : now, updatedAt: now });
      await this.writeEntriesUnlocked({ ...store.entries, [nextEntry.calendarEventId]: nextEntry }, now);
      return { action: "proceed", entry: nextEntry, resumedFromSaving };
    });
  }

  prepareMutationBeforeCall(params: {
    readonly expectedGeneration: number; readonly currentSession: AuthSessionRecord; readonly calendarEventId: string; readonly operation: "update" | "delete";
    readonly suggestionId?: string; readonly fingerprint?: string;
    readonly targetIntent?: { readonly canonicalStartUtc: string; readonly canonicalEndUtc: string; readonly titleHash: string };
    readonly expectedPrevious?: { readonly canonicalStartUtc: string; readonly canonicalEndUtc: string; readonly titleHash: string };
  }): Promise<PrepareMutationOutcome> {
    return this.withWriteTransaction("calendar-prepare-mutation", async (liveSession, wipeGen, store) => {
      if (liveSession === null || !isVerifiedAccountBinding(liveSession.binding) || liveSession.authEpochId !== params.currentSession.authEpochId) return { action: "account_switched" };
      if (wipeGen !== params.expectedGeneration) return { action: "wipe_mismatch" };
      const existing = store.entries[params.calendarEventId];
      if (existing !== undefined) {
        if (!isSameVerifiedAccountCalendar(existing.accountScope, liveSession)) return { action: "account_switched" };
        if (existing.state === "deleted") return { action: "already_deleted" };
        if (existing.state === "saved" && params.expectedPrevious && (existing.canonicalStartUtc !== params.expectedPrevious.canonicalStartUtc || existing.canonicalEndUtc !== params.expectedPrevious.canonicalEndUtc || existing.titleHash !== params.expectedPrevious.titleHash)) return { action: "stale_suggestion" };
      }
      const now = this.nowMs();
      const prevSnap: PreviousWriteSnapshot | undefined = existing?.state === "saved"
        ? { canonicalStartUtc: existing.canonicalStartUtc, canonicalEndUtc: existing.canonicalEndUtc, titleHash: existing.titleHash, ...(existing.etag !== undefined ? { etag: existing.etag } : {}), htmlLink: existing.htmlLink }
        : existing?.previousSnapshot;
      const intent = params.targetIntent ?? { canonicalStartUtc: existing?.canonicalStartUtc ?? "1970-01-01T00:00:00Z", canonicalEndUtc: existing?.canonicalEndUtc ?? "1970-01-01T01:00:00Z", titleHash: existing?.titleHash ?? "0" };
      const nextEntry = EventWriteEntrySchema.parse({
        calendarEventId: params.calendarEventId, suggestionId: params.suggestionId ?? existing?.suggestionId ?? `mut_${params.calendarEventId}`,
        fingerprint: params.fingerprint ?? existing?.fingerprint ?? `mut_${params.calendarEventId}`, accountScope: createWriteAccountScope(liveSession),
        state: "saving", canonicalStartUtc: intent.canonicalStartUtc, canonicalEndUtc: intent.canonicalEndUtc, titleHash: intent.titleHash,
        ...(existing?.etag !== undefined ? { etag: existing.etag } : {}), pendingOperation: params.operation, ...(prevSnap !== undefined ? { previousSnapshot: prevSnap } : {}),
        htmlLink: existing?.htmlLink ?? null, attemptCount: existing !== undefined ? existing.attemptCount + 1 : 1, startedAt: existing?.startedAt ?? now, updatedAt: now
      });
      await this.writeEntriesUnlocked({ ...store.entries, [params.calendarEventId]: nextEntry }, now);
      return { action: "proceed", entry: nextEntry, etag: existing?.etag ?? null };
    });
  }
  restoreOrCleanupMutationIfMatches(calendarEventId: string, expectedGeneration: number, expectedAuthEpochId: string): Promise<boolean> {
    return this.withWriteTransaction("calendar-restore-mutation", async (liveSession, wipeGen, store) => {
      if (liveSession === null || liveSession.authEpochId !== expectedAuthEpochId || wipeGen !== expectedGeneration) return false;
      const existing = store.entries[calendarEventId];
      if (existing === undefined || existing.state !== "saving") return false;
      const rest = { ...store.entries };
      if (existing.previousSnapshot !== undefined) {
        const { pendingOperation: _op, previousSnapshot: snap, ...base } = existing;
        rest[calendarEventId] = EventWriteEntrySchema.parse({ ...base, state: "saved", canonicalStartUtc: snap.canonicalStartUtc, canonicalEndUtc: snap.canonicalEndUtc, titleHash: snap.titleHash, ...(snap.etag !== undefined ? { etag: snap.etag } : {}), htmlLink: snap.htmlLink, updatedAt: this.nowMs() });
      } else delete rest[calendarEventId];
      await this.writeEntriesUnlocked(rest, this.nowMs());
      return true;
    });
  }
  commitOutcomeIfEpochAndGenerationMatch(expectedGeneration: number, expectedAuthEpochId: string, entry: EventWriteEntry): Promise<{ readonly committed: boolean; readonly reason?: "WIPE_GENERATION_MISMATCH" | "AUTH_EPOCH_ROTATED" }> {
    const validated = EventWriteEntrySchema.parse(entry);
    return this.withWriteTransaction("calendar-commit-outcome", async (liveSession, wipeGen, store) => {
      if (liveSession === null || liveSession.authEpochId !== expectedAuthEpochId) return { committed: false, reason: "AUTH_EPOCH_ROTATED" };
      if (wipeGen !== expectedGeneration) return { committed: false, reason: "WIPE_GENERATION_MISMATCH" };
      await this.writeEntriesUnlocked({ ...store.entries, [validated.calendarEventId]: validated }, this.nowMs()); return { committed: true };
    });
  }
  removeFreshSavingEntryIfMatches(calendarEventId: string, expectedGeneration: number, expectedAuthEpochId: string): Promise<boolean> {
    return this.withWriteTransaction("calendar-cleanup-saving", async (liveSession, wipeGen, store) => {
      if (liveSession === null || liveSession.authEpochId !== expectedAuthEpochId || wipeGen !== expectedGeneration) return false;
      const existing = store.entries[calendarEventId];
      if (existing === undefined || existing.state !== "saving" || existing.attemptCount !== 1 || existing.accountScope.authEpochId !== expectedAuthEpochId) return false;
      const rest = { ...store.entries }; delete rest[calendarEventId]; await this.writeEntriesUnlocked(rest, this.nowMs()); return true;
    });
  }
  async listSavingEntries(): Promise<readonly EventWriteEntry[]> { await this.barrier.ensureReady("calendar-list-saving"); return this.locks.withLock(LOCK_NAMES.L6_EVENT_WRITES, async () => Object.values((await this.readWriteStoreUnlocked()).entries).filter((e) => e.state === "saving")); }
  async markSavingEntryAbandonedIfMatches(calendarEventId: string, expectedGeneration: number, expectedEntryEpochId: string): Promise<boolean> {
    await this.barrier.ensureReady("calendar-abandon-entry");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if ((await this.readGenerationUnlocked()) !== expectedGeneration) return false;
      return ctx.withNestedLock(LOCK_NAMES.L6_EVENT_WRITES, async () => {
        const store = await this.readWriteStoreUnlocked();
        const existing = store.entries[calendarEventId];
        if (existing === undefined || existing.state !== "saving" || existing.accountScope.authEpochId !== expectedEntryEpochId) return false;
        const now = this.nowMs(); await this.writeEntriesUnlocked({ ...store.entries, [calendarEventId]: EventWriteEntrySchema.parse({ ...existing, state: "abandoned_account_switch", updatedAt: now }) }, now); return true;
      });
    });
  }
}
