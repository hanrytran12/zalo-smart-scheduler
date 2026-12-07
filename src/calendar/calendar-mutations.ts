import { isVerifiedAccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint } from "../domain/endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "../domain/event-id.js";
import type { CalendarWriteFailureMeta } from "../domain/lifecycle.js";
import { CompleteEventDraftSchema, type CompleteEventDraft } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { extractSafeHtmlLink, hashNormalizedTitle } from "./event-matcher.js";
import { normalizeCalendarTimeoutMs, type CalendarFetchLike } from "./oauth-client.js";
import { makeWriteFailure, runWithSingleTokenRefresh, type CalendarWriteResult, type ReconcilerDeps, type TokenRefreshState } from "./reconciler.js";
import { buildCalendarTemplateUrl } from "./template-url.js";
import { isSameVerifiedAccountCalendar } from "./write-ledger.js";

const PRIMARY_EVENTS_URL = `${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/primary/events`;

export type CalendarDeleteResult =
  | { readonly ok: true; readonly calendarEventId: string; readonly deleted: true }
  | { readonly ok: false; readonly error: CalendarWriteFailureMeta; readonly message: string };

type HttpMutationOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly htmlLink: string | null }
  | { readonly ok: false; readonly kind: "not_found" | "unauthorized" | "http_error" | "timeout" | "aborted" | "network_error"; readonly httpStatus?: number; readonly message: string };

async function runTimedEventHttp(
  fetchFn: CalendarFetchLike,
  params: { readonly calendarEventId: string; readonly method: "PATCH" | "DELETE"; readonly token: string; readonly body?: string; readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<HttpMutationOutcome> {
  if (!CALENDAR_EVENT_ID_RE.test(params.calendarEventId)) throw new Error("Invalid deterministic Calendar Event ID");
  const endpoint = assertAllowedCalendarEndpoint(`${PRIMARY_EVENTS_URL}/${params.calendarEventId}`);
  if (params.signal?.aborted) return { ok: false, kind: "aborted", message: `Calendar ${params.method} cancelled` };
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = (): void => controller.abort();
  params.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, normalizeCalendarTimeoutMs(params.timeoutMs));
  try {
    const response = await fetchFn(endpoint.toString(), {
      method: params.method,
      headers: { Authorization: `Bearer ${params.token}`, ...(params.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(params.body !== undefined ? { body: params.body } : {}),
      redirect: "error",
      signal: controller.signal
    });
    if (params.method === "DELETE" && (response.status === 404 || response.status === 410)) return { ok: true, httpStatus: response.status, htmlLink: null };
    if (response.status === 404 || response.status === 410) return { ok: false, kind: "not_found", httpStatus: response.status, message: "Calendar event not found or deleted" };
    if (response.status === 401) return { ok: false, kind: "unauthorized", httpStatus: 401, message: "Calendar API returned HTTP 401" };
    if (!response.ok) return { ok: false, kind: "http_error", httpStatus: response.status, message: `Calendar ${params.method} returned HTTP ${response.status}` };
    if (params.method === "DELETE") return { ok: true, httpStatus: response.status, htmlLink: null };
    let payload: unknown = null;
    try { payload = await response.json(); } catch { payload = null; }
    return { ok: true, httpStatus: response.status, htmlLink: extractSafeHtmlLink(payload) };
  } catch {
    if (params.signal?.aborted) return { ok: false, kind: "aborted", message: `Calendar ${params.method} cancelled` };
    return timedOut
      ? { ok: false, kind: "timeout", message: `Calendar ${params.method} request timed out` }
      : { ok: false, kind: "network_error", message: `Network error during Calendar ${params.method}` };
  } finally {
    clearTimeout(timer);
    params.signal?.removeEventListener("abort", onAbort);
  }
}

export function patchCalendarEvent(
  fetchFn: CalendarFetchLike,
  params: { readonly token: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<HttpMutationOutcome> {
  const body = JSON.stringify({
    summary: params.draft.title,
    start: { dateTime: params.draft.startISO },
    end: { dateTime: params.draft.endISO },
    location: params.draft.location?.trim() ?? ""
  });
  return runTimedEventHttp(fetchFn, { calendarEventId: params.calendarEventId, method: "PATCH", token: params.token, body, timeoutMs: params.timeoutMs, signal: params.signal });
}

export function deleteCalendarEvent(
  fetchFn: CalendarFetchLike,
  params: { readonly token: string; readonly calendarEventId: string; readonly timeoutMs: number; readonly signal?: AbortSignal }
): Promise<HttpMutationOutcome> {
  return runTimedEventHttp(fetchFn, { calendarEventId: params.calendarEventId, method: "DELETE", token: params.token, timeoutMs: params.timeoutMs, signal: params.signal });
}

type VerifiedAuth =
  | { readonly ok: true; readonly wipeGeneration: number; readonly session: AuthSessionRecord; readonly accountId: string; readonly tokenState: TokenRefreshState }
  | { readonly ok: false; readonly error: CalendarWriteFailureMeta; readonly message: string };

function makeMutationError(
  code: CalendarWriteFailureMeta["code"], retryable: boolean, writeOutcome: CalendarWriteFailureMeta["writeOutcome"],
  calendarEventId: string, fallbackTemplateUrl: string | null, failedAt: number
): CalendarWriteFailureMeta {
  return { kind: "calendar_write", code, retryable, writeOutcome, calendarEventId, fallbackTemplateUrl, failedAt };
}

async function resolveVerifiedAuth(
  deps: ReconcilerDeps,
  opts: { readonly calendarEventId: string; readonly interactive?: boolean; readonly signal?: AbortSignal; readonly fallbackUrl: string | null }
): Promise<VerifiedAuth> {
  let snapshot: { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number };
  try { snapshot = await deps.ledger.readAuthAndGeneration(); }
  catch { return { ok: false, error: makeMutationError("STORAGE_ISOLATION_UNAVAILABLE", true, "not_dispatched", opts.calendarEventId, opts.fallbackUrl, deps.nowMs()), message: "Storage barrier unavailable" }; }
  const { session, wipeGeneration } = snapshot;
  if (session === null || !isVerifiedAccountBinding(session.binding)) {
    return { ok: false, error: makeMutationError("UNVERIFIED_ACCOUNT", false, "not_dispatched", opts.calendarEventId, opts.fallbackUrl, deps.nowMs()), message: "Verified Google account binding required" };
  }
  const accountId = session.binding.providerAccountId;
  if (deps.getProfileAccountId !== undefined) {
    let liveProfileId: string | null = null;
    try { liveProfileId = (await deps.getProfileAccountId(opts.signal))?.trim() || null; } catch { liveProfileId = null; }
    if (liveProfileId === null) return { ok: false, error: makeMutationError("AUTH_REQUIRED", true, "not_dispatched", opts.calendarEventId, opts.fallbackUrl, deps.nowMs()), message: "Chrome profile identity unavailable" };
    if (liveProfileId !== accountId) return { ok: false, error: makeMutationError("ACCOUNT_SWITCHED", false, "not_dispatched", opts.calendarEventId, opts.fallbackUrl, deps.nowMs()), message: "Chrome profile changed since authorization" };
  }
  const token = await deps.oauth.getToken(opts.interactive ?? false, accountId);
  if (token === null) return { ok: false, error: makeMutationError("AUTH_REQUIRED", true, "not_dispatched", opts.calendarEventId, opts.fallbackUrl, deps.nowMs()), message: "Google Calendar authorization required" };
  return { ok: true, wipeGeneration, session, accountId, tokenState: { token, refreshed: false, accountId } };
}

export async function executeCalendarUpdate(
  deps: ReconcilerDeps,
  input: { readonly suggestionId: string; readonly fingerprint: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly interactive?: boolean; readonly signal?: AbortSignal }
): Promise<CalendarWriteResult> {
  const draft = CompleteEventDraftSchema.parse(input.draft);
  if (!CALENDAR_EVENT_ID_RE.test(input.calendarEventId)) throw new Error("Invalid Calendar Event ID");
  const fallbackTemplateUrl = buildCalendarTemplateUrl(draft);
  const auth = await resolveVerifiedAuth(deps, { calendarEventId: input.calendarEventId, interactive: input.interactive, signal: input.signal, fallbackUrl: fallbackTemplateUrl });
  if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
  try {
    const outcome = await runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) =>
      patchCalendarEvent(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, draft, timeoutMs: deps.timeoutMs, signal: input.signal })
    );
    if (!outcome.ok) {
      if (outcome.kind === "not_found") return makeWriteFailure("EVENT_PREVIOUSLY_CANCELLED", false, "confirmed_not_created", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Sự kiện cũ không còn tồn tại trên Google Calendar — hãy chọn Tạo lịch mới.");
      if (outcome.kind === "unauthorized") return makeWriteFailure("AUTH_REQUIRED", true, "confirmed_not_created", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
      const code = outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : "PROVIDER_ERROR";
      return makeWriteFailure(code, true, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
    }
    const existing = await deps.ledger.readEntry(input.calendarEventId).catch(() => null);
    let savedHtmlLink = outcome.htmlLink ?? existing?.htmlLink ?? null;
    if (existing !== null && isSameVerifiedAccountCalendar(existing.accountScope, auth.session)) {
      const committed = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, {
        ...existing, suggestionId: input.suggestionId, fingerprint: input.fingerprint, state: "saved",
        canonicalStartUtc: normalizeToCanonicalUtcInstant(draft.startISO), canonicalEndUtc: normalizeToCanonicalUtcInstant(draft.endISO),
        titleHash: await hashNormalizedTitle(draft.title), htmlLink: savedHtmlLink, updatedAt: deps.nowMs()
      });
      if (!committed.committed) return makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "External event updated; local session rotated");
    }
    return { ok: true, calendarEventId: input.calendarEventId, htmlLink: savedHtmlLink, reconciled: false, deduplicated: false };
  } catch {
    return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Storage barrier or ledger operation failed");
  }
}

export async function executeCalendarDelete(
  deps: ReconcilerDeps,
  input: { readonly calendarEventId: string; readonly interactive?: boolean; readonly signal?: AbortSignal }
): Promise<CalendarDeleteResult> {
  if (!CALENDAR_EVENT_ID_RE.test(input.calendarEventId)) throw new Error("Invalid Calendar Event ID");
  const auth = await resolveVerifiedAuth(deps, { calendarEventId: input.calendarEventId, interactive: input.interactive, signal: input.signal, fallbackUrl: null });
  if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
  const outcome = await runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) =>
    deleteCalendarEvent(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, timeoutMs: deps.timeoutMs, signal: input.signal })
  );
  if (outcome.ok) return { ok: true, calendarEventId: input.calendarEventId, deleted: true };
  const code = outcome.kind === "unauthorized" ? "AUTH_REQUIRED" : outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : "PROVIDER_ERROR";
  return {
    ok: false,
    error: { kind: "calendar_write", code, retryable: true, writeOutcome: outcome.kind === "unauthorized" ? "confirmed_not_created" : "unknown_external_outcome", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() },
    message: outcome.message
  };
}
