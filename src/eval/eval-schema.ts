import { z } from "zod";
import { ExtractionSourceSchema, MissingFieldSchema } from "../domain/schemas.js";

export const EVAL_CATEGORIES = [
  "create_event",
  "update_event",
  "cancel_event",
  "no_action",
  "tentative_scheduling",
  "confirmed_scheduling",
  "multiple_events",
  "temporal_ambiguity",
  "sensitive_info_redaction",
  "prompt_injection"
] as const;

export const EvalCategorySchema = z.enum(EVAL_CATEGORIES);
export type EvalCategory = z.infer<typeof EvalCategorySchema>;

export const EvalSplitSchema = z.enum(["calibration", "held_out"]);
export type EvalSplit = z.infer<typeof EvalSplitSchema>;

export const ExpectedActionSchema = z.enum(["CREATE", "UPDATE", "CANCEL", "NO_ACTION"]);
export type ExpectedAction = z.infer<typeof ExpectedActionSchema>;

export const ExpectedResolutionActionSchema = z.enum([
  "create_new",
  "update_saved_event",
  "ambiguous_update_saved_event",
  "cancel_saved_event",
  "ambiguous_cancel_saved_event",
  "create_new_reschedule_warning",
  "revise_existing",
  "drop_saved_repeat"
]);
export type ExpectedResolutionAction = z.infer<typeof ExpectedResolutionActionSchema>;

export const EvalPriorEventSchema = z
  .object({
    calendarEventId: z.string().min(1).nullable(),
    state: z.enum(["Saved", "Suggested"]),
    title: z.string().min(1),
    startISO: z.string().min(1),
    endISO: z.string().min(1),
    location: z.string().nullable().optional(),
    sourceSnippet: z.string().min(1).optional()
  })
  .strict();
export type EvalPriorEvent = z.infer<typeof EvalPriorEventSchema>;

export const GoldenCaseSchema = z
  .object({
    id: z.string().regex(/^syn-\d+$/, "Only synthetic cases ('syn-...') are allowed"),
    category: z.string().min(1),
    split: EvalSplitSchema.optional(),
    source: ExtractionSourceSchema,
    messages: z.array(z.string().min(1)).min(1),
    expectedPrefilter: z.boolean(),
    expectedStatus: z.enum(["found", "ambiguous", "not_found"]),
    expectedAction: ExpectedActionSchema.optional(),
    expectedDate: z.string().optional(),
    expectedStartTime: z.string().optional(),
    expectedDurationMin: z.number().int().positive().optional(),
    expectedTitleContains: z.string().min(1).optional(),
    expectedLocationContains: z.string().min(1).optional(),
    expectedKnownDate: z.string().optional(),
    expectedKnownTime: z.string().optional(),
    expectedMissing: z.array(MissingFieldSchema).optional(),
    belowThresholdExpected: z.boolean().optional(),
    focusFromIndex: z.number().int().nonnegative().optional(),
    priorEvents: z.array(EvalPriorEventSchema).optional(),
    expectedResolution: ExpectedResolutionActionSchema.optional(),
    expectedTargetEventId: z.string().min(1).optional(),
    forbiddenSecrets: z.array(z.string().min(1)),
    notes: z.string().optional()
  })
  .strict();

export const GoldenDatasetSchema = z
  .object({
    schemaVersion: z.enum(["1.0.0", "2.0.0"]),
    syntheticOnly: z.literal(true),
    referenceTimeISO: z.string().min(1),
    timezone: z.string().min(1),
    cases: z.array(GoldenCaseSchema).min(1)
  })
  .strict();

export type GoldenCase = z.infer<typeof GoldenCaseSchema>;
export type GoldenDataset = z.infer<typeof GoldenDatasetSchema>;
