// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CARD_HOST_ID } from "../src/content/card-dom.js";
import { ContentRuntimeController, type ContentExtractionReply, type ContentRuntimeMessenger } from "../src/content/content-controller.js";
import { isAuthorizedExtensionSender, parseContentPushMessage } from "../src/content/content-entry.js";
import { extractMessageFromElement } from "../src/content/dom-selectors.js";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import { ZaloDomAdapter, type NewMessageWindowEvent } from "../src/content/zalo-dom-adapter.js";
import type { ExtensionRequest, ExtensionResponse } from "../src/domain/messages.js";
import type { EventDraft } from "../src/domain/schemas.js";

function msgNode(id: string, text: string, ts?: number): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-msg-id", id);
  if (ts !== undefined) el.setAttribute("data-timestamp", String(ts));
  const txt = document.createElement("span");
  txt.setAttribute("data-testid", "message-text");
  txt.textContent = text;
  el.appendChild(txt);
  return el;
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 25));

afterEach(() => { document.body.replaceChildren(); });

describe("zalo-dom-observer: Hardening Regressions (B1-B5, NB1-NB4)", () => {
  it("redacts secrets straddling the 1,500-char DOM boundary before slicing (B1)", () => {
    const extractedCard = extractMessageFromElement(msgNode("m-card", "Mai 15h hop du an " + "x".repeat(1474) + " 1234567890123456", 1_000), "chat-1", 1_000);
    expect(extractedCard?.message.text).not.toContain("12345678");
    expect(extractedCard?.message.text).not.toContain("90123456");

    const extractedOtp = extractMessageFromElement(msgNode("m-otp", "Mai 15h hop du an " + "a".repeat(1475) + " OTP 987654", 1_000), "chat-1", 1_000);
    expect(extractedOtp?.message.text).not.toContain("987");
  });

  it("validates push payloads null-safely and enforces fail-closed extension sender authorization (B2)", () => {
    expect(parseContentPushMessage({ type: "PUSH_SUGGESTION", item: null })).toBeNull();
    expect(parseContentPushMessage({ type: "PUSH_SUGGESTION", item: "bad" })).toBeNull();
    expect(parseContentPushMessage({ type: "PUSH_SUGGESTION", item: { suggestionId: "s1" } })).toBeNull();
    expect(parseContentPushMessage({ type: "CLEAR_SUGGESTIONS" })).toEqual({ type: "CLEAR_SUGGESTIONS" });

    expect(isAuthorizedExtensionSender(undefined, "ext-1")).toBe(false);
    expect(isAuthorizedExtensionSender({}, "ext-1")).toBe(false);
    expect(isAuthorizedExtensionSender({ id: "other-ext" }, "ext-1")).toBe(false);
    expect(isAuthorizedExtensionSender({ id: "ext-1", tab: { id: 5 } }, "ext-1")).toBe(false);
    expect(isAuthorizedExtensionSender({ id: "ext-1" }, "")).toBe(false);
    expect(isAuthorizedExtensionSender({ id: "ext-1" }, "ext-1")).toBe(true);
  });

  it("suppresses 2-tick SPA chat-switch replacement and 1-message empty-chat historical hydration, while handling skeleton fill and trailing indicator (B3, NB1, NB3)", async () => {
    const now = 1_700_000_500_000;
    const chatRoot = document.createElement("div");
    chatRoot.setAttribute("data-chat-id", "chat-A");
    const list = document.createElement("div");
    list.setAttribute("data-testid", "message-list");
    list.append(msgNode("a1", "Hi", 1_000), msgNode("a2", "Mai 9h hop", 2_000));
    chatRoot.appendChild(list);
    document.body.appendChild(chatRoot);

    const emitted: NewMessageWindowEvent[] = [];
    const adapter = new ZaloDomAdapter({ root: document, nowMs: () => now, onNewMessageWindow: (e) => emitted.push(e) });
    adapter.start();

    chatRoot.setAttribute("data-chat-id", "chat-B");
    await flush();
    list.replaceChildren(msgNode("b-h1", "Thu 4 10h hop B", 3_000), msgNode("b-h2", "Thu 5 14h hop B", 4_000));
    await flush();
    expect(emitted).toHaveLength(0);

    chatRoot.setAttribute("data-chat-id", "chat-C");
    list.replaceChildren();
    await flush();
    list.appendChild(msgNode("c-old", "Tuan truoc 9h hop", now - 500_000));
    await flush();
    expect(emitted).toHaveLength(0);

    const typingIndicator = document.createElement("div");
    typingIndicator.className = "typing-indicator";
    list.appendChild(typingIndicator);
    const skeleton = document.createElement("div");
    skeleton.setAttribute("data-msg-id", "c-live-1");
    list.insertBefore(skeleton, typingIndicator);
    await flush();
    expect(emitted).toHaveLength(0);
    const span = document.createElement("span");
    span.setAttribute("data-testid", "message-text");
    span.textContent = "Mai 16h hop C nhe";
    skeleton.appendChild(span);
    await flush();
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.latestMessage.sourceMessageId).toBe("c-live-1");
    adapter.stop();
  });

  it("uses closed Shadow DOM against page tampering and keeps Save disabled on ambiguous amPm drafts until resolved (B4)", () => {
    const queue = new SuggestionQueueStore();
    const onSave = vi.fn();
    const amPmDraft: EventDraft = {
      status: "ambiguous", title: "Họp 8h", startISO: "2026-12-09T08:00:00+07:00", endISO: "2026-12-09T09:00:00+07:00", location: null,
      partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "08:00", meridiemHint: null },
      missingFields: ["amPm"], ambiguityNote: "8h sáng hay 8h tối?", sourceSnippet: "Mai 8h họp nhé"
    };
    queue.enqueue({
      suggestionId: "sug-ampm", draftRevision: 0, chatId: "chat-1", origin: "automatic",
      draft: amPmDraft, confidence: 0.72, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null
    });
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave, onDismiss: vi.fn() } });
    card.render();

    expect(document.getElementById(CARD_HOST_ID)?.shadowRoot).toBeNull();
    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(true);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(false);

    expect(card.handleUserAction("confirm-ambiguity", { isTrusted: false })).toBe(false);
    expect(card.handleUserAction("confirm-ambiguity", { isTrusted: true })).toBe(true);
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(false);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    card.unmount();
  });

  it("prevents post-stop() card resurrection and rejects mismatched chatId or invalid draft replies (B5)", async () => {
    const chatRoot = document.createElement("div");
    chatRoot.setAttribute("data-chat-id", "chat-X");
    const list = document.createElement("div");
    list.setAttribute("data-testid", "message-list");
    list.appendChild(msgNode("x0", "Chao", 1_000));
    chatRoot.appendChild(list);
    document.body.appendChild(chatRoot);

    const resolvers: Array<(res: ExtensionResponse<ContentExtractionReply>) => void> = [];
    const sentSignals: Array<() => void> = [];
    const waitForSend = (): Promise<void> => new Promise((r) => { sentSignals.push(r); });
    const messenger: ContentRuntimeMessenger = {
      sendMessage<T>(_req: ExtensionRequest): Promise<ExtensionResponse<T>> {
        sentSignals.shift()?.();
        return new Promise((res) => { resolvers.push((v) => res(v as unknown as ExtensionResponse<T>)); });
      }
    };
    const controller = new ContentRuntimeController({ doc: document, messenger, nowMs: () => 10_000, fallbackOffset: "+07:00" });
    controller.start();

    const sampleDraft: EventDraft = {
      status: "found", title: "Hop X", startISO: "2026-12-09T10:00:00+07:00", endISO: "2026-12-09T11:00:00+07:00", location: null,
      partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "10:00", meridiemHint: "am" },
      missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 10h hop du an X"
    };

    const firstSent = waitForSend();
    list.appendChild(msgNode("x1", "Mai 10h hop du an X", 10_001));
    await firstSent;
    resolvers.shift()!({
      ok: true,
      data: { status: "suggested", suggestionId: "sug-wrong-chat", draftRevision: 0, chatId: "chat-OTHER", origin: "automatic", confidence: 0.9, draft: sampleDraft }
    });
    await flush();
    expect(controller.getQueue().getSize()).toBe(0);

    const secondSent = waitForSend();
    list.appendChild(msgNode("x2", "Thu 6 15h hop du an X", 10_002));
    await secondSent;
    controller.stop();
    resolvers.shift()!({
      ok: true,
      data: { status: "suggested", suggestionId: "sug-after-stop", draftRevision: 0, chatId: "chat-X", origin: "automatic", confidence: 0.9, draft: sampleDraft }
    });
    await flush();
    expect(controller.getQueue().getSize()).toBe(0);
    expect(document.getElementById(CARD_HOST_ID)).toBeNull();
  });
});
