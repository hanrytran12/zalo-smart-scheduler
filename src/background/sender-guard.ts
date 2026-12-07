import { isAllowedZaloPageUrl } from "../domain/endpoint-allowlist.js";
import type { ExtensionRequest } from "../domain/messages.js";

export interface RuntimeSenderLike {
  readonly id?: string;
  readonly url?: string;
  readonly frameId?: number;
  readonly tab?: {
    readonly id?: number;
    readonly url?: string;
  };
}

export type ClassifiedSender =
  | { readonly kind: "extension_page"; readonly page: "popup" | "options"; readonly tabId: null }
  | { readonly kind: "zalo_content"; readonly tabId: number; readonly url: string };

export type SenderClassificationResult =
  | { readonly ok: true; readonly sender: ClassifiedSender }
  | { readonly ok: false; readonly reason: string };

const POPUP_PATHS = new Set(["/src/ui/popup/index.html", "/popup.html"]);
const OPTIONS_PATHS = new Set(["/src/ui/options/index.html", "/options.html"]);

function parseExtensionPageKind(rawUrl: string, runtimeId: string): "popup" | "options" | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "chrome-extension:" ||
    parsed.host !== runtimeId.toLowerCase() ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.port !== ""
  ) {
    return null;
  }
  if (POPUP_PATHS.has(parsed.pathname)) return "popup";
  if (OPTIONS_PATHS.has(parsed.pathname)) return "options";
  return null;
}

export function classifyExtensionSender(
  sender: RuntimeSenderLike | undefined | null,
  runtimeId: string | undefined
): SenderClassificationResult {
  if (typeof runtimeId !== "string" || runtimeId.trim().length === 0) {
    return { ok: false, reason: "MISSING_RUNTIME_ID" };
  }
  if (sender === undefined || sender === null || sender.id !== runtimeId) {
    return { ok: false, reason: "EXTENSION_ID_MISMATCH" };
  }
  if (sender.tab === undefined) {
    if (sender.frameId !== undefined && sender.frameId !== 0) {
      return { ok: false, reason: "NON_TOP_FRAME_EXTENSION_PAGE" };
    }
    if (typeof sender.url !== "string" || sender.url.length === 0) {
      return { ok: false, reason: "MISSING_EXTENSION_PAGE_URL" };
    }
    const page = parseExtensionPageKind(sender.url, runtimeId);
    if (page === null) {
      return { ok: false, reason: "UNRECOGNIZED_EXTENSION_PAGE" };
    }
    return { ok: true, sender: { kind: "extension_page", page, tabId: null } };
  }

  const tabId = sender.tab.id;
  if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) {
    return { ok: false, reason: "INVALID_TAB_ID" };
  }

  // Chrome MV3 full-tab options_page populates sender.tab; allow strictly top-frame options tabs
  // while keeping popup/manual_input strictly tab-less (sender.tab === undefined).
  if (typeof sender.url === "string" && parseExtensionPageKind(sender.url, runtimeId) === "options") {
    if (sender.frameId !== undefined && sender.frameId !== 0) {
      return { ok: false, reason: "NON_TOP_FRAME_EXTENSION_PAGE" };
    }
    if (sender.tab.url !== undefined && parseExtensionPageKind(sender.tab.url, runtimeId) !== "options") {
      return { ok: false, reason: "EXTENSION_TAB_URL_MISMATCH" };
    }
    return { ok: true, sender: { kind: "extension_page", page: "options", tabId: null } };
  }

  if (sender.frameId !== 0) {
    return { ok: false, reason: "NON_TOP_FRAME_CONTENT_SCRIPT" };
  }
  if (typeof sender.url !== "string" || !isAllowedZaloPageUrl(sender.url)) {
    return { ok: false, reason: "DISALLOWED_CONTENT_URL" };
  }
  return { ok: true, sender: { kind: "zalo_content", tabId, url: sender.url } };
}

const CONTENT_ALLOWED_TYPES = new Set<ExtensionRequest["type"]>([
  "EXTRACT_AUTOMATIC",
  "CREATE_CALENDAR_EVENT",
  "DELETE_CALENDAR_EVENT",
  "DISMISS_SUGGESTION"
]);

const OPTIONS_FORBIDDEN_TYPES = new Set<ExtensionRequest["type"]>([
  "EXTRACT_AUTOMATIC",
  "EXTRACT_MANUAL",
  "CREATE_CALENDAR_EVENT",
  "DELETE_CALENDAR_EVENT",
  "DISMISS_SUGGESTION"
]);

export function isRequestAllowedForSender(
  sender: ClassifiedSender,
  requestType: ExtensionRequest["type"]
): boolean {
  if (sender.kind === "zalo_content") {
    return CONTENT_ALLOWED_TYPES.has(requestType);
  }
  if (requestType === "EXTRACT_AUTOMATIC") {
    return false;
  }
  if (sender.page === "options" && OPTIONS_FORBIDDEN_TYPES.has(requestType)) {
    return false;
  }
  return true;
}
