// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore, type QueuedSuggestionItem } from "../src/content/suggestion-queue.js";
import type { EventDraft } from "../src/domain/schemas.js";

function makeDraft(overrides?: Partial<EventDraft>): EventDraft {
  return {
    status: "found", title: "Họp dự án", startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00",
    location: "Phòng 201", partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "09:00", meridiemHint: "am" },
    missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 9h họp dự án tại Phòng 201", ...overrides
  };
}

function makeItem(draftRevision: number, draft: EventDraft): QueuedSuggestionItem {
  return {
    suggestionId: "sug-edit", draftRevision, chatId: "chat-1", origin: "automatic", draft,
    confidence: 0.9, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null
  };
}

afterEach(() => { document.body.replaceChildren(); });

describe("Side Case Branch 3.4: Dirty-Field Card Protection & Update Banner", () => {
  it("auto-updates untouched fields seamlessly when no dirty field conflicts", () => {
    const queue = new SuggestionQueueStore();
    queue.enqueue(makeItem(0, makeDraft({ location: "Phòng 201" })));
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave: vi.fn(), onDismiss: vi.fn() } });
    card.render();

    queue.enqueue(makeItem(1, makeDraft({ location: "Phòng 305", startISO: "2026-12-09T10:00:00+07:00", endISO: "2026-12-09T11:00:00+07:00" })));
    card.render();

    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='update-conflict-banner']")).toBeNull();
    expect(shadow.querySelector<HTMLInputElement>("input[name='location']")?.value).toBe("Phòng 305");
    expect(shadow.querySelector<HTMLInputElement>("input[name='startTime']")?.value).toBe("10:00");
    card.unmount();
  });

  it("preserves dirty user edits, auto-updates untouched fields, and applies incoming on trusted apply-update", () => {
    const queue = new SuggestionQueueStore();
    queue.enqueue(makeItem(0, makeDraft({ title: "Họp dự án", location: "Phòng 201" })));
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave: vi.fn(), onDismiss: vi.fn() } });
    card.render();

    const shadow = card.getShadowRoot()!;
    const titleInput = shadow.querySelector<HTMLInputElement>("input[name='title']")!;
    titleInput.value = "Tiêu đề tự sửa";
    titleInput.dispatchEvent(new Event("input"));

    // Incoming revision changes BOTH location (untouched) and title (dirty)
    queue.enqueue(makeItem(1, makeDraft({ title: "Họp dự án Q4", location: "Phòng 404" })));
    card.render();

    expect(shadow.querySelector<HTMLInputElement>("input[name='title']")?.value).toBe("Tiêu đề tự sửa");
    expect(shadow.querySelector<HTMLInputElement>("input[name='location']")?.value).toBe("Phòng 404");
    const banner = shadow.querySelector("[data-role='update-conflict-banner']");
    expect(banner?.textContent).toContain("Có cập nhật mới từ tin nhắn");

    expect(card.handleUserAction("apply-update", { isTrusted: false })).toBe(false);
    expect(shadow.querySelector("[data-role='update-conflict-banner']")).not.toBeNull();

    expect(card.handleUserAction("apply-update", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector<HTMLInputElement>("input[name='title']")?.value).toBe("Họp dự án Q4");
    expect(shadow.querySelector<HTMLInputElement>("input[name='location']")?.value).toBe("Phòng 404");
    expect(shadow.querySelector("[data-role='update-conflict-banner']")).toBeNull();
    card.unmount();
  });

  it("does not display spurious conflict banner when dirty field already matches incoming value", () => {
    const queue = new SuggestionQueueStore();
    queue.enqueue(makeItem(0, makeDraft({ title: "Họp dự án" })));
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave: vi.fn(), onDismiss: vi.fn() } });
    card.render();

    const titleInput = card.getShadowRoot()!.querySelector<HTMLInputElement>("input[name='title']")!;
    titleInput.value = "Họp Sprint Q4";
    titleInput.dispatchEvent(new Event("input"));

    queue.enqueue(makeItem(1, makeDraft({ title: "Họp Sprint Q4", location: "Zoom" })));
    card.render();

    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='update-conflict-banner']")).toBeNull();
    expect(shadow.querySelector<HTMLInputElement>("input[name='location']")?.value).toBe("Zoom");
    card.unmount();
  });
});
