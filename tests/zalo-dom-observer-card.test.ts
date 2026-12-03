// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import {
  buildCompleteDraftFromEdits,
  MAX_SUGGESTION_QUEUE,
  SuggestionQueueStore,
  type QueuedSuggestionItem
} from "../src/content/suggestion-queue.js";
import type { EventDraft } from "../src/domain/schemas.js";

function makeFoundDraft(overrides?: Partial<EventDraft>): EventDraft {
  return {
    status: "found",
    title: "Họp Sprint",
    startISO: "2026-12-08T15:00:00+07:00",
    endISO: "2026-12-08T16:00:00+07:00",
    location: "Phòng A",
    partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "15:00", meridiemHint: "pm" },
    missingFields: [],
    ambiguityNote: null,
    sourceSnippet: "Thứ 3 15h họp Sprint tại Phòng A",
    ...overrides
  };
}

function makeItem(id: string, draft: EventDraft, extra?: Partial<QueuedSuggestionItem>): QueuedSuggestionItem {
  return {
    suggestionId: id,
    draftRevision: 0,
    chatId: "chat-1",
    origin: "automatic",
    draft,
    confidence: 0.88,
    status: "suggested",
    errorMessage: null,
    fallbackTemplateUrl: null,
    htmlLink: null,
    ...extra
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("zalo-dom-observer: Shadow DOM Suggestion Card, Queue Cap, Ambiguous Drafts, and event.isTrusted", () => {
  it("renders safely inside Shadow DOM without innerHTML, neutralizes XSS payloads, and strips unsafe links", () => {
    const queue = new SuggestionQueueStore();
    queue.enqueue(
      makeItem(
        "sug-xss",
        makeFoundDraft({
          title: "<img src=x onerror=alert(1)> Họp",
          sourceSnippet: "<script>window.__xss=1</script> Mai 15h họp"
        }),
        { htmlLink: "javascript:alert(1)", fallbackTemplateUrl: "https://evil.example.com/phish" }
      )
    );
    const card = new SuggestionCardController({
      doc: document,
      queue,
      fallbackOffset: "+07:00",
      callbacks: { onSave: vi.fn(), onDismiss: vi.fn() }
    });
    card.render();

    const shadow = card.getShadowRoot();
    expect(shadow).not.toBeNull();
    expect(shadow?.querySelectorAll("img, script")).toHaveLength(0);
    expect(shadow?.querySelector("[data-role='snippet']")?.textContent).toBe("<script>window.__xss=1</script> Mai 15h họp");
    expect(shadow?.querySelector("[data-role='calendar-link']")).toBeNull();
    card.unmount();
  });

  it("preserves partialTemporal on incomplete ambiguous drafts, keeps Save disabled until fields are completed, and enforces event.isTrusted (AC-13, AC-19)", () => {
    const queue = new SuggestionQueueStore();
    const onSave = vi.fn();
    const onDismiss = vi.fn();

    const ambiguousDraft: EventDraft = {
      status: "ambiguous",
      title: "Họp khách hàng",
      startISO: null,
      endISO: null,
      location: null,
      partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: null, meridiemHint: "pm" },
      missingFields: ["startTime", "endTime"],
      ambiguityNote: "Chưa rõ giờ cụ thể buổi chiều",
      sourceSnippet: "Chiều mai họp khách hàng nhé"
    };
    queue.enqueue(makeItem("sug-amb", ambiguousDraft));

    const card = new SuggestionCardController({
      doc: document,
      queue,
      fallbackOffset: "+07:00",
      callbacks: { onSave, onDismiss }
    });
    card.render();

    const shadow = card.getShadowRoot()!;
    const dateInput = shadow.querySelector<HTMLInputElement>("input[name='date']")!;
    const startInput = shadow.querySelector<HTMLInputElement>("input[name='startTime']")!;
    const endInput = shadow.querySelector<HTMLInputElement>("input[name='endTime']")!;
    const saveBtn = shadow.querySelector<HTMLButtonElement>("button[data-action='save']")!;
    const dismissBtn = shadow.querySelector<HTMLButtonElement>("button[data-action='dismiss']")!;

    expect(dateInput.value).toBe("2026-12-09");
    expect(shadow.querySelector("[data-role='ambiguity-banner']")?.textContent).toContain("startTime");
    expect(saveBtn.disabled).toBe(true);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(false);
    expect(onSave).not.toHaveBeenCalled();

    // User fills missing startTime and endTime -> Save enables automatically
    startInput.value = "15:00";
    startInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(saveBtn.disabled).toBe(true);
    endInput.value = "16:00";
    endInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(saveBtn.disabled).toBe(false);

    // Untrusted synthetic clicks MUST be rejected (event.isTrusted === false)
    saveBtn.click();
    saveBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    dismissBtn.click();
    expect(card.handleUserAction("save", { isTrusted: false })).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();

    // Trusted Save emits valid CompleteEventDraft
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0].draft).toMatchObject({
      title: "Họp khách hàng",
      startISO: "2026-12-09T15:00:00+07:00",
      endISO: "2026-12-09T16:00:00+07:00",
      missingFields: []
    });

    // Trusted Dismiss triggers onDismiss
    expect(card.handleUserAction("dismiss", { isTrusted: true })).toBe(true);
    expect(onDismiss).toHaveBeenCalledWith({ suggestionId: "sug-amb", draftRevision: 0 });
    card.unmount();
  });

  it("caps suggestion queue at <= 5 items with 1/N navigation, protects saving entries on eviction, and preserves overnight end dates", () => {
    const queue = new SuggestionQueueStore();
    expect(MAX_SUGGESTION_QUEUE).toBe(5);

    queue.enqueue(makeItem("sug-1", makeFoundDraft({ title: "Event 1" }), { status: "saving" }));
    for (let i = 2; i <= 7; i += 1) {
      queue.enqueue(makeItem(`sug-${i}`, makeFoundDraft({ title: `Event ${i}` })));
    }
    expect(queue.getSize()).toBe(5);
    expect(queue.getAll().map((x) => x.suggestionId)).toEqual(["sug-1", "sug-4", "sug-5", "sug-6", "sug-7"]);
    expect(queue.getCounterLabel()).toBe("5 / 5");

    const card = new SuggestionCardController({
      doc: document,
      queue,
      fallbackOffset: "+07:00",
      callbacks: { onSave: vi.fn(), onDismiss: vi.fn() }
    });
    card.render();
    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='counter']")?.textContent).toBe("5 / 5");
    expect(card.handleUserAction("next", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector("[data-role='counter']")?.textContent).toBe("1 / 5");
    expect(card.handleUserAction("prev", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector("[data-role='counter']")?.textContent).toBe("5 / 5");

    const overnight = makeFoundDraft({
      startISO: "2026-12-08T23:30:00+07:00",
      endISO: "2026-12-09T00:30:00+07:00"
    });
    const assembled = buildCompleteDraftFromEdits(
      overnight,
      { title: "Deploy đêm", date: "2026-12-08", startTime: "23:30", endTime: "00:30", location: "" },
      "+07:00"
    );
    expect(assembled.ok).toBe(true);
    if (assembled.ok) {
      expect(assembled.draft.endISO).toBe("2026-12-09T00:30:00+07:00");
    }
    card.unmount();
  });
});
