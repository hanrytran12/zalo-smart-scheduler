import { describe, expect, it, vi } from "vitest";
import { ExtractionOrchestrationHandler } from "../src/background/extraction-handler.js";
import { RESCHEDULE_AFTER_SAVED_NOTE } from "../src/background/extraction-consolidator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import { transitionSuggestionRecord } from "../src/domain/lifecycle.js";
import { createPrivacySafeLogger } from "../src/domain/logger.js";
import type { EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, SuggestionQueueStoreSchema } from "../src/domain/storage-schemas.js";
import type { ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";

function makeDraft(overrides: Partial<EventDraft>): EventDraft {
  return {
    status: "found",
    title: "Họp dự án",
    startISO: "2026-12-09T09:00:00+07:00",
    endISO: "2026-12-09T10:00:00+07:00",
    location: null,
    partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "09:00", meridiemHint: "am" },
    missingFields: [],
    ambiguityNote: null,
    sourceSnippet: "Mai 9h họp dự án",
    ...overrides
  };
}

async function createRuntimeHarness(sequence: ExtractionResult[]) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const now = 1_700_000_000_000;
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => now });
  await store.grantConsent("2026-12-01");
  await store.repo.updateSettings((s) => ({ ...s, geminiApiKey: "AIzaSy-test-key" }));
  await store.toggleWatchedChatAtomic("chat-1", "Nhóm Test", true);

  let idSeq = 0;
  const capturedRequests: Array<{ messages: readonly string[]; focusFromIndex?: number }> = [];
  const extractor: LlmExtractor = {
    async extract(req) {
      capturedRequests.push({ messages: req.messages, ...(req.focusFromIndex !== undefined ? { focusFromIndex: req.focusFromIndex } : {}) });
      return sequence.shift()!;
    },
    testConnection: vi.fn()
  };
  const handler = new ExtractionOrchestrationHandler({
    store, createExtractor: () => extractor, logger: createPrivacySafeLogger(), nowMs: () => now + ++idSeq * 100, createId: (p) => `${p}-${idSeq}`
  });
  return { handler, session, store, capturedRequests };
}

describe("Side Case Branch 3.2 & 3.3: Single-Event Consolidation & Saved Repeat Handling", () => {
  it("revises the same suggestionId (draftRevision + 1) when messages refine the same event, and separates unrelated events", async () => {
    const draft1 = makeDraft({ title: "Họp dự án", startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00" });
    const draft2 = makeDraft({ title: "Họp dự án", startISO: "2026-12-09T10:00:00+07:00", endISO: "2026-12-09T11:00:00+07:00", location: "Phòng 302", sourceSnippet: "Đổi sang 10h phòng 302 nhé" });
    const draft3 = makeDraft({
      title: "Sinh nhật Nam", startISO: "2026-12-12T19:00:00+07:00", endISO: "2026-12-12T20:00:00+07:00",
      partialTemporal: { knownDateISO: "2026-12-12", knownTime24h: "19:00", meridiemHint: "pm" }, sourceSnippet: "Thứ 7 19h sinh nhật Nam"
    });
    const ok = (draft: EventDraft): ExtractionResult => ({ ok: true, status: draft.status, confidence: 0.92, belowThreshold: false, draft, groundingScore: 1, attemptsUsed: 1, latencyMs: 40 });
    const { handler, session, capturedRequests } = await createRuntimeHarness([ok(draft1), ok(draft2), ok(draft3)]);

    const r1 = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1",
      messages: [{ chatId: "chat-1", sourceMessageId: "m1", text: "Mai 9h họp dự án", timestampMs: 1_000 }],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(r1.ok && r1.data.status === "suggested" ? [r1.data.suggestionId, r1.data.draftRevision] : null).toEqual(["sug-1", 0]);

    const r2 = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1", focusFromIndex: 1,
      messages: [
        { chatId: "chat-1", sourceMessageId: "m1", text: "Mai 9h họp dự án", timestampMs: 1_000 },
        { chatId: "chat-1", sourceMessageId: "m2", text: "Đổi sang 10h phòng 302 nhé", timestampMs: 2_000 }
      ],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(capturedRequests[1]?.focusFromIndex).toBe(1);
    expect(r2.ok && r2.data.status === "suggested" ? [r2.data.suggestionId, r2.data.draftRevision, r2.data.draft?.location] : null).toEqual(["sug-1", 1, "Phòng 302"]);

    const r3 = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1", focusFromIndex: 2,
      messages: [
        { chatId: "chat-1", sourceMessageId: "m1", text: "Mai 9h họp dự án", timestampMs: 1_000 },
        { chatId: "chat-1", sourceMessageId: "m2", text: "Đổi sang 10h phòng 302 nhé", timestampMs: 2_000 },
        { chatId: "chat-1", sourceMessageId: "m3", text: "Thứ 7 19h sinh nhật Nam", timestampMs: 3_000 }
      ],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    const r3Id = r3.ok && r3.data.status === "suggested" ? r3.data.suggestionId! : "";
    expect(r3Id).not.toBe("sug-1");
    expect(r3.ok && r3.data.status === "suggested" ? r3.data.draftRevision : -1).toBe(0);

    const stored = SuggestionQueueStoreSchema.parse((await session.get(STORAGE_KEYS.SUGGESTIONS))[STORAGE_KEYS.SUGGESTIONS]);
    const activeSuggested = stored.items.filter((x) => x.state === "Suggested");
    expect(activeSuggested.map((x) => `${x.suggestionId}:${x.draftRevision}`)).toEqual(["sug-1:1", `${r3Id}:0`]);
  });

  it("drops repeats of an already Saved slot and attaches reschedule warning note when rescheduling after Saved", async () => {
    const initial = makeDraft({ title: "Họp dự án", startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00" });
    const repeat = makeDraft({ title: "Họp dự án", startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00", sourceSnippet: "Nhớ mai 9h họp dự án nha" });
    const resched = makeDraft({ title: "Họp dự án", startISO: "2026-12-09T11:00:00+07:00", endISO: "2026-12-09T12:00:00+07:00", partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "11:00", meridiemHint: "am" }, sourceSnippet: "Thôi dời sang 11h nhé" });
    const ok = (draft: EventDraft): ExtractionResult => ({ ok: true, status: "found", confidence: 0.9, belowThreshold: false, draft, groundingScore: 1, attemptsUsed: 1, latencyMs: 30 });
    const { handler, store } = await createRuntimeHarness([ok(initial), ok(repeat), ok(resched)]);

    const r1 = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1",
      messages: [{ chatId: "chat-1", sourceMessageId: "s1", text: "Mai 9h họp dự án", timestampMs: 1_000 }],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(r1.ok && r1.data.status === "suggested").toBe(true);
    const sugId = r1.ok ? r1.data.suggestionId! : "";

    const claim = await store.claimSuggestionForSaving(sugId, "zalo_content", 7, "chat-1", 0);
    if (!claim.ok) throw new Error("Expected claim ok");
    const savedRec = transitionSuggestionRecord(claim.savingRecord, "Saved", { calendarEventId: "a001abcde12345", htmlLink: "https://calendar.google.com/calendar/event?eid=1" }, 1_700_000_005_000);
    await store.commitSuggestionIfAuthorized(claim.startGeneration, savedRec, "chat-1");

    const rRepeat = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1", focusFromIndex: 1,
      messages: [
        { chatId: "chat-1", sourceMessageId: "s1", text: "Mai 9h họp dự án", timestampMs: 1_000 },
        { chatId: "chat-1", sourceMessageId: "s2", text: "Nhớ mai 9h họp dự án nha", timestampMs: 2_000 }
      ],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(rRepeat).toEqual({ ok: true, data: { status: "not_found" } });

    const rResched = await handler.runExtraction({
      origin: "automatic", tabId: 7, chatId: "chat-1", focusFromIndex: 2,
      messages: [
        { chatId: "chat-1", sourceMessageId: "s1", text: "Mai 9h họp dự án", timestampMs: 1_000 },
        { chatId: "chat-1", sourceMessageId: "s2", text: "Nhớ mai 9h họp dự án nha", timestampMs: 2_000 },
        { chatId: "chat-1", sourceMessageId: "s3", text: "Thôi dời sang 11h nhé", timestampMs: 3_000 }
      ],
      referenceTimeISO: "2026-12-08T10:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(rResched.ok && rResched.data.status === "suggested").toBe(true);
    if (rResched.ok && rResched.data.status === "suggested") {
      expect(rResched.data.suggestionId).not.toBe(sugId);
      expect(rResched.data.draft?.ambiguityNote).toContain(RESCHEDULE_AFTER_SAVED_NOTE);
      expect(rResched.data.targetEvent?.calendarEventId).toBe("a001abcde12345");
      expect(rResched.data.targetEvent?.mode).toBe("update");
    }
    expect((await store.listSuggestionsForChat("chat-1")).find((x) => x.suggestionId === sugId)?.state).toBe("Saved");
  });
});
