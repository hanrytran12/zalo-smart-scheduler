import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint } from "../domain/endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "../domain/event-id.js";
import type { CompleteEventDraft } from "../domain/schemas.js";
import { extractSafeHtmlLink, parseFetchedEvent, type FetchedCalendarEvent } from "./event-matcher.js";
import { normalizeCalendarTimeoutMs, type CalendarFetchLike } from "./oauth-client.js";

const PRIMARY_EVENTS_URL = `${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/primary/events`;

export type CalendarInsertOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly htmlLink: string | null }
  | {
      readonly ok: false;
      readonly kind: "conflict" | "unauthorized" | "http_error" | "timeout" | "aborted" | "network_error";
      readonly httpStatus?: number;
      readonly message: string;
    };

export type CalendarGetOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly event: FetchedCalendarEvent }
  | {
      readonly ok: false;
      readonly kind: "not_found" | "unauthorized" | "http_error" | "timeout" | "aborted" | "network_error";
      readonly httpStatus?: number;
      readonly message: string;
    };

export async function insertCalendarEvent(
  fetchFn: CalendarFetchLike,
  params: {
    readonly token: string;
    readonly calendarEventId: string;
    readonly draft: CompleteEventDraft;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }
): Promise<CalendarInsertOutcome> {
  if (!CALENDAR_EVENT_ID_RE.test(params.calendarEventId)) {
    throw new Error("Invalid deterministic Calendar Event ID");
  }
  const endpoint = assertAllowedCalendarEndpoint(PRIMARY_EVENTS_URL);
  if (params.signal?.aborted) {
    return { ok: false, kind: "aborted", message: "Calendar insert cancelled" };
  }
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  params.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, normalizeCalendarTimeoutMs(params.timeoutMs));

  try {
    const trimmedLocation = params.draft.location?.trim() ?? "";
    const body = {
      id: params.calendarEventId,
      summary: params.draft.title,
      start: { dateTime: params.draft.startISO },
      end: { dateTime: params.draft.endISO },
      ...(trimmedLocation.length > 0 ? { location: trimmedLocation } : {})
    };
    const response = await fetchFn(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${params.token}` },
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal
    });
    if (response.status === 409) {
      return { ok: false, kind: "conflict", httpStatus: 409, message: "Calendar event ID conflict (HTTP 409)" };
    }
    if (response.status === 401) {
      return { ok: false, kind: "unauthorized", httpStatus: 401, message: "Calendar API returned HTTP 401" };
    }
    if (!response.ok) {
      return { ok: false, kind: "http_error", httpStatus: response.status, message: `Calendar API returned HTTP ${response.status}` };
    }
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return { ok: true, httpStatus: response.status, htmlLink: extractSafeHtmlLink(payload) };
  } catch {
    if (params.signal?.aborted) {
      return { ok: false, kind: "aborted", message: "Calendar insert cancelled" };
    }
    return timedOut
      ? { ok: false, kind: "timeout", message: "Calendar insert request timed out" }
      : { ok: false, kind: "network_error", message: "Network error during Calendar insert" };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onAbort);
  }
}

export async function getCalendarEventById(
  fetchFn: CalendarFetchLike,
  params: {
    readonly token: string;
    readonly calendarEventId: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }
): Promise<CalendarGetOutcome> {
  if (!CALENDAR_EVENT_ID_RE.test(params.calendarEventId)) {
    throw new Error("Invalid deterministic Calendar Event ID");
  }
  const endpoint = assertAllowedCalendarEndpoint(`${PRIMARY_EVENTS_URL}/${params.calendarEventId}`);
  if (params.signal?.aborted) {
    return { ok: false, kind: "aborted", message: "Calendar lookup cancelled" };
  }
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  params.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, normalizeCalendarTimeoutMs(params.timeoutMs));

  try {
    const response = await fetchFn(endpoint.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${params.token}` },
      redirect: "error",
      signal: controller.signal
    });
    if (response.status === 404) {
      return { ok: false, kind: "not_found", httpStatus: 404, message: "Calendar event not found" };
    }
    if (response.status === 401) {
      return { ok: false, kind: "unauthorized", httpStatus: 401, message: "Calendar API returned HTTP 401" };
    }
    if (!response.ok) {
      return { ok: false, kind: "http_error", httpStatus: response.status, message: `Calendar lookup returned HTTP ${response.status}` };
    }
    const parsed = parseFetchedEvent(await response.json());
    if (parsed === null) {
      return { ok: false, kind: "http_error", httpStatus: response.status, message: "Malformed Calendar event payload" };
    }
    return { ok: true, httpStatus: response.status, event: parsed };
  } catch {
    if (params.signal?.aborted) {
      return { ok: false, kind: "aborted", message: "Calendar lookup cancelled" };
    }
    return timedOut
      ? { ok: false, kind: "timeout", message: "Calendar lookup timed out" }
      : { ok: false, kind: "network_error", message: "Network error during Calendar lookup" };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onAbort);
  }
}
