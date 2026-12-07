import type { ContentExtractionReply } from "../content/content-controller.js";
import type { ExtensionResponse } from "../domain/messages.js";

export const CONTEXT_MENU_EXTRACT_ID = "zss-extract-selection";
export const CONTEXT_MENU_EXTRACT_TITLE = "Tạo lịch từ đoạn bôi đen";
export const CONTEXT_MENU_LOADING_NOTICE = "Đang phân tích đoạn tin đã chọn...";
export const EMPTY_SELECTION_NOTICE =
  'Hãy bôi đen đoạn tin nhắn trước, sau đó chuột phải chọn "Tạo lịch từ đoạn bôi đen".';

export interface ContextMenuPropertiesSpec {
  readonly title: string;
  readonly contexts: ["selection" | "page", ...("selection" | "page")[]];
  readonly documentUrlPatterns: string[];
}

export interface ContextMenusApiLike {
  readonly removeAll?: (callback?: () => void) => unknown;
  readonly create?: (
    createProperties: ContextMenuPropertiesSpec & { readonly id: string },
    callback?: () => void
  ) => unknown;
  readonly update?: (
    id: string,
    updateProperties: ContextMenuPropertiesSpec,
    callback?: () => void
  ) => unknown;
}

export function buildContextMenuProperties(): ContextMenuPropertiesSpec {
  return {
    title: CONTEXT_MENU_EXTRACT_TITLE,
    contexts: ["selection", "page"],
    documentUrlPatterns: ["https://chat.zalo.me/*"]
  };
}

export function registerContextMenuFresh(
  contextMenus: ContextMenusApiLike | undefined,
  getLastError?: () => unknown
): void {
  if (contextMenus?.removeAll === undefined || contextMenus.create === undefined) return;
  contextMenus.removeAll(() => {
    void getLastError?.();
    contextMenus.create?.({ id: CONTEXT_MENU_EXTRACT_ID, ...buildContextMenuProperties() }, () => {
      void getLastError?.();
    });
  });
}

export function ensureContextMenuPresent(
  contextMenus: ContextMenusApiLike | undefined,
  getLastError?: () => unknown
): void {
  if (contextMenus?.create === undefined || typeof contextMenus.update !== "function") return;
  const props = buildContextMenuProperties();
  contextMenus.update(CONTEXT_MENU_EXTRACT_ID, props, () => {
    if (getLastError?.()) {
      contextMenus.create?.({ id: CONTEXT_MENU_EXTRACT_ID, ...props }, () => {
        void getLastError?.();
      });
    }
  });
}

export async function resolveContextMenuSelectionText(
  infoSelectionText: string | undefined,
  tabId: number,
  queryTabSelectedText: (tabId: number) => Promise<string>
): Promise<string> {
  const direct = typeof infoSelectionText === "string" ? infoSelectionText.trim() : "";
  if (direct.length > 0) return direct;
  try {
    return (await queryTabSelectedText(tabId)).trim();
  } catch {
    return "";
  }
}

export function formatContextMenuNotice(result: ExtensionResponse<ContentExtractionReply>): {
  readonly message: string;
  readonly tone: "info" | "error";
} {
  if (!result.ok) {
    if (result.error.code === "CONSENT_REQUIRED") {
      return { message: "Vui lòng mở Popup tiện ích và đồng ý xử lý dữ liệu trước khi tạo lịch.", tone: "error" };
    }
    if (result.error.code === "INVALID_PAYLOAD") {
      return { message: "Vui lòng cấu hình Gemini API Key trong Cài đặt trước khi tạo lịch.", tone: "error" };
    }
    if (result.error.code === "RATE_LIMITED") {
      return { message: "Đã chạm giới hạn tốc độ gọi Gemini — vui lòng thử lại sau ít phút.", tone: "error" };
    }
    return { message: result.error.message, tone: "error" };
  }
  return { message: "Không phát hiện lịch hẹn rõ ràng trong đoạn tin đã chọn.", tone: "info" };
}
