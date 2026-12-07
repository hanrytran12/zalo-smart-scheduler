import { z } from "zod";
import { SavedEventTargetSchema, type SavedEventTarget } from "./schemas.js";

export const EventMatchResolutionSchema = z.enum([
  "new_event",
  "unique_target",
  "ambiguous_target"
]);
export type EventMatchResolution = z.infer<typeof EventMatchResolutionSchema>;

export const EventMatchMetadataSchema = z
  .object({
    resolution: EventMatchResolutionSchema,
    ruleEvidenceScore: z.number().min(0).max(1),
    modelConfidence: z.number().min(0).max(1).nullable(),
    signals: z.array(z.string().trim().min(1).max(64)).max(12).readonly()
  })
  .strict();
export type EventMatchMetadata = z.infer<typeof EventMatchMetadataSchema>;

export const CandidateTargetListSchema = z.array(SavedEventTargetSchema).min(2).max(5).readonly();
export type CandidateTargetList = z.infer<typeof CandidateTargetListSchema>;

export function resolveAuthorizedEventTarget(
  record: { readonly targetEvent?: SavedEventTarget | undefined; readonly candidateTargets?: readonly SavedEventTarget[] | undefined },
  mode: "update" | "cancel",
  requestedEventId?: string
): SavedEventTarget | null {
  if (record.targetEvent?.mode === mode) {
    if (requestedEventId !== undefined && requestedEventId !== record.targetEvent.calendarEventId) return null;
    return record.targetEvent;
  }
  if (record.candidateTargets !== undefined && requestedEventId !== undefined) {
    return record.candidateTargets.find((c) => c.mode === mode && c.calendarEventId === requestedEventId) ?? null;
  }
  return null;
}
