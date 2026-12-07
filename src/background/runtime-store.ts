import { AuthSessionRecordSchema, isVerifiedAccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import { isTrustworthyConversationId, sanitizeWatchedChatsMap } from "../domain/conversation-identity.js";
import { resolveAuthorizedEventTarget } from "../domain/event-match.js";
import { assertConfirmationAuthorized, SuggestionRecordSchema, transitionSuggestionRecord, type SuggestionRecord } from "../domain/lifecycle.js";
import { PublicExtensionStatusSchema, type PublicExtensionStatus } from "../domain/messages.js";
import { MSG_DEDUPE_TTL_MS, pruneMessageDedupeEntries, upsertBoundedSuggestionQueue } from "../domain/retention.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import type { TrustedStorageBarrier } from "../domain/storage-barrier.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "../domain/storage-locks.js";
import { DomainStorageRepository, type GenerationGuardedCommitResult } from "../domain/storage-repo.js";
import {
  ConsentRecordSchema, createDefaultConsent, createDefaultSettings, MessageDedupeEntrySchema,
  MessageDedupeStoreSchema, SettingsRecordSchema, STORAGE_KEYS, SuggestionQueueStoreSchema,
  WatchedChatsStoreSchema, type ConsentRecord, type SettingsRecord, type WatchedChatsStore
} from "../domain/storage-schemas.js";
import type { WipeOutcomeSummary } from "../domain/storage-wipe.js";
import {
  clearAutomaticSessionSuggestionsUnlocked, DEFAULT_STALE_EXTRACTING_MS, executeScopedLocalWipe,
  invalidateLegacyWatchedChatsInStorage, reapStaleExtractingInSession, type ClearDataScope, type ScopedWipeResult
} from "./scoped-wipe.js";

export interface RuntimeStoreDeps { readonly local: KeyValueStorageArea; readonly session: KeyValueStorageArea; readonly barrier: TrustedStorageBarrier; readonly locks: OrderedLockCoordinator; readonly nowMs?: () => number; }
export type ClaimSavingOutcome =
  | { readonly ok: true; readonly startGeneration: number; readonly savingRecord: SuggestionRecord }
  | { readonly ok: false; readonly code: "UNAUTHORIZED_SENDER" | "CONFLICT_OR_STALE"; readonly message: string };
export type AtomicDismissOutcome =
  | { readonly ok: true; readonly fingerprint: string; readonly startGeneration: number; readonly committed: boolean }
  | { readonly ok: false; readonly code: "UNAUTHORIZED_SENDER" | "CONFLICT_OR_STALE"; readonly message: string };

export class ServiceWorkerRuntimeStore {
  readonly repo: DomainStorageRepository;
  private readonly local: KeyValueStorageArea;
  private readonly session: KeyValueStorageArea;
  private readonly barrier: TrustedStorageBarrier;
  private readonly locks: OrderedLockCoordinator;
  private readonly nowMs: () => number;

  constructor(deps: RuntimeStoreDeps) {
    this.local = deps.local;
    this.session = deps.session;
    this.barrier = deps.barrier;
    this.locks = deps.locks;
    this.nowMs = deps.nowMs ?? (() => Date.now());
    this.repo = new DomainStorageRepository(deps);
  }

  ensureBarrierReady(op: string): Promise<void> { return this.barrier.ensureReady(op); }
  readSettings(): Promise<SettingsRecord> { return this.repo.readSettings(); }
  readConsent(): Promise<ConsentRecord> { return this.repo.readConsent(); }
  grantConsent(termsVersion: string): Promise<ConsentRecord> { return this.repo.grantConsent(termsVersion); }
  revokeConsentAndWipe(newAuthEpochId: string): Promise<WipeOutcomeSummary> { return this.repo.revokeConsentAndWipe(newAuthEpochId); }
  commitSuggestionIfGenerationMatches(expectedGen: number, record: SuggestionRecord): Promise<GenerationGuardedCommitResult> { return this.repo.commitSuggestionIfGenerationMatches(expectedGen, record); }
  recordRateLimitAttempt(maxAttempts: number, windowMs: number): Promise<boolean> { return this.repo.recordRateLimitAttempt(maxAttempts, windowMs); }
  reapStaleExtractingSuggestions(staleAfterMs = DEFAULT_STALE_EXTRACTING_MS): Promise<number> { return reapStaleExtractingInSession(this.session, this.locks, this.nowMs(), staleAfterMs); }
  async invalidateLegacyWatchedChats(): Promise<readonly string[]> {
    await this.barrier.ensureReady("migrate-watched-chats");
    return invalidateLegacyWatchedChatsInStorage({ local: this.local, session: this.session, locks: this.locks });
  }
  async listSuggestionsForChat(chatId: string, _tabId?: number | null): Promise<readonly SuggestionRecord[]> {
    if (!isTrustworthyConversationId(chatId)) return [];
    return this.locks.withLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
      const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
      return raw === undefined ? [] : SuggestionQueueStoreSchema.parse(raw).items.filter((x) => x.chatId === chatId && x.origin === "automatic");
    });
  }

  private async readConsentUnlocked(): Promise<ConsentRecord> { const r = (await this.local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT]; return r === undefined ? createDefaultConsent(this.nowMs()) : ConsentRecordSchema.parse(r); }
  private async readWatchedChatsUnlocked(): Promise<WatchedChatsStore> { const r = (await this.local.get(STORAGE_KEYS.WATCHED_CHATS))[STORAGE_KEYS.WATCHED_CHATS]; return r === undefined ? { schemaVersion: "1.0.0", chats: {} } : WatchedChatsStoreSchema.parse(r); }

  async toggleWatchedChatAtomic(chatId: string, label: string, enabled: boolean): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: "CONSENT_REQUIRED" | "UNVERIFIED_CHAT_IDENTITY" }> {
    await this.barrier.ensureReady("toggle-chat-opt-in");
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if (enabled && !(await this.readConsentUnlocked()).granted) return { ok: false, reason: "CONSENT_REQUIRED" };
      if (enabled && !isTrustworthyConversationId(chatId)) return { ok: false, reason: "UNVERIFIED_CHAT_IDENTITY" };
      const { cleaned } = sanitizeWatchedChatsMap((await this.readWatchedChatsUnlocked()).chats);
      if (isTrustworthyConversationId(chatId)) cleaned[chatId.trim()] = { label, enabled, updatedAt: this.nowMs(), identityStatus: "verified" };
      await this.local.set({ [STORAGE_KEYS.WATCHED_CHATS]: WatchedChatsStoreSchema.parse({ schemaVersion: "1.0.0", chats: cleaned }) });
      if (!enabled) await ctx.withNestedLock(LOCK_NAMES.L5_SUGGESTIONS, () => clearAutomaticSessionSuggestionsUnlocked(this.session, chatId));
      return { ok: true };
    });
  }

  async isChatOptedIn(chatId: string): Promise<boolean> {
    if (!isTrustworthyConversationId(chatId)) return false;
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => (await this.readWatchedChatsUnlocked()).chats[chatId.trim()]?.enabled === true);
  }
  async isMessageAlreadyHandled(fingerprint: string): Promise<boolean> {
    return this.locks.withLock(LOCK_NAMES.L7_MSG_DEDUPE, async () => {
      const raw = (await this.local.get(STORAGE_KEYS.MSG_DEDUPE))[STORAGE_KEYS.MSG_DEDUPE];
      return raw !== undefined && pruneMessageDedupeEntries(MessageDedupeStoreSchema.parse(raw).entries, this.nowMs())[fingerprint] !== undefined;
    });
  }
  async hasActiveSuggestionForFingerprint(fingerprint: string, origin: SuggestionRecord["origin"]): Promise<boolean> {
    return this.locks.withLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
      const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
      return raw !== undefined && SuggestionQueueStoreSchema.parse(raw).items.some((x) => x.fingerprint === fingerprint && x.origin === origin && x.state !== "Dismissed" && x.state !== "Failed");
    });
  }

  async commitSuggestionIfAuthorized(expectedGen: number, record: SuggestionRecord, requireOptedInChatId: string | null): Promise<GenerationGuardedCommitResult> {
    const validated = SuggestionRecordSchema.parse(record);
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      const consent = await this.readConsentUnlocked();
      if (!consent.granted || consent.wipeGeneration !== expectedGen) return { committed: false, reason: "WIPE_GENERATION_MISMATCH", externalSideEffectMayExist: false };
      if (requireOptedInChatId !== null && (!isTrustworthyConversationId(requireOptedInChatId) || (await this.readWatchedChatsUnlocked()).chats[requireOptedInChatId.trim()]?.enabled !== true)) {
        return { committed: false, reason: "WIPE_GENERATION_MISMATCH", externalSideEffectMayExist: false };
      }
      return ctx.withNestedLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
        const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
        const queue = raw === undefined ? { schemaVersion: "1.0.0" as const, items: [] } : SuggestionQueueStoreSchema.parse(raw);
        await this.session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: upsertBoundedSuggestionQueue(queue.items, validated) } });
        return { committed: true };
      });
    });
  }

  async recordMessageDedupeIfGenerationMatches(expectedGen: number, fingerprint: string, status: "saved" | "dismissed"): Promise<boolean> {
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      if ((await this.readConsentUnlocked()).wipeGeneration !== expectedGen) return false;
      return ctx.withNestedLock(LOCK_NAMES.L7_MSG_DEDUPE, async () => {
        const now = this.nowMs();
        const entry = MessageDedupeEntrySchema.parse({ fingerprint, status, createdAt: now, expiresAt: now + MSG_DEDUPE_TTL_MS });
        const raw = (await this.local.get(STORAGE_KEYS.MSG_DEDUPE))[STORAGE_KEYS.MSG_DEDUPE];
        const cur = raw === undefined ? { schemaVersion: "1.0.0" as const, entries: {} } : MessageDedupeStoreSchema.parse(raw);
        await this.local.set({ [STORAGE_KEYS.MSG_DEDUPE]: { schemaVersion: "1.0.0", entries: pruneMessageDedupeEntries({ ...cur.entries, [entry.fingerprint]: entry }, now) } });
        return true;
      });
    });
  }

  async claimSuggestionForSaving(
    suggestionId: string, senderKind: "extension_page" | "zalo_content", senderTabId: number | null, expectedChatId: string | null, draftRevision: number,
    targetSpec?: { readonly requiredMode: "update" | "cancel"; readonly targetCalendarEventId?: string }
  ): Promise<ClaimSavingOutcome> {
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      const consent = await this.readConsentUnlocked();
      if (!consent.granted) return { ok: false, code: "CONFLICT_OR_STALE", message: "Consent required before saving event" };
      return ctx.withNestedLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
        const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
        const queue = raw === undefined ? { schemaVersion: "1.0.0" as const, items: [] } : SuggestionQueueStoreSchema.parse(raw);
        const record = queue.items.find((x) => x.suggestionId === suggestionId);
        if (record === undefined) return { ok: false, code: "CONFLICT_OR_STALE", message: "Suggestion not found or expired" };
        if (record.origin === "manual_input" && senderTabId !== null) return { ok: false, code: "UNAUTHORIZED_SENDER", message: "Content script cannot confirm manual_input suggestion" };
        try { assertConfirmationAuthorized(record, { origin: senderKind === "extension_page" ? "manual_input" : record.origin, tabId: senderTabId, chatId: expectedChatId, draftRevision }); }
        catch { return { ok: false, code: "CONFLICT_OR_STALE", message: "Confirmation authorization failed (stale, replayed, or cross-tab)" }; }
        if (targetSpec !== undefined && resolveAuthorizedEventTarget(record, targetSpec.requiredMode, targetSpec.targetCalendarEventId) === null) return { ok: false, code: "CONFLICT_OR_STALE", message: "Suggestion is not bound to an authorized target event" };
        const savingRecord = transitionSuggestionRecord(record, "Saving", {}, this.nowMs());
        await this.session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: upsertBoundedSuggestionQueue(queue.items, savingRecord) } });
        return { ok: true, startGeneration: consent.wipeGeneration, savingRecord };
      });
    });
  }

  async dismissSuggestionAtomic(suggestionId: string, senderTabId: number | null, draftRevision: number): Promise<AtomicDismissOutcome> {
    return this.locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async (ctx) => {
      const consent = await this.readConsentUnlocked();
      return ctx.withNestedLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
        const raw = (await this.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
        const queue = raw === undefined ? { schemaVersion: "1.0.0" as const, items: [] } : SuggestionQueueStoreSchema.parse(raw);
        const record = queue.items.find((x) => x.suggestionId === suggestionId);
        if (record === undefined || record.draftRevision !== draftRevision) return { ok: false, code: "CONFLICT_OR_STALE", message: "Suggestion not found or revision mismatch" };
        if ((record.origin === "manual_input" && senderTabId !== null) || (record.origin !== "manual_input" && record.tabId !== senderTabId)) return { ok: false, code: "UNAUTHORIZED_SENDER", message: "Sender does not own suggestion" };
        try {
          const dismissed = transitionSuggestionRecord(record, "Dismissed", {}, this.nowMs());
          await this.session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: upsertBoundedSuggestionQueue(queue.items, dismissed) } });
          return { ok: true, fingerprint: record.fingerprint, startGeneration: consent.wipeGeneration, committed: true };
        } catch { return { ok: false, code: "CONFLICT_OR_STALE", message: "Suggestion cannot be dismissed from current state" }; }
      });
    });
  }

  async readPublicExtensionStatus(activeChatId: string | null): Promise<PublicExtensionStatus> {
    await this.barrier.ensureReady("read-public-status");
    return this.locks.withLock(LOCK_NAMES.L1_AUTH, async (ctx) => {
      const rawAuth = (await this.local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION];
      const auth: AuthSessionRecord | null = rawAuth === undefined ? null : AuthSessionRecordSchema.parse(rawAuth);
      return ctx.withNestedLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {
        const rawSettings = (await this.local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
        const settings = rawSettings === undefined ? createDefaultSettings() : SettingsRecordSchema.parse(rawSettings);
        const consent = await this.readConsentUnlocked();
        const watched = await this.readWatchedChatsUnlocked();
        const verified = auth !== null && isVerifiedAccountBinding(auth.binding);
        return PublicExtensionStatusSchema.parse({
          hasGeminiKey: settings.geminiApiKey.trim().length > 0, googleConnected: verified,
          consentGranted: consent.granted, accountBindingStatus: verified ? "verified" : "unverified",
          activeChatOptedIn: activeChatId !== null && isTrustworthyConversationId(activeChatId) && watched.chats[activeChatId.trim()]?.enabled === true
        });
      });
    });
  }

  async clearScopedLocalData(scope: ClearDataScope, newAuthEpochId: string): Promise<ScopedWipeResult> {
    await this.barrier.ensureReady(`clear-data-${scope}`);
    return executeScopedLocalWipe({ scope, newAuthEpochId, local: this.local, session: this.session, locks: this.locks, repo: this.repo, nowMs: this.nowMs() });
  }
}
