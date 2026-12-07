import { z } from "zod";
import { CALENDAR_EVENT_ID_RE } from "./event-id.js";
import { ChatMessageSchema, CompleteEventDraftSchema } from "./schemas.js";
import { isValidIsoDateTimeWithOffset } from "./temporal.js";

const ValidIsoSchema = z
  .string()
  .refine(isValidIsoDateTimeWithOffset, "Invalid ISO 8601 datetime with offset");

export const ExtractAutomaticRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("EXTRACT_AUTOMATIC"),
    requestId: z.string().trim().min(1).max(128),
    chatId: z.string().trim().min(1).max(128),
    messages: z.array(ChatMessageSchema).min(1).max(5),
    focusFromIndex: z.number().int().nonnegative().optional(),
    referenceTimeISO: ValidIsoSchema,
    timezone: z.string().trim().min(1).max(64)
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.focusFromIndex !== undefined && val.focusFromIndex >= val.messages.length) {
      ctx.addIssue({
        code: "custom",
        path: ["focusFromIndex"],
        message: "focusFromIndex must be within messages bounds"
      });
    }
    if (!val.messages.every((m) => m.chatId === val.chatId)) {
      ctx.addIssue({
        code: "custom",
        path: ["messages"],
        message: "Cross-chat mixing forbidden: all messages must match request chatId"
      });
    }
    const combinedLength = val.messages.reduce((sum, m) => sum + m.text.length, 0);
    if (combinedLength > 1500) {
      ctx.addIssue({
        code: "custom",
        path: ["messages"],
        message: "Combined context window text must not exceed 1,500 characters"
      });
    }
  });

export const ExtractManualRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("EXTRACT_MANUAL"),
    requestId: z.string().trim().min(1).max(128),
    text: z.string().trim().min(1).max(1500),
    referenceTimeISO: ValidIsoSchema,
    timezone: z.string().trim().min(1).max(64)
  })
  .strict();

export const CreateCalendarEventRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("CREATE_CALENDAR_EVENT"),
    suggestionId: z.string().trim().min(1).max(128),
    draftRevision: z.number().int().nonnegative(),
    expectedChatId: z.string().trim().min(1).max(128).nullable(),
    saveMode: z.enum(["create_new", "update_existing"]).optional(),
    targetCalendarEventId: z.string().regex(CALENDAR_EVENT_ID_RE).optional(),
    draft: CompleteEventDraftSchema
  })
  .strict();

export const DeleteCalendarEventRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("DELETE_CALENDAR_EVENT"),
    suggestionId: z.string().trim().min(1).max(128),
    draftRevision: z.number().int().nonnegative(),
    expectedChatId: z.string().trim().min(1).max(128).nullable(),
    targetCalendarEventId: z.string().regex(CALENDAR_EVENT_ID_RE).optional()
  })
  .strict();

export const DismissSuggestionRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("DISMISS_SUGGESTION"),
    suggestionId: z.string().trim().min(1).max(128),
    draftRevision: z.number().int().nonnegative()
  })
  .strict();

export const ToggleChatOptInRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("TOGGLE_CHAT_OPT_IN"),
    chatId: z.string().trim().min(1).max(128),
    label: z.string().trim().min(1).max(120),
    enabled: z.boolean()
  })
  .strict();

export const GetExtensionStatusRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("GET_EXTENSION_STATUS"),
    activeChatId: z.string().trim().min(1).max(128).nullable()
  })
  .strict();

export const SetConsentRequestSchema = z
  .object({
    version: z.literal(1),
    type: z.literal("SET_CONSENT"),
    granted: z.boolean(),
    acknowledgedTermsVersion: z.string().trim().min(1).max(32)
  })
  .strict();

export const ClearLocalDataRequestSchema = z
  .object({ version: z.literal(1), type: z.literal("CLEAR_LOCAL_DATA"), scope: z.enum(["history", "watched_chats", "credentials", "factory_reset"]) })
  .strict();

export const SimpleControlRequestSchema = z
  .object({ version: z.literal(1), type: z.enum(["AUTH_CONNECT", "AUTH_DISCONNECT", "TEST_GEMINI_CONNECTION"]) })
  .strict();

export const ExtensionRequestSchema = z.discriminatedUnion("type", [
  ExtractAutomaticRequestSchema,
  ExtractManualRequestSchema,
  CreateCalendarEventRequestSchema,
  DeleteCalendarEventRequestSchema,
  DismissSuggestionRequestSchema,
  ToggleChatOptInRequestSchema,
  GetExtensionStatusRequestSchema,
  SetConsentRequestSchema,
  ClearLocalDataRequestSchema,
  SimpleControlRequestSchema
]);
export type ExtensionRequest = z.infer<typeof ExtensionRequestSchema>;

// Strictly non-secret status contract: raw API keys and OAuth tokens are forbidden here.
export const PublicExtensionStatusSchema = z
  .object({
    hasGeminiKey: z.boolean(),
    googleConnected: z.boolean(),
    consentGranted: z.boolean(),
    accountBindingStatus: z.enum(["verified", "unverified"]),
    activeChatOptedIn: z.boolean()
  })
  .strict();
export type PublicExtensionStatus = z.infer<typeof PublicExtensionStatusSchema>;

export const ExtensionErrorCodeSchema = z.enum([
  "INVALID_PAYLOAD",
  "UNAUTHORIZED_SENDER",
  "CONSENT_REQUIRED",
  "UNVERIFIED_CHAT_IDENTITY",
  "CHAT_NOT_OPTED_IN",
  "STORAGE_ISOLATION_UNAVAILABLE",
  "RATE_LIMITED",
  "CONFLICT_OR_STALE",
  "INTERNAL_ERROR"
]);
export type ExtensionErrorCode = z.infer<typeof ExtensionErrorCodeSchema>;

export interface ExtensionErrorEnvelope {
  readonly ok: false;
  readonly error: {
    readonly code: ExtensionErrorCode;
    readonly message: string;
    readonly retryable: boolean;
  };
}

export interface ExtensionSuccessEnvelope<T> {
  readonly ok: true;
  readonly data: T;
}

export type ExtensionResponse<T> = ExtensionSuccessEnvelope<T> | ExtensionErrorEnvelope;

export function parseExtensionRequest(
  raw: unknown
): { readonly ok: true; readonly request: ExtensionRequest } | ExtensionErrorEnvelope {
  const result = ExtensionRequestSchema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      error: {
        code: "INVALID_PAYLOAD",
        message: "Malformed or unauthorized extension request payload",
        retryable: false
      }
    };
  }
  return { ok: true, request: result.data };
}
