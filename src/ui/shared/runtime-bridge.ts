import { normalizeActiveChatContext, type ActiveChatContext } from "../../domain/conversation-identity.js";
import { isAllowedZaloPageUrl } from "../../domain/endpoint-allowlist.js";
import type { ExtensionRequest, ExtensionResponse } from "../../domain/messages.js";
import { TrustedStorageBarrier } from "../../domain/storage-barrier.js";
import { createInMemoryLockManager, LOCK_NAMES, OrderedLockCoordinator } from "../../domain/storage-locks.js";
import {
  createDefaultSettings,
  ManualDraftRecordSchema,
  SettingsRecordSchema,
  STORAGE_KEYS,
  type SettingsRecord
} from "../../domain/storage-schemas.js";

export const TERMS_VERSION = "2026-12-03-rev3";

export const GEMINI_PRIVACY_DISCLOSURE = {
  title: "Chính sách xử lý dữ liệu & Điều khoản Gemini API (BYOK)",
  summary:
    "BYOK KHÔNG phải xử lý hoàn toàn cục bộ: sau khi ẩn dữ liệu nhạy cảm (OTP, mật khẩu, thẻ/tài khoản, token), đoạn tin đã rút gọn được gửi trực tiếp từ trình duyệt tới Google Gemini API bằng khóa của bạn.",
  unpaidWarning:
    "Gemini Unpaid Services (Free Tier): chỉ dùng với dữ liệu tổng hợp/thử nghiệm đã lọc sạch; KHÔNG gửi hội thoại thật chứa thông tin cá nhân, bí mật hoặc nhạy cảm.",
  paidRecommendation:
    "Khuyến nghị dùng Gemini Paid Services cho hội thoại công việc thật. Tự động phát hiện luôn TẮT mặc định cho đến khi bạn đồng ý và bật riêng cho từng đoạn chat.",
  revokeNotice:
    "Bạn có thể thu hồi đồng ý hoặc xóa lịch sử, danh sách chat, khóa API và ngắt kết nối Google Calendar bất kỳ lúc nào."
} as const;

export interface SafeSettingsSummary {
  readonly hasGeminiKey: boolean;
  readonly model: string;
  readonly defaultDurationMinutes: number;
}

export interface SettingsUpdatePatch {
  readonly geminiApiKey?: string;
  readonly model?: string;
  readonly defaultDurationMinutes?: number;
}

export interface ExtensionUiBridge {
  sendMessage<T>(request: ExtensionRequest): Promise<ExtensionResponse<T>>;
  readSettingsSummary(): Promise<SafeSettingsSummary>;
  updateSettings(patch: SettingsUpdatePatch): Promise<SafeSettingsSummary>;
  readManualDraft(): Promise<string>;
  saveManualDraft(text: string): Promise<void>;
  clearManualDraft(): Promise<void>;
  getActiveChatContext(): Promise<ActiveChatContext | null>;
}

export function createChromeUiBridge(): ExtensionUiBridge {
  const locks = new OrderedLockCoordinator(
    typeof navigator !== "undefined" && navigator.locks !== undefined
      ? { request: <T,>(name: string, cb: () => Promise<T>) => navigator.locks.request(name, () => cb()) }
      : createInMemoryLockManager()
  );
  const barrier = new TrustedStorageBarrier(chrome.storage.local);

  const toSummary = (s: SettingsRecord): SafeSettingsSummary => ({
    hasGeminiKey: s.geminiApiKey.trim().length > 0,
    model: s.model,
    defaultDurationMinutes: s.defaultDurationMinutes
  });

  return {
    sendMessage<T>(request: ExtensionRequest): Promise<ExtensionResponse<T>> {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage(request, (reply: ExtensionResponse<T> | undefined) => {
          if (chrome.runtime.lastError || reply === undefined) {
            resolve({
              ok: false,
              error: { code: "INTERNAL_ERROR", message: "Không thể kết nối Service Worker", retryable: true }
            });
            return;
          }
          resolve(reply);
        });
      });
    },
    async readSettingsSummary(): Promise<SafeSettingsSummary> {
      await barrier.ensureReady("ui-read-settings");
      return locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {
        const raw = (await chrome.storage.local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
        const parsed = raw === undefined ? createDefaultSettings() : SettingsRecordSchema.parse(raw);
        return toSummary(parsed);
      });
    },
    async updateSettings(patch: SettingsUpdatePatch): Promise<SafeSettingsSummary> {
      await barrier.ensureReady("ui-update-settings");
      return locks.withLock(LOCK_NAMES.L2_SETTINGS_CONSENT, async () => {
        const raw = (await chrome.storage.local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS];
        const cur = raw === undefined ? createDefaultSettings() : SettingsRecordSchema.parse(raw);
        const next = SettingsRecordSchema.parse({
          ...cur,
          ...(patch.geminiApiKey !== undefined ? { geminiApiKey: patch.geminiApiKey.trim() } : {}),
          ...(patch.model !== undefined ? { model: patch.model.trim() } : {}),
          ...(patch.defaultDurationMinutes !== undefined ? { defaultDurationMinutes: patch.defaultDurationMinutes } : {})
        });
        await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
        return toSummary(next);
      });
    },
    async readManualDraft(): Promise<string> {
      const raw = (await chrome.storage.session.get(STORAGE_KEYS.MANUAL_DRAFT))[STORAGE_KEYS.MANUAL_DRAFT];
      if (raw === undefined) return "";
      const parsed = ManualDraftRecordSchema.safeParse(raw);
      return parsed.success ? parsed.data.text : "";
    },
    async saveManualDraft(text: string): Promise<void> {
      const validated = ManualDraftRecordSchema.parse({ schemaVersion: "1.0.0", text: text.slice(0, 1500), updatedAt: Date.now() });
      await chrome.storage.session.set({ [STORAGE_KEYS.MANUAL_DRAFT]: validated });
    },
    async clearManualDraft(): Promise<void> {
      await chrome.storage.session.remove(STORAGE_KEYS.MANUAL_DRAFT);
    },
    async getActiveChatContext(): Promise<ActiveChatContext | null> {
      if (typeof chrome === "undefined" || typeof chrome.tabs?.query !== "function") return null;
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeTab = tabs[0];
        if (typeof activeTab?.id !== "number" || typeof activeTab.url !== "string" || !isAllowedZaloPageUrl(activeTab.url)) {
          return null;
        }
        const reply: unknown = await chrome.tabs.sendMessage(activeTab.id, { type: "GET_ACTIVE_CHAT_CONTEXT" });
        if (typeof reply !== "object" || reply === null) return null;
        const c = reply as { chatId?: unknown; label?: unknown; identityStatus?: unknown; source?: unknown; unresolvedReason?: unknown };
        const label = typeof c.label === "string" && c.label.trim().length > 0 ? c.label.trim() : "Zalo Chat";
        if (typeof c.chatId !== "string" && c.identityStatus !== "unresolved") return null;
        return normalizeActiveChatContext({
          chatId: typeof c.chatId === "string" ? c.chatId : null,
          label,
          ...(c.identityStatus === "verified" || c.identityStatus === "unresolved" ? { identityStatus: c.identityStatus } : {}),
          ...(c.source === "dom_chat_root_attr" || c.source === "dom_header_attr" || c.source === "dom_active_conv_item_attr" || c.source === "url_conversation_id" || c.source === "none" ? { source: c.source } : {}),
          ...(c.unresolvedReason === "MISSING_STABLE_ID" || c.unresolvedReason === "AMBIGUOUS_ACTIVE_ITEM" || c.unresolvedReason === "UNRELIABLE_LEGACY_ID" ? { unresolvedReason: c.unresolvedReason } : {})
        });
      } catch {
        return null;
      }
    }
  };
}
