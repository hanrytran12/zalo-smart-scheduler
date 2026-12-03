import { AuthSessionRecordSchema, evaluateReconciliationEligibility, isVerifiedAccountBinding, type AuthSessionRecord, type UnverifiedAccountReason } from "../domain/account-binding.js";
import { pruneEventWriteEntries } from "../domain/retention.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import type { TrustedStorageBarrier } from "../domain/storage-barrier.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "../domain/storage-locks.js";
import { ConsentRecordSchema, createDefaultConsent, EventWriteEntrySchema, EventWriteStoreSchema, STORAGE_KEYS, type EventWriteEntry, type EventWriteStore } from "../domain/storage-schemas.js";

export interface AuthAndGenerationSnapshot { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number }
export interface ConnectPrecondition {
  readonly startWipeGeneration: number;
  readonly startAuthEpochId: string | null;
  readonly startAuthUpdatedAt: number | null;
  readonly startAuthOpSeq: number;
}
export type PrepareWriteOutcome =
  | { readonly action: "already_saved"; readonly entry: EventWriteEntry }
  | { readonly action: "proceed"; readonly entry: EventWriteEntry; readonly resumedFromSaving: boolean }
  | { readonly action: "wipe_mismatch" }
  | { readonly action: "account_switched"; readonly entry: EventWriteEntry };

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
    this.local = deps.local;
    this.barrier = deps.barrier;
    this.locks = deps.locks;
    this.nowMs = deps.nowMs ?? (() => Date.now());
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

  commitConnectSessionIfCurrent(
    pre: ConnectPrecondition, session: AuthSessionRecord
  ): Promise<{ readonly committed: true; readonly abandonedCount: number } | { readonly committed: false }> {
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
      const nextEntry = EventWriteEntrySchema.parse({ ...candidate, state: "saving", attemptCount: existing !== undefined ? existing.attemptCount + 1 : 1, startedAt: existing !== undefined ? existing.startedAt : now, updatedAt: now });
      await this.writeEntriesUnlocked({ ...store.entries, [nextEntry.calendarEventId]: nextEntry }, now);
      return { action: "proceed", entry: nextEntry, resumedFromSaving };
    });
  }

  commitOutcomeIfEpochAndGenerationMatch(expectedGeneration: number, expectedAuthEpochId: string, entry: EventWriteEntry): Promise<{ readonly committed: boolean; readonly reason?: "WIPE_GENERATION_MISMATCH" | "AUTH_EPOCH_ROTATED" }> {
    const validated = EventWriteEntrySchema.parse(entry);
    return this.withWriteTransaction("calendar-commit-outcome", async (liveSession, wipeGen, store) => {
      if (liveSession === null || liveSession.authEpochId !== expectedAuthEpochId) return { committed: false, reason: "AUTH_EPOCH_ROTATED" };
      if (wipeGen !== expectedGeneration) return { committed: false, reason: "WIPE_GENERATION_MISMATCH" };
      await this.writeEntriesUnlocked({ ...store.entries, [validated.calendarEventId]: validated }, this.nowMs());
      return { committed: true };
    });
  }

  removeFreshSavingEntryIfMatches(calendarEventId: string, expectedGeneration: number, expectedAuthEpochId: string): Promise<boolean> {
    return this.withWriteTransaction("calendar-cleanup-saving", async (liveSession, wipeGen, store) => {
      if (liveSession === null || liveSession.authEpochId !== expectedAuthEpochId || wipeGen !== expectedGeneration) return false;
      const existing = store.entries[calendarEventId];
      if (existing === undefined || existing.state !== "saving" || existing.attemptCount !== 1 || existing.accountScope.authEpochId !== expectedAuthEpochId) return false;
      const rest = { ...store.entries };
      delete rest[calendarEventId];
      await this.writeEntriesUnlocked(rest, this.nowMs());
      return true;
    });
  }

  async listSavingEntries(): Promise<readonly EventWriteEntry[]> {
    await this.barrier.ensureReady("calendar-list-saving");
    return this.locks.withLock(LOCK_NAMES.L6_EVENT_WRITES, async () => Object.values((await this.readWriteStoreUnlocked()).entries).filter((e) => e.state === "saving"));
  }

  async markSavingEntryAbandonedIfMatches(calendarEventId: string, expectedGeneration: number, expectedEntryEpochId: string): Promise<boolean> {
    await this.barrier.ensureReady("calendar-abandon-entry");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if ((await this.readGenerationUnlocked()) !== expectedGeneration) return false;
      return ctx.withNestedLock(LOCK_NAMES.L6_EVENT_WRITES, async () => {
        const store = await this.readWriteStoreUnlocked();
        const existing = store.entries[calendarEventId];
        if (existing === undefined || existing.state !== "saving" || existing.accountScope.authEpochId !== expectedEntryEpochId) return false;
        const now = this.nowMs();
        await this.writeEntriesUnlocked({ ...store.entries, [calendarEventId]: EventWriteEntrySchema.parse({ ...existing, state: "abandoned_account_switch", updatedAt: now }) }, now);
        return true;
      });
    });
  }
}
