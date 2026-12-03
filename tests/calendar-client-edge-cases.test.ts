import { describe, expect, it, vi } from "vitest";
import { resolveAccountBinding } from "../src/calendar/account-resolver.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import {
  DEFAULT_CALENDAR_TIMEOUT_MS,
  MAX_CALENDAR_TIMEOUT_MS,
  normalizeCalendarTimeoutMs,
  type CalendarFetchLike,
  type ChromeIdentityPort
} from "../src/calendar/oauth-client.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type EventWriteStore } from "../src/domain/storage-schemas.js";
import { executeSafeRevokeAndWipe } from "../src/domain/storage-wipe.js";

const DRAFT: CompleteEventDraft = {
  title: "Họp kỹ thuật tuần",
  startISO: "2026-12-07T09:00:00+07:00",
  endISO: "2026-12-07T10:00:00+07:00",
  location: "  Phòng B2  ",
  sourceSnippet: "Thứ 2 9h họp kỹ thuật tuần tại Phòng B2",
  missingFields: []
};

const makeBarrier = (): TrustedStorageBarrier => new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
const makeLocks = (): OrderedLockCoordinator => new OrderedLockCoordinator(createInMemoryLockManager());

describe("calendar-client: Reconnect, Wipe Isolation, Single-Refresh Budget, Timeout Clamp, and Connect Barrier (B1-B5)", () => {
  it("preserves saved ledger records and allows explicit retry after same-account disconnect/reconnect (B1)", async () => {
    const local = createInMemoryStorageArea();
    let shouldDropSecond = true;
    const identity: ChromeIdentityPort = { getAuthToken: async () => "tok-A", removeCachedAuthToken: async () => undefined };
    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("/revoke")) return new Response("", { status: 200 });
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      const body = JSON.parse(String(init.body)) as { id: string; summary: string; location?: string };
      if (body.summary === "Họp E2" && shouldDropSecond) throw new Error("Network lost");
      expect(body.location).toBe("Phòng B2");
      return new Response(JSON.stringify({ id: body.id, htmlLink: "https://calendar.google.com/calendar/event?eid=saved1" }), { status: 200 });
    };
    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity,
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn
    });

    await client.connect("epoch-A1", true);
    const e1 = await client.createEventIdempotent({ suggestionId: "s-e1", fingerprint: "fp-e1", draft: DRAFT });
    expect(e1.ok).toBe(true);
    const e2Fail = await client.createEventIdempotent({ suggestionId: "s-e2", fingerprint: "fp-e2", draft: { ...DRAFT, title: "Họp E2" } });
    expect(e2Fail.ok).toBe(false);

    await client.disconnect("epoch-disc");
    await client.connect("epoch-A2", true);

    // Probe 1A: E1 stays "saved" and returns deduplicated=true without being overwritten
    const e1Again = await client.createEventIdempotent({ suggestionId: "s-e1", fingerprint: "fp-e1", draft: DRAFT });
    expect(e1Again.ok && e1Again.deduplicated).toBe(true);
    const storeAfterE1 = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    if (e1.ok) expect(storeAfterE1.entries[e1.calendarEventId]?.state).toBe("saved");

    // Probe 1B: E2 (previously abandoned on disconnect) succeeds on explicit user retry in new epoch
    shouldDropSecond = false;
    const e2Retry = await client.createEventIdempotent({ suggestionId: "s-e2", fingerprint: "fp-e2", draft: { ...DRAFT, title: "Họp E2" } });
    expect(e2Retry.ok).toBe(true);
    const storeAfterE2 = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    if (e2Retry.ok) expect(storeAfterE2.entries[e2Retry.calendarEventId]?.state).toBe("saved");
  });

  it("does not overwrite post-wipe unknown_external_outcome during mid-flight 409 or reconciliation (B2)", async () => {
    const local = createInMemoryStorageArea();
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const barrier = makeBarrier();
    const locks = makeLocks();
    const identity: ChromeIdentityPort = { getAuthToken: async () => "tok-A", removeCachedAuthToken: async () => undefined };
    let capturedId = "";

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      capturedId = (JSON.parse(String(init.body)) as { id: string }).id;
      await executeSafeRevokeAndWipe({ local, session, locks, newAuthEpochId: "epoch-wiped", nowMs: 9_000 });
      return new Response("Conflict", { status: 409 });
    };
    const client = new GoogleCalendarClient({
      local, barrier, locks, identity,
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn
    });
    await client.connect("epoch-A1", true);
    const res = await client.createEventIdempotent({ suggestionId: "s-wipe409", fingerprint: "fp-wipe409", draft: DRAFT });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("ACCOUNT_SWITCHED");
      expect(res.error.writeOutcome).toBe("unknown_external_outcome");
    }
    const store = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    expect(store.entries[capturedId]?.state).toBe("unknown_external_outcome");
  });

  it("shares a single silent 401 refresh across resumedFromSaving GET -> 404 -> POST and reuses the refreshed token (B3)", async () => {
    const local = createInMemoryStorageArea();
    let tokenSeq = 0;
    const removedTokens: string[] = [];
    const seenHeaders: string[] = [];
    let dropFirstPost = true;
    const identity: ChromeIdentityPort = {
      getAuthToken: async () => (++tokenSeq === 1 ? "tok-stale" : `tok-fresh-${tokenSeq}`),
      removeCachedAuthToken: async ({ token }) => { removedTokens.push(token); }
    };
    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      const auth = (init.headers as Record<string, string>)["Authorization"] ?? "";
      seenHeaders.push(`${init.method}:${auth}`);
      if (init.method === "POST" && dropFirstPost) {
        dropFirstPost = false;
        throw new Error("Network drop before reaching server");
      }
      if (auth === "Bearer tok-stale") return new Response("Unauthorized", { status: 401 });
      if (init.method === "GET") return new Response("Not Found", { status: 404 });
      return new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=reused" }), { status: 200 });
    };
    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity,
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn
    });
    await client.connect("epoch-A1", true);

    tokenSeq = 0;
    const lost = await client.createEventIdempotent({ suggestionId: "s-b3", fingerprint: "fp-b3", draft: DRAFT });
    expect(lost.ok).toBe(false);

    tokenSeq = 0;
    seenHeaders.length = 0;
    removedTokens.length = 0;
    const retry = await client.createEventIdempotent({ suggestionId: "s-b3", fingerprint: "fp-b3", draft: DRAFT });
    expect(retry.ok).toBe(true);
    expect(removedTokens).toEqual(["tok-stale"]);
    expect(seenHeaders).toEqual(["GET:Bearer tok-stale", "GET:Bearer tok-fresh-2", "POST:Bearer tok-fresh-2"]);
  });

  it("enforces documented 8s Calendar timeout default, NaN fallback, and upper clamp, and fails closed in connect/disconnect before OAuth or HTTP when barrier rejects (B4, B5)", async () => {
    expect(DEFAULT_CALENDAR_TIMEOUT_MS).toBe(8_000);
    expect(MAX_CALENDAR_TIMEOUT_MS).toBe(8_000);
    expect(normalizeCalendarTimeoutMs(undefined)).toBe(8_000);
    expect(normalizeCalendarTimeoutMs(Number.NaN)).toBe(8_000);
    expect(normalizeCalendarTimeoutMs(Number.POSITIVE_INFINITY)).toBe(8_000);
    expect(normalizeCalendarTimeoutMs(999_999)).toBe(8_000);
    expect(normalizeCalendarTimeoutMs(10)).toBe(50);
    expect(normalizeCalendarTimeoutMs(2_500)).toBe(2_500);

    const oversizedProbe = await resolveAccountBinding({
      token: "tok", nowMs: 1_000,
      fetchFn: async () => new Response(JSON.stringify({ items: [] }), { status: 200 }),
      identityProbe: { resolveVerifiedAccountId: async () => "a".repeat(129) }
    });
    expect(oversizedProbe.ok).toBe(false);
    expect(oversizedProbe.binding.status).toBe("unverified");

    const local = createInMemoryStorageArea();
    const failingBarrier = new TrustedStorageBarrier({ setAccessLevel: async () => { throw new Error("isolation denied"); } });
    const getAuthSpy = vi.fn<ChromeIdentityPort["getAuthToken"]>(async () => "tok-should-never-fetch");
    const fetchSpy = vi.fn<CalendarFetchLike>();
    const client = new GoogleCalendarClient({
      local, barrier: failingBarrier, locks: makeLocks(),
      identity: { getAuthToken: getAuthSpy, removeCachedAuthToken: async () => undefined }, fetchFn: fetchSpy
    });

    await expect(client.connect("epoch-fail", true)).rejects.toThrow();
    await expect(client.disconnect("epoch-fail-2")).rejects.toThrow();
    expect(getAuthSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
