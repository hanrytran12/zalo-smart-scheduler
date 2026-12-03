import { APPROVED_HOST_ORIGINS, assertAllowedOAuthRevokeEndpoint } from "../domain/endpoint-allowlist.js";

export const REQUIRED_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned";
export const DEFAULT_CALENDAR_TIMEOUT_MS = 8_000;
export const MIN_CALENDAR_TIMEOUT_MS = 50;
export const MAX_CALENDAR_TIMEOUT_MS = 8_000;

const OAUTH_REVOKE_URL = `${APPROVED_HOST_ORIGINS.googleOAuthRevoke}/revoke`;

export type CalendarFetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ChromeIdentityPort {
  getAuthToken(details: { readonly interactive: boolean; readonly accountId?: string }): Promise<string | null>;
  removeCachedAuthToken(details: { readonly token: string }): Promise<void>;
}

export interface RevokeTokenResult {
  readonly cachedRemoved: boolean;
  readonly remoteRevoked: boolean;
  readonly httpStatus?: number;
}

export function normalizeCalendarTimeoutMs(raw?: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return DEFAULT_CALENDAR_TIMEOUT_MS;
  }
  return Math.min(MAX_CALENDAR_TIMEOUT_MS, Math.max(MIN_CALENDAR_TIMEOUT_MS, Math.floor(raw)));
}

export class CalendarOAuthClient {
  private readonly identity: ChromeIdentityPort;
  private readonly fetchFn: CalendarFetchLike;
  private readonly revokeTimeoutMs: number;

  constructor(deps: {
    readonly identity: ChromeIdentityPort;
    readonly fetchFn?: CalendarFetchLike;
    readonly revokeTimeoutMs?: number;
  }) {
    this.identity = deps.identity;
    this.fetchFn = deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init));
    this.revokeTimeoutMs = normalizeCalendarTimeoutMs(deps.revokeTimeoutMs);
  }

  async getToken(interactive: boolean, accountId?: string): Promise<string | null> {
    try {
      const token = await this.identity.getAuthToken({ interactive, accountId });
      if (typeof token !== "string" || token.trim().length === 0) {
        return null;
      }
      return token.trim();
    } catch {
      return null;
    }
  }

  async refreshTokenOnce(staleToken: string, accountId?: string): Promise<string | null> {
    try {
      await this.identity.removeCachedAuthToken({ token: staleToken });
    } catch {
      // Proceed to silent token fetch even if cache removal throws.
    }
    return this.getToken(false, accountId);
  }

  async revokeToken(token: string | null, signal?: AbortSignal): Promise<RevokeTokenResult> {
    if (token === null || token.trim().length === 0) {
      return { cachedRemoved: false, remoteRevoked: false };
    }
    const cleanToken = token.trim();
    let cachedRemoved = false;
    try {
      await this.identity.removeCachedAuthToken({ token: cleanToken });
      cachedRemoved = true;
    } catch {
      cachedRemoved = false;
    }

    const endpoint = assertAllowedOAuthRevokeEndpoint(OAUTH_REVOKE_URL);
    if (signal?.aborted) {
      return { cachedRemoved, remoteRevoked: false };
    }

    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.revokeTimeoutMs);

    try {
      const response = await this.fetchFn(endpoint.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: cleanToken }).toString(),
        redirect: "error",
        signal: controller.signal
      });
      return { cachedRemoved, remoteRevoked: response.ok, httpStatus: response.status };
    } catch {
      return { cachedRemoved, remoteRevoked: false };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
