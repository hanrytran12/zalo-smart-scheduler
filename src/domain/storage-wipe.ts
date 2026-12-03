import { AuthSessionRecordSchema, type AuthSessionRecord } from "./account-binding.js";
import type { KeyValueStorageArea } from "./storage-adapter.js";
import { LOCK_NAMES, type OrderedLockCoordinator } from "./storage-locks.js";
import {
  ConsentRecordSchema,
  EventWriteStoreSchema,
  STORAGE_KEYS,
  createDefaultConsent,
  createDefaultSettings,
  type EventWriteEntry,
  type EventWriteStore,
  type MessageDedupeStore,
  type WatchedChatsStore
} from "./storage-schemas.js";

export interface WipeOutcomeSummary {
  readonly newWipeGeneration: number;
  readonly unknownOutcomeWriteIds: readonly string[];
  readonly externalSideEffectNotice:
    | "none"
    | "local_cancelled_external_requests_may_still_complete";
}

export async function executeSafeRevokeAndWipe(deps: {
  readonly local: KeyValueStorageArea;
  readonly session: KeyValueStorageArea;
  readonly locks: OrderedLockCoordinator;
  readonly newAuthEpochId: string;
  readonly nowMs: number;
}): Promise<WipeOutcomeSummary> {
  return deps.locks.withLocks(
    [
      LOCK_NAMES.L1_AUTH,
      LOCK_NAMES.L2_SETTINGS_CONSENT,
      LOCK_NAMES.L5_SUGGESTIONS,
      LOCK_NAMES.L6_EVENT_WRITES,
      LOCK_NAMES.L7_MSG_DEDUPE
    ],
    async () => {
      const rawConsent = (await deps.local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT];
      const currentConsent =
        rawConsent === undefined ? createDefaultConsent(deps.nowMs) : ConsentRecordSchema.parse(rawConsent);
      const nextGen = currentConsent.wipeGeneration + 1;

      const revokedConsent = ConsentRecordSchema.parse({
        schemaVersion: "1.0.0",
        granted: false,
        acknowledgedTermsVersion: null,
        updatedAt: deps.nowMs,
        wipeGeneration: nextGen
      });

      const disconnectedSession: AuthSessionRecord = AuthSessionRecordSchema.parse({
        schemaVersion: "1.0.0",
        authEpochId: deps.newAuthEpochId,
        binding: { status: "unverified", calendarId: "primary", reason: "disconnected" },
        updatedAt: deps.nowMs
      });

      const rawWrites = (await deps.local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES];
      const writeStore: EventWriteStore =
        rawWrites === undefined
          ? { schemaVersion: "1.0.0", entries: {} }
          : EventWriteStoreSchema.parse(rawWrites);

      // Local wipe cannot retract HTTP requests already received by Google Calendar.
      // Preserve minimal unknown-outcome markers without storing raw conversation data.
      const unknownIds: string[] = [];
      const preservedWrites: Record<string, EventWriteEntry> = {};
      for (const entry of Object.values(writeStore.entries)) {
        if (entry.state === "saving" || entry.state === "unknown_external_outcome") {
          unknownIds.push(entry.calendarEventId);
          preservedWrites[entry.calendarEventId] = {
            ...entry,
            state: "unknown_external_outcome",
            updatedAt: deps.nowMs
          };
        }
      }

      await deps.local.set({
        [STORAGE_KEYS.AUTH_SESSION]: disconnectedSession,
        [STORAGE_KEYS.CONSENT]: revokedConsent,
        [STORAGE_KEYS.SETTINGS]: createDefaultSettings(),
        [STORAGE_KEYS.WATCHED_CHATS]: { schemaVersion: "1.0.0", chats: {} } satisfies WatchedChatsStore,
        [STORAGE_KEYS.MSG_DEDUPE]: { schemaVersion: "1.0.0", entries: {} } satisfies MessageDedupeStore,
        [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: preservedWrites }
      });
      await deps.session.remove([STORAGE_KEYS.SUGGESTIONS, STORAGE_KEYS.MANUAL_DRAFT]);

      return {
        newWipeGeneration: nextGen,
        unknownOutcomeWriteIds: unknownIds,
        externalSideEffectNotice:
          unknownIds.length > 0
            ? "local_cancelled_external_requests_may_still_complete"
            : "none"
      };
    }
  );
}
