import { isVerifiedAccountBinding, type AuthSessionRecord } from "../domain/account-binding.js";
import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint } from "../domain/endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "../domain/event-id.js";
import type { CalendarWriteFailureMeta } from "../domain/lifecycle.js";
import { CompleteEventDraftSchema, type CompleteEventDraft } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { DEFAULT_CALENDAR_RETRY_DELAY_MS, getCalendarEventById, runWithBoundedServerRetry, type CalendarHttpFailureKind } from "./calendar-http.js";
import { extractEventEtag, extractSafeHtmlLink, hashNormalizedTitle, verifyFetchedEventMatchesIntent } from "./event-matcher.js";
import { normalizeCalendarTimeoutMs, type CalendarFetchLike } from "./oauth-client.js";
import { makeWriteFailure, runWithSingleTokenRefresh, type CalendarWriteResult, type ReconcilerDeps, type TokenRefreshState } from "./reconciler.js";
import { buildCalendarTemplateUrl } from "./template-url.js";

const PRIMARY_EVENTS_URL = `${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/primary/events`;

export type CalendarDeleteResult =
  | { readonly ok: true; readonly calendarEventId: string; readonly deleted: true }
  | { readonly ok: false; readonly error: CalendarWriteFailureMeta; readonly message: string };

export interface ExpectedPreviousSnapshot { readonly previousTitle: string; readonly previousStartISO: string; readonly previousEndISO: string }

type HttpMutationOutcome =
  | { readonly ok: true; readonly httpStatus: number; readonly htmlLink: string | null; readonly etag: string | null }
  | { readonly ok: false; readonly kind: CalendarHttpFailureKind; readonly httpStatus?: number; readonly message: string };

function mapStatusFailure(method: "PATCH" | "DELETE", status: number): HttpMutationOutcome {
  if (status === 401) return { ok: false, kind: "unauthorized", httpStatus: 401, message: "Calendar API returned HTTP 401" };
  if (status === 403) return { ok: false, kind: "forbidden", httpStatus: 403, message: "Calendar API returned HTTP 403 (insufficient permissions)" };
  if (status === 404 || status === 410) return { ok: false, kind: "not_found", httpStatus: status, message: "Calendar event not found or deleted" };
  if (status === 409) return { ok: false, kind: "conflict", httpStatus: 409, message: "Calendar event conflict (HTTP 409)" };
  if (status === 412) return { ok: false, kind: "precondition_failed", httpStatus: 412, message: "Sự kiện trên Google Calendar đã bị chỉnh sửa bên ngoài (HTTP 412)." };
  if (status === 429) return { ok: false, kind: "rate_limited", httpStatus: 429, message: "Calendar API rate limit exceeded (HTTP 429)" };
  return { ok: false, kind: status >= 500 ? "server_error" : "http_error", httpStatus: status, message: `Calendar ${method} returned HTTP ${status}` };
}

async function runTimedEventHttp(
  fetchFn: CalendarFetchLike,
  params: { readonly calendarEventId: string; readonly method: "PATCH" | "DELETE"; readonly token: string; readonly ifMatchEtag?: string | null; readonly body?: string; readonly timeoutMs: number; readonly signal?: AbortSignal }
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
    const headers: Record<string, string> = { Authorization: `Bearer ${params.token}` };
    if (params.body !== undefined) headers["Content-Type"] = "application/json";
    if (params.ifMatchEtag) headers["If-Match"] = params.ifMatchEtag;
    const response = await fetchFn(endpoint.toString(), { method: params.method, headers, ...(params.body !== undefined ? { body: params.body } : {}), redirect: "error", signal: controller.signal });
    if (params.method === "DELETE" && (response.status === 404 || response.status === 410)) return { ok: true, httpStatus: response.status, htmlLink: null, etag: null };
    if (!response.ok) return mapStatusFailure(params.method, response.status);
    if (params.method === "DELETE") return { ok: true, httpStatus: response.status, htmlLink: null, etag: null };
    let payload: unknown = null;
    try { payload = await response.json(); } catch { payload = null; }
    return { ok: true, httpStatus: response.status, htmlLink: extractSafeHtmlLink(payload), etag: extractEventEtag(payload, response.headers?.get?.("etag")) };
  } catch {
    if (params.signal?.aborted) return { ok: false, kind: "aborted", message: `Calendar ${params.method} cancelled` };
    return timedOut ? { ok: false, kind: "timeout", message: `Calendar ${params.method} request timed out` } : { ok: false, kind: "network_error", message: `Network error during Calendar ${params.method}` };
  } finally { clearTimeout(timer); params.signal?.removeEventListener("abort", onAbort); }
}

export function patchCalendarEvent(fetchFn: CalendarFetchLike, params: { readonly token: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly ifMatchEtag?: string | null; readonly timeoutMs: number; readonly signal?: AbortSignal }): Promise<HttpMutationOutcome> {
  const body = JSON.stringify({ summary: params.draft.title, start: { dateTime: params.draft.startISO }, end: { dateTime: params.draft.endISO }, location: params.draft.location?.trim() ?? "" });
  return runTimedEventHttp(fetchFn, { calendarEventId: params.calendarEventId, method: "PATCH", token: params.token, ifMatchEtag: params.ifMatchEtag, body, timeoutMs: params.timeoutMs, signal: params.signal });
}

export function deleteCalendarEvent(fetchFn: CalendarFetchLike, params: { readonly token: string; readonly calendarEventId: string; readonly ifMatchEtag?: string | null; readonly timeoutMs: number; readonly signal?: AbortSignal }): Promise<HttpMutationOutcome> {
  return runTimedEventHttp(fetchFn, { calendarEventId: params.calendarEventId, method: "DELETE", token: params.token, ifMatchEtag: params.ifMatchEtag, timeoutMs: params.timeoutMs, signal: params.signal });
}

async function resolveVerifiedAuth(deps: ReconcilerDeps, opts: { readonly calendarEventId: string; readonly interactive?: boolean; readonly signal?: AbortSignal; readonly fallbackUrl: string | null }): Promise<{ readonly ok: true; readonly wipeGeneration: number; readonly session: AuthSessionRecord; readonly accountId: string; readonly tokenState: TokenRefreshState } | { readonly ok: false; readonly error: CalendarWriteFailureMeta; readonly message: string }> {
  let snapshot: { readonly session: AuthSessionRecord | null; readonly wipeGeneration: number };
  try { snapshot = await deps.ledger.readAuthAndGeneration(); }
  catch { return { ok: false, error: { kind: "calendar_write", code: "STORAGE_ISOLATION_UNAVAILABLE", retryable: true, writeOutcome: "not_dispatched", calendarEventId: opts.calendarEventId, fallbackTemplateUrl: opts.fallbackUrl, failedAt: deps.nowMs() }, message: "Storage barrier unavailable" }; }
  const { session, wipeGeneration } = snapshot;
  if (session === null || !isVerifiedAccountBinding(session.binding)) return { ok: false, error: { kind: "calendar_write", code: "UNVERIFIED_ACCOUNT", retryable: false, writeOutcome: "not_dispatched", calendarEventId: opts.calendarEventId, fallbackTemplateUrl: opts.fallbackUrl, failedAt: deps.nowMs() }, message: "Verified Google account binding required" };
  const accountId = session.binding.providerAccountId;
  if (deps.getProfileAccountId !== undefined) {
    let liveProfileId: string | null = null;
    try { liveProfileId = (await deps.getProfileAccountId(opts.signal))?.trim() || null; } catch { liveProfileId = null; }
    if (liveProfileId === null) return { ok: false, error: { kind: "calendar_write", code: "AUTH_REQUIRED", retryable: true, writeOutcome: "not_dispatched", calendarEventId: opts.calendarEventId, fallbackTemplateUrl: opts.fallbackUrl, failedAt: deps.nowMs() }, message: "Chrome profile identity unavailable" };
    if (liveProfileId !== accountId) return { ok: false, error: { kind: "calendar_write", code: "ACCOUNT_SWITCHED", retryable: false, writeOutcome: "not_dispatched", calendarEventId: opts.calendarEventId, fallbackTemplateUrl: opts.fallbackUrl, failedAt: deps.nowMs() }, message: "Chrome profile changed since authorization" };
  }
  const token = await deps.oauth.getToken(opts.interactive ?? false, accountId);
  if (token === null) return { ok: false, error: { kind: "calendar_write", code: "AUTH_REQUIRED", retryable: true, writeOutcome: "not_dispatched", calendarEventId: opts.calendarEventId, fallbackTemplateUrl: opts.fallbackUrl, failedAt: deps.nowMs() }, message: "Google Calendar authorization required" };
  return { ok: true, wipeGeneration, session, accountId, tokenState: { token, refreshed: false, accountId } };
}

async function toPreviousDigest(prev?: ExpectedPreviousSnapshot) {
  if (prev === undefined) return undefined;
  return { canonicalStartUtc: normalizeToCanonicalUtcInstant(prev.previousStartISO), canonicalEndUtc: normalizeToCanonicalUtcInstant(prev.previousEndISO), titleHash: await hashNormalizedTitle(prev.previousTitle) };
}

function mapCleanRestoreCode(kind: CalendarHttpFailureKind): { readonly code: CalendarWriteFailureMeta["code"]; readonly retryable: boolean } {
  if (kind === "precondition_failed") return { code: "PRECONDITION_FAILED", retryable: false };
  if (kind === "forbidden") return { code: "FORBIDDEN", retryable: false };
  if (kind === "rate_limited") return { code: "RATE_LIMITED", retryable: true };
  return { code: "AUTH_REQUIRED", retryable: true };
}

export async function executeCalendarUpdate(
  deps: ReconcilerDeps,
  input: { readonly suggestionId: string; readonly fingerprint: string; readonly calendarEventId: string; readonly draft: CompleteEventDraft; readonly expectedPrevious?: ExpectedPreviousSnapshot; readonly interactive?: boolean; readonly signal?: AbortSignal }
): Promise<CalendarWriteResult> {
  const draft = CompleteEventDraftSchema.parse(input.draft);
  if (!CALENDAR_EVENT_ID_RE.test(input.calendarEventId)) throw new Error("Invalid Calendar Event ID");
  const fallbackTemplateUrl = buildCalendarTemplateUrl(draft);
  const auth = await resolveVerifiedAuth(deps, { calendarEventId: input.calendarEventId, interactive: input.interactive, signal: input.signal, fallbackUrl: fallbackTemplateUrl });
  if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
  try {
    const targetIntent = { canonicalStartUtc: normalizeToCanonicalUtcInstant(draft.startISO), canonicalEndUtc: normalizeToCanonicalUtcInstant(draft.endISO), titleHash: await hashNormalizedTitle(draft.title) };
    const prep = await deps.ledger.prepareMutationBeforeCall({
      expectedGeneration: auth.wipeGeneration, currentSession: auth.session, calendarEventId: input.calendarEventId, operation: "update",
      suggestionId: input.suggestionId, fingerprint: input.fingerprint, targetIntent, expectedPrevious: await toPreviousDigest(input.expectedPrevious)
    });
    if (prep.action === "already_deleted") return makeWriteFailure("EVENT_PREVIOUSLY_CANCELLED", false, "not_dispatched", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Sự kiện cũ đã bị xóa trước đó — hãy chọn Tạo lịch mới.");
    if (prep.action === "stale_suggestion") return makeWriteFailure("PRECONDITION_FAILED", false, "not_dispatched", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Đề xuất đã cũ so với phiên bản sự kiện mới nhất đã lưu.");
    if (prep.action !== "proceed") return makeWriteFailure("ACCOUNT_SWITCHED", false, "not_dispatched", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Tài khoản hoặc phiên làm việc đã thay đổi.");

    const { outcome, retried } = await runWithBoundedServerRetry(
      () => runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) => patchCalendarEvent(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, draft, ifMatchEtag: prep.etag, timeoutMs: deps.timeoutMs, signal: input.signal })),
      { retryDelayMs: deps.retryDelayMs ?? DEFAULT_CALENDAR_RETRY_DELAY_MS, signal: input.signal }
    );
    const { pendingOperation: _op, previousSnapshot: _ps, ...cleanBase } = prep.entry;
    if (!outcome.ok && retried && outcome.kind === "precondition_failed") {
      const checkGet = await runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) => getCalendarEventById(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, timeoutMs: deps.timeoutMs, signal: input.signal }));
      if (checkGet.ok && (await verifyFetchedEventMatchesIntent(checkGet.event, prep.entry)).match) {
        const htmlLink = checkGet.event.htmlLink ?? prep.entry.htmlLink;
        const c = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, { ...cleanBase, state: "saved", etag: checkGet.event.etag, htmlLink, updatedAt: deps.nowMs() });
        return c.committed ? { ok: true, calendarEventId: input.calendarEventId, htmlLink, reconciled: true, deduplicated: false } : makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "External event updated; local session rotated");
      }
    }
    if (outcome.ok) {
      const htmlLink = outcome.htmlLink ?? prep.entry.htmlLink;
      const c = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, { ...cleanBase, state: "saved", etag: outcome.etag, htmlLink, updatedAt: deps.nowMs() });
      return c.committed ? { ok: true, calendarEventId: input.calendarEventId, htmlLink, reconciled: false, deduplicated: false } : makeWriteFailure("ACCOUNT_SWITCHED", false, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "External event updated; local session rotated");
    }
    if (outcome.kind === "not_found") {
      await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, { ...cleanBase, state: "deleted", etag: null, updatedAt: deps.nowMs() });
      return makeWriteFailure("EVENT_PREVIOUSLY_CANCELLED", false, "confirmed_not_created", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Sự kiện cũ không còn tồn tại trên Google Calendar — hãy chọn Tạo lịch mới.");
    }
    if (outcome.kind === "precondition_failed" || outcome.kind === "unauthorized" || outcome.kind === "forbidden" || outcome.kind === "rate_limited") {
      await deps.ledger.restoreOrCleanupMutationIfMatches(input.calendarEventId, auth.wipeGeneration, auth.session.authEpochId);
      const mapped = mapCleanRestoreCode(outcome.kind);
      return makeWriteFailure(mapped.code, mapped.retryable, "confirmed_not_created", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
    }
    if (outcome.kind === "conflict") return makeWriteFailure("PRECONDITION_FAILED", false, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
    const code = outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : "PROVIDER_ERROR";
    return makeWriteFailure(code, true, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), outcome.message);
  } catch { return makeWriteFailure("STORAGE_ISOLATION_UNAVAILABLE", true, "unknown_external_outcome", input.calendarEventId, fallbackTemplateUrl, deps.nowMs(), "Storage barrier or ledger operation failed"); }
}

export async function executeCalendarDelete(
  deps: ReconcilerDeps,
  input: { readonly calendarEventId: string; readonly expectedPrevious?: ExpectedPreviousSnapshot; readonly interactive?: boolean; readonly signal?: AbortSignal }
): Promise<CalendarDeleteResult> {
  if (!CALENDAR_EVENT_ID_RE.test(input.calendarEventId)) throw new Error("Invalid Calendar Event ID");
  const auth = await resolveVerifiedAuth(deps, { calendarEventId: input.calendarEventId, interactive: input.interactive, signal: input.signal, fallbackUrl: null });
  if (!auth.ok) return { ok: false, error: auth.error, message: auth.message };
  try {
    const prep = await deps.ledger.prepareMutationBeforeCall({
      expectedGeneration: auth.wipeGeneration, currentSession: auth.session, calendarEventId: input.calendarEventId,
      operation: "delete", expectedPrevious: await toPreviousDigest(input.expectedPrevious)
    });
    if (prep.action === "already_deleted") return { ok: true, calendarEventId: input.calendarEventId, deleted: true };
    if (prep.action === "stale_suggestion") return { ok: false, error: { kind: "calendar_write", code: "PRECONDITION_FAILED", retryable: false, writeOutcome: "not_dispatched", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: "Đề xuất xóa đã cũ so với phiên bản sự kiện mới nhất." };
    if (prep.action !== "proceed") return { ok: false, error: { kind: "calendar_write", code: "ACCOUNT_SWITCHED", retryable: false, writeOutcome: "not_dispatched", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: "Tài khoản hoặc phiên làm việc đã thay đổi." };

    const { outcome, retried } = await runWithBoundedServerRetry(
      () => runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) => deleteCalendarEvent(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, ifMatchEtag: prep.etag, timeoutMs: deps.timeoutMs, signal: input.signal })),
      { retryDelayMs: deps.retryDelayMs ?? DEFAULT_CALENDAR_RETRY_DELAY_MS, signal: input.signal }
    );
    const { pendingOperation: _op, previousSnapshot: _ps, ...cleanBase } = prep.entry;
    if (!outcome.ok && retried && outcome.kind === "precondition_failed") {
      const checkGet = await runWithSingleTokenRefresh(deps.oauth, auth.tokenState, (t) => getCalendarEventById(deps.fetchFn, { token: t, calendarEventId: input.calendarEventId, timeoutMs: deps.timeoutMs, signal: input.signal }));
      if ((!checkGet.ok && checkGet.kind === "not_found") || (checkGet.ok && checkGet.event.status.toLowerCase() === "cancelled")) {
        const c = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, { ...cleanBase, state: "deleted", etag: null, updatedAt: deps.nowMs() });
        return c.committed ? { ok: true, calendarEventId: input.calendarEventId, deleted: true } : { ok: false, error: { kind: "calendar_write", code: "ACCOUNT_SWITCHED", retryable: false, writeOutcome: "unknown_external_outcome", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: "External event deleted; local session rotated" };
      }
    }
    if (outcome.ok) {
      const c = await deps.ledger.commitOutcomeIfEpochAndGenerationMatch(auth.wipeGeneration, auth.session.authEpochId, { ...cleanBase, state: "deleted", etag: null, updatedAt: deps.nowMs() });
      return c.committed ? { ok: true, calendarEventId: input.calendarEventId, deleted: true } : { ok: false, error: { kind: "calendar_write", code: "ACCOUNT_SWITCHED", retryable: false, writeOutcome: "unknown_external_outcome", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: "External event deleted; local session rotated" };
    }
    if (outcome.kind === "precondition_failed" || outcome.kind === "unauthorized" || outcome.kind === "forbidden" || outcome.kind === "rate_limited") {
      await deps.ledger.restoreOrCleanupMutationIfMatches(input.calendarEventId, auth.wipeGeneration, auth.session.authEpochId);
      const mapped = mapCleanRestoreCode(outcome.kind);
      return { ok: false, error: { kind: "calendar_write", code: mapped.code, retryable: mapped.retryable, writeOutcome: "confirmed_not_created", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: outcome.message };
    }
    const code = outcome.kind === "network_error" || outcome.kind === "timeout" || outcome.kind === "aborted" ? "NETWORK_LOST" : outcome.kind === "conflict" ? "PRECONDITION_FAILED" : "PROVIDER_ERROR";
    return { ok: false, error: { kind: "calendar_write", code, retryable: outcome.kind !== "conflict", writeOutcome: "unknown_external_outcome", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: outcome.message };
  } catch { return { ok: false, error: { kind: "calendar_write", code: "STORAGE_ISOLATION_UNAVAILABLE", retryable: true, writeOutcome: "unknown_external_outcome", calendarEventId: input.calendarEventId, fallbackTemplateUrl: null, failedAt: deps.nowMs() }, message: "Storage barrier or ledger operation failed" }; }
}
