import { describe, expect, it, vi } from "vitest";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { CalendarFetchLike, ChromeIdentityPort } from "../src/calendar/oauth-client.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type EventWriteStore } from "../src/domain/storage-schemas.js";

const DRAFT_VN: CompleteEventDraft = {
  title: "Họp khách hàng",
  startISO: "2026-12-06T14:00:00+07:00",
  endISO: "2026-12-06T15:00:00+07:00",
  location: "Q1",
  sourceSnippet: "14h họp khách hàng Q1",
  missingFields: []
};

const DRAFT_UTC_EQUIV: CompleteEventDraft = { ...DRAFT_VN, startISO: "2026-12-06T07:00:00Z", endISO: "2026-12-06T08:00:00Z" };
const makeBarrier = (): TrustedStorageBarrier => new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
const makeLocks = (): OrderedLockCoordinator => new OrderedLockCoordinator(createInMemoryLockManager());
const makeIdentity = (token = "tok-account-a"): ChromeIdentityPort => ({
  getAuthToken: async () => token,
  removeCachedAuthToken: async () => undefined
});

describe("calendar-client: Idempotency, 409 Reconciliation, SW Restart, and Account Switch", () => {
  it("coalesces concurrent double-clicks onto 1 POST, persists saving before HTTP without holding locks, and matches timezone-equivalent IDs", async () => {
    const local = createInMemoryStorageArea();
    const locks = makeLocks();
    let postCount = 0;
    let sawSavingBeforeResp = false;
    let lockFreeDuringFetch = false;

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      postCount += 1;
      const store = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore | undefined;
      sawSavingBeforeResp = Object.values(store?.entries ?? {}).some((e) => e.state === "saving");
      await locks.withLock("zss_lock_event_writes", async () => { lockFreeDuringFetch = true; });
      await new Promise((r) => setTimeout(r, 15));
      return new Response(JSON.stringify({ id: JSON.parse(String(init.body)).id, htmlLink: "https://calendar.google.com/calendar/event?eid=ok1" }), { status: 200 });
    };

    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks, identity: makeIdentity(),
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn
    });
    await client.connect("epoch-A1", true);

    const [r1, r2] = await Promise.all([
      client.createEventIdempotent({ suggestionId: "s1", fingerprint: "fp-same", draft: DRAFT_VN }),
      client.createEventIdempotent({ suggestionId: "s1", fingerprint: "fp-same", draft: DRAFT_UTC_EQUIV })
    ]);
    expect(postCount).toBe(1);
    expect(sawSavingBeforeResp).toBe(true);
    expect(lockFreeDuringFetch).toBe(true);
    expect(r1.ok && r2.ok).toBe(true);
    if (r1.ok && r2.ok) {
      expect(r1.calendarEventId).toBe(r2.calendarEventId);
      expect(r1.htmlLink).toBe("https://calendar.google.com/calendar/event?eid=ok1");
    }

    const r3 = await client.createEventIdempotent({ suggestionId: "s1", fingerprint: "fp-same", draft: DRAFT_UTC_EQUIV });
    expect(r3.ok && r3.deduplicated).toBe(true);
    expect(postCount).toBe(1);
  });

  it("reconciles lost response and HTTP 409 via GET /events/{id} when active intent matches, and fails closed on cancelled or mismatch", async () => {
    const local = createInMemoryStorageArea();
    let mode: "drop_post" | "conflict_active" | "conflict_cancelled" | "conflict_mismatch" = "drop_post";
    let capturedId = "";

    const fetchFn: CalendarFetchLike = async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (init.method === "POST") {
        capturedId = JSON.parse(String(init.body)).id as string;
        if (mode === "drop_post") throw new Error("Connection reset after server commit");
        return new Response("Conflict", { status: 409 });
      }
      if (init.method === "GET" && url.endsWith(`/${capturedId}`)) {
        if (mode === "conflict_cancelled") {
          return new Response(JSON.stringify({ id: capturedId, status: "cancelled", summary: DRAFT_VN.title, start: { dateTime: DRAFT_VN.startISO }, end: { dateTime: DRAFT_VN.endISO } }), { status: 200 });
        }
        if (mode === "conflict_mismatch") {
          return new Response(JSON.stringify({ id: capturedId, status: "confirmed", summary: "Khác hoàn toàn", start: { dateTime: DRAFT_VN.startISO }, end: { dateTime: DRAFT_VN.endISO } }), { status: 200 });
        }
        return new Response(JSON.stringify({
          id: capturedId, status: "confirmed", summary: "  HỌP KHÁCH HÀNG ",
          start: { dateTime: DRAFT_UTC_EQUIV.startISO }, end: { dateTime: DRAFT_UTC_EQUIV.endISO },
          htmlLink: "https://calendar.google.com/calendar/event?eid=reconciled"
        }), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const client = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity(),
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn
    });
    await client.connect("epoch-A1", true);

    const first = await client.createEventIdempotent({ suggestionId: "s-lost", fingerprint: "fp-lost", draft: DRAFT_VN });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.error.code).toBe("NETWORK_LOST");
      expect(first.error.writeOutcome).toBe("unknown_external_outcome");
    }

    mode = "conflict_active";
    const recovered = await client.createEventIdempotent({ suggestionId: "s-lost", fingerprint: "fp-lost", draft: DRAFT_VN });
    expect(recovered.ok && recovered.reconciled).toBe(true);

    mode = "conflict_cancelled";
    const cancelledRes = await client.createEventIdempotent({ suggestionId: "s-cancel", fingerprint: "fp-cancel", draft: DRAFT_VN });
    expect(cancelledRes.ok).toBe(false);
    if (!cancelledRes.ok) {
      expect(cancelledRes.error.code).toBe("EVENT_PREVIOUSLY_CANCELLED");
      expect(cancelledRes.error.retryable).toBe(false);
      expect(cancelledRes.error.writeOutcome).toBe("confirmed_not_created");
    }

    mode = "conflict_mismatch";
    const mismatchRes = await client.createEventIdempotent({ suggestionId: "s-mis", fingerprint: "fp-mis", draft: DRAFT_VN });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.error.code).toBe("EVENT_ID_COLLISION");
      expect(mismatchRes.error.retryable).toBe(false);
      expect(mismatchRes.error.writeOutcome).toBe("unknown_external_outcome");
    }
  });

  it("recovers saving ledger after Service Worker restart, halts Account A reconciliation on account switch, and rejects stale post-wipe commit", async () => {
    const local = createInMemoryStorageArea();
    const fetchDrop: CalendarFetchLike = async (url) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      throw new Error("SW killed mid-request");
    };
    const clientA = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity("tok-A"),
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn: fetchDrop
    });
    await clientA.connect("epoch-A1", true);
    await clientA.createEventIdempotent({ suggestionId: "s-r1", fingerprint: "fp-r1", draft: DRAFT_VN });
    await clientA.createEventIdempotent({ suggestionId: "s-r2", fingerprint: "fp-r2", draft: { ...DRAFT_VN, title: "Họp chiều" } });

    const storeBefore = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    const savedId = Object.keys(storeBefore.entries).find((id) => storeBefore.entries[id]?.suggestionId === "s-r1")!;
    const fetchSameA: CalendarFetchLike = async (url) =>
      url.endsWith(`/${savedId}`)
        ? new Response(JSON.stringify({ id: savedId, status: "confirmed", summary: DRAFT_VN.title, start: { dateTime: DRAFT_VN.startISO }, end: { dateTime: DRAFT_VN.endISO }, htmlLink: "https://calendar.google.com/calendar/event?eid=sw" }), { status: 200 })
        : new Response("Not Found", { status: 404 });

    const clientAfterRestart = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity("tok-A"),
      identityProbe: { resolveVerifiedAccountId: async () => "acct-A" }, fetchFn: fetchSameA
    });
    expect(await clientAfterRestart.reconcilePendingWrites()).toEqual({
      reconciledSaved: 1, abandonedAccountSwitch: 0, failedClosed: 0, skippedUnverifiedOrAuth: 0, readyForRetry: 1, barrierUnavailable: false
    });

    await clientA.createEventIdempotent({ suggestionId: "s-a3", fingerprint: "fp-a3", draft: { ...DRAFT_VN, title: "Lịch tài khoản A" } });
    await local.set({
      [STORAGE_KEYS.AUTH_SESSION]: {
        schemaVersion: "1.0.0", authEpochId: "epoch-B1",
        binding: { status: "verified", providerAccountId: "acct-B", calendarId: "primary", boundAt: 2_000 }, updatedAt: 2_000
      }
    });
    const accountBFetchSpy = vi.fn<CalendarFetchLike>();
    const clientB = new GoogleCalendarClient({
      local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity("tok-B"),
      identityProbe: { resolveVerifiedAccountId: async () => "acct-B" }, fetchFn: accountBFetchSpy
    });
    const reconB = await clientB.reconcilePendingWrites();
    expect(reconB.abandonedAccountSwitch).toBe(1);
    expect(accountBFetchSpy).not.toHaveBeenCalled();

    const fetchWithMidFlightWipe: CalendarFetchLike = async () => {
      await local.set({ [STORAGE_KEYS.CONSENT]: { schemaVersion: "1.0.0", granted: false, acknowledgedTermsVersion: null, updatedAt: 3_000, wipeGeneration: 1 } });
      return new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=wiped" }), { status: 200 });
    };
    const clientWipe = new GoogleCalendarClient({ local, barrier: makeBarrier(), locks: makeLocks(), identity: makeIdentity("tok-B"), fetchFn: fetchWithMidFlightWipe });
    const wipedRes = await clientWipe.createEventIdempotent({ suggestionId: "s-w", fingerprint: "fp-w", draft: { ...DRAFT_VN, title: "Lịch wipe" } });
    expect(wipedRes.ok).toBe(false);
    if (!wipedRes.ok) {
      expect(wipedRes.error.code).toBe("ACCOUNT_SWITCHED");
      expect(wipedRes.error.writeOutcome).toBe("unknown_external_outcome");
    }
  });
});
