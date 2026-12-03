import type { AccountBinding } from "../domain/account-binding.js";
import { APPROVED_HOST_ORIGINS, assertAllowedCalendarEndpoint } from "../domain/endpoint-allowlist.js";
import { normalizeCalendarTimeoutMs, type CalendarFetchLike } from "./oauth-client.js";

const PRIMARY_EVENTS_PROBE_URL = `${APPROVED_HOST_ORIGINS.googleCalendarApi}/calendar/v3/calendars/primary/events?maxResults=1`;
const MAX_VERIFIED_ACCOUNT_ID_LEN = 128;

/**
 * Optional provider identity verifier.
 * Per Rev 3.1 Section 3A, event creator/organizer emails and calendar summaries are NOT
 * guaranteed account identity; callers may only return a verified account ID from a trusted
 * account identity source without silently widening OAuth scopes.
 */
export interface AccountIdentityProbe {
  resolveVerifiedAccountId(token: string, signal?: AbortSignal): Promise<string | null>;
}

export interface ResolveAccountBindingInput {
  readonly token: string;
  readonly nowMs: number;
  readonly fetchFn: CalendarFetchLike;
  readonly identityProbe?: AccountIdentityProbe;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface ResolveAccountBindingResult {
  readonly ok: boolean;
  readonly httpStatus?: number;
  readonly binding: AccountBinding;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function resolveAccountBinding(
  input: ResolveAccountBindingInput
): Promise<ResolveAccountBindingResult> {
  const endpoint = assertAllowedCalendarEndpoint(PRIMARY_EVENTS_PROBE_URL);
  if (input.signal?.aborted) {
    return {
      ok: false,
      binding: { status: "unverified", calendarId: "primary", reason: "identity_lookup_failed" }
    };
  }

  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  input.signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), normalizeCalendarTimeoutMs(input.timeoutMs));

  let isCalendarEmpty = true;
  let httpStatus: number | undefined;
  try {
    const response = await input.fetchFn(endpoint.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${input.token}` },
      redirect: "error",
      signal: controller.signal
    });
    httpStatus = response.status;
    if (!response.ok) {
      return {
        ok: false,
        httpStatus,
        binding: { status: "unverified", calendarId: "primary", reason: "identity_lookup_failed" }
      };
    }
    const payload: unknown = await response.json();
    const items = isRecord(payload) && Array.isArray(payload.items) ? payload.items : [];
    isCalendarEmpty = items.length === 0;
  } catch {
    return {
      ok: false,
      httpStatus,
      binding: { status: "unverified", calendarId: "primary", reason: "identity_lookup_failed" }
    };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onAbort);
  }

  // Never derive verified account identity from items[0].creator.email, organizer.email, or summary.
  if (input.identityProbe !== undefined) {
    try {
      const verifiedId = await input.identityProbe.resolveVerifiedAccountId(input.token, input.signal);
      if (typeof verifiedId === "string" && verifiedId.trim().length > 0 && verifiedId.trim().length <= MAX_VERIFIED_ACCOUNT_ID_LEN) {
        return {
          ok: true,
          httpStatus,
          binding: {
            status: "verified",
            providerAccountId: verifiedId.trim(),
            calendarId: "primary",
            boundAt: input.nowMs
          }
        };
      }
    } catch {
      return {
        ok: false,
        httpStatus,
        binding: { status: "unverified", calendarId: "primary", reason: "identity_lookup_failed" }
      };
    }
  }

  return {
    ok: false,
    httpStatus,
    binding: {
      status: "unverified",
      calendarId: "primary",
      reason: isCalendarEmpty ? "empty_calendar_unverified" : "scope_insufficient"
    }
  };
}
