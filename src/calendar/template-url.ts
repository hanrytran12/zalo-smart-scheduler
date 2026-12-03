import { isAllowedCalendarLinkUrl } from "../domain/endpoint-allowlist.js";
import { CompleteEventDraftSchema, type CompleteEventDraft } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";

const CALENDAR_RENDER_BASE = "https://calendar.google.com/calendar/render";

function formatGoogleCalendarUtcStamp(isoWithOffset: string): string {
  const canonicalUtc = normalizeToCanonicalUtcInstant(isoWithOffset);
  // Convert "2026-12-04T00:00:00.000Z" -> "20261204T000000Z"
  return `${canonicalUtc.slice(0, 19).replace(/[-:]/g, "")}Z`;
}

export function buildCalendarTemplateUrl(draft: CompleteEventDraft): string {
  const validated = CompleteEventDraftSchema.parse(draft);
  const startStamp = formatGoogleCalendarUtcStamp(validated.startISO);
  const endStamp = formatGoogleCalendarUtcStamp(validated.endISO);

  const url = new URL(CALENDAR_RENDER_BASE);
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", validated.title);
  url.searchParams.set("dates", `${startStamp}/${endStamp}`);
  if (validated.location !== null && validated.location.trim().length > 0) {
    url.searchParams.set("location", validated.location.trim());
  }

  const finalUrl = url.toString();
  if (!isAllowedCalendarLinkUrl(finalUrl)) {
    throw new Error("Generated Calendar Template URL failed endpoint allowlist");
  }
  return finalUrl;
}
