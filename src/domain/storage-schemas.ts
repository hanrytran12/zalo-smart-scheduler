import { z } from "zod";
import { AuthSessionRecordSchema, WriteAccountScopeSchema } from "./account-binding.js";
import { isAllowedCalendarLinkUrl } from "./endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "./event-id.js";
import { SuggestionRecordSchema } from "./lifecycle.js";
import {
  DEFAULT_DURATION_MINUTES,
  MAX_DEFAULT_DURATION_MINUTES,
  MIN_DEFAULT_DURATION_MINUTES
} from "./schemas.js";

export const STORAGE_KEYS = {
  SETTINGS: "zss_settings_v1",
  CONSENT: "zss_consent_v1",
  AUTH_SESSION: "zss_auth_session_v1",
  WATCHED_CHATS: "zss_watched_chats_v1",
  MSG_DEDUPE: "zss_msg_dedupe_v1",
  EVENT_WRITES: "zss_event_writes_v1",
  SUGGESTIONS: "zss_suggestions_v1",
  MANUAL_DRAFT: "zss_manual_draft_v1",
  RATE_LIMIT: "zss_rate_limit_v1"
} as const;

export const SettingsRecordSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    geminiApiKey: z.string().max(256),
    model: z.string().trim().min(1).max(64),
    defaultDurationMinutes: z
      .number()
      .int()
      .min(MIN_DEFAULT_DURATION_MINUTES)
      .max(MAX_DEFAULT_DURATION_MINUTES)
  })
  .strict();
export type SettingsRecord = z.infer<typeof SettingsRecordSchema>;

export const ConsentRecordSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    granted: z.boolean(),
    acknowledgedTermsVersion: z.string().trim().min(1).max(32).nullable(),
    updatedAt: z.number().int().nonnegative(),
    wipeGeneration: z.number().int().nonnegative()
  })
  .strict();
export type ConsentRecord = z.infer<typeof ConsentRecordSchema>;

export const WatchedChatEntrySchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    enabled: z.boolean(),
    updatedAt: z.number().int().nonnegative(),
    identityStatus: z.literal("verified").optional()
  })
  .strict();

export const WatchedChatsStoreSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    chats: z.record(z.string().min(1).max(128), WatchedChatEntrySchema)
  })
  .strict();
export type WatchedChatsStore = z.infer<typeof WatchedChatsStoreSchema>;

export const MessageDedupeEntrySchema = z
  .object({
    fingerprint: z.string().trim().min(1).max(128),
    status: z.enum(["saved", "dismissed"]),
    createdAt: z.number().int().nonnegative(),
    expiresAt: z.number().int().nonnegative()
  })
  .strict();
export type MessageDedupeEntry = z.infer<typeof MessageDedupeEntrySchema>;

export const MessageDedupeStoreSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    entries: z.record(z.string().min(1).max(128), MessageDedupeEntrySchema)
  })
  .strict();
export type MessageDedupeStore = z.infer<typeof MessageDedupeStoreSchema>;

export const EventWriteStateSchema = z.enum([
  "saving",
  "saved",
  "deleted",
  "abandoned_account_switch",
  "unknown_external_outcome"
]);
export type EventWriteState = z.infer<typeof EventWriteStateSchema>;

export const PreviousWriteSnapshotSchema = z
  .object({
    canonicalStartUtc: z.string().min(1).max(64),
    canonicalEndUtc: z.string().min(1).max(64),
    titleHash: z.string().min(1).max(64),
    etag: z.string().trim().min(1).max(256).nullable().optional(),
    htmlLink: z.string().refine(isAllowedCalendarLinkUrl, "Invalid or unsafe Google Calendar HTTPS URL").nullable()
  })
  .strict();
export type PreviousWriteSnapshot = z.infer<typeof PreviousWriteSnapshotSchema>;

export const EventWriteEntrySchema = z
  .object({
    calendarEventId: z.string().regex(CALENDAR_EVENT_ID_RE),
    suggestionId: z.string().trim().min(1).max(128),
    fingerprint: z.string().trim().min(1).max(128),
    accountScope: WriteAccountScopeSchema,
    state: EventWriteStateSchema,
    canonicalStartUtc: z.string().min(1).max(64),
    canonicalEndUtc: z.string().min(1).max(64),
    titleHash: z.string().min(1).max(64),
    etag: z.string().trim().min(1).max(256).nullable().optional(),
    pendingOperation: z.enum(["create", "update", "delete"]).optional(),
    previousSnapshot: PreviousWriteSnapshotSchema.optional(),
    htmlLink: z
      .string()
      .refine(isAllowedCalendarLinkUrl, "Invalid or unsafe Google Calendar HTTPS URL")
      .nullable(),
    attemptCount: z.number().int().min(1),
    startedAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative()
  })
  .strict();
export type EventWriteEntry = z.infer<typeof EventWriteEntrySchema>;

export const EventWriteStoreSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    entries: z.record(z.string().min(5).max(1024), EventWriteEntrySchema)
  })
  .strict();
export type EventWriteStore = z.infer<typeof EventWriteStoreSchema>;

export const SuggestionQueueStoreSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    items: z.array(SuggestionRecordSchema)
  })
  .strict();
export type SuggestionQueueStore = z.infer<typeof SuggestionQueueStoreSchema>;

export const ManualDraftRecordSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    text: z.string().max(1500),
    updatedAt: z.number().int().nonnegative()
  })
  .strict();
export type ManualDraftRecord = z.infer<typeof ManualDraftRecordSchema>;

export const RateLimitStoreSchema = z
  .object({
    schemaVersion: z.literal("1.0.0"),
    attemptTimestamps: z.array(z.number().int().nonnegative())
  })
  .strict();
export type RateLimitStore = z.infer<typeof RateLimitStoreSchema>;

export { AuthSessionRecordSchema };

export function createDefaultSettings(): SettingsRecord {
  return {
    schemaVersion: "1.0.0",
    geminiApiKey: "",
    model: "gemini-2.5-flash",
    defaultDurationMinutes: DEFAULT_DURATION_MINUTES
  };
}

export function createDefaultConsent(nowMs: number): ConsentRecord {
  return {
    schemaVersion: "1.0.0",
    granted: false,
    acknowledgedTermsVersion: null,
    updatedAt: nowMs,
    wipeGeneration: 0
  };
}
