// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContentRuntimeController, type ContentExtractionReply, type ContentRuntimeMessenger } from "../src/content/content-controller.js";
import { extractMessageFromElement, findMessageElements } from "../src/content/dom-selectors.js";
import type { ExtensionRequest, ExtensionResponse } from "../src/domain/messages.js";
import type { EventDraft } from "../src/domain/schemas.js";

function msgNode(id: string, text: string, ts: number): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-msg-id", id);
  el.setAttribute("data-timestamp", String(ts));
  const txt = document.createElement("span");
  txt.setAttribute("data-testid", "message-text");
  txt.textContent = text;
  el.appendChild(txt);
  return el;
}

function mountChat(chatId: string, initial: Array<{ id: string; text: string; ts: number }>): HTMLDivElement {
  document.body.replaceChildren();
  const root = document.createElement("div");
  root.setAttribute("data-chat-id", chatId);
  const list = document.createElement("div");
  list.setAttribute("data-testid", "message-list");
  for (const m of initial) list.appendChild(msgNode(m.id, m.text, m.ts));
  root.appendChild(list);
  document.body.appendChild(root);
  return list;
}

function makeDraft(title: string, sourceSnippet: string): EventDraft {
  return {
    status: "found", title, startISO: "2026-12-09T09:00:00+07:00", endISO: "2026-12-09T10:00:00+07:00", location: null,
    partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: "09:00", meridiemHint: "am" },
    missingFields: [], ambiguityNote: null, sourceSnippet
  };
}

function createEchoMessenger(requests: ExtensionRequest[], overrides?: { readonly saved?: boolean }): ContentRuntimeMessenger {
  let counter = 0;
  return {
    async sendMessage<T>(req: ExtensionRequest): Promise<ExtensionResponse<T>> {
      requests.push(req);
      if (req.type === "EXTRACT_AUTOMATIC") {
        counter += 1;
        const reply: ContentExtractionReply = {
          status: "suggested", suggestionId: `sug-${counter}`, draftRevision: 0, chatId: req.chatId,
          origin: "automatic", confidence: 0.9, draft: makeDraft(`Sự kiện ${counter}`, req.messages.at(-1)!.text)
        };
        return { ok: true, data: reply as unknown as T };
      }
      if (req.type === "CREATE_CALENDAR_EVENT") return { ok: true, data: { saved: overrides?.saved ?? true, calendarEventId: "evt-1" } as unknown as T };
      return { ok: true, data: { dismissed: true } as unknown as T };
    }
  };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

describe("Side Case Branch 1 & 2: Delete/Recall & Expand/Collapse Sync", () => {
  it("clears buffer and active suggestions when messages are recalled, and never replays deleted lines", async () => {
    const list = mountChat("chat-1", [{ id: "m0", text: "Chào nhóm", ts: 1_000 }]);
    const requests: ExtensionRequest[] = [];
    const controller = new ContentRuntimeController({ doc: document, messenger: createEchoMessenger(requests), nowMs: () => 50_000, fallbackOffset: "+07:00" });
    controller.start();

    const m1 = msgNode("m1", "Mai 9h họp dự án A", 10_000);
    const m2 = msgNode("m2", "Thứ 6 14h họp dự án B", 11_000);
    list.append(m1, m2);
    await vi.waitFor(() => expect(controller.getQueue().getSize()).toBe(1));

    m1.querySelector("span")!.textContent = "Tin nhắn đã được thu hồi";
    m2.remove();
    const tomb = msgNode("m2", "Bạn đã thu hồi một tin nhắn", 11_500);
    tomb.setAttribute("data-testid", "recalled-message");
    list.appendChild(tomb);
    await flush();

    expect(controller.getQueue().getSize()).toBe(0);
    expect(requests.filter((r) => r.type === "DISMISS_SUGGESTION")).toHaveLength(1);
    expect(controller.getAdapter().getWindowMessages("chat-1").map((m) => m.sourceMessageId)).toEqual(["m0"]);

    list.appendChild(msgNode("m3", "Chủ nhật 16h cafe nhé", 12_000));
    await vi.waitFor(() => expect(requests.filter((r) => r.type === "EXTRACT_AUTOMATIC")).toHaveLength(2));
    const secondText = (requests.filter((r) => r.type === "EXTRACT_AUTOMATIC")[1] as Extract<ExtensionRequest, { type: "EXTRACT_AUTOMATIC" }>).messages.map((m) => m.text).join(" | ");
    expect(secondText).not.toContain("dự án A");
    expect(secondText).not.toContain("dự án B");
    controller.stop();
  });

  it("removes unsaved cards on hard deletion while protecting saved cards", async () => {
    const list = mountChat("chat-2", [{ id: "m0", text: "Hi", ts: 1_000 }]);
    const requests: ExtensionRequest[] = [];
    const controller = new ContentRuntimeController({ doc: document, messenger: createEchoMessenger(requests, { saved: true }), nowMs: () => 50_000, fallbackOffset: "+07:00" });
    controller.start();

    const n1 = msgNode("m1", "Mai 9h họp team", 10_000);
    list.appendChild(n1);
    await vi.waitFor(() => expect(controller.getQueue().getSize()).toBe(1));
    expect(controller.getCard().handleUserAction("save", { isTrusted: true })).toBe(true);
    await vi.waitFor(() => expect(controller.getQueue().getAll()[0]?.status).toBe("saved"));

    n1.remove();
    await flush();
    expect(controller.getQueue().getSize()).toBe(1);
    expect(requests.filter((r) => r.type === "DISMISS_SUGGESTION")).toHaveLength(0);

    const n2 = msgNode("m2", "Ngày kia 15h demo", 11_000);
    list.appendChild(n2);
    await vi.waitFor(() => expect(controller.getQueue().getSize()).toBe(2));
    n2.remove();
    await vi.waitFor(() => expect(controller.getQueue().getSize()).toBe(1));
    expect(requests.filter((r) => r.type === "DISMISS_SUGGESTION")).toHaveLength(1);
    controller.stop();
  });

  it("treats Thu gọn as NO-OP and re-extracts on Xem thêm", async () => {
    const list = mountChat("chat-3", [{ id: "m0", text: "Hi", ts: 1_000 }]);
    const extractCalls: ExtensionRequest[] = [];
    const messenger: ContentRuntimeMessenger = {
      async sendMessage<T>(req: ExtensionRequest): Promise<ExtensionResponse<T>> {
        if (req.type === "EXTRACT_AUTOMATIC") extractCalls.push(req);
        return { ok: true, data: { status: "suggested", suggestionId: "sug-long", draftRevision: 0, chatId: "chat-3", origin: "automatic", confidence: 0.9, draft: makeDraft("Họp dự án", "Mai 9h họp") } as unknown as T };
      }
    };
    const controller = new ContentRuntimeController({ doc: document, messenger, nowMs: () => 50_000, fallbackOffset: "+07:00" });
    controller.start();

    const fullText = "Mai 9h họp dự án Q3 với team tại phòng 302 tòa B Thu gọn";
    const longNode = msgNode("m-long", fullText, 10_000);
    list.appendChild(longNode);
    await vi.waitFor(() => expect(extractCalls).toHaveLength(1));

    longNode.querySelector("span")!.textContent = "Mai 9h họp dự án Q3... Xem thêm";
    await flush();
    expect(extractCalls).toHaveLength(1);
    expect(controller.getAdapter().getWindowMessages("chat-3").at(-1)?.text).toBe(fullText);

    longNode.querySelector("span")!.textContent = fullText;
    await flush();
    expect(extractCalls).toHaveLength(1);

    const mExpand = msgNode("m-exp", "Thứ 6 14h... Xem thêm", 11_000);
    list.appendChild(mExpand);
    await vi.waitFor(() => expect(extractCalls).toHaveLength(2));
    mExpand.querySelector("span")!.textContent = "Thứ 6 14h họp chốt sprint với anh Minh tại P401";
    await vi.waitFor(() => expect(extractCalls).toHaveLength(3));
    expect(controller.getAdapter().getWindowMessages("chat-3").at(-1)?.text).toContain("anh Minh tại P401");
    controller.stop();
  });

  it("prioritizes [data-component='message-content-view'][data-qid] and debounces bursts", async () => {
    const outer = document.createElement("div");
    outer.className = "chat-item";
    outer.setAttribute("data-id", "outer-wrapper");
    const inner = document.createElement("div");
    inner.setAttribute("data-component", "message-content-view");
    inner.setAttribute("data-qid", "qid-zalo-42");
    const textSpan = document.createElement("span");
    textSpan.setAttribute("data-component", "message-text-content");
    textSpan.textContent = "Mai 10h họp trên Zalo Web";
    inner.appendChild(textSpan);
    outer.appendChild(inner);
    document.body.appendChild(outer);

    const els = findMessageElements(document.body);
    expect(els).toEqual([inner]);
    expect(extractMessageFromElement(els[0]!, "c1", 5_000)?.message.sourceMessageId).toBe("qid-zalo-42");

    vi.useFakeTimers();
    const list = mountChat("chat-4", [{ id: "m0", text: "Hi", ts: 1_000 }]);
    const sent: ExtensionRequest[] = [];
    let markSent: (() => void) | null = null;
    const firstSent = new Promise<void>((r) => { markSent = r; });
    const controller = new ContentRuntimeController({
      doc: document, debounceMs: 2_500, nowMs: () => 50_000, fallbackOffset: "+07:00",
      messenger: { async sendMessage<T>(req: ExtensionRequest): Promise<ExtensionResponse<T>> { sent.push(req); markSent?.(); return { ok: true, data: { status: "not_found" } as unknown as T }; } }
    });
    controller.start();
    list.appendChild(msgNode("b1", "Mai có buổi họp team", 10_000));
    await vi.advanceTimersByTimeAsync(1_000);
    list.appendChild(msgNode("b2", "lúc 9h sáng ở P302 nhé", 10_500));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);
    await firstSent;
    expect(sent).toHaveLength(1);
    const b3 = msgNode("b3", "Ngày kia 15h họp gấp", 11_000);
    list.appendChild(b3);
    await vi.advanceTimersByTimeAsync(500);
    b3.remove();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sent).toHaveLength(1);
    controller.stop();
  });
});
