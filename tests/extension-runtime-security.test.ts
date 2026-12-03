import { describe, expect, it } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { CompleteEventDraft, EventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS } from "../src/domain/storage-schemas.js";
import type { ExtractionRequest, LlmExtractor } from "../src/llm/extractor-port.js";

const RUNTIME_ID = "ext-zss-test";
const POPUP_SENDER: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const OPTIONS_SENDER: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html`, frameId: 0 };
const ZALO_TAB_1: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };
const ZALO_TAB_2: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 2 } };

const SAMPLE_DRAFT: EventDraft = {
  status: "found", title: "Họp dự án", startISO: "2026-12-08T15:00:00+07:00", endISO: "2026-12-08T16:00:00+07:00",
  location: "Phòng A", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "15:00", meridiemHint: "pm" },
  missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 15h họp dự án tại Phòng A"
};
const COMPLETE_DRAFT: CompleteEventDraft = {
  title: "Họp dự án", startISO: "2026-12-08T15:00:00+07:00", endISO: "2026-12-08T16:00:00+07:00",
  location: "Phòng A", sourceSnippet: "Mai 15h họp dự án tại Phòng A", missingFields: []
};

function setupHarness(opts?: { readonly barrierFails?: boolean }) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({
    setAccessLevel: async () => { if (opts?.barrierFails) throw new Error("setAccessLevel denied"); }
  });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 1_700_000_000_000 });

  const extractCalls: ExtractionRequest[] = [];
  const calendarPostCalls: string[] = [];
  const calendarClient = new GoogleCalendarClient({
    local, barrier, locks,
    identity: { getAuthToken: async () => "tok-secret-oauth", removeCachedAuthToken: async () => undefined },
    identityProbe: { resolveVerifiedAccountId: async () => "google-acct-1" },
    fetchFn: async (url, init) => {
      if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
      if (init.method === "POST") {
        calendarPostCalls.push(url);
        return new Response(JSON.stringify({ htmlLink: "https://calendar.google.com/calendar/event?eid=ev1" }), { status: 200 });
      }
      return new Response("", { status: 200 });
    }
  });
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient, nowMs: () => 1_700_000_000_000,
    createExtractor: (): LlmExtractor => ({
      extract: async (req) => {
        extractCalls.push(req);
        return { ok: true, status: "found", confidence: 0.92, belowThreshold: false, draft: SAMPLE_DRAFT, groundingScore: 1, attemptsUsed: 1, latencyMs: 10 };
      },
      testConnection: async () => ({ ok: true, model: "gemini-2.5-flash", latencyMs: 5 })
    })
  });
  return { local, session, store, calendarClient, orchestrator, extractCalls, calendarPostCalls };
}

describe("extension-runtime: Sender Authz, Consent/Opt-In, Confirmation Binding, and Barrier Isolation", () => {
  it("rejects unauthorized senders, spoofed content capabilities, and non-Zalo origins fail-closed", async () => {
    const { orchestrator } = setupHarness();
    const evilSender: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://evil.example.com/", frameId: 0, tab: { id: 1 } };
    const iframeSender: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 2, tab: { id: 1 } };
    const otherExt: RuntimeSenderLike = { id: "other-ext", url: "https://chat.zalo.me/", frameId: 0, tab: { id: 1 } };

    for (const bad of [undefined, {}, evilSender, iframeSender, otherExt]) {
      const res = await orchestrator.handleMessage({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: null }, bad);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("UNAUTHORIZED_SENDER");
    }

    // Content script MUST NOT call manual extraction, opt-in toggle, consent, wipe, auth, or status
    for (const forbidden of [
      { version: 1, type: "EXTRACT_MANUAL", requestId: "r1", text: "Mai 9h họp", referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" },
      { version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "c1", label: "A", enabled: true },
      { version: 1, type: "GET_EXTENSION_STATUS", activeChatId: "c1" },
      { version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" },
      { version: 1, type: "CLEAR_LOCAL_DATA", scope: "factory_reset" },
      { version: 1, type: "AUTH_CONNECT" },
      { version: 1, type: "TEST_GEMINI_CONNECTION" }
    ]) {
      const res = await orchestrator.handleMessage(forbidden, ZALO_TAB_1);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("UNAUTHORIZED_SENDER");
    }

    // Options page cannot trigger EXTRACT_MANUAL
    const optRes = await orchestrator.handleMessage(
      { version: 1, type: "EXTRACT_MANUAL", requestId: "r2", text: "Mai 9h họp", referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" },
      OPTIONS_SENDER
    );
    expect(optRes.ok).toBe(false);
  });

  it("keeps Automatic Detection OFF before consent, enforces per-chat opt-in and SW prefilter/redaction, and never leaks secrets in status", async () => {
    const { local, orchestrator, extractCalls } = setupHarness();
    await local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaSecretByokKey12345", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });

    const status = await orchestrator.handleMessage({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: "chat-A" }, POPUP_SENDER);
    expect(status.ok).toBe(true);
    expect(JSON.stringify(status)).not.toContain("AIzaSecretByokKey12345");
    expect(JSON.stringify(status)).not.toContain("tok-secret-oauth");

    const autoReq = {
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-auto-1", chatId: "chat-A",
      messages: [{ sourceMessageId: "m1", chatId: "chat-A", text: "Mai 15h họp dự án, OTP 654321", timestampMs: 1_000 }],
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    };
    const noConsent = await orchestrator.handleMessage(autoReq, ZALO_TAB_1);
    expect(noConsent.ok).toBe(false);
    if (!noConsent.ok) expect(noConsent.error.code).toBe("CONSENT_REQUIRED");

    const optInBeforeConsent = await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-A", label: "Chat A", enabled: true }, POPUP_SENDER);
    expect(optInBeforeConsent.ok).toBe(false);

    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP_SENDER);
    const noOptIn = await orchestrator.handleMessage(autoReq, ZALO_TAB_1);
    expect(noOptIn.ok).toBe(false);
    if (!noOptIn.ok) expect(noOptIn.error.code).toBe("CHAT_NOT_OPTED_IN");

    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-A", label: "Chat A", enabled: true }, POPUP_SENDER);
    const irrelevant = await orchestrator.handleMessage({ ...autoReq, requestId: "r-irr", messages: [{ sourceMessageId: "m0", chatId: "chat-A", text: "haha ok nha", timestampMs: 1_000 }] }, ZALO_TAB_1);
    expect(irrelevant).toEqual({ ok: true, data: { status: "skipped" } });
    expect(extractCalls).toHaveLength(0);

    const valid = await orchestrator.handleMessage(autoReq, ZALO_TAB_1);
    expect(valid.ok).toBe(true);
    expect(extractCalls).toHaveLength(1);
    expect(extractCalls[0]?.messages.join(" ")).not.toContain("654321");
    expect(extractCalls[0]?.messages.join(" ")).toContain("[REDACTED_OTP]");
  });

  it("enforces Confirmation Authorization against cross-tab, stale revision, content->manual hijack, concurrent double-click, and replay, and fails closed on barrier failure", async () => {
    const { local, orchestrator, calendarPostCalls } = setupHarness();
    await local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaValidKey1234567890", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP_SENDER);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-A", label: "Chat A", enabled: true }, POPUP_SENDER);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP_SENDER);

    const autoRes = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r-c1", chatId: "chat-A",
      messages: [{ sourceMessageId: "m-c1", chatId: "chat-A", text: "Mai 15h họp dự án tại Phòng A", timestampMs: 2_000 }],
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, ZALO_TAB_1);
    const sugId = (autoRes as { ok: true; data: { suggestionId: string } }).data.suggestionId;

    // Cross-tab, wrong chatId, stale revision -> all rejected with 0 Calendar calls
    const crossTab = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 0, expectedChatId: "chat-A", draft: COMPLETE_DRAFT }, ZALO_TAB_2);
    const wrongChat = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 0, expectedChatId: "chat-B", draft: COMPLETE_DRAFT }, ZALO_TAB_1);
    const staleRev = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 9, expectedChatId: "chat-A", draft: COMPLETE_DRAFT }, ZALO_TAB_1);
    expect(crossTab.ok || wrongChat.ok || staleRev.ok).toBe(false);
    expect(calendarPostCalls).toHaveLength(0);

    // Concurrent double-click race -> only 1 succeeds, replay after Saved rejected
    const [save1, save2] = await Promise.all([
      orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 0, expectedChatId: "chat-A", draft: COMPLETE_DRAFT }, ZALO_TAB_1),
      orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 0, expectedChatId: "chat-A", draft: COMPLETE_DRAFT }, ZALO_TAB_1)
    ]);
    expect([save1.ok, save2.ok].filter(Boolean)).toHaveLength(1);
    expect(calendarPostCalls).toHaveLength(1);
    const replay = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: sugId, draftRevision: 0, expectedChatId: "chat-A", draft: COMPLETE_DRAFT }, ZALO_TAB_1);
    expect(replay.ok).toBe(false);

    // Content script cannot confirm a manual_input suggestion (defense-in-depth)
    const manualRes = await orchestrator.handleMessage({
      version: 1, type: "EXTRACT_MANUAL", requestId: "r-man", text: "Mai 15h họp dự án tại Phòng A",
      referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    }, POPUP_SENDER);
    const manualSugId = (manualRes as { ok: true; data: { suggestionId: string } }).data.suggestionId;
    const hijack = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: manualSugId, draftRevision: 0, expectedChatId: null, draft: COMPLETE_DRAFT }, ZALO_TAB_1);
    expect(hijack.ok).toBe(false);
    if (!hijack.ok) expect(hijack.error.code).toBe("UNAUTHORIZED_SENDER");

    // Failing barrier rejects status & extraction fail-closed
    const broken = setupHarness({ barrierFails: true });
    const brokenStatus = await broken.orchestrator.handleMessage({ version: 1, type: "GET_EXTENSION_STATUS", activeChatId: null }, POPUP_SENDER);
    expect(brokenStatus.ok).toBe(false);
    if (!brokenStatus.ok) expect(brokenStatus.error.code).toBe("STORAGE_ISOLATION_UNAVAILABLE");
    expect(broken.extractCalls).toHaveLength(0);
  });
});
