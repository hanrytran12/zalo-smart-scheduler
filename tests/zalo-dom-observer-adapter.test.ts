// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ContentRuntimeController,
  type ContentExtractionReply,
  type ContentRuntimeMessenger
} from "../src/content/content-controller.js";
import { ZaloDomAdapter, type NewMessageWindowEvent } from "../src/content/zalo-dom-adapter.js";
import type { ExtensionRequest, ExtensionResponse } from "../src/domain/messages.js";

function createMsgNode(id: string, text: string, ts: number): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-msg-id", id);
  el.setAttribute("data-timestamp", String(ts));
  const txt = document.createElement("span");
  txt.setAttribute("data-testid", "message-text");
  txt.textContent = text;
  el.appendChild(txt);
  return el;
}

function mountZaloDom(chatId: string, title: string, initialMessages: Array<{ id: string; text: string; ts: number }>): {
  chatRoot: HTMLDivElement;
  list: HTMLDivElement;
} {
  document.body.replaceChildren();
  const chatRoot = document.createElement("div");
  chatRoot.setAttribute("data-chat-id", chatId);
  const header = document.createElement("header");
  const titleEl = document.createElement("div");
  titleEl.setAttribute("data-testid", "chat-header-title");
  titleEl.textContent = title;
  header.appendChild(titleEl);
  const list = document.createElement("div");
  list.setAttribute("data-testid", "message-list");
  for (const m of initialMessages) {
    list.appendChild(createMsgNode(m.id, m.text, m.ts));
  }
  chatRoot.append(header, list);
  document.body.appendChild(chatRoot);
  return { chatRoot, list };
}

async function flushMutations(): Promise<void> {
  await new Promise((r) => setTimeout(r, 15));
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("zalo-dom-observer: ZaloDomAdapter suppression, stable IDs, and chat-switch guard", () => {
  it("suppresses initial-load and scroll-up historical messages while emitting newly arriving messages with stable IDs (AC-04)", async () => {
    let clock = 1_700_000_100_000;
    const { list } = mountZaloDom("chat-A", "Nhóm Dự Án", [
      { id: "m-init-1", text: "Mai 9h họp dự án nhé", ts: 1_700_000_010_000 },
      { id: "m-init-2", text: "Chốt 14h chiều thứ 6", ts: 1_700_000_020_000 }
    ]);
    const received: NewMessageWindowEvent[] = [];

    const adapter = new ZaloDomAdapter({
      root: document,
      nowMs: () => clock,
      scrollSuppressMs: 500,
      onNewMessageWindow: (evt) => received.push(evt)
    });
    adapter.start();
    expect(adapter.isAdapterHealthy()).toBe(true);
    expect(received).toHaveLength(0);

    // Scroll-up historical prepend above existing messages -> 0 triggers
    list.insertBefore(createMsgNode("m-hist-0", "Tuần trước 10h họp xong rồi", 1_700_000_001_000), list.firstChild);
    await flushMutations();
    expect(received).toHaveLength(0);

    // Upward scroll event followed by older timestamp append -> 0 triggers
    Object.defineProperty(list, "scrollTop", { value: 300, writable: true, configurable: true });
    list.dispatchEvent(new Event("scroll"));
    Object.defineProperty(list, "scrollTop", { value: 50, writable: true, configurable: true });
    list.dispatchEvent(new Event("scroll"));
    list.appendChild(createMsgNode("m-hist-old", "Hôm qua 8h họp giao ban", 1_700_000_005_000));
    await flushMutations();
    expect(received).toHaveLength(0);

    // After scroll window expires, genuinely new message at bottom emits with stable ID
    clock += 1_000;
    list.appendChild(createMsgNode("m-live-1", "Mai 15h họp khách hàng nhé", 1_700_000_101_000));
    await flushMutations();
    expect(received).toHaveLength(1);
    expect(received[0]?.chatId).toBe("chat-A");
    expect(received[0]?.latestMessage.sourceMessageId).toBe("m-live-1");
    expect(received[0]?.messages.map((m) => m.sourceMessageId)).toEqual(["m-init-1", "m-init-2", "m-live-1"]);

    // Re-mounting duplicate sourceMessageId triggers 0 extra callbacks
    list.appendChild(createMsgNode("m-live-1", "Mai 15h họp khách hàng nhé", 1_700_000_101_000));
    await flushMutations();
    expect(received).toHaveLength(1);

    adapter.stop();
  });

  it("discards stale in-flight suggestions and clears prior-chat automatic cards when switching chats (AC-07)", async () => {
    const { chatRoot, list } = mountZaloDom("chat-A", "Khách hàng A", [{ id: "a0", text: "Chào bạn", ts: 1_000 }]);

    const sentRequests: ExtensionRequest[] = [];
    let notifyFirstSend: (() => void) | null = null;
    const firstSendDone = new Promise<void>((r) => { notifyFirstSend = r; });
    let resolveChatAExtraction: ((res: ExtensionResponse<ContentExtractionReply>) => void) | null = null;
    const messenger: ContentRuntimeMessenger = {
      sendMessage<T>(req: ExtensionRequest): Promise<ExtensionResponse<T>> {
        sentRequests.push(req);
        notifyFirstSend?.();
        return new Promise<ExtensionResponse<T>>((resolveFn) => {
          resolveChatAExtraction = (res) => resolveFn(res as unknown as ExtensionResponse<T>);
        });
      }
    };

    const controller = new ContentRuntimeController({
      doc: document,
      messenger,
      nowMs: () => 1_700_000_500_000,
      fallbackOffset: "+07:00"
    });
    controller.start();

    // New scheduling message in Chat A with sensitive OTP -> redacted before leaving page
    list.appendChild(createMsgNode("a1", "Mai 10h họp dự án, mã OTP 123456 nhé", 2_000));
    await firstSendDone;
    expect(sentRequests).toHaveLength(1);
    expect(sentRequests[0]?.type).toBe("EXTRACT_AUTOMATIC");
    if (sentRequests[0]?.type === "EXTRACT_AUTOMATIC") {
      const combined = sentRequests[0].messages.map((m) => m.text).join(" ");
      expect(combined).not.toContain("123456");
      expect(combined).toContain("[REDACTED_OTP]");
    }

    // User switches to Chat B BEFORE Chat A's extraction resolves
    chatRoot.setAttribute("data-chat-id", "chat-B");
    list.replaceChildren(createMsgNode("b0", "Thứ 5 14h họp đội B", 3_000));
    await flushMutations();
    expect(controller.getAdapter().getActiveChatId()).toBe("chat-B");
    expect(sentRequests).toHaveLength(1);

    // Chat A's late response arrives -> MUST be discarded so it never renders in Chat B
    resolveChatAExtraction!({
      ok: true,
      data: {
        status: "suggested",
        suggestionId: "sug-stale-A",
        draftRevision: 0,
        chatId: "chat-A",
        origin: "automatic",
        confidence: 0.9,
        draft: {
          status: "found",
          title: "Họp dự án A",
          startISO: "2026-12-05T10:00:00+07:00",
          endISO: "2026-12-05T11:00:00+07:00",
          location: null,
          partialTemporal: { knownDateISO: "2026-12-05", knownTime24h: "10:00", meridiemHint: "am" },
          missingFields: [],
          ambiguityNote: null,
          sourceSnippet: "Mai 10h họp dự án"
        }
      }
    });
    await flushMutations();

    expect(controller.getQueue().getSize()).toBe(0);
    expect(controller.getCard().getShadowRoot()).toBeNull();
    controller.stop();
  });

  it("keeps all src/content modules free of chrome.storage and innerHTML/outerHTML/insertAdjacentHTML", () => {
    const files = ["conversation-resolver.ts", "dom-selectors.ts", "zalo-dom-adapter.ts", "suggestion-queue.ts", "card-candidate-dom.ts", "card-dom.ts", "suggestion-card.ts", "content-controller.ts", "content-entry.ts"];
    for (const file of files) {
      const src = readFileSync(resolve(process.cwd(), "src/content", file), "utf8");
      expect(src).not.toContain("chrome.storage");
      expect(src).not.toContain("innerHTML");
      expect(src).not.toContain("outerHTML");
      expect(src).not.toContain("insertAdjacentHTML");
    }
  });
});
