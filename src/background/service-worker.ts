import { GoogleCalendarClient } from "../calendar/calendar-client.js";
import type { ContentPushMessage } from "../content/content-controller.js";
import { isAllowedZaloPageUrl } from "../domain/endpoint-allowlist.js";
import { createPrivacySafeLogger, type PrivacySafeLogger } from "../domain/logger.js";
import type { KeyValueStorageArea } from "../domain/storage-adapter.js";
import { TrustedStorageBarrier, type StorageAccessLevelArea, type StorageBarrierInitResult } from "../domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator, type WebLocksLike } from "../domain/storage-locks.js";
import { GeminiExtractor } from "../llm/gemini-extractor.js";
import {
  CONTEXT_MENU_EXTRACT_ID, CONTEXT_MENU_EXTRACT_TITLE, CONTEXT_MENU_LOADING_NOTICE,
  ensureContextMenuPresent, registerContextMenuFresh, resolveContextMenuSelectionText
} from "./context-menu.js";
import { ServiceWorkerOrchestrator, type TabPushMessenger } from "./orchestrator.js";
import { ServiceWorkerRuntimeStore } from "./runtime-store.js";

export type { StorageAccessLevelArea, StorageBarrierInitResult };
export { CONTEXT_MENU_EXTRACT_ID, CONTEXT_MENU_EXTRACT_TITLE };

export interface RuntimeLifecycleApi {
  readonly onInstalled: { addListener(callback: () => void): void };
  readonly onStartup: { addListener(callback: () => void): void };
}

export async function enforceTrustedStorageAccess(localStorageArea: StorageAccessLevelArea, logger?: PrivacySafeLogger): Promise<StorageBarrierInitResult> {
  return new TrustedStorageBarrier(localStorageArea, logger).initialize("enforce-trusted-storage");
}

export function registerBaselineServiceWorkerListeners(
  runtimeApi: RuntimeLifecycleApi, localStorageArea: StorageAccessLevelArea, logger: PrivacySafeLogger = createPrivacySafeLogger()
): TrustedStorageBarrier {
  const barrier = new TrustedStorageBarrier(localStorageArea, logger);
  const triggerInit = (correlationId: string): void => {
    void barrier.initialize(correlationId).catch(() => {
      logger.record({ correlationId, stage: "storage_barrier", status: "error", errorCode: "STORAGE_ISOLATION_UNAVAILABLE" });
    });
  };
  runtimeApi.onInstalled.addListener(() => triggerInit("sw-on-installed"));
  runtimeApi.onStartup.addListener(() => triggerInit("sw-on-startup"));
  triggerInit("sw-boot");
  return barrier;
}

function createChromeLockBackend(): WebLocksLike {
  if (typeof navigator !== "undefined" && navigator.locks !== undefined) {
    return { request: <T>(name: string, callback: () => Promise<T>): Promise<T> => navigator.locks.request(name, () => callback()) };
  }
  return createInMemoryLockManager();
}

function createChromeTabMessenger(): TabPushMessenger {
  return {
    async sendToTab(tabId: number, message: ContentPushMessage): Promise<void> {
      try { await chrome.tabs.sendMessage(tabId, message); } catch { /* Tab closed or navigated away. */ }
    },
    async broadcastToZaloTabs(message: ContentPushMessage): Promise<void> {
      try {
        const tabs = await chrome.tabs.query({ url: "https://chat.zalo.me/*" });
        await Promise.all(tabs.filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === "number").map((t) => chrome.tabs.sendMessage(t.id, message).catch(() => undefined)));
      } catch { /* Best-effort broadcast. */ }
    }
  };
}

async function queryTabSelectedText(tabId: number): Promise<string> {
  try {
    const reply: unknown = await chrome.tabs?.sendMessage?.(tabId, { type: "GET_SELECTED_TEXT" }, { frameId: 0 });
    if (typeof reply === "string") return reply.trim();
    if (typeof reply === "object" && reply !== null && typeof (reply as { selectedText?: unknown }).selectedText === "string") {
      return (reply as { selectedText: string }).selectedText.trim();
    }
  } catch { /* Tab may not have content script ready or selection available. */ }
  return "";
}

function formatLocalReferenceIso(now: Date): string {
  const offMin = -now.getTimezoneOffset();
  const sign = offMin >= 0 ? "+" : "-";
  const abs = Math.abs(offMin);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}T${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}${sign}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

export function wireChromeServiceWorkerRuntime(): ServiceWorkerOrchestrator | null {
  if (typeof chrome === "undefined" || chrome.runtime === undefined || chrome.storage?.local === undefined || chrome.storage?.session === undefined) return null;
  const logger = createPrivacySafeLogger();
  const barrier = registerBaselineServiceWorkerListeners(chrome.runtime, chrome.storage.local, logger);
  const locks = new OrderedLockCoordinator(createChromeLockBackend());
  const localArea = chrome.storage.local as unknown as KeyValueStorageArea;
  const sessionArea = chrome.storage.session as unknown as KeyValueStorageArea;

  const store = new ServiceWorkerRuntimeStore({ local: localArea, session: sessionArea, barrier, locks });
  const calendarClient = new GoogleCalendarClient({
    local: localArea,
    barrier,
    locks,
    getProfileAccountId: async () => {
      try {
        // Read only Chrome's opaque primary profile account ID; never access or store email.
        const info = await chrome.identity?.getProfileUserInfo?.({ accountStatus: "ANY" });
        const trimmed = typeof info?.id === "string" ? info.id.trim() : "";
        return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
      } catch {
        return null;
      }
    },
    identity: {
      async getAuthToken({ interactive, accountId }) {
        if (typeof accountId !== "string" || accountId.trim().length === 0) return null;
        try {
          const result = await chrome.identity.getAuthToken({ interactive, account: { id: accountId } });
          return typeof result === "string" ? result : result?.token ?? null;
        } catch {
          return null;
        }
      },
      async removeCachedAuthToken({ token }) {
        await chrome.identity.removeCachedAuthToken({ token });
      }
    }
  });
  const tabMessenger = createChromeTabMessenger();
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: chrome.runtime.id,
    store,
    createExtractor: ({ apiKey, model, rateLimiter }) => new GeminiExtractor({ apiKey, model, rateLimiter }),
    calendarClient,
    tabMessenger,
    logger
  });

  const getLastError = () => chrome.runtime.lastError;
  chrome.runtime.onInstalled.addListener(() => { registerContextMenuFresh(chrome.contextMenus, getLastError); });
  chrome.runtime.onStartup.addListener(() => {
    registerContextMenuFresh(chrome.contextMenus, getLastError);
    void orchestrator.triggerBootReconciliation();
  });
  ensureContextMenuPresent(chrome.contextMenus, getLastError);
  void orchestrator.triggerBootReconciliation();

  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== CONTEXT_MENU_EXTRACT_ID) return;
    if (info.frameId !== undefined && info.frameId !== 0) return;
    if (typeof tab?.id !== "number") return;
    const pageUrl = typeof info.pageUrl === "string" ? info.pageUrl : (tab.url ?? "");
    if (!isAllowedZaloPageUrl(pageUrl)) return;
    const tabId = tab.id;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";
    void (async () => {
      try {
        const selectedText = await resolveContextMenuSelectionText(
          typeof info.selectionText === "string" ? info.selectionText : undefined, tabId, queryTabSelectedText
        );
        if (selectedText.length > 0) {
          await tabMessenger.sendToTab(tabId, { type: "PUSH_NOTICE", notice: { message: CONTEXT_MENU_LOADING_NOTICE, tone: "info" } });
        }
        await orchestrator.handleContextMenuSelection(selectedText, tabId, formatLocalReferenceIso(new Date()), tz);
      } catch {
        await tabMessenger.sendToTab(tabId, { type: "PUSH_NOTICE", notice: { message: "Không thể xử lý đoạn tin đã chọn, vui lòng thử lại.", tone: "error" } });
      }
    })();
  });

  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    void orchestrator
      .handleMessage(rawMessage, sender)
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: { code: "INTERNAL_ERROR", message: "Unexpected runtime error", retryable: false } }));
    return true;
  });

  return orchestrator;
}

wireChromeServiceWorkerRuntime();
