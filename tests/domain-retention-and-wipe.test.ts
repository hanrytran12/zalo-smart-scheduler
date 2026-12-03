import { describe, expect, it } from "vitest";
import type { SuggestionRecord } from "../src/domain/lifecycle.js";
import {
  EVENT_WRITES_TERMINAL_TTL_MS,
  MSG_DEDUPE_TTL_MS,
  pruneEventWriteEntries,
  pruneMessageDedupeEntries,
  upsertBoundedSuggestionQueue
} from "../src/domain/retention.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { OrderedLockCoordinator, createInMemoryLockManager } from "../src/domain/storage-locks.js";
import { DomainStorageRepository } from "../src/domain/storage-repo.js";
import type { EventWriteEntry } from "../src/domain/storage-schemas.js";

function makeWriteEntry(
  calendarEventId: string,
  state: EventWriteEntry["state"],
  timestampMs: number
): EventWriteEntry {
  return {
    calendarEventId,
    suggestionId: "sug-1",
    fingerprint: "fp-1",
    accountScope: {
      bindingStatus: "verified",
      providerAccountId: "acct-1",
      calendarId: "primary",
      authEpochId: "ep-1"
    },
    state,
    canonicalStartUtc: "2026-12-04T00:00:00.000Z",
    canonicalEndUtc: "2026-12-04T01:00:00.000Z",
    titleHash: "h1",
    htmlLink: null,
    attemptCount: 1,
    startedAt: timestampMs,
    updatedAt: timestampMs
  };
}

function makeSuggestion(id: string, state: SuggestionRecord["state"], createdAt: number): SuggestionRecord {
  return {
    suggestionId: id,
    fingerprint: `fp-${id}`,
    origin: "automatic",
    tabId: 1,
    chatId: "chat-1",
    draftRevision: 1,
    state,
    confidence: 0.9,
    draft: null,
    failure: null,
    calendarEventId: null,
    htmlLink: null,
    createdAt,
    updatedAt: createdAt
  };
}

describe("domain retention policies and bounded storage", () => {
  it("prunes expired dedupe entries and bounds active entries FIFO", () => {
    const now = 1_700_000_000_000;
    const dedupe = pruneMessageDedupeEntries(
      {
        expired: { fingerprint: "expired", status: "dismissed", createdAt: now - 10, expiresAt: now - 1 },
        old1: { fingerprint: "old1", status: "saved", createdAt: now - 5, expiresAt: now + MSG_DEDUPE_TTL_MS },
        new2: { fingerprint: "new2", status: "saved", createdAt: now - 1, expiresAt: now + MSG_DEDUPE_TTL_MS }
      },
      now,
      1
    );
    expect(Object.keys(dedupe)).toEqual(["new2"]);
  });

  it("preserves active saving and unknown_external_outcome writes while pruning expired terminal writes", () => {
    const now = 1_700_000_000_000;
    const oldTs = now - EVENT_WRITES_TERMINAL_TTL_MS - 10_000;
    const saving = makeWriteEntry("a001000000000000000000000000000000000000000000000001", "saving", oldTs);
    const unknown = makeWriteEntry(
      "a001000000000000000000000000000000000000000000000002",
      "unknown_external_outcome",
      oldTs
    );
    const expiredSaved = makeWriteEntry("a001000000000000000000000000000000000000000000000003", "saved", oldTs);

    const pruned = pruneEventWriteEntries(
      {
        [saving.calendarEventId]: saving,
        [unknown.calendarEventId]: unknown,
        [expiredSaved.calendarEventId]: expiredSaved
      },
      now
    );
    expect(Object.keys(pruned).sort()).toEqual([saving.calendarEventId, unknown.calendarEventId]);
  });

  it("evicts oldest Suggested items above cap while preserving active Saving items", () => {
    const queue = upsertBoundedSuggestionQueue(
      [
        makeSuggestion("saving-1", "Saving", 1),
        makeSuggestion("s1", "Suggested", 2),
        makeSuggestion("s2", "Suggested", 3)
      ],
      makeSuggestion("s3", "Suggested", 4),
      2
    );
    expect(queue.map((i) => i.suggestionId)).toEqual(["saving-1", "s2", "s3"]);
  });
});

describe("domain wipeGeneration mismatch and external side-effect safety", () => {
  it("converts in-flight saving writes to unknown_external_outcome and rejects stale generation commits", async () => {
    const now = 1_700_000_000_000;
    const local = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());
    const barrier = new TrustedStorageBarrier(local);
    const repo = new DomainStorageRepository({ local, session, barrier, locks, nowMs: () => now });

    const consent = await repo.grantConsent("2026-12-03");
    const savingEntry = makeWriteEntry("a001000000000000000000000000000000000000000000000009", "saving", now);
    await repo.commitEventWriteIfGenerationMatches(consent.wipeGeneration, savingEntry);

    const wipe = await repo.revokeConsentAndWipe("epoch-after-wipe");
    expect(wipe.newWipeGeneration).toBe(1);
    expect(wipe.unknownOutcomeWriteIds).toEqual([savingEntry.calendarEventId]);
    expect(wipe.externalSideEffectNotice).toBe("local_cancelled_external_requests_may_still_complete");

    const staleSuggestion = await repo.commitSuggestionIfGenerationMatches(
      consent.wipeGeneration,
      makeSuggestion("stale-1", "Suggested", now)
    );
    expect(staleSuggestion).toEqual({
      committed: false,
      reason: "WIPE_GENERATION_MISMATCH",
      externalSideEffectMayExist: false
    });

    const staleWrite = await repo.commitEventWriteIfGenerationMatches(consent.wipeGeneration, savingEntry);
    expect(staleWrite).toEqual({
      committed: false,
      reason: "WIPE_GENERATION_MISMATCH",
      externalSideEffectMayExist: true
    });
  });

  it("rejects unvalidated/extra-field repository writes and blocked barrier writes without poisoning storage", async () => {
    const now = 1_700_000_000_000;
    const local = createInMemoryStorageArea("TRUSTED_AND_UNTRUSTED_CONTEXTS");
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());
    const barrier = new TrustedStorageBarrier(local);
    const repo = new DomainStorageRepository({ local, session, barrier, locks, nowMs: () => now });

    const poisonedSug = { ...makeSuggestion("s-bad", "Detected", now), rawChatBody: "MUST_NOT_PERSIST" };
    await expect(
      repo.commitSuggestionIfGenerationMatches(0, poisonedSug as unknown as SuggestionRecord)
    ).rejects.toThrow();
    expect(await repo.commitSuggestionIfGenerationMatches(0, makeSuggestion("s-ok", "Detected", now))).toEqual({
      committed: true
    });

    const badWrite = { ...makeWriteEntry("a001000000000000000000000000000000000000000000000009", "saving", now), calendarEventId: "INVALID_UPPER" };
    await expect(
      repo.commitEventWriteIfGenerationMatches(0, badWrite as unknown as EventWriteEntry)
    ).rejects.toThrow();

    const badLinkWrite = { ...makeWriteEntry("a001000000000000000000000000000000000000000000000009", "saved", now), htmlLink: "data:text/html,xss" };
    await expect(
      repo.commitEventWriteIfGenerationMatches(0, badLinkWrite as unknown as EventWriteEntry)
    ).rejects.toThrow();

    await expect(repo.recordMessageDedupe("", "saved")).rejects.toThrow();
    const okDedupe = await repo.recordMessageDedupe("valid-fp-1", "saved");
    expect(Object.keys(okDedupe.entries)).toEqual(["valid-fp-1"]);

    // commitEventWriteIfGenerationMatches fails closed when storage barrier fails.
    const failingBarrier = new TrustedStorageBarrier({
      async setAccessLevel() {
        throw new Error("Denied");
      }
    });
    const blockedRepo = new DomainStorageRepository({ local, session, barrier: failingBarrier, locks, nowMs: () => now });
    await expect(
      blockedRepo.commitEventWriteIfGenerationMatches(
        0,
        makeWriteEntry("a001000000000000000000000000000000000000000000000008", "saving", now)
      )
    ).rejects.toThrow("Trusted storage isolation");
  });
});
