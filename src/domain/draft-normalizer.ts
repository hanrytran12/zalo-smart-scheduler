import {
  DEFAULT_DURATION_MINUTES,
  EventDraftSchema,
  MAX_DEFAULT_DURATION_MINUTES,
  MIN_DEFAULT_DURATION_MINUTES,
  type EventDraft,
  type ExtractionOutput
} from "./schemas.js";
import { addMinutesToIsoPreservingOffset } from "./temporal.js";

export function normalizeExtractionToDraft(
  raw: ExtractionOutput,
  defaultDurationMinutes: number = DEFAULT_DURATION_MINUTES
): EventDraft | null {
  if (
    !Number.isInteger(defaultDurationMinutes) ||
    defaultDurationMinutes < MIN_DEFAULT_DURATION_MINUTES ||
    defaultDurationMinutes > MAX_DEFAULT_DURATION_MINUTES
  ) {
    throw new Error(
      `defaultDurationMinutes must be an integer between ${MIN_DEFAULT_DURATION_MINUTES} and ${MAX_DEFAULT_DURATION_MINUTES}`
    );
  }
  if (raw.status === "not_found" || raw.event === null) {
    return null;
  }

  let endISO = raw.event.endISO;
  if (raw.status === "found" && raw.event.startISO !== null && endISO === null) {
    endISO = addMinutesToIsoPreservingOffset(raw.event.startISO, defaultDurationMinutes);
  }

  return EventDraftSchema.parse({
    status: raw.status,
    title: raw.event.title,
    startISO: raw.event.startISO,
    endISO,
    location: raw.event.location,
    partialTemporal: raw.event.partialTemporal,
    missingFields: [...raw.missingFields],
    ambiguityNote: raw.ambiguityNote,
    sourceSnippet: raw.event.sourceSnippet
  });
}
