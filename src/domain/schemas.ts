import { z } from "zod";
import { ExtractionIntentActionSchema, SemanticEventStateSchema } from "./semantic-lifecycle.js";
import { computeDurationMinutes, isValidCalendarDate, isValidIsoDateTimeWithOffset, isValidTime24h } from "./temporal.js";

export const MIN_EVENT_DURATION_MINUTES = 5;
export const MAX_EVENT_DURATION_MINUTES = 24 * 60;
export const MIN_DEFAULT_DURATION_MINUTES = 15;
export const MAX_DEFAULT_DURATION_MINUTES = 8 * 60;
export const DEFAULT_DURATION_MINUTES = 60;

export const ExtractionSourceSchema = z.enum(["automatic", "context_menu", "manual_input"]);
export type ExtractionSource = z.infer<typeof ExtractionSourceSchema>;

export const MissingFieldSchema = z.enum(["title", "date", "startTime", "endTime", "amPm"]);
export type MissingField = z.infer<typeof MissingFieldSchema>;

export const MeridiemHintSchema = z.enum(["am", "pm"]);
export type MeridiemHint = z.infer<typeof MeridiemHintSchema>;

const ValidIsoDateTimeSchema = z
  .string()
  .refine(isValidIsoDateTimeWithOffset, "Invalid ISO 8601 datetime with timezone offset");

const ValidCalendarDateSchema = z
  .string()
  .refine(isValidCalendarDate, "Invalid Gregorian calendar date (YYYY-MM-DD)");

const ValidTime24hSchema = z.string().refine(isValidTime24h, "Invalid 24-hour time (HH:MM)");

export const PartialTemporalSchema = z
  .object({
    knownDateISO: ValidCalendarDateSchema.nullable(),
    knownTime24h: ValidTime24hSchema.nullable(),
    meridiemHint: MeridiemHintSchema.nullable()
  })
  .strict();
export type PartialTemporal = z.infer<typeof PartialTemporalSchema>;

export const RawExtractedEventSchema = z
  .object({
    title: z.string().trim().min(1).max(120).nullable(),
    startISO: ValidIsoDateTimeSchema.nullable(),
    endISO: ValidIsoDateTimeSchema.nullable(),
    location: z.string().trim().max(120).nullable(),
    partialTemporal: PartialTemporalSchema,
    sourceSnippet: z.string().trim().min(1).max(240)
  })
  .strict();
export type RawExtractedEvent = z.infer<typeof RawExtractedEventSchema>;

export const ExtractionOutputSchema = z
  .object({
    status: z.enum(["found", "ambiguous", "not_found"]),
    confidence: z.number().min(0).max(1),
    intentAction: ExtractionIntentActionSchema.optional(),
    semanticState: SemanticEventStateSchema.optional(),
    missingFields: z.array(MissingFieldSchema).max(5),
    ambiguityNote: z.string().trim().max(200).nullable(),
    event: RawExtractedEventSchema.nullable()
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.status === "not_found") {
      if (val.event !== null) ctx.addIssue({ code: "custom", path: ["event"], message: "not_found requires event: null" });
      if (val.missingFields.length > 0) ctx.addIssue({ code: "custom", path: ["missingFields"], message: "not_found requires empty missingFields" });
      if (val.intentAction === "CREATE") ctx.addIssue({ code: "custom", path: ["intentAction"], message: "not_found cannot have intentAction CREATE" });
      return;
    }
    if (val.event === null) { ctx.addIssue({ code: "custom", path: ["event"], message: `${val.status} requires non-null event` }); return; }
    if (val.status === "found") {
      if (val.event.title === null) ctx.addIssue({ code: "custom", path: ["event", "title"], message: "found requires non-null title" });
      if (val.event.startISO === null) ctx.addIssue({ code: "custom", path: ["event", "startISO"], message: "found requires non-null startISO" });
      if (val.missingFields.length > 0) ctx.addIssue({ code: "custom", path: ["missingFields"], message: "found requires empty missingFields" });
      if (val.intentAction === "NO_ACTION") ctx.addIssue({ code: "custom", path: ["intentAction"], message: "found cannot have intentAction NO_ACTION" });
    }
    if (val.status === "ambiguous" && val.missingFields.length === 0 && val.ambiguityNote === null) {
      ctx.addIssue({ code: "custom", path: ["missingFields"], message: "ambiguous requires missingFields or note" });
    }
    if (val.event.startISO !== null && val.event.endISO !== null && isValidIsoDateTimeWithOffset(val.event.startISO) && isValidIsoDateTimeWithOffset(val.event.endISO)) {
      if (computeDurationMinutes(val.event.startISO, val.event.endISO) <= 0) ctx.addIssue({ code: "custom", path: ["event", "endISO"], message: "endISO must be after startISO" });
    }
  });
export type ExtractionOutput = z.infer<typeof ExtractionOutputSchema>;

export const EventDraftSchema = z
  .object({
    status: z.enum(["found", "ambiguous"]),
    title: z.string().trim().min(1).max(120).nullable(),
    startISO: ValidIsoDateTimeSchema.nullable(),
    endISO: ValidIsoDateTimeSchema.nullable(),
    location: z.string().trim().max(120).nullable(),
    partialTemporal: PartialTemporalSchema,
    missingFields: z.array(MissingFieldSchema).max(5),
    ambiguityNote: z.string().trim().max(200).nullable(),
    sourceSnippet: z.string().trim().min(1).max(240)
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.status === "found") {
      if (val.title === null || val.startISO === null || val.endISO === null) {
        ctx.addIssue({ code: "custom", path: ["status"], message: "found EventDraft requires title, startISO, endISO" });
      }
      if (val.missingFields.length > 0) {
        ctx.addIssue({ code: "custom", path: ["missingFields"], message: "found draft cannot have missingFields" });
      }
    }
    if (
      val.startISO !== null &&
      val.endISO !== null &&
      isValidIsoDateTimeWithOffset(val.startISO) &&
      isValidIsoDateTimeWithOffset(val.endISO)
    ) {
      const duration = computeDurationMinutes(val.startISO, val.endISO);
      if (duration < MIN_EVENT_DURATION_MINUTES || duration > MAX_EVENT_DURATION_MINUTES) {
        ctx.addIssue({
          code: "custom",
          path: ["endISO"],
          message: `Duration must be ${MIN_EVENT_DURATION_MINUTES}..${MAX_EVENT_DURATION_MINUTES} minutes`
        });
      }
    }
  });
export type EventDraft = z.infer<typeof EventDraftSchema>;

export const CompleteEventDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    startISO: ValidIsoDateTimeSchema,
    endISO: ValidIsoDateTimeSchema,
    location: z.string().trim().max(120).nullable(),
    sourceSnippet: z.string().trim().min(1).max(240),
    missingFields: z.tuple([])
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!isValidIsoDateTimeWithOffset(val.startISO) || !isValidIsoDateTimeWithOffset(val.endISO)) {
      return;
    }
    const duration = computeDurationMinutes(val.startISO, val.endISO);
    if (duration <= 0) {
      ctx.addIssue({ code: "custom", path: ["endISO"], message: "endISO must be strictly after startISO" });
      return;
    }
    if (duration < MIN_EVENT_DURATION_MINUTES || duration > MAX_EVENT_DURATION_MINUTES) {
      ctx.addIssue({
        code: "custom",
        path: ["endISO"],
        message: `Duration must be ${MIN_EVENT_DURATION_MINUTES}..${MAX_EVENT_DURATION_MINUTES} minutes`
      });
    }
  });
export type CompleteEventDraft = z.infer<typeof CompleteEventDraftSchema>;

export const ChatMessageSchema = z
  .object({
    sourceMessageId: z.string().trim().min(1).max(128).optional(),
    chatId: z.string().trim().min(1).max(128),
    text: z.string().trim().min(1).max(1500),
    timestampMs: z.number().int().nonnegative()
  })
  .strict();
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const SavedEventTargetSchema = z
  .object({
    calendarEventId: z.string().regex(/^[a-v0-9]{5,1024}$/),
    previousTitle: z.string().trim().min(1).max(120),
    previousStartISO: ValidIsoDateTimeSchema,
    previousEndISO: ValidIsoDateTimeSchema,
    previousLocation: z.string().trim().max(120).nullable(),
    mode: z.enum(["update", "cancel"])
  })
  .strict();
export type SavedEventTarget = z.infer<typeof SavedEventTargetSchema>;
