import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint } from "../domain/endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "../domain/event-id.js";
import type { CompleteEventDraft } from "../domain/schemas.js";
import { extractEventEtag, extractSafeHtmlLink, parseFetchedEvent, type FetchedCalendarEvent } from "./event-matcher.js";
import { normalizeCalendarTimeoutMs, type CalendarFetchLike, type CalendarOAuthClient } from "./oauth-client.js";

const PRIMARY_EVENTS_URL = `${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/primary/events`;
export const DEFAULT_CALENDAR_RETRY_DELAY_MS = 200;

export interface TokenRefreshState { token: string; refreshed: boolean; accountId: string }

export async function runWithSingleTokenRefresh<T extends { readonly ok: boolean; readonly kind?: string }>(
  oauth: CalendarOAuthClient, tokenState: TokenRefreshState, op: (token: string) => Promise<T>
): Promise<T> {
  const first = await op(tokenState.token);
  if (first.ok || first.kind !== "unauthorized" || tokenState.refreshed) return first;
  tokenState.refreshed = true;
  const refreshed = await oauth.refreshTokenOnce(tokenState.token, tokenState.accountId);
  if (refreshed === null) return first;
  tokenState.token = refreshed;
  return op(refreshed);
}

export type CalendarHttpFailureKind =
  | "not_found" | "conflict" | "precondition_failed" | "unauthorized" | "forbidden"
  | "rate_limited" | "server_error" | "http_error" | "timeout" | "aborted" | "network_error";

export type CalendarInsertOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly htmlLink: string | null; readonly etag: string | null }
  | { readonly ok: false; readonly kind: Exclude<CalendarHttpFailureKind, "not_found" | "precondition_failed">; readonly httpStatus?: number; readonly message: string };

export type CalendarGetOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly event: FetchedCalendarEvent }
  | { readonly ok: false; readonly kind: Exclude<CalendarHttpFailureKind, "conflict" | "precondition_failed">; readonly httpStatus?: number; readonly message: string };

function waitAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  const clamped = Math.min(1_500, Math.max(0, Math.floor(ms)));
  if (clamped === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(true); }, clamped);
    const onAbort = (): void => { clearTimeout(timer); resolve(false); };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runWithBoundedServerRetry<T extends { readonly ok: boolean; readonly kind?: string }>(
  op: () => Promise<T>,
  opts: { readonly retryDelayMs?: number; readonly signal?: AbortSignal }
): Promise<{ readonly outcome: T; readonly retried: boolean }> {
  const first = await op();
  if (first.ok || first.kind !== "server_error" || opts.signal?.aborted) return { outcome: first, retried: false };
  const waited = await waitAbortable(opts.retryDelayMs ?? DEFAULT_CALENDAR_RETRY_DELAY_MS, opts.signal);
  if (!waited) return { outcome: first, retried: false };
  return { outcome: await op(), retried: true };
}

function classifyHttpError(status: number, label: string): { readonly kind: CalendarHttpFailureKind; readonly message: string } {
  if (status === 401) return { kind: "unauthorized", message: "Calendar API returned HTTP 401" };
  if (status === 403) return { kind: "forbidden", message: "Calendar API returned HTTP 403 (insufficient permissions)" };
  if (status === 404 || status === 410) return { kind: "not_found", message: "Calendar event not found or deleted" };
  if (status === 409) return { kind: "conflict", message: "Calendar event conflict (HTTP 409)" };
  if (status === 412) return { kind: "precondition_failed", message: "Calendar event modified externally (HTTP 412)" };
  if (status === 429) return { kind: "rate_limited", message: "Calendar API rate limit exceeded (HTTP 429)" };
  if (status >= 500) return { kind: "server_error", message: `${label} returned HTTP ${status}` };
  return { kind: "http_error", message: `${label} returned HTTP ${status}` };
}

export async function insertCalendarEvent(
  fetchFn: CalendarFetchLike,
  params: { readonly token: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<CalendarInsertOutcome> {
  if (!CALENDAR_EVENT_ID_RE.test(params.calendarEventId)) throw new Error("Invalid deterministic Calendar Event ID");
  const endpoint = assertAllowedCalendarEndpoint(PRIMARY_EVENTS_URL);
  if (params.signal?.aborted) return { ok: false, kind: "aborted", message: "Calendar insert cancelled" };
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  params.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, normalizeCalendarTimeoutMs(params.timeoutMs));
  try {
    const trimmedLocation = params.draft.location?.trim() ?? "";
    const body = { id: params.calendarEventId, summary: params.draft.title, start: { dateTime: params.draft.startISO }, end: { dateTime: params.draft.endISO }, ...(trimmedLocation.length > 0 ? { location: trimmedLocation } : {}) };
    const response = await fetchFn(endpoint.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${params.token}` },
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal
    });
    if (!response.ok) {
      const err = classifyHttpError(response.status, "Calendar API");
      const kind = err.kind === "not_found" || err.kind === "precondition_failed" ? "http_error" : err.kind;
      return { ok: false, kind, httpStatus: response.status, message: err.message };
    }
    let payload: unknown = null;
    try { payload = await response.json(); } catch { payload = null; }
    return { ok: true, httpStatus: response.status, htmlLink: extractSafeHtmlLink(payload), etag: extractEventEtag(payload, response.headers?.get?.("etag")) };
  } catch {
    if (params.signal?.aborted) return { ok: false, kind: "aborted", message: "Calendar insert cancelled" };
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
  params: { readonly token: string; readonly calendarEventId: string; readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<CalendarGetOutcome> {
  if (!CALENDAR_EVENT_ID_RE.test(params.calendarEventId)) throw new Error("Invalid deterministic Calendar Event ID");
  const endpoint = assertAllowedCalendarEndpoint(`${PRIMARY_EVENTS_URL}/${params.calendarEventId}`);
  if (params.signal?.aborted) return { ok: false, kind: "aborted", message: "Calendar lookup cancelled" };
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  params.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, normalizeCalendarTimeoutMs(params.timeoutMs));
  try {
    const response = await fetchFn(endpoint.toString(), { method: "GET", headers: { Authorization: `Bearer ${params.token}` }, redirect: "error", signal: controller.signal });
    if (!response.ok) {
      const err = classifyHttpError(response.status, "Calendar lookup");
      const kind = err.kind === "conflict" || err.kind === "precondition_failed" ? "http_error" : err.kind;
      return { ok: false, kind, httpStatus: response.status, message: err.message };
    }
    const parsed = parseFetchedEvent(await response.json(), response.headers?.get?.("etag"));
    if (parsed === null) return { ok: false, kind: "http_error", httpStatus: response.status, message: "Malformed Calendar event payload" };
    return { ok: true, httpStatus: response.status, event: parsed };
  } catch {
    if (params.signal?.aborted) return { ok: false, kind: "aborted", message: "Calendar lookup cancelled" };
    return timedOut
      ? { ok: false, kind: "timeout", message: "Calendar lookup timed out" }
      : { ok: false, kind: "network_error", message: "Network error during Calendar lookup" };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onAbort);
  }
}
