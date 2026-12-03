import { afterEach, describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { wireChromeServiceWorkerRuntime } from "../src/background/service-worker.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import { hashNormalizedTitle } from "../src/calendar/event-matcher.js";
import type { AuthSessionRecord } from "../src/domain/account-binding.js";
import { pruneEventWriteEntries } from "../src/domain/retention.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS, type ConsentRecord, type EventWriteEntry, type EventWriteStore, type SettingsRecord } from "../src/domain/storage-schemas.js";
import type { LlmExtractor } from "../src/llm/extractor-port.js";

const RUNTIME_ID = "ext-prod-comp";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const COMPLETE: CompleteEventDraft = { title: "Họp sản xuất", startISO: "2026-12-12T09:00:00+07:00", endISO: "2026-12-12T10:00:00+07:00", location: "Q3", sourceSnippet: "Mai 9h họp sản xuất tại Q3", missingFields: [] };
const origChrome = (globalThis as { chrome?: unknown }).chrome;
const origFetch = globalThis.fetch;

afterEach(() => { (globalThis as { chrome?: unknown }).chrome = origChrome; globalThis.fetch = origFetch; });

async function makeWrite(calendarEventId: string, providerAccountId: string, authEpochId: string, state: EventWriteEntry["state"]): Promise<EventWriteEntry> {
  return { calendarEventId, suggestionId: `sug-${calendarEventId}`, fingerprint: `fp-${calendarEventId}`, accountScope: { bindingStatus: "verified", providerAccountId, calendarId: "primary", authEpochId }, state, canonicalStartUtc: "2026-12-12T02:00:00.000Z", canonicalEndUtc: "2026-12-12T03:00:00.000Z", titleHash: await hashNormalizedTitle(COMPLETE.title), htmlLink: state === "saved" ? "https://calendar.google.com/calendar/event?eid=done" : null, attemptCount: 1, startedAt: 100, updatedAt: 100 };
}

function createProdChromeMock(opts: { readonly local: ReturnType<typeof createInMemoryStorageArea>; readonly session: ReturnType<typeof createInMemoryStorageArea>; readonly getProfile: () => Promise<{ readonly email: string; readonly id: string }>; readonly getToken: (d: { readonly interactive?: boolean; readonly account?: { readonly id: string } }) => Promise<{ readonly token?: string }>; readonly removed: string[] }) {
  const onStartup: Array<() => void> = [];
  let onMsg: ((msg: unknown, sender: RuntimeSenderLike, sendResponse: (r: unknown) => void) => boolean) | null = null;
  const chromeObj = {
    runtime: { id: RUNTIME_ID, onInstalled: { addListener: () => undefined }, onStartup: { addListener: (cb: () => void) => onStartup.push(cb) }, onMessage: { addListener: (cb: NonNullable<typeof onMsg>) => { onMsg = cb; } } },
    storage: { local: opts.local, session: opts.session },
    identity: { getProfileUserInfo: opts.getProfile, getAuthToken: opts.getToken, removeCachedAuthToken: async ({ token }: { readonly token: string }) => { opts.removed.push(token); } },
    contextMenus: { removeAll: (cb?: () => void) => cb?.(), create: () => undefined, onClicked: { addListener: () => undefined } },
    tabs: { query: async () => [], sendMessage: async () => undefined }
  };
  const send = <T>(msg: unknown): Promise<T> => new Promise((resolve) => { onMsg!(msg, POPUP, (r) => resolve(r as T)); });
  return { chromeObj, send, fireStartup: () => onStartup.forEach((cb) => cb()) };
}

function makeStubExtractor(): LlmExtractor {
  return { extract: async () => ({ ok: true, status: "not_found", confidence: 0, belowThreshold: true, draft: null, groundingScore: 1, attemptsUsed: 1, latencyMs: 1 }), testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 1 }) };
}

describe("extension-runtime: Shipped SW Identity Pinning (B1), Auth/Reset Race (B2), and Direct Credentials Wipe (B3)", () => {
  it("connects, writes Calendar, refreshes 401, reconciles on restart via shipped SW chrome.identity wiring, and falls back when ID or token missing (B1)", async () => {
    const local = createInMemoryStorageArea();
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const removed: string[] = [];
    let profileId = "gaia-prof-1";
    const tokenCalls: Array<{ interactive?: boolean; accountId?: string }> = [];
    let tokenSeq = 0;
    let denyToken = false;

    const mock = createProdChromeMock({
      local, session, removed, getProfile: async () => ({ email: "private-user@example.com", id: profileId }),
      getToken: async (d) => { tokenCalls.push({ interactive: d.interactive, accountId: d.account?.id }); if (denyToken || !d.account?.id) throw new Error("Token unavailable"); return { token: ++tokenSeq === 1 ? "tok-valid" : tokenSeq === 2 ? "tok-stale" : `tok-fresh-${tokenSeq}` }; }
    });
    (globalThis as { chrome?: unknown }).chrome = mock.chromeObj;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const auth = (init?.headers as Record<string, string> | undefined)?.["Authorization"] ?? "";
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (url.includes(":generateContent")) {
        const text = JSON.stringify({ status: "found", confidence: 0.95, missingFields: [], ambiguityNote: null, event: { title: COMPLETE.title, startISO: COMPLETE.startISO, endISO: COMPLETE.endISO, location: COMPLETE.location, sourceSnippet: COMPLETE.sourceSnippet, partialTemporal: { knownDateISO: "2026-12-12", knownTime24h: "09:00", meridiemHint: "am" } } });
        return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] }), { status: 200 });
      }
      if (auth === "Bearer tok-stale") return new Response("Unauthorized", { status: 401 });
      if (init?.method === "POST") return new Response(JSON.stringify({ id: "evprod1", htmlLink: "https://calendar.google.com/calendar/event?eid=prod" }), { status: 200 });
      return new Response(JSON.stringify({ id: "pending123", status: "confirmed", summary: COMPLETE.title, start: { dateTime: COMPLETE.startISO }, end: { dateTime: COMPLETE.endISO }, htmlLink: "https://calendar.google.com/calendar/event?eid=boot" }), { status: 200 });
    }) as typeof globalThis.fetch;

    expect(wireChromeServiceWorkerRuntime()).not.toBeNull();
    const conn = await mock.send<{ ok: boolean; data: { connected: boolean; binding: { status: string; providerAccountId?: string } } }>({ version: 1, type: "AUTH_CONNECT" });
    expect(conn.ok && conn.data.connected).toBe(true);
    expect(conn.data.binding).toMatchObject({ status: "verified", providerAccountId: "gaia-prof-1" });
    expect(tokenCalls[0]).toEqual({ interactive: true, accountId: "gaia-prof-1" });
    expect(JSON.stringify(await local.get(Object.values(STORAGE_KEYS)))).not.toContain("private-user@example.com");
    expect(JSON.stringify(await session.get(Object.values(STORAGE_KEYS)))).not.toContain("private-user@example.com");

    await local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaProdKey12345678", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await mock.send({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" });
    const ext = await mock.send<{ ok: boolean; data: { suggestionId: string } }>({ version: 1, type: "EXTRACT_MANUAL", requestId: "rm1", text: "Mai 9h họp sản xuất tại Q3", referenceTimeISO: "2026-12-11T08:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" });
    const save = await mock.send<{ ok: boolean; data: { saved: boolean; htmlLink: string | null } }>({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: ext.data.suggestionId, draftRevision: 0, expectedChatId: null, draft: COMPLETE });
    expect(save).toEqual({ ok: true, data: { saved: true, calendarEventId: expect.any(String), htmlLink: "https://calendar.google.com/calendar/event?eid=prod", fallbackTemplateUrl: null, errorMessage: null } });
    expect(removed).toEqual(["tok-stale"]);

    // Simulated SW restart: boot reconciliation uses pinned account & refreshes 401
    const authEpoch = ((await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as AuthSessionRecord).authEpochId;
    await local.set({ [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: { pending123: await makeWrite("pending123", "gaia-prof-1", authEpoch, "saving") } } });
    tokenSeq = 1;
    const rebootTokenCalls: Array<{ interactive?: boolean; accountId?: string }> = [];
    const mockReboot = createProdChromeMock({ local, session, removed, getProfile: async () => ({ email: "private-user@example.com", id: "gaia-prof-1" }), getToken: async (d) => { rebootTokenCalls.push({ interactive: d.interactive, accountId: d.account?.id }); return { token: ++tokenSeq === 2 ? "tok-stale" : "tok-boot-fresh" }; } });
    (globalThis as { chrome?: unknown }).chrome = mockReboot.chromeObj;
    const rebootOrch = wireChromeServiceWorkerRuntime()!;
    mockReboot.fireStartup();
    await rebootOrch.triggerBootReconciliation();
    expect(((await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore).entries["pending123"]?.state).toBe("saved");
    expect(rebootTokenCalls).toEqual([{ interactive: false, accountId: "gaia-prof-1" }, { interactive: false, accountId: "gaia-prof-1" }]);

    // Missing profile ID & missing token retain Calendar Template URL fallback
    (globalThis as { chrome?: unknown }).chrome = mock.chromeObj;
    profileId = "";
    const noId = await mock.send<{ ok: boolean; data: { connected: boolean; binding: { reason: string } } }>({ version: 1, type: "AUTH_CONNECT" });
    expect(noId.ok && !noId.data.connected && noId.data.binding.reason === "identity_lookup_failed").toBe(true);
    const extFb = await mock.send<{ ok: boolean; data: { suggestionId: string } }>({ version: 1, type: "EXTRACT_MANUAL", requestId: "rm2", text: "Mai 9h họp sản xuất tại Q3", referenceTimeISO: "2026-12-11T08:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" });
    const fbSave = await mock.send<{ ok: boolean; data: { saved: boolean; fallbackTemplateUrl: string | null } }>({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: extFb.data.suggestionId, draftRevision: 0, expectedChatId: null, draft: COMPLETE });
    expect(fbSave.ok && !fbSave.data.saved && fbSave.data.fallbackTemplateUrl?.startsWith("https://calendar.google.com/calendar/render?")).toBe(true);
    profileId = "gaia-prof-1";
    denyToken = true;
    const noTok = await mock.send<{ ok: boolean; data: { connected: boolean } }>({ version: 1, type: "AUTH_CONNECT" });
    expect(noTok.ok && !noTok.data.connected).toBe(true);
  });

  it("rejects late AUTH_CONNECT results after factory_reset, consent revocation, credentials wipe, or AUTH_DISCONNECT without overwriting newer auth state (B2)", async () => {
    for (const interrupter of ["factory_reset", "revoke_consent", "credentials", "disconnect"] as const) {
      const local = createInMemoryStorageArea();
      const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
      const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
      const locks = new OrderedLockCoordinator(createInMemoryLockManager());
      const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 30_000 });
      await store.grantConsent("rev3");

      let markProbeStarted: () => void = () => undefined;
      let releaseProbe: () => void = () => undefined;
      const probeStarted = new Promise<void>((r) => { markProbeStarted = r; });
      const probeGate = new Promise<void>((r) => { releaseProbe = r; });

      const client = new GoogleCalendarClient({
        local, barrier, locks, nowMs: () => 30_000, getProfileAccountId: async () => "gaia-race-1",
        identity: { getAuthToken: async () => "tok-race", removeCachedAuthToken: async () => undefined },
        fetchFn: async (url) => {
          if (url.includes("maxResults=1")) { markProbeStarted(); await probeGate; return new Response(JSON.stringify({ items: [] }), { status: 200 }); }
          return new Response("", { status: 200 });
        }
      });
      const orchestrator = new ServiceWorkerOrchestrator({ runtimeId: RUNTIME_ID, store, calendarClient: client, nowMs: () => 30_000, createExtractor: makeStubExtractor });

      const connectPromise = orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);
      await probeStarted;
      if (interrupter === "revoke_consent") await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: false, acknowledgedTermsVersion: "rev3" }, POPUP);
      else if (interrupter === "disconnect") await orchestrator.handleMessage({ version: 1, type: "AUTH_DISCONNECT" }, POPUP);
      else await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: interrupter }, POPUP);

      const midAuth = (await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as AuthSessionRecord;
      releaseProbe();
      const lateConnect = await connectPromise;
      expect(lateConnect.ok).toBe(false);
      if (!lateConnect.ok) expect(lateConnect.error.code).toBe("CONFLICT_OR_STALE");
      const finalAuth = (await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as AuthSessionRecord;
      expect(finalAuth.authEpochId).toBe(midAuth.authEpochId);
      expect(finalAuth.binding).toEqual({ status: "unverified", calendarId: "primary", reason: "disconnected" });
      if (interrupter === "factory_reset" || interrupter === "revoke_consent") expect(((await local.get(STORAGE_KEYS.CONSENT))[STORAGE_KEYS.CONSENT] as ConsentRecord).granted).toBe(false);
    }
  });

  it("preserves unknown_external_outcome and returns unknownOutcomeWriteIds when clearing credentials directly with saving ledger entries (B3)", async () => {
    const local = createInMemoryStorageArea();
    const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
    const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
    const locks = new OrderedLockCoordinator(createInMemoryLockManager());
    const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 50_000 });
    const revokeCalls: string[] = [];
    const client = new GoogleCalendarClient({
      local, barrier, locks, nowMs: () => 50_000, getProfileAccountId: async () => "gaia-b3",
      identity: { getAuthToken: async ({ accountId }) => (accountId === "gaia-b3" ? "tok-b3-secret" : null), removeCachedAuthToken: async () => undefined },
      fetchFn: async (url, init) => url.includes("/revoke") ? (revokeCalls.push(String(init.body)), new Response("", { status: 200 })) : new Response(JSON.stringify({ items: [] }), { status: 200 })
    });
    const orchestrator = new ServiceWorkerOrchestrator({ runtimeId: RUNTIME_ID, store, calendarClient: client, nowMs: () => 50_000, createExtractor: makeStubExtractor });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);
    const epochId = ((await local.get(STORAGE_KEYS.AUTH_SESSION))[STORAGE_KEYS.AUTH_SESSION] as AuthSessionRecord).authEpochId;
    await local.set({
      [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaSecretCredsB3", model: "gemini-2.5-flash", defaultDurationMinutes: 60 },
      [STORAGE_KEYS.EVENT_WRITES]: { schemaVersion: "1.0.0", entries: { abcde: await makeWrite("abcde", "gaia-b3", epochId, "saving"), fghij: await makeWrite("fghij", "gaia-b3", epochId, "saved") } }
    });

    const wipeRes = await orchestrator.handleMessage({ version: 1, type: "CLEAR_LOCAL_DATA", scope: "credentials" }, POPUP);
    expect(wipeRes).toEqual({ ok: true, data: { scope: "credentials", newWipeGeneration: 1, unknownOutcomeWriteIds: ["abcde"] } });
    expect(revokeCalls).toEqual(["token=tok-b3-secret"]);
    expect(((await local.get(STORAGE_KEYS.SETTINGS))[STORAGE_KEYS.SETTINGS] as SettingsRecord).geminiApiKey).toBe("");
    const writesAfter = (await local.get(STORAGE_KEYS.EVENT_WRITES))[STORAGE_KEYS.EVENT_WRITES] as EventWriteStore;
    expect(writesAfter.entries["abcde"]?.state).toBe("unknown_external_outcome");
    expect(writesAfter.entries["fghij"]?.state).toBe("saved");
    expect(pruneEventWriteEntries(writesAfter.entries, 50_000 + 60 * 86_400_000)["abcde"]?.state).toBe("unknown_external_outcome");
  });
});
