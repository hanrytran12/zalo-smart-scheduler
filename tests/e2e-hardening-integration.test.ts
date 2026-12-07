// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import { CARD_HOST_ID } from "../src/content/card-dom.js";
import { ContentRuntimeController, type ContentPushMessage } from "../src/content/content-controller.js";
import { parseContentPushMessage } from "../src/content/content-entry.js";
import { DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor } from "../src/content/dom-selectors.js";
import type { ExtensionRequest, ExtensionResponse } from "../src/domain/messages.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, LOCK_NAMES, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { createDefaultSettings, SettingsRecordSchema, STORAGE_KEYS, type SettingsRecord } from "../src/domain/storage-schemas.js";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";
import { OptionsApp } from "../src/ui/options/OptionsApp.js";
import { PopupApp } from "../src/ui/popup/PopupApp.js";
import type { ExtensionUiBridge, SafeSettingsSummary } from "../src/ui/shared/runtime-bridge.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const RUNTIME_ID = "ext-e2e-hardening";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const ZALO_TAB_1: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };
const ZALO_TAB_2: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 2 } };
const flushMicrotasks = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
async function waitUntil(pred: () => boolean, flushAct = false, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred()) { if (Date.now() > deadline) throw new Error("Timed out waiting for async E2E condition"); if (flushAct) await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); else await new Promise((r) => setTimeout(r, 5)); }
}
let activeRoot: Root | null = null;
let uiContainer: HTMLDivElement | null = null;
const unmountUi = async () => { if (activeRoot !== null) { await act(async () => { activeRoot?.unmount(); }); activeRoot = null; } uiContainer?.remove(); uiContainer = null; };
afterEach(async () => { await unmountUi(); document.body.innerHTML = ""; });
function setVal(el: HTMLInputElement | HTMLTextAreaElement, v: string): void { Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")?.set?.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); }
function buildZaloDomFixture(chatId: string, label: string, initialMsgs: Array<{ readonly id: string; readonly text: string }>) {
  document.body.innerHTML = "";
  const header = document.createElement("div"); header.setAttribute("data-testid", "chat-header"); header.setAttribute("data-chat-id", chatId);
  const titleEl = document.createElement("span"); titleEl.setAttribute("data-testid", "chat-header-title"); titleEl.textContent = label;
  header.appendChild(titleEl);
  const list = document.createElement("div"); list.setAttribute("data-testid", "message-list");
  let scrollH = 1200; let curTop = 700;
  Object.defineProperties(list, { scrollHeight: { configurable: true, get: () => scrollH }, clientHeight: { configurable: true, get: () => 500 }, scrollTop: { configurable: true, get: () => curTop, set: (v: number) => { curTop = v; } } });
  const makeMsg = (id: string, text: string) => { const m = document.createElement("div"); m.setAttribute("data-testid", "message-item"); m.setAttribute("data-msg-id", id); m.textContent = text; return m; };
  initialMsgs.forEach((m) => list.appendChild(makeMsg(m.id, m.text)));
  document.body.append(header, list);
  return {
    appendMsg: (id: string, text: string) => { scrollH += 60; curTop = scrollH - 500; list.appendChild(makeMsg(id, text)); },
    scrollUpPrepend: (id: string, text: string) => { curTop = 100; list.dispatchEvent(new Event("scroll", { bubbles: true })); scrollH += 200; list.prepend(makeMsg(id, text)); },
    scrollToBottom: () => { curTop = scrollH - 500; list.dispatchEvent(new Event("scroll", { bubbles: true })); },
    switchChat: (nextId: string, nextLabel: string) => { header.setAttribute("data-chat-id", nextId); titleEl.textContent = nextLabel; list.innerHTML = ""; }
  };
}

function setupE2eEnv(opts?: { readonly profileId?: string | null; readonly oauthToken?: string | null }) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 1_765_100_000_000 });
  const geminiRequests: string[] = [];
  const calendarPosts: string[] = [];
  const pushListeners: Array<(msg: ContentPushMessage) => void> = [];
  const profile = opts?.profileId === undefined ? "gaia-e2e-1" : opts.profileId;
  const token = opts?.oauthToken === undefined ? "tok-e2e-1" : opts.oauthToken;

  const fetchMock = async (url: string, init: RequestInit): Promise<Response> => {
    if (url.includes(":generateContent")) {
      const bodyStr = String(init.body);
      if (bodyStr.includes('"ping"')) return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "pong" }] } }] }), { status: 200 });
      geminiRequests.push(bodyStr);
      const isAmbiguous = bodyStr.includes("Chiều thứ 5 họp");
      const payload = isAmbiguous
        ? { status: "ambiguous", confidence: 0.85, missingFields: ["startTime", "endTime"], ambiguityNote: "Thiếu giờ họp", event: { title: "Họp thứ 5", startISO: null, endISO: null, location: null, partialTemporal: { knownDateISO: "2026-12-10", knownTime24h: null, meridiemHint: "pm" }, sourceSnippet: "Chiều thứ 5 họp" } }
        : { status: "found", confidence: 0.94, missingFields: [], ambiguityNote: null, event: { title: "Họp sprint A3", startISO: "2026-12-08T14:30:00+07:00", endISO: null, location: "Phòng A3", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "14:30", meridiemHint: "pm" }, sourceSnippet: "Chiều mai 14h30 họp sprint tại phòng A3" } };
      return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }] }), { status: 200 });
    }
    if (url.includes("/revoke")) return new Response("", { status: 200 });
    if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    calendarPosts.push(String(init.body));
    return new Response(JSON.stringify({ id: "ev-e2e-1", htmlLink: "https://calendar.google.com/calendar/event?eid=e2e1" }), { status: 200 });
  };
  const dispatchPush = (raw: unknown) => { const p = parseContentPushMessage(raw); if (p !== null) pushListeners.forEach((cb) => cb(p)); };
  const calendarClient = new GoogleCalendarClient({ local, barrier, locks, getProfileAccountId: async () => profile, fetchFn: fetchMock, identity: { getAuthToken: async ({ accountId }) => (accountId === profile ? token : null), removeCachedAuthToken: async () => undefined } });
  const orchestrator = new ServiceWorkerOrchestrator({ runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 1_765_100_000_000, tabMessenger: { sendToTab: async (_id, msg) => dispatchPush(msg), broadcastToZaloTabs: async (msg) => dispatchPush(msg) }, createExtractor: ({ apiKey, model, rateLimiter }) => new GeminiExtractor({ apiKey, model, rateLimiter, fetchFn: fetchMock }) });
  const controller = new ContentRuntimeController({ doc: document, fallbackOffset: "+07:00", timezone: "Asia/Ho_Chi_Minh", scrollSuppressMs: 10, messenger: { sendMessage: <T>(msg: ExtensionRequest) => orchestrator.handleMessage(msg, ZALO_TAB_1) as Promise<ExtensionResponse<T>>, onPushMessage: (cb) => { pushListeners.push(cb); return () => undefined; } } });
  const toSummary = (s: SettingsRecord): SafeSettingsSummary => ({ hasGeminiKey: s.geminiApiKey.trim().length > 0, model: s.model, defaultDurationMinutes: s.defaultDurationMinutes });
  const uiBridge: ExtensionUiBridge = {
    sendMessage: <T>(req: ExtensionRequest) => orchestrator.handleMessage(req, POPUP) as Promise<ExtensionResponse<T>>,
    readSettingsSummary: async () => { await barrier.ensureReady("ui-read"); return locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => toSummary(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS] as SettingsRecord | undefined) ?? createDefaultSettings())); },
    updateSettings: async (patch) => { await barrier.ensureReady("ui-write"); return locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => { const cur = SettingsRecordSchema.parse(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS]) ?? createDefaultSettings()); const next = SettingsRecordSchema.parse({ ...cur, ...(patch.geminiApiKey !== undefined ? { geminiApiKey: patch.geminiApiKey.trim() } : {}), ...(patch.model !== undefined ? { model: patch.model.trim() } : {}), ...(patch.defaultDurationMinutes !== undefined ? { defaultDurationMinutes: patch.defaultDurationMinutes } : {}) }); await local.set({ [STORAGE_KEYS.SETTINGS]: next }); return toSummary(next); }); },
    readManualDraft: async () => String(((await session.get(STORAGE_KEYS.MANUAL_DRAFT))[STORAGE_KEYS.MANUAL_DRAFT] as { text?: string } | undefined)?.text ?? ""),
    saveManualDraft: async (text) => { await session.set({ [STORAGE_KEYS.MANUAL_DRAFT]: { schemaVersion: "1.0.0", text, updatedAt: 100 } }); },
    clearManualDraft: async () => { await session.remove(STORAGE_KEYS.MANUAL_DRAFT); },
    getActiveChatContext: async () => ({ chatId: "chat-A", label: "Nhóm Sprint" })
  };
  return { local, orchestrator, controller, uiBridge, geminiRequests, calendarPosts };
}

describe("e2e-hardening: Full Cross-Module Zalo Web Fixture Integration Tests", () => {
  it("wires OptionsApp BYOK -> DOM/scroll suppression -> redaction -> Gemini -> Shadow card save -> Calendar POST -> N1 opt-out & revoke", async () => {
    const env = setupE2eEnv();
    uiContainer = document.createElement("div");
    document.body.appendChild(uiContainer);
    activeRoot = createRoot(uiContainer);
    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(OptionsApp, { bridge: env.uiBridge }))); });
    await waitUntil(() => uiContainer!.textContent?.includes("Chưa cấu hình") === true, true);
    await act(async () => { setVal(uiContainer!.querySelector<HTMLInputElement>("#zss-api-key")!, "AIzaE2eKey12345678"); });
    await act(async () => { Array.from(uiContainer!.querySelectorAll("button")).find((b) => b.textContent === "Lưu cấu hình")!.click(); });
    await waitUntil(() => uiContainer!.textContent?.includes("Đã lưu (TRUSTED_CONTEXTS)") === true, true);
    expect(uiContainer.textContent).not.toContain("AIzaE2eKey12345678");
    await act(async () => { Array.from(uiContainer!.querySelectorAll("button")).find((b) => b.textContent?.includes("Kiểm tra kết nối"))!.click(); });
    await waitUntil(() => uiContainer!.textContent?.includes("Kết nối Gemini API thành công.") === true, true);
    await unmountUi();

    const dom = buildZaloDomFixture("chat-A", "Nhóm Sprint", [{ id: "m-hist", text: "Mai 8h họp cũ lịch sử" }]);
    expect(extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS)?.label).toBe("Nhóm Sprint");
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-A", label: "Nhóm Sprint", enabled: true }, POPUP);
    await env.orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);

    env.controller.start();
    dom.appendMsg("m-irr", "ok nha kk 5g hôm qua");
    dom.scrollUpPrepend("m-scroll-hist", "Ngày kia 10h họp lịch sử cũ");
    await flushMicrotasks();
    expect(env.geminiRequests).toHaveLength(0);

    dom.scrollToBottom();
    await new Promise((r) => setTimeout(r, 25));
    dom.appendMsg("m-sched-1", "Chiều mai 14h30 họp sprint tại phòng A3, mã OTP 847291");
    await waitUntil(() => env.controller.getQueue().getSize() === 1);
    expect(env.geminiRequests).toHaveLength(1);
    expect(env.geminiRequests[0]).not.toContain("847291");
    expect(document.getElementById(CARD_HOST_ID)?.shadowRoot).toBeNull();
    expect(env.controller.getCard().getShadowRoot()).not.toBeNull();
    expect(env.controller.getCard().handleUserAction("save", { isTrusted: false })).toBe(false);
    expect(env.calendarPosts).toHaveLength(0);

    const sug = env.controller.getQueue().getActive()!;
    const completeDraft = { title: "Họp sprint A3", startISO: "2026-12-08T14:30:00+07:00", endISO: "2026-12-08T15:30:00+07:00", location: "Phòng A3", sourceSnippet: sug.draft.sourceSnippet, missingFields: [] };
    expect((await env.orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sug.suggestionId, draftRevision: 0, expectedChatId: "chat-A", draft: completeDraft }, ZALO_TAB_2)).ok).toBe(false);
    expect(env.controller.getCard().handleUserAction("save", { isTrusted: true })).toBe(true);
    await waitUntil(() => env.calendarPosts.length === 1 && env.controller.getQueue().getAll().some((x) => x.suggestionId === sug.suggestionId && x.status === "saved"));

    await env.orchestrator.handleContextMenuSelection("Chiều mai 14h30 họp sprint tại phòng A3", 1, "2026-12-07T09:00:00+07:00", "Asia/Ho_Chi_Minh");
    env.controller.getQueue().enqueue({ suggestionId: "s-chat-b", draftRevision: 0, chatId: "chat-B", origin: "automatic", draft: sug.draft, confidence: 0.9, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null });
    await env.orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-B", label: "B", enabled: false }, POPUP);
    expect(env.controller.getQueue().getAll().some((x) => x.suggestionId === "s-chat-b")).toBe(false);
    expect(env.controller.getQueue().getAll().some((x) => x.origin === "context_menu")).toBe(true);

    dom.switchChat("chat-C", "Nhóm Khác");
    await waitUntil(() => !env.controller.getQueue().getAll().some((x) => x.chatId === "chat-A"));
    expect(env.controller.getQueue().getAll().some((x) => x.origin === "context_menu")).toBe(true);
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: "rev3" }, POPUP);
    expect(env.controller.getQueue().getSize()).toBe(0);
    env.controller.stop();
  });

  it("renders Popup without Manual Input and supports ambiguous card resolution + UTC Template URL fallback when OAuth fails", async () => {
    const env = setupE2eEnv({ profileId: null, oauthToken: null });
    await env.uiBridge.updateSettings({ geminiApiKey: "AIzaManKey12345678", model: "gemini-2.5-flash", defaultDurationMinutes: 60 });
    await env.orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    uiContainer = document.createElement("div");
    document.body.appendChild(uiContainer);
    activeRoot = createRoot(uiContainer);
    await act(async () => { activeRoot!.render(createElement(StrictMode, null, createElement(PopupApp, { bridge: env.uiBridge, fallbackOffset: "+07:00" }))); });
    await waitUntil(() => uiContainer!.textContent?.includes("Gemini API Key: Đã cấu hình") === true, true);
    expect(uiContainer.querySelector("#zss-manual-text")).toBeNull();
    await unmountUi();

    buildZaloDomFixture("chat-A", "Nhóm Sprint", [{ id: "m-0", text: "Hi" }]);
    env.controller.start();
    await env.orchestrator.handleContextMenuSelection("Chiều thứ 5 họp", 1, "2026-12-07T09:00:00+07:00", "Asia/Ho_Chi_Minh");
    await waitUntil(() => env.controller.getCard().getShadowRoot()?.querySelector<HTMLButtonElement>("button[data-action='save']") !== null);

    const shadow = env.controller.getCard().getShadowRoot()!;
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(true);
    setVal(shadow.querySelector<HTMLInputElement>("input[name='startTime']")!, "14:00");
    setVal(shadow.querySelector<HTMLInputElement>("input[name='endTime']")!, "15:00");
    expect(shadow.querySelector<HTMLButtonElement>("button[data-action='save']")?.disabled).toBe(false);
    expect(env.controller.getCard().handleUserAction("save", { isTrusted: true })).toBe(true);

    await waitUntil(() => shadow.querySelector<HTMLAnchorElement>("[data-role='calendar-link']") !== null);
    const tplLink = shadow.querySelector<HTMLAnchorElement>("[data-role='calendar-link']");
    expect(tplLink?.href).toContain("action=TEMPLATE");
    expect(tplLink?.href).toContain("20261210T070000Z%2F20261210T080000Z");
    env.controller.stop();
  });
});
