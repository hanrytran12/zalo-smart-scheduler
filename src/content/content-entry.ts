import { z } from "zod";
import type { ExtensionRequest, ExtensionResponse } from "../domain/messages.js";
import { EventDraftSchema, ExtractionSourceSchema } from "../domain/schemas.js";
import { ContentRuntimeController, type ContentPushMessage, type ContentRuntimeMessenger } from "./content-controller.js";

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
    htmlLink: z.string().max(2048).nullable()
  })
  .strict();

const ContentPushMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("CLEAR_SUGGESTIONS") }).strict(),
  z.object({ type: z.literal("PUSH_SUGGESTION"), item: QueuedSuggestionItemSchema }).strict()
]);

export function isAllowedZaloOrigin(origin: string): boolean {
  return origin === ZALO_WEB_ORIGIN;
}

export function bootstrapContentBaseline(currentOrigin: string): boolean {
  return isAllowedZaloOrigin(currentOrigin);
}

export function isAuthorizedExtensionSender(
  sender: { readonly id?: string; readonly tab?: unknown } | undefined,
  runtimeId: string | undefined
): boolean {
  return (
    typeof runtimeId === "string" &&
    runtimeId.length > 0 &&
    sender !== undefined &&
    sender.id === runtimeId &&
    sender.tab === undefined
  );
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
      const wrapped = (msg: unknown, sender: chrome.runtime.MessageSender): void => {
        if (!isAuthorizedExtensionSender(sender, chrome.runtime.id)) return;
        const parsed = parseContentPushMessage(msg);
        if (parsed !== null) listener(parsed);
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
  const controller = new ContentRuntimeController({ doc: document, messenger });
  controller.start();
  return controller;
}

if (typeof window !== "undefined" && typeof window.location !== "undefined") {
  mountZaloContentScript();
}
