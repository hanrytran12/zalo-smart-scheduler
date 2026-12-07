import { z } from "zod";
import { CandidateTargetListSchema, EventMatchMetadataSchema } from "../domain/event-match.js";
import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { EventDraftSchema, ExtractionSourceSchema, SavedEventTargetSchema } from "../domain/schemas.js";
import { SemanticEventMetadataSchema } from "../domain/semantic-lifecycle.js";
import {
  ContentRuntimeController, DEFAULT_AUTOMATIC_DEBOUNCE_MS, type ContentPushMessage, type ContentRuntimeMessenger
} from "./content-controller.js";
import { DEFAULT_ZALO_SELECTORS, extractActiveChatDescriptor } from "./dom-selectors.js";

export const ZALO_WEB_ORIGIN = "https://chat.zalo.me";

const QueuedSuggestionItemSchema = z
  .object({
    suggestionId: z.string().trim().min(1).max(128),
    draftRevision: z.number().int().nonnegative(),
    chatId: z.string().trim().min(1).max(128).nullable(),
    origin: ExtractionSourceSchema,
    draft: EventDraftSchema,
    confidence: z.number().min(0).max(1).nullable(),
    status: z.enum(["suggested", "saving", "saved", "failed"]),
    errorMessage: z.string().max(240).nullable(),
    fallbackTemplateUrl: z.string().max(2048).nullable(),
    htmlLink: z.string().max(2048).nullable(),
    targetEvent: SavedEventTargetSchema.nullable().optional(),
    candidateTargets: CandidateTargetListSchema.nullable().optional(),
    matchMetadata: EventMatchMetadataSchema.nullable().optional(),
    semanticLifecycle: SemanticEventMetadataSchema.nullable().optional()
  })
  .strict();

const ContentPushMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CLEAR_SUGGESTIONS"), chatId: z.string().trim().min(1).max(128).optional() }).strict(),
  z.object({ type: z.literal("PUSH_SUGGESTION"), item: QueuedSuggestionItemSchema }).strict(),
  z.object({
    type: z.literal("PUSH_NOTICE"),
    notice: z.object({ message: z.string().trim().min(1).max(240), tone: z.enum(["info", "error"]) }).strict()
  }).strict()
]);

export function isAllowedZaloOrigin(origin: string): boolean {
  return origin === ZALO_WEB_ORIGIN;
}

export function bootstrapContentBaseline(currentOrigin: string): boolean {
  return isAllowedZaloOrigin(currentOrigin);
}

export function isAuthorizedExtensionSender(
  sender: { readonly id?: string; readonly tab?: unknown } | undefined | null,
  runtimeId: string | undefined
): boolean {
  return (
    typeof runtimeId === "string" &&
    runtimeId.length > 0 &&
    sender != null &&
    sender.id === runtimeId &&
    sender.tab === undefined
  );
}

export function isActiveChatContextQuery(raw: unknown): boolean {
  return typeof raw === "object" && raw !== null && (raw as { type?: unknown }).type === "GET_ACTIVE_CHAT_CONTEXT";
}

export function isSelectedTextQuery(raw: unknown): boolean {
  return typeof raw === "object" && raw !== null && (raw as { type?: unknown }).type === "GET_SELECTED_TEXT";
}

export function readPageSelectedText(win: Pick<Window, "getSelection"> | null | undefined): string {
  try {
    return win?.getSelection?.()?.toString().trim() ?? "";
  } catch {
    return "";
  }
}

export function parseContentPushMessage(raw: unknown): ContentPushMessage | null {
  const parsed = ContentPushMessageSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function createChromeRuntimeMessenger(): ContentRuntimeMessenger | null {
  if (typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function") {
    return null;
  }
  return {
    sendMessage<T>(message: ExtensionRequest): Promise<ExtensionResponse<T>> {
      return new Promise((resolve) => {
        chrome.runtime.sendMessage(message, (reply: ExtensionResponse<T> | undefined) => {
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
    onPushMessage(listener) {
      const wrapped = (
        msg: unknown,
        sender: chrome.runtime.MessageSender,
        sendResponse: (reply?: unknown) => void
      ): boolean | undefined => {
        if (!isAuthorizedExtensionSender(sender, chrome.runtime.id)) return undefined;
        if (isActiveChatContextQuery(msg)) {
          const active = extractActiveChatDescriptor(document, DEFAULT_ZALO_SELECTORS);
          sendResponse(
            active === null
              ? null
              : active.identityStatus === "verified"
                ? { chatId: active.chatId, label: active.label, identityStatus: "verified", source: active.source }
                : { chatId: null, label: active.label, identityStatus: "unresolved", unresolvedReason: active.unresolvedReason }
          );
          return false;
        }
        if (isSelectedTextQuery(msg)) {
          sendResponse({ selectedText: readPageSelectedText(window) });
          return false;
        }
        const parsed = parseContentPushMessage(msg);
        if (parsed !== null) listener(parsed);
        return undefined;
      };
      chrome.runtime.onMessage.addListener(wrapped);
      return () => {
        chrome.runtime.onMessage.removeListener(wrapped);
      };
    }
  };
}

export function mountZaloContentScript(): ContentRuntimeController | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  if (!bootstrapContentBaseline(window.location.origin)) return null;
  const messenger = createChromeRuntimeMessenger();
  if (messenger === null) return null;
  const controller = new ContentRuntimeController({ doc: document, messenger, debounceMs: DEFAULT_AUTOMATIC_DEBOUNCE_MS });
  controller.start();
  return controller;
}

if (typeof window !== "undefined" && typeof window.location !== "undefined") {
  mountZaloContentScript();
}
