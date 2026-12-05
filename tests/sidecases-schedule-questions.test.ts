// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import type { EventDraft } from "../src/domain/schemas.js";
import { buildExtractionSystemInstruction, buildExtractionUserContent } from "../src/llm/prompt-builder.js";
import { validateAndNormalizeGeminiPayload } from "../src/llm/response-validator.js";
import { evaluatePrefilterWindow, evaluateVietnameseIntent } from "../src/prefilter/intent-filter.js";

afterEach(() => { document.body.replaceChildren(); });

describe("Side Case Branch 3.1: Open vs Proposed Schedule Questions", () => {
  it("abstains on open scheduling questions without clock time while preserving signals for multi-turn follow-ups", () => {
    for (const q of ["Mai họp mấy giờ?", "Khi nào gặp team vậy?", "Hôm nào đi cafe?", "Lúc nào nộp báo cáo anh?"]) {
      const res = evaluateVietnameseIntent(q);
      expect(res.shouldExtract).toBe(false);
      expect(res.reason).toBe("OPEN_SCHEDULE_QUESTION");
      expect(res.signals).toContain("event_action");
    }

    const followUp = evaluatePrefilterWindow([
      { chatId: "c1", text: "Mai họp mấy giờ?", timestampMs: 1_000 },
      { chatId: "c1", text: "15h nhé", timestampMs: 2_000 }
    ]);
    expect(followUp.shouldExtract).toBe(true);

    const proposed = evaluateVietnameseIntent("Mai 9h họp được không?");
    expect(proposed.shouldExtract).toBe(true);
    expect(proposed.reason).toBe("CLOCK_AND_CONTEXT");
  });

  it("includes rules 4b/5b/7 and separates <prior_context> from <new_messages> when focusFromIndex > 0", () => {
    const sys = buildExtractionSystemInstruction();
    expect(sys).toContain("4b.");
    expect(sys).toContain("5b.");
    expect(sys).toContain("<prior_context>");
    expect(sys).toContain("<new_messages>");

    const prompt = buildExtractionUserContent({
      messages: ["Mai 9h họp A", "Ok em", "Thứ 6 14h họp B nhé"],
      focusFromIndex: 2,
      referenceTimeISO: "2026-12-03T10:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(prompt).toContain("<prior_context>\n[1] Mai 9h họp A\n[2] Ok em\n</prior_context>");
    expect(prompt).toContain("<new_messages>\n[3] Thứ 6 14h họp B nhé\n</new_messages>");
  });

  it("validates tentative proposed-question ambiguity with empty missingFields and locks Save in card until confirmed", () => {
    const raw = JSON.stringify({
      status: "ambiguous",
      confidence: 0.82,
      missingFields: [],
      ambiguityNote: "Đề xuất lịch chưa được xác nhận",
      event: {
        title: "Họp dự án",
        startISO: "2026-12-09T09:00:00+07:00",
        endISO: "2026-12-09T10:00:00+07:00",
        location: null,
        partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "09:00", meridiemHint: "am" },
        sourceSnippet: "Mai 9h họp được không?"
      }
    });
    const validated = validateAndNormalizeGeminiPayload(raw, {
      messages: ["Mai 9h họp được không?"],
      referenceTimeISO: "2026-12-08T10:00:00+07:00",
      timezone: "Asia/Ho_Chi_Minh"
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok || validated.draft === null) throw new Error("Expected valid draft");

    const draft: EventDraft = validated.draft;
    const queue = new SuggestionQueueStore();
    queue.enqueue({
      suggestionId: "sug-prop", draftRevision: 0, chatId: "c1", origin: "automatic",
      draft, confidence: 0.82, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null
    });
    const onSave = vi.fn();
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave, onDismiss: vi.fn() } });
    card.render();

    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='ambiguity-banner'] span")?.textContent).toBe("Đề xuất lịch chưa được xác nhận");
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(true);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(false);

    expect(card.handleUserAction("confirm-ambiguity", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(false);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    card.unmount();
  });
});
