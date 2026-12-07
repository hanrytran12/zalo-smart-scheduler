import { AuthSessionRecordSchema } from "../domain/account-binding.js";
import { isTrustworthyConversationId, sanitizeWatchedChatsMap } from "../domain/conversation-identity.js";
import { transitionSuggestionRecord } from "../domain/lifecycle.js";
import { pruneEventWriteEntries } from "../domain/retention.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "../domain/storage-locks.js";
import type { DomainStorageRepository } from "../domain/storage-repo.js";
import {
  ConsentRecordSchema, createDefaultConsent, createDefaultSettings, EventWriteStoreSchema,
  SettingsRecordSchema, STORAGE_KEYS, SuggestionQueueStoreSchema, WatchedChatsStoreSchema,
  type EventWriteEntry, type WatchedChatsStore
} from "../domain/storage-schemas.js";

export type ClearDataScope = "history" | "watched_chats" | "credentials" | "factory_reset";
export const DEFAULT_STALE_EXTRACTING_MS = 30_000;

export interface ScopedWipeResult {
  readonly newWipeGeneration: number;
  readonly unknownOutcomeWriteIds: readonly string[];
}

export async function invalidateLegacyWatchedChatsInStorage(deps: {
  readonly local: KeyValueStorageArea;
  readonly session: KeyValueStorageArea;
  readonly locks: OrderedLockCoordinator;
}): Promise<readonly string[]> {
  return deps.locks.withLocks([LOCK_NAMES.L2_SETTINGS_CONSENT, LOCK_NAMES.L5_SUGGESTIONS], async () => {
    let invalidated: readonly string[] = [];
    const rawWatched = (await deps.local.get(STORAGE_KEYS.WATCHED_CHATS))[STORAGE_KEYS.WATCHED_CHATS];
    if (rawWatched !== undefined) {
      const store = WatchedChatsStoreSchema.parse(rawWatched);
      const { cleaned, invalidatedChatIds } = sanitizeWatchedChatsMap(store.chats);
      invalidated = invalidatedChatIds;
      let needsWrite = invalidatedChatIds.length > 0;
      const verifiedChats: WatchedChatsStore["chats"] = {};
      for (const [id, entry] of Object.entries(cleaned)) {
        if (entry.identityStatus !== "verified") needsWrite = true;
        verifiedChats[id] = { ...entry, identityStatus: "verified" };
      }
      if (needsWrite) {
        await deps.local.set({ [STORAGE_KEYS.WATCHED_CHATS]: WatchedChatsStoreSchema.parse({ schemaVersion: "1.0.0", chats: verifiedChats }) });
      }
    }
    const rawSug = (await deps.session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
    if (rawSug !== undefined) {
      const queue = SuggestionQueueStoreSchema.parse(rawSug);
      const kept = queue.items.filter(
        (item) => item.origin !== "automatic" || item.state === "Saved" || item.state === "Saving" || isTrustworthyConversationId(item.chatId)
      );
      if (kept.length !== queue.items.length) {
        await deps.session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: kept } });
      }
    }
    return invalidated;
  });
}

export async function clearAutomaticSessionSuggestionsUnlocked(
  session: KeyValueStorageArea,
  chatId?: string
): Promise<void> {
  const raw = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
  if (raw === undefined) return;
  const queue = SuggestionQueueStoreSchema.parse(raw);
  const kept = queue.items.filter((item) => {
    if (item.origin !== "automatic") return true;
    if (chatId !== undefined && item.chatId !== chatId) return true;
    return item.state === "Saved" || item.state === "Saving";
  });
  await session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: kept } });
}

export async function reapStaleExtractingInSession(
  session: KeyValueStorageArea,
  locks: OrderedLockCoordinator,
  nowMs: number,
  staleAfterMs = DEFAULT_STALE_EXTRACTING_MS
): Promise<number> {
  return locks.withLock(LOCK_NAMES.L5_SUGGESTIONS, async () => {
    const raw = (await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS];
    if (raw === undefined) return 0;
    const queue = SuggestionQueueStoreSchema.parse(raw);
    let reaped = 0;
    const updated = queue.items.map((item) => {
      if (item.state === "Extracting" && nowMs - item.updatedAt > staleAfterMs) {
        reaped += 1;
        return transitionSuggestionRecord(
          item,
          "Failed",
          { failure: { kind: "extraction", code: "SW_RESTARTED", retryable: true, attemptsUsed: 0, failedAt: nowMs } },
          nowMs
        );
      }
      return item;
    });
    if (reaped > 0) {
      await session.set({ [STORAGE_KEYS.SUGGESTIONS]: { schemaVersion: "1.0.0", items: updated } });
    }
    return reaped;
  });
}

function collectAndProtectPendingWrites(
  entries: Record<string, EventWriteEntry>,
  preserveTerminalHistory: boolean,
  nowMs: number
): { readonly nextEntries: Record<string, EventWriteEntry>; readonly unknownIds: string[] } {
  const nextEntries: Record<string, EventWriteEntry> = {};
  const unknownIds: string[] = [];
  for (const [id, entry] of Object.entries(entries)) {
    if (entry.state === "saving" || entry.state === "unknown_external_outcome") {
      unknownIds.push(entry.calendarEventId);
      nextEntries[id] = { ...entry, state: "unknown_external_outcome", updatedAt: nowMs };
    } else if (preserveTerminalHistory) {
      nextEntries[id] = entry;
    }
  }
  return { nextEntries: pruneEventWriteEntries(nextEntries, nowMs), unknownIds };
}

export async function executeScopedLocalWipe(deps: {
  readonly scope: ClearDataScope;
  readonly newAuthEpochId: string;
  readonly local: KeyValueStorageArea;
  readonly session: KeyValueStorageArea;
  readonly locks: OrderedLockCoordinator;
  readonly repo: DomainStorageRepository;
  readonly nowMs: number;
}): Promise<ScopedWipeResult> {
  const { scope, newAuthEpochId, local, session, locks, repo, nowMs } = deps;
  if (scope === "factory_reset") {
    const res = await repo.revokeConsentAndWipe(newAuthEpochId);
    return { newWipeGeneration: res.newWipeGeneration, unknownOutcomeWriteIds: res.unknownOutcomeWriteIds };
  }
  if (scope === "watched_chats") {
    return locks.withLocks([LOCK_NAMES.L2_SETTINGS_CONSENT, LOCK_NAMES.L5_SUGGESTIONS], async () => {
      const raw = (await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT];
      const consent = raw === undefined ? createDefaultConsent(nowMs) : ConsentRecordSchema.parse(raw);
      await local.set({ [STORAGE_KEYS.WATCHED_CHATS]: { schemaVersion: "1.0.0", chats: {} } });
      await clearAutomaticSessionSuggestionsUnlocked(session);
      return { newWipeGeneration: consent.wipeGeneration, unknownOutcomeWriteIds: [] };
    });
  }
  if (scope === "credentials") {
    return locks.withLocks([LOCK_NAMES.L1_AUTH, LOCK_NAMES.L2_SETTINGS_CONSENT, LOCK_NAMES.L5_SUGGESTIONS, LOCK_NAMES.L6_EVENT_WRITES], async () => {
      const rawC = (await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT];
      const consent = rawC === undefined ? createDefaultConsent(nowMs) : ConsentRecordSchema.parse(rawC);
      const nextGen = consent.wipeGeneration + 1;
      const rawS = (await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
      const settings = rawS === undefined ? createDefaultSettings() : SettingsRecordSchema.parse(rawS);
      const rawW = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES];
      const writeStore = rawW === undefined ? { schemaVersion: "1.0.0" as const, entries: {} } : EventWriteStoreSchema.parse(rawW);
      const { nextEntries, unknownIds } = collectAndProtectPendingWrites(writeStore.entries, true, nowMs);
      await local.set({
        [STORAGE_KEYS.AUTH_SESSION]: AuthSessionRecordSchema.parse({
          schemaVersion: "1.0.0", authEpochId: newAuthEpochId,
          binding: { status: "unverified", calendarId: "primary", reason: "disconnected" }, updatedAt: nowMs
        }),
        [STORAGE_KEYS.CONSENT]: ConsentRecordSchema.parse({ ...consent, wipeGeneration: nextGen, updatedAt: nowMs }),
        [STORAGE_KEYS.SETTINGS]: SettingsRecordSchema.parse({ ...settings, geminiApiKey: "" }),
        [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: nextEntries }
      });
      await session.remove(STORAGE_KEYS.SUGGESTIONS);
      return { newWipeGeneration: nextGen, unknownOutcomeWriteIds: unknownIds };
    });
  }
  return locks.withLocks([LOCK_NAMES.L2_SETTINGS_CONSENT, LOCK_NAMES.L5_SUGGESTIONS, LOCK_NAMES.L6_EVENT_WRITES, LOCK_NAMES.L7_MSG_DEDUPE], async () => {
    const rawC = (await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT];
    const consent = rawC === undefined ? createDefaultConsent(nowMs) : ConsentRecordSchema.parse(rawC);
    const nextGen = consent.wipeGeneration + 1;
    const rawW = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES];
    const writeStore = rawW === undefined ? { schemaVersion: "1.0.0" as const, entries: {} } : EventWriteStoreSchema.parse(rawW);
    const { nextEntries, unknownIds } = collectAndProtectPendingWrites(writeStore.entries, false, nowMs);
    await local.set({
      [STORAGE_KEYS.CONSENT]: ConsentRecordSchema.parse({ ...consent, wipeGeneration: nextGen, updatedAt: nowMs }),
      [STORAGE_KEYS.MSG_DEDUPE]: { schemaVersion: "1.0.0", entries: {} },
      [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: nextEntries }
    });
    await session.remove([STORAGE_KEYS.SUGGESTIONS, STORAGE_KEYS.MANUAL_DRAFT]);
    return { newWipeGeneration: nextGen, unknownOutcomeWriteIds: unknownIds };
  });
}
