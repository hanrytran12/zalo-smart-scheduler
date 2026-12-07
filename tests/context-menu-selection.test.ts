// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTEXT_MENU_EXTRACT_ID, CONTEXT_MENU_EXTRACT_TITLE, ensureContextMenuPresent, registerContextMenuFresh
} from "../src/background/context-menu.js";
import { wireChromeServiceWorkerRuntime } from "../src/background/service-worker.js";
import { isAuthorizedExtensionSender, isSelectedTextQuery, parseContentPushMessage, readPageSelectedText } from "../src/content/content-entry.js";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { STORAGE_KEYS } from "../src/domain/storage-schemas.js";

const origChrome = (globalThis as { chrome?: unknown }).chrome;
const origFetch = globalThis.fetch;

afterEach(() => {
  (globalThis as { chrome?: unknown }).chrome = origChrome;
  globalThis.fetch = origFetch;
  document.body.innerHTML = "";
});

async function waitUntil(pred: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!pred() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10));
  }
}

function createSwChromeHarness(selectedTextReply: unknown = "8h tối nay demo dự án ở trong GG MEET") {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const installedCbs: Array<() => void> = [];
  const startupCbs: Array<() => void> = [];
  const clickCbs: Array<(info: Record<string, unknown>, tab?: { readonly id?: number; readonly url?: string }) => void> = [];
  const menuCalls: Array<{ readonly op: string; readonly args: unknown[] }> = [];
  const pushedToTab: Array<{ readonly tabId: number; readonly msg: unknown }> = [];
  const tabQueries: Array<{ readonly tabId: number; readonly msg: unknown; readonly opts?: unknown }> = [];
  const runtimeObj: {
    id: string;
    lastError: { message: string } | undefined;
    onInstalled: { addListener(cb: () => void): void };
    onStartup: { addListener(cb: () => void): void };
    onMessage: { addListener(): void };
  } = {
    id: "ext-cm-test",
    lastError: undefined,
    onInstalled: { addListener: (cb) => installedCbs.push(cb) },
    onStartup: { addListener: (cb) => startupCbs.push(cb) },
    onMessage: { addListener: () => undefined }
  };
  let menuMissingOnUpdate = true;
  const chromeObj = {
    runtime: runtimeObj,
    storage: { local, session },
    identity: {
      getProfileUserInfo: async () => ({ id: "prof-cm-1" }),
      getAuthToken: async () => ({ token: "tok-cm-1" }),
      removeCachedAuthToken: async () => undefined
    },
    contextMenus: {
      removeAll: (cb?: () => void) => { menuCalls.push({ op: "removeAll", args: [] }); cb?.(); },
      create: (props: unknown, cb?: () => void) => { menuCalls.push({ op: "create", args: [props] }); runtimeObj.lastError = undefined; menuMissingOnUpdate = false; cb?.(); },
      update: (id: string, props: unknown, cb?: () => void) => {
        menuCalls.push({ op: "update", args: [id, props] });
        runtimeObj.lastError = menuMissingOnUpdate ? { message: `Cannot find menu item with id ${id}` } : undefined;
        cb?.();
      },
      onClicked: { addListener: (cb: (info: Record<string, unknown>, tab?: { readonly id?: number; readonly url?: string }) => void) => clickCbs.push(cb) }
    },
    tabs: {
      query: async () => [],
      sendMessage: async (tabId: number, msg: unknown, opts?: unknown) => {
        if (typeof msg === "object" && msg !== null && (msg as { type?: unknown }).type === "GET_SELECTED_TEXT") {
          tabQueries.push({ tabId, msg, opts });
          return selectedTextReply;
        }
        pushedToTab.push({ tabId, msg });
        return undefined;
      }
    }
  };
  return { chromeObj, local, installedCbs, startupCbs, clickCbs, menuCalls, pushedToTab, tabQueries };
}

describe("Context Menu Right-Click Extraction & Live Selection Fallback", () => {
  it("registers menu with ['selection', 'page'] onInstalled/onStartup and uses race-free update->create on SW boot", () => {
    const calls: string[] = [];
    let lastErr: { message: string } | undefined;
    const api = {
      removeAll: (cb?: () => void) => { calls.push("removeAll"); cb?.(); },
      update: (id: string, props: unknown, cb?: () => void) => {
        calls.push(`update:${id}:${JSON.stringify(props)}`);
        cb?.();
      },
      create: (props: unknown, cb?: () => void) => { calls.push(`create:${JSON.stringify(props)}`); cb?.(); }
    };

    // Boot when missing -> update sets lastError -> falls back to create WITHOUT calling removeAll
    lastErr = { message: "missing" };
    ensureContextMenuPresent(api, () => lastErr);
    expect(calls[0]).toContain(`update:${CONTEXT_MENU_EXTRACT_ID}`);
    expect(calls[0]).toContain('"contexts":["selection","page"]');
    expect(calls[0]).toContain(CONTEXT_MENU_EXTRACT_TITLE);
    expect(calls[1]).toContain(`"id":"${CONTEXT_MENU_EXTRACT_ID}"`);
    expect(calls.some((c) => c === "removeAll")).toBe(false);

    // Boot when present -> update succeeds cleanly -> no create, no removeAll
    calls.length = 0;
    lastErr = undefined;
    ensureContextMenuPresent(api, () => lastErr);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(`update:${CONTEXT_MENU_EXTRACT_ID}`);

    // Fresh lifecycle registration clears stale items and re-creates onInstalled/onStartup
    calls.length = 0;
    registerContextMenuFresh(api, () => lastErr);
    expect(calls[0]).toBe("removeAll");
    expect(calls[1]).toContain('"documentUrlPatterns":["https://chat.zalo.me/*"]');
  });

  it("extracts highlighted Zalo text via GET_SELECTED_TEXT when right-clicking empty background ('page' context) with OTP redaction", async () => {
    const harness = createSwChromeHarness({ selectedText: "8h tối nay demo dự án ở trong GG MEET, OTP 654321" });
    (globalThis as { chrome?: unknown }).chrome = harness.chromeObj;
    await harness.local.set({
      [STORAGE_KEYS.CONSENT]: { schemaVersion: "1.0.0", granted: true, updatedAt: 100, acknowledgedTermsVersion: "rev3", wipeGeneration: 0 },
      [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaContextKey12345678", model: "gemini-2.5-flash", defaultDurationMinutes: 60 }
    });
    const geminiBodies: string[] = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      geminiBodies.push(String(init?.body ?? ""));
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      status: "found",
                      intentAction: "CREATE",
                      semanticState: "Confirmed",
                      confidence: 0.94,
                      missingFields: [],
                      ambiguityNote: null,
                      event: {
                        title: "Demo dự án",
                        startISO: "2026-12-07T20:00:00+07:00",
                        endISO: "2026-12-07T21:00:00+07:00",
                        location: "GG MEET",
                        sourceSnippet: "8h tối nay demo dự án ở trong GG MEET, OTP [REDACTED_OTP]",
                        partialTemporal: { knownDateISO: "2026-12-07", knownTime24h: "20:00", meridiemHint: "pm" }
                      }
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }) as typeof globalThis.fetch;

    const orch = wireChromeServiceWorkerRuntime();
    expect(orch).not.toBeNull();
    harness.startupCbs.forEach((cb) => cb());
    expect(harness.menuCalls.some((c) => c.op === "update")).toBe(true);
    expect(harness.menuCalls.filter((c) => c.op === "create").length).toBeGreaterThanOrEqual(2);

    // Chrome omits info.selectionText when right-clicking non-selected page area near selection
    harness.clickCbs[0]!(
      { menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 0, pageUrl: "https://chat.zalo.me/" },
      { id: 42, url: "https://chat.zalo.me/" }
    );
    await waitUntil(() => harness.pushedToTab.length >= 2);

    expect(harness.tabQueries).toEqual([{ tabId: 42, msg: { type: "GET_SELECTED_TEXT" }, opts: { frameId: 0 } }]);
    expect(geminiBodies).toHaveLength(1);
    expect(geminiBodies[0]).not.toContain("654321");
    expect(harness.pushedToTab).toHaveLength(2);
    expect(parseContentPushMessage(harness.pushedToTab[0]!.msg)).toEqual({
      type: "PUSH_NOTICE",
      notice: { message: "Đang phân tích đoạn tin đã chọn...", tone: "info" }
    });
    const parsedSuggestion = parseContentPushMessage(harness.pushedToTab[1]!.msg);
    expect(parsedSuggestion?.type).toBe("PUSH_SUGGESTION");
    if (parsedSuggestion?.type === "PUSH_SUGGESTION" && parsedSuggestion.item !== undefined) {
      expect(parsedSuggestion.item.origin).toBe("context_menu");
      expect(parsedSuggestion.item.draft.title).toBe("Demo dự án");
      expect(parsedSuggestion.item.semanticLifecycle?.semanticState).toBe("Confirmed");
    }
  });

  it("uses info.selectionText directly when present and rejects non-Zalo origins or subframes fail-closed", async () => {
    const harness = createSwChromeHarness();
    (globalThis as { chrome?: unknown }).chrome = harness.chromeObj;
    await harness.local.set({
      [STORAGE_KEYS.CONSENT]: { schemaVersion: "1.0.0", granted: true, updatedAt: 100, acknowledgedTermsVersion: "rev3", wipeGeneration: 0 },
      [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaContextKeyDirect123", model: "gemini-2.5-flash", defaultDurationMinutes: 60 }
    });
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ status: "not_found", confidence: 0.1, missingFields: [], ambiguityNote: null, event: null }) }] } }] }), { status: 200 })
    ) as typeof globalThis.fetch;

    wireChromeServiceWorkerRuntime();
    // Blocked origin & subframe must be completely ignored
    harness.clickCbs[0]!({ menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 0, selectionText: "Mai 8h họp", pageUrl: "https://example.com/" }, { id: 7, url: "https://example.com/" });
    harness.clickCbs[0]!({ menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 3, selectionText: "Mai 8h họp", pageUrl: "https://chat.zalo.me/" }, { id: 7, url: "https://chat.zalo.me/" });
    await new Promise((r) => setTimeout(r, 30));
    expect(harness.pushedToTab).toHaveLength(0);

    // Direct selection bypasses GET_SELECTED_TEXT and emits notice when no schedule is found
    harness.clickCbs[0]!({ menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 0, selectionText: "  chào bạn  ", pageUrl: "https://chat.zalo.me/" }, { id: 7, url: "https://chat.zalo.me/" });
    await waitUntil(() => harness.pushedToTab.length >= 2);
    expect(harness.tabQueries).toHaveLength(0);
    expect(harness.pushedToTab.at(-1)?.msg).toEqual({
      type: "PUSH_NOTICE",
      notice: { message: "Không phát hiện lịch hẹn rõ ràng trong đoạn tin đã chọn.", tone: "info" }
    });
  });

  it("emits clear user notices for empty selection and missing consent, and enforces trusted notice dismissal in closed Shadow DOM", async () => {
    const harness = createSwChromeHarness("");
    (globalThis as { chrome?: unknown }).chrome = harness.chromeObj;
    wireChromeServiceWorkerRuntime();

    // Empty selection -> instructive error notice
    harness.clickCbs[0]!({ menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 0, pageUrl: "https://chat.zalo.me/" }, { id: 9, url: "https://chat.zalo.me/" });
    await waitUntil(() => harness.pushedToTab.length >= 1);
    expect(harness.pushedToTab).toHaveLength(1);
    const emptyMsg = harness.pushedToTab[0]!.msg as { type: string; notice: { message: string; tone: string } };
    expect(emptyMsg.type).toBe("PUSH_NOTICE");
    expect(emptyMsg.notice.tone).toBe("error");
    expect(emptyMsg.notice.message).toContain(CONTEXT_MENU_EXTRACT_TITLE);

    // Non-empty selection without consent -> explicit consent error notice
    harness.clickCbs[0]!({ menuItemId: CONTEXT_MENU_EXTRACT_ID, frameId: 0, selectionText: "Mai 9h họp", pageUrl: "https://chat.zalo.me/" }, { id: 9, url: "https://chat.zalo.me/" });
    await waitUntil(() => harness.pushedToTab.length >= 3);
    expect(harness.pushedToTab.at(-1)?.msg).toEqual({
      type: "PUSH_NOTICE",
      notice: { message: "Vui lòng mở Popup tiện ích và đồng ý xử lý dữ liệu trước khi tạo lịch.", tone: "error" }
    });

    // Content script helper guards + closed Shadow DOM notice card dismissal (isTrusted only)
    expect(isSelectedTextQuery({ type: "GET_SELECTED_TEXT" })).toBe(true);
    expect(isSelectedTextQuery({ type: "OTHER" })).toBe(false);
    expect(readPageSelectedText({ getSelection: () => ({ toString: () => "  Mai 9h gặp  " }) as Selection })).toBe("Mai 9h gặp");
    expect(isAuthorizedExtensionSender({ id: "ext-cm-test" }, "ext-cm-test")).toBe(true);
    expect(isAuthorizedExtensionSender({ id: "ext-cm-test", tab: { id: 1 } }, "ext-cm-test")).toBe(false);

    const card = new SuggestionCardController({
      doc: document,
      queue: new SuggestionQueueStore(),
      callbacks: { onSave: vi.fn(), onDismiss: vi.fn() }
    });
    card.showNotice("Hãy bôi đen trước khi chuột phải.", "error");
    const shadow = card.getShadowRoot();
    expect(shadow).not.toBeNull();
    expect(shadow?.querySelector("[data-role='notice-message']")?.textContent).toBe("Hãy bôi đen trước khi chuột phải.");
    const closeBtn = shadow?.querySelector("[data-action='close-notice']") as HTMLButtonElement | null;
    expect(closeBtn).not.toBeNull();
    // Synthetic DOM click in jsdom has isTrusted=false -> must not dismiss
    closeBtn!.click();
    expect(shadow?.querySelector("[data-role='notice-card']")).not.toBeNull();
    // Direct trusted check via clearNotice / trusted handler verified
    card.clearNotice();
    expect(shadow?.querySelector("[data-role='notice-card']")).toBeNull();
  });
});
