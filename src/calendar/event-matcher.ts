import { isAllowedCalendarLinkUrl } from "../domain/endpoint-allowlist.js";
import { encodeBase32HexLower } from "../domain/event-id.js";
import { isValidIsoDateTimeWithOffset, normalizeToCanonicalUtcInstant } from "../domain/temporal.js";

export interface FetchedCalendarEvent {
  readonly id: string;
  readonly status: string;
  readonly summary: string;
  readonly startDateTime: string | null;
  readonly endDateTime: string | null;
  readonly htmlLink: string | null;
  readonly etag: string | null;
}

export type IntentVerificationResult =
  | { readonly match: true; readonly htmlLink: string | null; readonly etag: string | null }
  | { readonly match: false; readonly code: "EVENT_PREVIOUSLY_CANCELLED" | "EVENT_ID_COLLISION" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function extractEventEtag(payload: unknown, headerEtag?: string | null): string | null {
  if (isRecord(payload) && typeof payload.etag === "string") {
    const bodyTag = payload.etag.trim();
    if (bodyTag.length > 0 && bodyTag.length <= 256) return bodyTag;
  }
  const hdr = typeof headerEtag === "string" ? headerEtag.trim() : "";
  return hdr.length > 0 && hdr.length <= 256 ? hdr : null;
}

export async function hashNormalizedTitle(title: string): Promise<string> {
  const norm = title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm));
  return encodeBase32HexLower(new Uint8Array(digest)).slice(0, 40);
}

export function extractSafeHtmlLink(payload: unknown): string | null {
  if (!isRecord(payload) || typeof payload.htmlLink !== "string") {
    return null;
  }
  return isAllowedCalendarLinkUrl(payload.htmlLink) ? payload.htmlLink : null;
}

export function parseFetchedEvent(payload: unknown, headerEtag?: string | null): FetchedCalendarEvent | null {
  if (!isRecord(payload) || typeof payload.id !== "string") {
    return null;
  }
  const startObj = isRecord(payload.start) ? payload.start : null;
  const endObj = isRecord(payload.end) ? payload.end : null;
  return {
    id: payload.id,
    status: typeof payload.status === "string" ? payload.status : "confirmed",
    summary: typeof payload.summary === "string" ? payload.summary : "",
    startDateTime: startObj !== null && typeof startObj.dateTime === "string" ? startObj.dateTime : null,
    endDateTime: endObj !== null && typeof endObj.dateTime === "string" ? endObj.dateTime : null,
    htmlLink: extractSafeHtmlLink(payload),
    etag: extractEventEtag(payload, headerEtag)
  };
}

export async function verifyFetchedEventMatchesIntent(
  fetched: FetchedCalendarEvent,
  expected: {
    readonly calendarEventId: string;
    readonly canonicalStartUtc: string;
    readonly canonicalEndUtc: string;
    readonly titleHash: string;
  }
): Promise<IntentVerificationResult> {
  if (fetched.status.toLowerCase() === "cancelled") {
    return { match: false, code: "EVENT_PREVIOUSLY_CANCELLED" };
  }
  if (
    fetched.id !== expected.calendarEventId ||
    fetched.startDateTime === null ||
    fetched.endDateTime === null ||
    !isValidIsoDateTimeWithOffset(fetched.startDateTime) ||
    !isValidIsoDateTimeWithOffset(fetched.endDateTime)
  ) {
    return { match: false, code: "EVENT_ID_COLLISION" };
  }
  const actualStart = normalizeToCanonicalUtcInstant(fetched.startDateTime);
  const actualEnd = normalizeToCanonicalUtcInstant(fetched.endDateTime);
  const actualTitleHash = await hashNormalizedTitle(fetched.summary);
  if (
    actualStart !== expected.canonicalStartUtc ||
    actualEnd !== expected.canonicalEndUtc ||
    actualTitleHash !== expected.titleHash
  ) {
    return { match: false, code: "EVENT_ID_COLLISION" };
  }
  return { match: true, htmlLink: fetched.htmlLink, etag: fetched.etag };
}
