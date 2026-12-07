// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import { ContentRuntimeController, type ContentExtractionReply, type ContentPushMessage } from "../src/content/content-controller.js";
import { parseContentPushMessage } from "../src/content/content-entry.js";
import { DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor } from "../src/content/dom-selectors.js";
import { isLegacyUnreliableChatId, isTrustworthyConversationId, normalizeActiveChatContext } from "../src/domain/conversation-identity.js";
import type { ExtensionRequest, ExtensionResponse, PublicExtensionStatus } from "../src/domain/messages.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type WatchedChatsStore } from "../src/domain/storage-schemas.js";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";
import { PopupApp } from "../src/ui/popup/PopupApp.js";
import type { ExtensionUiBridge } from "../src/ui/shared/runtime-bridge.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const RUNTIME_ID = "ext-f11-identity";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const ZALO_TAB: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };

let activeRoot: Root | null = null;
let uiContainer: HTMLDivElement | null = null;

afterEach(async () => {
  if (activeRoot !== null) {
    await act(async () => { activeRoot?.unmount(); });
    activeRoot = null;
  }
  uiContainer?.remove();
  uiContainer = null;
  document.body.replaceChildren();
});

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 20));
async function waitUntil(pred: () => boolean, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for async F11 condition");
    await new Promise((r) => setTimeout(r, 5));
  }
}

function makeMsgNode(id: string, text: string, ts: number): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("data-msg-id", id);
  el.setAttribute("data-timestamp", String(ts));
  const txt = document.createElement("span");
  txt.setAttribute("data-testid", "message-text");
  txt.textContent = text;
  el.appendChild(txt);
  return el;
}

function mountChatDom(opts: { readonly chatId?: string | null; readonly attrName?: string; readonly label: string; readonly messages?: Array<{ id: string; text: string; ts: number }> }) {
  document.body.replaceChildren();
  const root = document.createElement("div");
  root.id = "chatViewContainer";
  if (opts.chatId) root.setAttribute(opts.attrName ?? "data-chat-id", opts.chatId);
  const header = document.createElement("div");
  header.setAttribute("data-testid", "chat-header");
  const titleEl = document.createElement("span");
  titleEl.setAttribute("data-testid", "chat-header-title");
  titleEl.textContent = opts.label;
  header.appendChild(titleEl);
  const list = document.createElement("div");
  list.setAttribute("data-testid", "message-list");
  for (const m of opts.messages ?? []) list.appendChild(makeMsgNode(m.id, m.text, m.ts));
  root.append(header, list);
  document.body.appendChild(root);
  return { root, header, titleEl, list };
}

function createF11RuntimeEnv() {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 1_765_300_000_000 });
  const geminiCalls: string[] = [];
  const pushListeners: Array<(msg: ContentPushMessage) => void> = [];

  const fetchMock = async (url: string, init: RequestInit): Promise<Response> => {
    if (url.includes(":generateContent")) {
      const bodyStr = String(init.body);
      geminiCalls.push(bodyStr);
      const isB = bodyStr.includes("Cuộc họp B");
      const snippet = isB ? "Mai 16h Cuộc họp B" : "Mai 10h họp Nhóm Dự Án";
      const payload = {
        status: "found", confidence: 0.92, missingFields: [], ambiguityNote: null,
        event: {
          title: isB ? "Cuộc họp B" : "Họp Nhóm Dự Án",
          startISO: isB ? "2026-12-08T16:00:00+07:00" : "2026-12-08T10:00:00+07:00",
          endISO: null, location: null,
          partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: isB ? "16:00" : "10:00", meridiemHint: "am" },
          sourceSnippet: snippet
        }
      };
      return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }] }), { status: 200 });
    }
    if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    return new Response(JSON.stringify({ id: "ev-f11-1", htmlLink: "https://calendar.google.com/calendar/event?eid=f11" }), { status: 200 });
  };

  const dispatchPush = (raw: unknown) => {
    const parsed = parseContentPushMessage(raw);
    if (parsed !== null) pushListeners.forEach((cb) => cb(parsed));
  };
  const calendarClient = new GoogleCalendarClient({
    local, barrier, locks, getProfileAccountId: async () => "acct-f11", fetchFn: fetchMock,
    identity: { getAuthToken: async () => "tok-f11", removeCachedAuthToken: async () => undefined }
  });
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 1_765_300_000_000,
    tabMessenger: { sendToTab: async (_id, msg) => dispatchPush(msg), broadcastToZaloTabs: async (msg) => dispatchPush(msg) },
    createExtractor: ({ apiKey, model, rateLimiter }) => new GeminiExtractor({ apiKey, model, rateLimiter, fetchFn: fetchMock })
  });
  const controller = new ContentRuntimeController({
    doc: document, fallbackOffset: "+07:00", timezone: "Asia/Ho_Chi_Minh", nowMs: () => 1_765_300_000_000,
    messenger: {
      sendMessage: <T>(msg: ExtensionRequest) => orchestrator.handleMessage(msg, ZALO_TAB) as Promise<ExtensionResponse<T>>,
      onPushMessage: (cb) => { pushListeners.push(cb); return () => undefined; }
    }
  });
  return { local, session, store, orchestrator, controller, geminiCalls };
}

describe("F11: Stable Conversation Identity & Fail-Closed Isolation", () => {
  it("isolates distinct conversations that share an identical display name when stable IDs are present", async () => {
    const env = createF11RuntimeEnv();
    await env.local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaF11TestKey123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "conv-101", label: "Nhóm Dự Án", enabled: true }, POPUP);

    const dom = mountChatDom({ chatId: "conv-101", attrName: "data-conversation-id", label: "Nhóm Dự Án", messages: [{ id: "m0", text: "Hi", ts: 1_000 }] });
    const desc1 = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS);
    expect(desc1).toEqual({ identityStatus: "verified", chatId: "conv-101", label: "Nhóm Dự Án", source: "dom_chat_root_attr" });

    env.controller.start();
    dom.list.appendChild(makeMsgNode("m1", "Mai 10h họp Nhóm Dự Án nhé", 2_000));
    await waitUntil(() => env.controller.getQueue().getSize() === 1);
    expect(env.geminiCalls).toHaveLength(1);

    // Switch to a DIFFERENT conversation with the EXACT SAME display name ("Nhóm Dự Án")
    dom.root.setAttribute("data-conversation-id", "conv-202");
    dom.list.replaceChildren(makeMsgNode("b0", "Chào nhóm", 3_000));
    await flush();
    expect(env.controller.getAdapter().getActiveChatId()).toBe("conv-202");
    expect(env.controller.getQueue().getSize()).toBe(0);

    // Must NOT inherit opt-in from conv-101
    const status2 = await env.orchestrator.handleMessage({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: "conv-202" }, POPUP) as { ok: true; data: PublicExtensionStatus };
    expect(status2.data.activeChatOptedIn).toBe(false);

    dom.list.appendChild(makeMsgNode("b1", "Mai 15h họp gấp nhé", 4_000));
    await flush();
    expect(env.geminiCalls).toHaveLength(1);
    expect(env.controller.getQueue().getSize()).toBe(0);
    env.controller.stop();
  });

  it("fails closed without name-hash fallback for unresolved conversations and disables opt-in in PopupApp while keeping context menu fallback", async () => {
    const env = createF11RuntimeEnv();
    await env.local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaF11TestKey123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);

    // DOM has display name "Nhóm Dự Án" and message list, but ZERO stable ID attributes and non-Zalo URL
    const dom = mountChatDom({ chatId: null, label: "Nhóm Dự Án", messages: [{ id: "u0", text: "Hi", ts: 1_000 }] });
    const desc = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS);
    expect(desc).toEqual({ identityStatus: "unresolved", chatId: null, label: "Nhóm Dự Án", source: "none", unresolvedReason: "MISSING_STABLE_ID" });

    // Adapter stays fail-closed and triggers 0 automatic extractions
    env.controller.start();
    expect(env.controller.getAdapter().getActiveChatId()).toBeNull();
    expect(env.controller.getAdapter().isAdapterHealthy()).toBe(false);
    dom.list.appendChild(makeMsgNode("u1", "Mai 10h họp Nhóm Dự Án nhé", 2_000));
    await flush();
    expect(env.geminiCalls).toHaveLength(0);
    expect(env.controller.getQueue().getSize()).toBe(0);

    // Manual context_menu fallback still works cleanly on unresolved conversation
    const cm = await env.orchestrator.handleContextMenuSelection("Mai 10h họp Nhóm Dự Án nhé", 1, "2026-12-07T09:00:00+07:00", "Asia/Ho_Chi_Minh");
    expect(cm.ok).toBe(true);
    await waitUntil(() => env.controller.getQueue().getSize() === 1);
    expect(env.controller.getQueue().getActive()?.origin).toBe("context_menu");

    // PopupApp disables opt-in button and warns user to use context menu fallback
    const bridge: ExtensionUiBridge = {
      sendMessage: <T>(req: ExtensionRequest) => env.orchestrator.handleMessage(req, POPUP) as Promise<ExtensionResponse<T>>,
      readSettingsSummary: async () => ({ hasGeminiKey: true, model: "gemini-2.5-flash", defaultDurationMinutes: 60 }),
      updateSettings: async () => ({ hasGeminiKey: true, model: "gemini-2.5-flash", defaultDurationMinutes: 60 }),
      readManualDraft: async () => "", saveManualDraft: async () => undefined, clearManualDraft: async () => undefined,
      getActiveChatContext: async () => ({ chatId: null, label: "Nhóm Dự Án", identityStatus: "unresolved", unresolvedReason: "MISSING_STABLE_ID" })
    };
    uiContainer = document.createElement("div");
    document.body.appendChild(uiContainer);
    activeRoot = createRoot(uiContainer);
    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(PopupApp, { bridge }))); });
    await waitUntil(() => uiContainer!.textContent?.includes("Chưa xác định được ID hội thoại ổn định") === true);
    const disabledOptBtn = Array.from(uiContainer.querySelectorAll("button")).find((b) => b.textContent?.includes("Không thể bật tự động theo dõi"))!;
    expect(disabledOptBtn.disabled).toBe(true);
    env.controller.stop();
  });

  it("resolves unambiguous sidebar item and URL IDs, and fails closed on ambiguous sidebar items or title mismatch", () => {
    const dom = mountChatDom({ chatId: null, label: "Nhóm Sprint" });
    const sidebar = document.createElement("aside");
    const item1 = document.createElement("div");
    item1.setAttribute("data-testid", "conversation-item");
    item1.setAttribute("aria-selected", "true");
    item1.setAttribute("data-conv-id", "sb-888");
    const item1Title = document.createElement("span");
    item1Title.setAttribute("data-testid", "conv-title");
    item1Title.textContent = "Nhóm Sprint";
    item1.appendChild(item1Title);
    sidebar.appendChild(item1);
    document.body.appendChild(sidebar);

    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS)).toEqual({
      identityStatus: "verified", chatId: "sb-888", label: "Nhóm Sprint", source: "dom_active_conv_item_attr"
    });

    // Title mismatch during SPA render transition -> unresolved AMBIGUOUS_ACTIVE_ITEM
    item1Title.textContent = "Chat Khác";
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS)).toEqual({
      identityStatus: "unresolved", chatId: null, label: "Nhóm Sprint", source: "none", unresolvedReason: "AMBIGUOUS_ACTIVE_ITEM"
    });

    // Multiple selected items -> unresolved AMBIGUOUS_ACTIVE_ITEM
    item1Title.textContent = "Nhóm Sprint";
    const item2 = document.createElement("div");
    item2.setAttribute("data-testid", "conversation-item");
    item2.setAttribute("aria-selected", "true");
    item2.setAttribute("data-conv-id", "sb-999");
    sidebar.appendChild(item2);
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS)).toEqual({
      identityStatus: "unresolved", chatId: null, label: "Nhóm Sprint", source: "none", unresolvedReason: "AMBIGUOUS_ACTIVE_ITEM"
    });

    // Clear sidebar ambiguity -> falls back cleanly to verified Zalo Web URL parameter
    sidebar.remove();
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS, "https://chat.zalo.me/?convId=url-555")).toEqual({
      identityStatus: "verified", chatId: "zalo_url_url-555", label: "Nhóm Sprint", source: "url_conversation_id"
    });
  });

  it("preserves conversation identity, message buffer, opt-in, and active suggestion cards when a verified conversation is renamed", async () => {
    const env = createF11RuntimeEnv();
    await env.local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaF11TestKey123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "conv-rename-1", label: "Nhóm Cũ", enabled: true }, POPUP);

    const dom = mountChatDom({ chatId: "conv-rename-1", label: "Nhóm Cũ", messages: [{ id: "r0", text: "Hi", ts: 1_000 }] });
    env.controller.start();
    const initialEpoch = env.controller.getAdapter().getChatSwitchEpoch();

    dom.list.appendChild(makeMsgNode("r1", "Mai 10h họp Nhóm Dự Án nhé", 2_000));
    await waitUntil(() => env.controller.getQueue().getSize() === 1);

    // Rename display title while stable data-chat-id stays constant
    dom.titleEl.textContent = "Nhóm Mới Q4";
    dom.list.appendChild(makeMsgNode("r2", "Nhớ mang laptop nhé", 3_000));
    await flush();

    expect(env.controller.getAdapter().getActiveChatId()).toBe("conv-rename-1");
    expect(env.controller.getAdapter().getActiveChatLabel()).toBe("Nhóm Mới Q4");
    expect(env.controller.getAdapter().getChatSwitchEpoch()).toBe(initialEpoch);
    expect(env.controller.getAdapter().getWindowMessages("conv-rename-1").map((m) => m.sourceMessageId)).toEqual(["r0", "r1", "r2"]);
    expect(env.controller.getQueue().getSize()).toBe(1);
    env.controller.stop();
  });

  it("clears prior verified chat cards when switching to an unresolved chat and isolates SW suggestion lookup across chats", async () => {
    const env = createF11RuntimeEnv();
    await env.local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaF11TestKey123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "conv-A", label: "Chat A", enabled: true }, POPUP);

    const dom = mountChatDom({ chatId: "conv-A", label: "Chat A", messages: [{ id: "a0", text: "Hi", ts: 1_000 }] });
    env.controller.start();
    dom.list.appendChild(makeMsgNode("a1", "Mai 10h họp Nhóm Dự Án nhé", 2_000));
    await waitUntil(() => env.controller.getQueue().getSize() === 1);

    // Save a context_menu event on tab 1; it must NOT leak into listSuggestionsForChat("conv-B")
    const cm = await env.orchestrator.handleContextMenuSelection("Mai 16h Cuộc họp B", 1, "2026-12-07T09:00:00+07:00", "Asia/Ho_Chi_Minh") as { ok: true; data: ContentExtractionReply };
    await env.orchestrator.handleMessage({
      version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: cm.data.suggestionId!, draftRevision: cm.data.draftRevision!,
      expectedChatId: null, draft: { title: "Cuộc họp B", startISO: "2026-12-08T16:00:00+07:00", endISO: "2026-12-08T17:00:00+07:00", location: null, sourceSnippet: "Mai 16h Cuộc họp B", missingFields: [] }
    }, ZALO_TAB);
    expect(await env.store.listSuggestionsForChat("conv-B", 1)).toEqual([]);

    // Switch from verified conv-A to unresolved chat -> conv-A automatic card clears while context_menu survives
    dom.root.removeAttribute("data-chat-id");
    dom.titleEl.textContent = "Chat Unresolved";
    dom.list.replaceChildren();
    await waitUntil(() => !env.controller.getQueue().getAll().some((x) => x.chatId === "conv-A"));
    expect(env.controller.getAdapter().getWindowMessages("conv-A")).toEqual([]);
    expect(env.controller.getQueue().getAll().some((x) => x.origin === "context_menu")).toBe(true);
    env.controller.stop();
  });

  it("rejects legacy name-hash IDs in SW and invalidates legacy watched_chats records on boot reconciliation", async () => {
    const env = createF11RuntimeEnv();
    await env.local.set({
      [STORAGE_KEYS.WATCHED_CHATS]: {
        schemaVersion: "1.0.0",
        chats: {
          zalo_chat_deadbeef: { label: "Legacy Chat", enabled: true, updatedAt: 100 },
          "unresolved:abc": { label: "Unresolved Chat", enabled: true, updatedAt: 100 },
          "conv-valid-1": { label: "Valid Chat", enabled: true, updatedAt: 100 }
        }
      }
    });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);

    expect(isLegacyUnreliableChatId("zalo_chat_deadbeef")).toBe(true);
    expect(isTrustworthyConversationId("zalo_chat_deadbeef")).toBe(false);
    expect(normalizeActiveChatContext({ chatId: "zalo_chat_deadbeef", label: "Legacy Chat" })?.identityStatus).toBe("unresolved");
    expect(await env.store.isChatOptedIn("zalo_chat_deadbeef")).toBe(false);

    const optInRejected = await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "zalo_chat_deadbeef", label: "Legacy", enabled: true }, POPUP);
    expect(optInRejected.ok).toBe(false);
    if (!optInRejected.ok) expect(optInRejected.error.code).toBe("UNVERIFIED_CHAT_IDENTITY");

    const extRejected = await env.orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "req-leg", chatId: "zalo_chat_deadbeef",
      messages: [{ chatId: "zalo_chat_deadbeef", text: "Mai 9h họp", timestampMs: 1_000 }],
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, ZALO_TAB);
    expect(extRejected.ok).toBe(false);
    if (!extRejected.ok) expect(extRejected.error.code).toBe("UNVERIFIED_CHAT_IDENTITY");

    // Boot reconciliation removes legacy unreliable keys while migrating valid chats to identityStatus: "verified"
    await env.orchestrator.triggerBootReconciliation();
    const migrated = (await env.local.get(STORAGE_KEYS.WATCHED_CHATS))[STORAGE_KEYS.WATCHED_CHATS] as WatchedChatsStore;
    expect(migrated.chats["zalo_chat_deadbeef"]).toBeUndefined();
    expect(migrated.chats["unresolved:abc"]).toBeUndefined();
    expect(migrated.chats["conv-valid-1"]).toEqual({ label: "Valid Chat", enabled: true, updatedAt: 100, identityStatus: "verified" });
  });
});
