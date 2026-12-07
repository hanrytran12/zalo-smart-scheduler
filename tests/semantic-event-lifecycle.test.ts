// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExtractionOrchestrationHandler } from "../src/background/extraction-handler.js";
import { consolidateAutomaticDraft } from "../src/background/extraction-consolidator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import { transitionSuggestionRecord, type SuggestionRecord } from "../src/domain/lifecycle.js";
import { createPrivacySafeLogger } from "../src/domain/logger.js";
import { ExtractionOutputSchema, type EventDraft } from "../src/domain/schemas.js";
import {
  appendSemanticTransition,
  classifyConversationSemantics,
  isLegalSemanticTransition
} from "../src/domain/semantic-lifecycle.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import type { ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";
import { buildExtractionSystemInstruction, GEMINI_RESPONSE_JSON_SCHEMA } from "../src/llm/prompt-builder.js";
import { validateAndNormalizeGeminiPayload } from "../src/llm/response-validator.js";
import { buildCompactEventMemory } from "../src/prefilter/event-state-memory.js";

afterEach(() => { document.body.replaceChildren(); });

function makeDraft(overrides: Partial<EventDraft> = {}): EventDraft {
  return {
    status: "found", title: "Họp bảo trì server",
    startISO: "2026-12-11T14:00:00+07:00", endISO: "2026-12-11T15:00:00+07:00", location: "Phòng A1",
    partialTemporal: { knownDateISO: "2026-12-11", knownTime24h: "14:00", meridiemHint: "pm" },
    missingFields: [], ambiguityNote: null, sourceSnippet: "Thứ 6 14h họp bảo trì server", ...overrides
  };
}

describe("F16: Semantic Event Lifecycle & Intent Actions", () => {
  it("enforces deterministic semantic FSM transitions and separates semantic state from technical execution state", () => {
    expect(isLegalSemanticTransition(null, "Tentative")).toBe(true);
    expect(isLegalSemanticTransition("Tentative", "Confirmed")).toBe(true);
    expect(isLegalSemanticTransition("Confirmed", "Rescheduled")).toBe(true);
    expect(isLegalSemanticTransition("Rescheduled", "Cancelled")).toBe(true);
    expect(isLegalSemanticTransition("Cancelled", "Confirmed")).toBe(false);

    const m1 = appendSemanticTransition(undefined, { to: "Tentative", action: "CREATE", speechAct: "question", evidenceSnippet: "Mai 9h họp được không?", reason: "proposal", at: 100 });
    const m2 = appendSemanticTransition(m1, { to: "Confirmed", action: "CREATE", speechAct: "confirmation", evidenceSnippet: "Chốt mai 9h họp nha", reason: "confirmed", at: 200 });
    const m3 = appendSemanticTransition(m2, { to: "Rescheduled", action: "UPDATE", speechAct: "modification", evidenceSnippet: "Dời qua 14h", reason: "rescheduled", at: 300 });
    const m4 = appendSemanticTransition(m3, { to: "Cancelled", action: "CANCEL", speechAct: "cancellation", evidenceSnippet: "Hủy lịch họp mai", reason: "cancelled", at: 400 });
    expect(m4.transitions).toHaveLength(4);
    expect(m4.semanticState).toBe("Cancelled");
    expect(() => appendSemanticTransition(m4, { to: "Confirmed", action: "CREATE", speechAct: "confirmation", evidenceSnippet: "Chốt lại", reason: "invalid", at: 500 }))
      .toThrow("ERR_ILLEGAL_SEMANTIC_TRANSITION");

    // Technical suggestion lifecycle stays independent from semantic lifecycle
    const rec: SuggestionRecord = {
      suggestionId: "sug-1", fingerprint: "fp-1", origin: "automatic", tabId: 1, chatId: "c1", draftRevision: 0,
      state: "Detected", confidence: 0.9, draft: null, failure: null, calendarEventId: null, htmlLink: null,
      semanticLifecycle: m1, createdAt: 100, updatedAt: 100
    };
    const ext = transitionSuggestionRecord(rec, "Extracting", {}, 110);
    const sug = transitionSuggestionRecord(ext, "Suggested", { draft: makeDraft({ status: "ambiguous", missingFields: ["endTime"] }), semanticLifecycle: m2 }, 120);
    expect(sug.state).toBe("Suggested");
    expect(sug.semanticLifecycle?.semanticState).toBe("Confirmed");
  });

  it("downgrades Tentative found outputs, locks Save until confirmation, prevents premature mutation, and transitions Tentative -> Confirmed", async () => {
    const validatedTentative = validateAndNormalizeGeminiPayload(JSON.stringify({
      status: "found", confidence: 0.84, intentAction: "CREATE", semanticState: "Tentative", missingFields: [], ambiguityNote: null,
      event: { title: "Họp tổng kết", startISO: "2026-12-09T09:00:00+07:00", endISO: null, location: null, partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "09:00", meridiemHint: "am" }, sourceSnippet: "Mai 9h họp được không?" }
    }), { messages: ["Mai 9h họp được không?"], referenceTimeISO: "2026-12-08T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" });
    expect(validatedTentative.ok).toBe(true);
    if (!validatedTentative.ok || !validatedTentative.draft) throw new Error("Expected downgraded tentative draft");
    expect(validatedTentative.status).toBe("ambiguous");
    expect(validatedTentative.draft.status).toBe("ambiguous");
    expect(validatedTentative.semanticState).toBe("Tentative");
    expect(validatedTentative.intentAction).toBe("CREATE");

    // SW orchestration: turn 1 Tentative draft -> turn 2 Confirmation upgrades Tentative -> Confirmed on same suggestionId
    const local = createInMemoryStorageArea();
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const store = new ServiceWorkerRuntimeStore({ local, session, barrier: new TrustedStorageBarrier({ setAccessLevel: async () => undefined }), locks: new OrderedLockCoordinator(createInMemoryLockManager()), nowMs: () => 1_765_500_000_000 });
    await store.grantConsent("2026-12-08");
    await store.repo.updateSettings((s) => ({ ...s, geminiApiKey: "AIzaF16Key" }));
    await store.toggleWatchedChatAtomic("chat-f16", "F16", true);

    const queueSeq: ExtractionResult[] = [
      { ok: true, status: "ambiguous", confidence: 0.84, belowThreshold: false, draft: validatedTentative.draft, groundingScore: 1, attemptsUsed: 1, latencyMs: 10, intentAction: "CREATE", semanticState: "Tentative" },
      { ok: true, status: "found", confidence: 0.94, belowThreshold: false, draft: makeDraft({ title: "Họp tổng kết", startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00", sourceSnippet: "Chốt mai 9h họp tổng kết nhé" }), groundingScore: 1, attemptsUsed: 1, latencyMs: 10, intentAction: "CREATE", semanticState: "Confirmed" }
    ];
    let seq = 0;
    const handler = new ExtractionOrchestrationHandler({
      store, createExtractor: (): LlmExtractor => ({ extract: async () => queueSeq.shift()!, testConnection: vi.fn() }),
      logger: createPrivacySafeLogger(), nowMs: () => 1_765_500_000_000 + ++seq * 100, createId: (p) => `${p}-${seq}`
    });

    const t1 = await handler.runExtraction({
      origin: "automatic", tabId: 3, chatId: "chat-f16",
      messages: [{ chatId: "chat-f16", sourceMessageId: "m1", text: "Mai 9h họp tổng kết được không?", timestampMs: 1000 }],
      referenceTimeISO: "2026-12-08T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(t1.ok && t1.data.status === "suggested").toBe(true);
    if (!t1.ok || t1.data.status !== "suggested") throw new Error("Expected suggested");
    expect(t1.data.semanticLifecycle?.semanticState).toBe("Tentative");
    expect(t1.data.draft?.status).toBe("ambiguous");

    // UI renders Dự kiến badge & locks Save while Tentative
    const q = new SuggestionQueueStore();
    q.enqueue({
      suggestionId: t1.data.suggestionId!, draftRevision: t1.data.draftRevision!, chatId: "chat-f16", origin: "automatic",
      draft: t1.data.draft!, confidence: t1.data.confidence!, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null,
      semanticLifecycle: t1.data.semanticLifecycle
    });
    const onSave = vi.fn();
    const card = new SuggestionCardController({ doc: document, queue: q, fallbackOffset: "+07:00", callbacks: { onSave, onDismiss: vi.fn() } });
    card.render();
    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='semantic-badge']")?.textContent).toBe("Dự kiến");
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(true);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(false);

    // Turn 2 explicit confirmation transitions Tentative -> Confirmed without creating duplicate
    const t2 = await handler.runExtraction({
      origin: "automatic", tabId: 3, chatId: "chat-f16", focusFromIndex: 1,
      messages: [
        { chatId: "chat-f16", sourceMessageId: "m1", text: "Mai 9h họp tổng kết được không?", timestampMs: 1000 },
        { chatId: "chat-f16", sourceMessageId: "m2", text: "Chốt mai 9h họp tổng kết nhé", timestampMs: 2000 }
      ],
      referenceTimeISO: "2026-12-08T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(t2.ok && t2.data.status === "suggested").toBe(true);
    if (t2.ok && t2.data.status === "suggested") {
      expect(t2.data.suggestionId).toBe(t1.data.suggestionId);
      expect(t2.data.draftRevision).toBe(1);
      expect(t2.data.semanticLifecycle?.semanticState).toBe("Confirmed");
      expect(t2.data.semanticLifecycle?.transitions.map((tr) => tr.to)).toEqual(["Tentative", "Confirmed"]);
    }
    card.unmount();
  });

  it("handles multiple events, prevents tentative reschedule on saved events, and resolves separated reschedule phrases", () => {
    const savedServer: SuggestionRecord = {
      suggestionId: "sug-srv", fingerprint: "fp-srv", origin: "automatic", tabId: 1, chatId: "chat-m", draftRevision: 0,
      state: "Saved", confidence: 0.9, draft: makeDraft(), failure: null, calendarEventId: "d40401",
      htmlLink: "https://calendar.google.com/calendar/event?eid=d40401", createdAt: 1000, updatedAt: 1000
    };

    // Unrelated tentative second event stays create_new Tentative without touching Saved event
    const distinctTentative = consolidateAutomaticDraft({
      incomingDraft: makeDraft({ status: "ambiguous", title: "Cafe cuối tuần", startISO: "2026-12-12T10:00:00+07:00", endISO: "2026-12-12T11:00:00+07:00", ambiguityNote: "Chờ mọi người chốt", sourceSnippet: "Thứ 7 10h cafe được không?" }),
      existingChatRecords: [savedServer], focusTexts: ["Thứ 7 10h cafe được không?"], chatId: "chat-m", modelConfidence: 0.8, nowMs: 2000
    });
    expect(distinctTentative.action).toBe("create_new");
    expect(distinctTentative.action === "create_new" ? distinctTentative.semanticLifecycle?.semanticState : null).toBe("Tentative");

    // Hypothetical/question reschedule over saved event NEVER proposes PATCH (stays Tentative create_new draft)
    const tentativeResched = consolidateAutomaticDraft({
      incomingDraft: makeDraft({ title: "Bảo trì server", startISO: "2026-12-11T16:00:00+07:00", endISO: "2026-12-11T17:00:00+07:00", sourceSnippet: "Nếu kẹt thì dời buổi họp bảo trì server sang 16h được không?" }),
      existingChatRecords: [savedServer], focusTexts: ["Nếu kẹt thì dời buổi họp bảo trì server sang 16h được không?"], chatId: "chat-m", modelConfidence: 0.81, nowMs: 2500
    });
    expect(tentativeResched.action).toBe("create_new");
    expect(tentativeResched.action === "create_new" ? tentativeResched.semanticLifecycle?.semanticState : null).toBe("Tentative");

    // Separated Vietnamese reschedule phrasing ("Dời buổi ... sang ...") resolves saved target cleanly with Confirmed -> Rescheduled evidence
    const resched = consolidateAutomaticDraft({
      incomingDraft: makeDraft({ title: "bảo trì server", startISO: "2026-12-11T21:00:00+07:00", endISO: "2026-12-11T22:00:00+07:00", sourceSnippet: "Dời buổi họp bảo trì server thứ 6 sang 21h00" }),
      existingChatRecords: [savedServer], focusTexts: ["Dời buổi họp bảo trì server thứ 6 sang 21h00"], chatId: "chat-m", modelConfidence: 0.92, modelIntentAction: "UPDATE", modelSemanticState: "Rescheduled", nowMs: 3000
    });
    expect(resched.action).toBe("update_saved_event");
    if (resched.action === "update_saved_event") {
      expect(resched.targetEvent.calendarEventId).toBe("d40401");
      expect(resched.semanticLifecycle?.semanticState).toBe("Rescheduled");
      expect(resched.semanticLifecycle?.intentAction).toBe("UPDATE");
      expect(resched.semanticLifecycle?.evidenceSnippet).toContain("Dời buổi họp");
    }

    const mem = buildCompactEventMemory("chat-m", [savedServer]);
    expect(mem.lines[0]).toContain("[saved:Confirmed]");
  });

  it("validates structured intentAction/semanticState schema invariants and prompt instructions cleanly", () => {
    expect(buildExtractionSystemInstruction()).toContain("intentAction");
    expect(GEMINI_RESPONSE_JSON_SCHEMA.required).toEqual(["status", "confidence", "intentAction", "semanticState", "missingFields", "ambiguityNote", "event"]);
    expect(ExtractionOutputSchema.safeParse({ status: "not_found", confidence: 0.1, intentAction: "CREATE", missingFields: [], ambiguityNote: null, event: null }).success).toBe(false);
    expect(ExtractionOutputSchema.safeParse({ status: "found", confidence: 0.9, intentAction: "NO_ACTION", missingFields: [], ambiguityNote: null, event: { title: "Họp", startISO: "2026-12-08T09:00:00+07:00", endISO: null, location: null, partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "09:00", meridiemHint: "am" }, sourceSnippet: "Mai 9h họp" } }).success).toBe(false);
    expect(ExtractionOutputSchema.safeParse({ status: "not_found", confidence: 0.1, intentAction: "CANCEL", semanticState: "Cancelled", missingFields: [], ambiguityNote: null, event: null }).success).toBe(true);
    expect(classifyConversationSemantics({ focusTexts: ["Không hủy lịch họp mai đâu"], draftStatus: "not_found", modificationKind: "cancel", modificationActionable: false, negated: true, hypothetical: false, questionOrTentative: false }).intentAction).toBe("NO_ACTION");
  });
});
