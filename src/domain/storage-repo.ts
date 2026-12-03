import { AuthSessionRecordSchema, type AuthSessionRecord } from "./account-binding.js";
import { SuggestionRecordSchema, type SuggestionRecord } from "./lifecycle.js";
import {
  MSG_DEDUPE_TTL_MS,
  pruneEventWriteEntries,
  pruneMessageDedupeEntries,
  upsertBoundedSuggestionQueue
} from "./retention.js";
import type { KeyValueStorageArea } from "./storage-adapter.js";
import type { TrustedStorageBarrier } from "./storage-barrier.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "./storage-locks.js";
import {
  ConsentRecordSchema, EventWriteEntrySchema, EventWriteStoreSchema, ManualDraftRecordSchema,
  MessageDedupeEntrySchema, MessageDedupeStoreSchema, RateLimitStoreSchema, STORAGE_KEYS,
  SettingsRecordSchema, SuggestionQueueStoreSchema, createDefaultConsent, createDefaultSettings,
  type ConsentRecord, type EventWriteEntry, type EventWriteStore, type ManualDraftRecord,
  type MessageDedupeEntry, type MessageDedupeStore, type SettingsRecord
} from "./storage-schemas.js";
import { executeSafeRevokeAndWipe, type WipeOutcomeSummary } from "./storage-wipe.js";

export type GenerationGuardedCommitResult =
  | { readonly committed: true }
  | {
      readonly committed: false;
      readonly reason: "WIPE_GENERATION_MISMATCH";
      readonly externalSideEffectMayExist: boolean;
    };

export interface DomainStorageRepoDeps {
  readonly local: KeyValueStorageArea;
  readonly session: KeyValueStorageArea;
  readonly barrier: TrustedStorageBarrier;
  readonly locks: OrderedLockCoordinator;
  readonly nowMs?: () => number;
}

export class DomainStorageRepository {
  private readonly local: KeyValueStorageArea;
  private readonly session: KeyValueStorageArea;
  private readonly barrier: TrustedStorageBarrier;
  private readonly locks: OrderedLockCoordinator;
  private readonly nowMs: () => number;

  constructor(deps: DomainStorageRepoDeps) {
    this.local = deps.local;
    this.session = deps.session;
    this.barrier = deps.barrier;
    this.locks = deps.locks;
    this.nowMs = deps.nowMs ?? (() => Date.now());
  }

  private async readConsentUnlocked(): Promise<ConsentRecord> {
    const raw = (await this.local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT];
    return raw === undefined ? createDefaultConsent(this.nowMs()) : ConsentRecordSchema.parse(raw);
  }

  private async readSettingsUnlocked(): Promise<SettingsRecord> {
    const raw = (await this.local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
    return raw === undefined ? createDefaultSettings() : SettingsRecordSchema.parse(raw);
  }

  async readSettings(): Promise<SettingsRecord> {
    await this.barrier.ensureReady("read-settings");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, () => this.readSettingsUnlocked());
  }

  async updateSettings(updater: (current: SettingsRecord) => SettingsRecord): Promise<SettingsRecord> {
    await this.barrier.ensureReady("update-settings");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {
      const next = SettingsRecordSchema.parse(updater(await this.readSettingsUnlocked()));
      await this.local.set({ [STORAGE_KEYS.SETTINGS]: next });
      return next;
    });
  }

  async readConsent(): Promise<ConsentRecord> {
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, () => this.readConsentUnlocked());
  }

  async grantConsent(termsVersion: string): Promise<ConsentRecord> {
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {
      const next = ConsentRecordSchema.parse({
        ...(await this.readConsentUnlocked()),
        granted: true,
        acknowledgedTermsVersion: termsVersion,
        updatedAt: this.nowMs()
      });
      await this.local.set({ [STORAGE_KEYS.CONSENT]: next });
      return next;
    });
  }

  async writeAuthSession(session: AuthSessionRecord): Promise<void> {
    await this.barrier.ensureReady("write-auth-session");
    await this.locks.withLock(LOCK_NAMES.L1_AUTH, async () => {
      await this.local.set({ [STORAGE_KEYS.AUTH_SESSION]: AuthSessionRecordSchema.parse(session) });
    });
  }

  async revokeConsentAndWipe(newAuthEpochId: string): Promise<WipeOutcomeSummary> {
    return executeSafeRevokeAndWipe({
      local: this.local,
      session: this.session,
      locks: this.locks,
      newAuthEpochId,
      nowMs: this.nowMs()
    });
  }

  async commitSuggestionIfGenerationMatches(
    expectedGeneration: number,
    record: SuggestionRecord
  ): Promise<GenerationGuardedCommitResult> {
    const validated = SuggestionRecordSchema.parse(record);
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if ((await this.readConsentUnlocked()).wipeGeneration !== expectedGeneration) {
        return { committed: false, reason: "WIPE_GENERATION_MISMATCH", externalSideEffectMayExist: false };
      }
      return ctx.withNestedLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
        const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
        const queue =
          raw === undefined ? { schemaVersion: "1.0.0" as const, items: [] } : SuggestionQueueStoreSchema.parse(raw);
        const items = upsertBoundedSuggestionQueue(queue.items, validated);
        await this.session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items } });
        return { committed: true };
      });
    });
  }

  async commitEventWriteIfGenerationMatches(
    expectedGeneration: number,
    entry: EventWriteEntry
  ): Promise<GenerationGuardedCommitResult> {
    const validated = EventWriteEntrySchema.parse(entry);
    await this.barrier.ensureReady("commit-event-write");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if ((await this.readConsentUnlocked()).wipeGeneration !== expectedGeneration) {
        return { committed: false, reason: "WIPE_GENERATION_MISMATCH", externalSideEffectMayExist: true };
      }
      return ctx.withNestedLock(LOCK_NAMES.L6_EVENT_WRITES, async () => {
        const raw = (await this.local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES];
        const store: EventWriteStore =
          raw === undefined ? { schemaVersion: "1.0.0", entries: {} } : EventWriteStoreSchema.parse(raw);
        const pruned = pruneEventWriteEntries(
          { ...store.entries, [validated.calendarEventId]: validated },
          this.nowMs()
        );
        await this.local.set({ [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: pruned } });
        return { committed: true };
      });
    });
  }

  async recordMessageDedupe(fingerprint: string, status: MessageDedupeEntry["status"]): Promise<MessageDedupeStore> {
    return this.locks.withLock(LOCK_NAMES.L7_MSG_DEDUPE, async () => {
      const now = this.nowMs();
      const validated = MessageDedupeEntrySchema.parse({
        fingerprint, status, createdAt: now, expiresAt: now + MSG_DEDUPE_TTL_MS
      });
      const raw = (await this.local.get(STORAGE_KEYS.MSG_DEDUPE))[STORAGE_KEYS.MSG_DEDUPE];
      const store =
        raw === undefined ? { schemaVersion: "1.0.0" as const, entries: {} } : MessageDedupeStoreSchema.parse(raw);
      const next: MessageDedupeStore = {
        schemaVersion: "1.0.0",
        entries: pruneMessageDedupeEntries({ ...store.entries, [validated.fingerprint]: validated }, now)
      };
      await this.local.set({ [STORAGE_KEYS.MSG_DEDUPE]: next });
      return next;
    });
  }

  async saveManualDraft(text: string): Promise<ManualDraftRecord> {
    return this.locks.withLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
      const draft = ManualDraftRecordSchema.parse({ schemaVersion: "1.0.0", text, updatedAt: this.nowMs() });
      await this.session.set({ [STORAGE_KEYS.MANUAL_DRAFT]: draft });
      return draft;
    });
  }

  async recordRateLimitAttempt(maxAttempts: number, windowMs: number): Promise<boolean> {
    return this.locks.withLock(LOCK_NAMES.L4_RATE_LIMIT, async () => {
      const now = this.nowMs();
      const raw = (await this.session.get(STORAGE_KEYS.RATE_LIMIT))[STORAGE_KEYS.RATE_LIMIT];
      const store =
        raw === undefined ? { schemaVersion: "1.0.0" as const, attemptTimestamps: [] } : RateLimitStoreSchema.parse(raw);
      const active = store.attemptTimestamps.filter((ts) => now - ts < windowMs);
      if (active.length >= maxAttempts) return false;
      active.push(now);
      await this.session.set({ [STORAGE_KEYS.RATE_LIMIT]: { schemaVersion: "1.0.0", attemptTimestamps: active } });
      return true;
    });
  }
}
