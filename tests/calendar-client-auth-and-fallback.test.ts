import { describe, expect, it, vi } from "vitest";
import { resolveAccountBinding } from "../src/calendar/account-resolver.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import { REQUIRED_CALENDAR_SCOPE, type CalendarFetchLike, type ChromeIdentityPort } from "../src/calendar/oauth-client.js";
import { buildCalendarTemplateUrl } from "../src/calendar/template-url.js";
import { isAllowedCalendarLinkUrl } from "../src/domain/endpoint-allowlist.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS } from "../src/domain/storage-schemas.js";

const SAMPLE_DRAFT: CompleteEventDraft = {
  title: "Họp dự án Zalo",
  startISO: "2026-12-05T15:30:00+07:00",
  endISO: "2026-12-05T16:30:00+07:00",
  location: "Phòng họp A1",
  sourceSnippet: "Mai 15h30 họp dự án Zalo tại Phòng họp A1",
  missingFields: []
};

const makeBarrier = (): TrustedStorageBarrier => new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
const makeLocks = (): OrderedLockCoordinator => new OrderedLockCoordinator(createInMemoryLockManager());

describe("calendar-client: Template URL, OAuth, Account Binding, and Disconnect", () => {
  it("builds canonical UTC Google Calendar Template URL with encoded Vietnamese fields", () => {
    const urlStr = buildCalendarTemplateUrl(SAMPLE_DRAFT);
    expect(isAllowedCalendarLinkUrl(urlStr)).toBe(true);
    const parsed = new URL(urlStr);
    expect(parsed.origin).toBe("https://calendar.google.com");
    expect(parsed.pathname).toBe("/calendar/render");
    expect(parsed.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed.searchParams.get("text")).toBe("Họp dự án Zalo");
    expect(parsed.searchParams.get("dates")).toBe("20261205T083000Z/20261205T093000Z");
    expect(parsed.searchParams.get("location")).toBe("Phòng họp A1");
    expect(new URL(buildCalendarTemplateUrl({ ...SAMPLE_DRAFT, location: null })).searchParams.has("location")).toBe(false);
  });

  it("refuses to treat creator/organizer email or summary as verified account identity and fails closed", async () => {
    const fetchWithEvents: CalendarFetchLike = async () =>
      new Response(JSON.stringify({
        summary: "alice@example.com",
        items: [{ id: "ev1", creator: { email: "alice@example.com" }, organizer: { email: "bob@example.com" } }]
      }), { status: 200 });
    const nonEmpty = await resolveAccountBinding({ token: "tok-1", nowMs: 1_000, fetchFn: fetchWithEvents });
    expect(nonEmpty.ok).toBe(false);
    expect(nonEmpty.binding).toEqual({ status: "unverified", calendarId: "primary", reason: "scope_insufficient" });

    const fetchEmpty: CalendarFetchLike = async () => new Response(JSON.stringify({ items: [] }), { status: 200 });
    const emptyRes = await resolveAccountBinding({ token: "tok-1", nowMs: 1_000, fetchFn: fetchEmpty });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.binding).toEqual({ status: "unverified", calendarId: "primary", reason: "empty_calendar_unverified" });

    const local = createInMemoryStorageArea();
    const fetchSpy = vi.fn<CalendarFetchLike>(fetchEmpty);
    const identity: ChromeIdentityPort = { getAuthToken: async () => "tok-unverified", removeCachedAuthToken: async () => undefined };
    const client = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity, fetchFn: fetchSpy });
    const connected = await client.connect("epoch-unverified", true);
    expect(connected.connected).toBe(false);
    expect(connected.binding.status).toBe("unverified");

    const write = await client.createEventIdempotent({ suggestionId: "sug-1", fingerprint: "fp-1", draft: SAMPLE_DRAFT });
    expect(write.ok).toBe(false);
    if (!write.ok) {
      expect(write.error.code).toBe("UNVERIFIED_ACCOUNT");
      expect(write.error.writeOutcome).toBe("not_dispatched");
      expect(write.error.fallbackTemplateUrl).toContain("dates=20261205T083000Z%2F20261205T093000Z");
    }
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("performs at most 1 silent refresh on HTTP 401, succeeds on fresh token, and falls back to UTC Template URL on double 401 without token leaks", async () => {
    expect(REQUIRED_CALENDAR_SCOPE).toBe("https://www.googleapis.com/auth/calendar.events.owned");
    const local = createInMemoryStorageArea();
    let tokenStep = 0;
    let freshSucceeds = true;
    const removedTokens: string[] = [];
    const identity: ChromeIdentityPort = {
      getAuthToken: async () => (++tokenStep === 1 ? "secret-token-stale" : "secret-token-fresh"),
      removeCachedAuthToken: async ({ token }) => { removedTokens.push(token); }
    };
    const postCalls: string[] = [];
    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (init.method === "GET" && url.includes("maxResults=1")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      postCalls.push(url);
      const auth = (init.headers as Record<string, string>)["Authorization"];
      if (auth === "Bearer secret-token-fresh" && freshSucceeds) {
        return new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=refreshed" }), { status: 200 });
      }
      return new Response("Unauthorized", { status: 401 });
    };

    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity,
      identityProbe: { resolveVerifiedAccountId: async () => "google-acct-A" }, fetchFn
    });
    expect((await client.connect("epoch-1", true)).connected).toBe(true);

    tokenStep = 0;
    const okRetry = await client.createEventIdempotent({ suggestionId: "sug-ok", fingerprint: "fp-ok", draft: SAMPLE_DRAFT });
    expect(okRetry.ok).toBe(true);
    if (okRetry.ok) {
      expect(okRetry.htmlLink).toBe("https://calendar.google.com/calendar/event?eid=refreshed");
    }

    freshSucceeds = false;
    tokenStep = 0;
    postCalls.length = 0;
    const failRetry = await client.createEventIdempotent({ suggestionId: "sug-401", fingerprint: "fp-401", draft: { ...SAMPLE_DRAFT, title: "Lịch 401" } });
    expect(failRetry.ok).toBe(false);
    if (!failRetry.ok) {
      expect(failRetry.error.code).toBe("AUTH_REQUIRED");
      expect(failRetry.error.writeOutcome).toBe("confirmed_not_created");
      expect(failRetry.error.fallbackTemplateUrl).toContain("https://calendar.google.com/calendar/render?");
      expect(failRetry.message).not.toContain("secret-token-");
    }
    expect(postCalls).toHaveLength(2);
    expect(removedTokens).toEqual(["secret-token-stale", "secret-token-stale"]);
  });

  it("revokes OAuth token via POST body without query params, rotates authEpochId, and abandons saving entries on disconnect", async () => {
    const local = createInMemoryStorageArea();
    const removedTokens: string[] = [];
    const revokedCalls: Array<{ url: string; method?: string; body?: BodyInit | null; redirect?: RequestRedirect }> = [];
    const identity: ChromeIdentityPort = {
      getAuthToken: async () => "tok-revoke-secret",
      removeCachedAuthToken: async ({ token }) => { removedTokens.push(token); }
    };
    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("/revoke")) {
        revokedCalls.push({ url, method: init.method, body: init.body, redirect: init.redirect });
        return new Response("", { status: 200 });
      }
      if (url.includes("maxResults=1")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      throw new Error("Simulated network drop");
    };

    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity,
      identityProbe: { resolveVerifiedAccountId: async () => "google-acct-A" }, fetchFn
    });
    await client.connect("epoch-1", true);
    await client.createEventIdempotent({ suggestionId: "sug-net", fingerprint: "fp-net", draft: SAMPLE_DRAFT });

    const disc = await client.disconnect("epoch-2");
    expect(disc.abandonedCount).toBe(1);
    expect(disc.revoke).toEqual({ cachedRemoved: true, remoteRevoked: true, httpStatus: 200 });
    expect(removedTokens).toEqual(["tok-revoke-secret"]);
    expect(revokedCalls[0]).toEqual({ url: "https://oauth2.googleapis.com/revoke", method: "POST", body: "token=tok-revoke-secret", redirect: "error" });

    const storedAuth = (await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as { authEpochId: string; binding: { status: string } };
    expect(storedAuth.authEpochId).toBe("epoch-2");
    expect(storedAuth.binding.status).toBe("unverified");
  });

  it("fails closed with STORAGE_ISOLATION_UNAVAILABLE and zero HTTP calls when storage barrier rejects", async () => {
    const local = createInMemoryStorageArea();
    const failingBarrier = new TrustedStorageBarrier({ setAccessLevel: async () => { throw new Error("setAccessLevel denied"); } });
    const fetchSpy = vi.fn<CalendarFetchLike>();
    const identity: ChromeIdentityPort = { getAuthToken: async () => "tok-x", removeCachedAuthToken: async () => undefined };
    const client = new GoogleCalendarClient({ local, barrier: failingBarrier, locks: makeLocks(), identity, fetchFn: fetchSpy });

    const res = await client.createEventIdempotent({ suggestionId: "sug-b", fingerprint: "fp-b", draft: SAMPLE_DRAFT });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("STORAGE_ISOLATION_UNAVAILABLE");
      expect(res.error.writeOutcome).toBe("not_dispatched");
      expect(res.error.fallbackTemplateUrl).toContain("https://calendar.google.com/calendar/render?");
    }
    expect((await client.reconcilePendingWrites()).barrierUnavailable).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
