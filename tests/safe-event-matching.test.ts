// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeModificationIntent, assessTitleSimilarity } from "../src/background/event-match-signals.js";
import { consolidateAutomaticDraft, detectCancelSavedEvent } from "../src/background/extraction-consolidator.js";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { ContentExtractionReply } from "../src/content/content-controller.js";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import { transitionSuggestionRecord, type SuggestionRecord } from "../src/domain/lifecycle.js";
import type { EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS } from "../src/domain/storage-schemas.js";
import type { ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";

const RUNTIME_ID = "ext-f12";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const ZALO_TAB: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 5 } };

afterEach(() => { document.body.replaceChildren(); });

function makeDraft(overrides: Partial<EventDraft>): EventDraft {
  const startISO = overrides.startISO !== undefined ? overrides.startISO : "2026-12-08T09:00:00+07:00";
  const knownDateISO = startISO !== null ? startISO.slice(0, 10) : null;
  const knownTime24h = startISO !== null ? startISO.slice(11, 16) : null;
  const hour = knownTime24h !== null ? Number.parseInt(knownTime24h.slice(0, 2), 10) : null;
  return {
    status: "found", title: "Họp dự án Alpha",
    startISO, endISO: "2026-12-08T10:00:00+07:00",
    location: null, partialTemporal: { knownDateISO, knownTime24h, meridiemHint: hour === null ? null : hour >= 12 ? "pm" : "am" },
    missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 9h họp dự án Alpha", ...overrides
  };
}

function makeSavedRec(id: string, calId: string, draft: EventDraft, chatId = "chat-1", updatedAt = 1000): SuggestionRecord {
  const base: SuggestionRecord = {
    suggestionId: id, fingerprint: `fp-${id}`, origin: "automatic", tabId: 5, chatId,
    draftRevision: 0, state: "Detected", confidence: 0.9, draft: null, failure: null,
    calendarEventId: null, htmlLink: null, createdAt: updatedAt, updatedAt
  };
  const ex = transitionSuggestionRecord(base, "Extracting", {}, updatedAt);
  const sug = transitionSuggestionRecord(ex, "Suggested", { draft, confidence: 0.9 }, updatedAt);
  const sav = transitionSuggestionRecord(sug, "Saving", {}, updatedAt);
  return transitionSuggestionRecord(sav, "Saved", { calendarEventId: calId, htmlLink: `https://calendar.google.com/calendar/event?eid=${calId}` }, updatedAt);
}

async function createF12Env(results: ExtractionResult[]) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 1_765_400_000_000 });
  const httpCalls: Array<{ method: string; url: string; body?: string }> = [];

  const fetchFn = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? "GET";
    if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    httpCalls.push({ method, url, ...(typeof init.body === "string" ? { body: init.body } : {}) });
    if (method === "DELETE") return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ id: "ev-created", htmlLink: "https://calendar.google.com/calendar/event?eid=1" }), { status: 200 });
  };
  const calendarClient = new GoogleCalendarClient({
    local, barrier, locks, getProfileAccountId: async () => "acct-f12", fetchFn,
    identity: { getAuthToken: async () => "tok-f12", removeCachedAuthToken: async () => undefined }
  });
  let seq = 0;
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 1_765_400_000_000 + ++seq * 100,
    createExtractor: (): LlmExtractor => ({ extract: async () => results.shift()!, testConnection: vi.fn() })
  });
  await local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaF12Key123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
  await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
  await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-1", label: "Nhóm F12", enabled: true }, POPUP);
  await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);
  return { store, orchestrator, httpCalls };
}

describe("F12: Safe Multi-Candidate Event Matching & Disambiguation", () => {
  it("never merges distinct events with similar titles or generic/null titles", () => {
    expect(assessTitleSimilarity("Họp dự án Alpha", "Họp dự án Beta").level).toBe("conflict");
    expect(assessTitleSimilarity(null, "Họp dự án").level).toBe("none");
    expect(assessTitleSimilarity("Buổi họp", "Cuộc hẹn").level).toBe("none");

    const alphaSaved = makeSavedRec("s-alpha", "a001alpha", makeDraft({ title: "Họp dự án Alpha" }));
    const betaIncoming = makeDraft({
      title: "Họp dự án Beta", startISO: "2026-12-08T15:00:00+07:00", endISO: "2026-12-08T16:00:00+07:00",
      sourceSnippet: "Đổi sang 15h họp dự án Beta"
    });
    const decision = consolidateAutomaticDraft({
      incomingDraft: betaIncoming, existingChatRecords: [alphaSaved],
      focusTexts: ["Đổi sang 15h họp dự án Beta"], chatId: "chat-1", modelConfidence: 0.91
    });
    expect(decision.action).toBe("create_new");
    expect(decision.matchMetadata?.resolution).toBe("new_event");

    // Distinct same-day events without reschedule cue never merge even with partial title overlap
    const genericSaved = makeSavedRec("s-gen", "a001gen", makeDraft({ title: "Họp nhóm" }));
    const reviewIncoming = makeDraft({ title: "Họp review code", startISO: "2026-12-08T14:00:00+07:00", endISO: "2026-12-08T15:00:00+07:00", sourceSnippet: "Chiều 14h họp review code" });
    expect(consolidateAutomaticDraft({
      incomingDraft: reviewIncoming, existingChatRecords: [genericSaved],
      focusTexts: ["Chiều 14h họp review code"], chatId: "chat-1", modelConfidence: 0.9
    }).action).toBe("create_new");
  });

  it("suppresses negated, hypothetical, and tentative/question cancellation or reschedule proposals", () => {
    const saved = makeSavedRec("s-run", "a001run", makeDraft({ title: "Đi chạy bộ", sourceSnippet: "Mai 9h đi chạy bộ" }));
    for (const msg of [
      "Không hủy lịch họp mai đâu",
      "Đừng hủy buổi chạy bộ nhé",
      "Vẫn họp bình thường, không bỏ đâu",
      "Thôi không hủy nữa",
      "Nếu trời mưa thì hủy buổi chạy bộ",
      "Mai có hủy họp không?",
      "Có nên hủy lịch chạy bộ không?"
    ]) {
      const intent = analyzeModificationIntent([msg]);
      expect(intent.actionable).toBe(false);
      expect(detectCancelSavedEvent({ existingChatRecords: [saved], focusTexts: [msg], chatId: "chat-1" })).toBeNull();
    }

    // Hypothetical/question reschedule does not attach update_saved_event and stays ambiguous
    const reschedQ = consolidateAutomaticDraft({
      incomingDraft: makeDraft({ title: "Đi chạy bộ", startISO: "2026-12-08T11:00:00+07:00", endISO: "2026-12-08T12:00:00+07:00", sourceSnippet: "Có nên dời sang 11h không?" }),
      existingChatRecords: [saved], focusTexts: ["Có nên dời sang 11h không?"], chatId: "chat-1", modelConfidence: 0.8
    });
    expect(reschedQ.action).toBe("create_new");
    if (reschedQ.action === "create_new") expect(reschedQ.draft.status).toBe("ambiguous");
  });

  it("handles ambiguous multi-candidate cancellation without hardcoded 0.95 confidence and requires explicit trusted user choice", async () => {
    const alpha = makeSavedRec("s-a", "a001alpha111", makeDraft({ title: "Họp dự án Alpha", startISO: "2026-12-08T09:00:00+07:00", endISO: "2026-12-08T10:00:00+07:00" }), "chat-1", 1000);
    const beta = makeSavedRec("s-b", "a002beta2222", makeDraft({ title: "Họp dự án Beta", startISO: "2026-12-08T14:00:00+07:00", endISO: "2026-12-08T15:00:00+07:00", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "14:00", meridiemHint: "pm" } }), "chat-1", 2000);

    const { store, orchestrator, httpCalls } = await createF12Env([
      { ok: true, status: "not_found", confidence: 0.15, belowThreshold: true, draft: null, groundingScore: null, attemptsUsed: 1, latencyMs: 12 }
    ]);
    await store.commitSuggestionIfAuthorized(0, alpha, "chat-1");
    await store.commitSuggestionIfAuthorized(0, beta, "chat-1");

    const reply = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "req-amb-cancel", chatId: "chat-1",
      messages: [{ chatId: "chat-1", sourceMessageId: "mc1", text: "Hủy lịch họp mai nhé", timestampMs: 3_000 }],
      referenceTimeISO: "2026-12-07T16:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, ZALO_TAB) as { ok: true; data: ContentExtractionReply };

    expect(reply.data.status).toBe("suggested");
    expect(reply.data.confidence).toBeNull();
    expect(reply.data.targetEvent).toBeUndefined();
    expect(reply.data.candidateTargets?.map((c) => c.calendarEventId)).toEqual(["a002beta2222", "a001alpha111"]);
    expect(reply.data.matchMetadata?.resolution).toBe("ambiguous_target");
    expect(reply.data.matchMetadata?.modelConfidence).toBeNull();
    expect(reply.data.matchMetadata?.ruleEvidenceScore).toBeGreaterThan(0);

    // UI requires trusted candidate selection before enabling Delete
    const queue = new SuggestionQueueStore();
    queue.enqueue({
      suggestionId: reply.data.suggestionId!, draftRevision: reply.data.draftRevision!, chatId: "chat-1", origin: "automatic",
      draft: reply.data.draft!, confidence: reply.data.confidence ?? null, status: "suggested",
      errorMessage: null, fallbackTemplateUrl: null, htmlLink: null, candidateTargets: reply.data.candidateTargets!
    });
    const deleteCalls: Array<{ suggestionId: string; draftRevision: number; expectedChatId: string | null; targetCalendarEventId?: string }> = [];
    const card = new SuggestionCardController({
      doc: document, queue, fallbackOffset: "+07:00",
      callbacks: { onSave: vi.fn(), onDelete: (p) => deleteCalls.push(p), onDismiss: vi.fn() }
    });
    card.render();
    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='candidate-selector']")).not.toBeNull();
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='delete-existing']")?.disabled).toBe(true);
    expect(card.handleUserAction("delete-existing", { isTrusted: true })).toBe(false);
    expect(card.selectCandidate("a002beta2222", { isTrusted: false })).toBe(false);
    expect(card.selectCandidate("a002beta2222", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='delete-existing']")?.disabled).toBe(false);
    expect(card.handleUserAction("delete-existing", { isTrusted: true })).toBe(true);
    expect(deleteCalls[0]?.targetCalendarEventId).toBe("a002beta2222");

    // SW rejects missing or unauthorized targetCalendarEventId, then deletes ONLY chosen candidate
    expect((await orchestrator.handleMessage({
      version: 1, type: "DELETE_CALENDAR_EVENT", suggestionId: reply.data.suggestionId!, draftRevision: reply.data.draftRevision!, expectedChatId: "chat-1"
    }, ZALO_TAB)).ok).toBe(false);
    const delRes = await orchestrator.handleMessage({
      version: 1, type: "DELETE_CALENDAR_EVENT", ...deleteCalls[0]!
    }, ZALO_TAB) as { ok: true; data: { deleted: boolean } };
    expect(delRes.data.deleted).toBe(true);
    expect(httpCalls.at(-1)?.url).toContain("a002beta2222");
    card.unmount();
  });

  it("handles ambiguous multi-candidate updates and decisively resolves unique matches when time evidence identifies one target", () => {
    const alpha = makeSavedRec("s-a", "a001alpha111", makeDraft({ title: "Họp dự án Alpha", startISO: "2026-12-08T09:00:00+07:00", endISO: "2026-12-08T10:00:00+07:00" }), "chat-1", 1000);
    const beta = makeSavedRec("s-b", "a002beta2222", makeDraft({ title: "Họp dự án Beta", startISO: "2026-12-08T14:00:00+07:00", endISO: "2026-12-08T15:00:00+07:00", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "14:00", meridiemHint: "pm" } }), "chat-1", 2000);

    // Ambiguous reschedule ("Dời lịch họp mai sang 16h nhé") returns both candidates without picking one silently
    const ambUpd = consolidateAutomaticDraft({
      incomingDraft: makeDraft({ title: "Họp dự án", startISO: "2026-12-08T16:00:00+07:00", endISO: "2026-12-08T17:00:00+07:00", sourceSnippet: "Dời lịch họp mai sang 16h nhé" }),
      existingChatRecords: [alpha, beta], focusTexts: ["Dời lịch họp mai sang 16h nhé"], chatId: "chat-1", modelConfidence: 0.87
    });
    expect(ambUpd.action).toBe("ambiguous_update_saved_event");
    if (ambUpd.action === "ambiguous_update_saved_event") {
      expect(ambUpd.candidateTargets).toHaveLength(2);
      expect(ambUpd.matchMetadata.modelConfidence).toBe(0.87);
    }

    // Specific time mention ("Hủy lịch họp 14h chiều mai nhé") decisively picks Beta without ambiguity
    const uniqueCancel = detectCancelSavedEvent({
      existingChatRecords: [alpha, beta], focusTexts: ["Hủy lịch họp 14h chiều mai nhé"], chatId: "chat-1", modelConfidence: null
    });
    expect(uniqueCancel?.kind).toBe("unique");
    if (uniqueCancel?.kind === "unique") {
      expect(uniqueCancel.targetEvent.calendarEventId).toBe("a002beta2222");
      expect(uniqueCancel.matchMetadata.modelConfidence).toBeNull();
      expect(uniqueCancel.matchMetadata.signals).toContain("focus_mentions_event_time");
    }
  });
});
