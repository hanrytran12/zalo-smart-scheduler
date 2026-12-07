// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceWorkerOrchestrator } from "../src/background/orchestrator.js";
import { ServiceWorkerRuntimeStore } from "../src/background/runtime-store.js";
import type { RuntimeSenderLike } from "../src/background/sender-guard.js";
import { GoogleCalendarClient } from "../src/calendar/calendar-client.js";
import type { ContentExtractionReply } from "../src/content/content-controller.js";
import { SuggestionCardController } from "../src/content/suggestion-card.js";
import { SuggestionQueueStore } from "../src/content/suggestion-queue.js";
import type { CompleteEventDraft } from "../src/domain/schemas.js";
import { createInMemoryStorageArea } from "../src/domain/storage-adapter.js";
import { TrustedStorageBarrier } from "../src/domain/storage-barrier.js";
import { createInMemoryLockManager, OrderedLockCoordinator } from "../src/domain/storage-locks.js";
import { STORAGE_KEYS } from "../src/domain/storage-schemas.js";
import type { LlmExtractor } from "../src/llm/extractor-port.js";
import { evaluatePrefilterWindow, evaluateVietnameseIntent } from "../src/prefilter/intent-filter.js";

const RUNTIME_ID = "ext-lvl1";
const POPUP: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/popup/index.html`, frameId: 0 };
const OPTIONS: RuntimeSenderLike = { id: RUNTIME_ID, url: `chrome-extension://${RUNTIME_ID}/src/ui/options/index.html`, frameId: 0 };
const ZALO_TAB: RuntimeSenderLike = { id: RUNTIME_ID, url: "https://chat.zalo.me/", frameId: 0, tab: { id: 3 } };

afterEach(() => { document.body.replaceChildren(); });

function setupOrchestratorEnv(opts?: { readonly onCalendarHttp?: (method: string, url: string, body?: string) => Response }) {
  const local = createInMemoryStorageArea();
  const session = createInMemoryStorageArea("TRUSTED_CONTEXTS");
  const barrier = new TrustedStorageBarrier({ setAccessLevel: async () => undefined });
  const locks = new OrderedLockCoordinator(createInMemoryLockManager());
  const store = new ServiceWorkerRuntimeStore({ local, session, barrier, locks, nowMs: () => 1_765_200_000_000 });
  const httpLog: Array<{ method: string; url: string; body?: string }> = [];
  let tokenCounter = 0;

  const fetchFn = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? "GET";
    if (url.includes("maxResults=1")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    httpLog.push({ method, url, ...(typeof init.body === "string" ? { body: init.body } : {}) });
    if (opts?.onCalendarHttp) return opts.onCalendarHttp(method, url, typeof init.body === "string" ? init.body : undefined);
    const idMatch = /\/events\/([a-v0-9]+)/.exec(url);
    return method === "DELETE"
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify({ id: idMatch?.[1] ?? "ev-created", htmlLink: "https://calendar.google.com/calendar/event?eid=updated1" }), { status: 200 });
  };

  const client = new GoogleCalendarClient({
    local, barrier, locks, getProfileAccountId: async () => "acct-huy", fetchFn,
    identity: { getAuthToken: async () => `tok-${++tokenCounter}`, removeCachedAuthToken: async () => undefined }
  });
  const draftedQueue: Array<{ status: "found" | "not_found"; title: string; startISO: string; endISO: string; location: string | null; snippet: string }> = [];
  const orchestrator = new ServiceWorkerOrchestrator({
    runtimeId: RUNTIME_ID, store, calendarClient: client, nowMs: () => 1_765_200_000_000,
    createExtractor: (): LlmExtractor => ({
      extract: async () => {
        const next = draftedQueue.shift()!;
        if (next.status === "not_found") return { ok: true, status: "not_found", confidence: 0.2, belowThreshold: true, draft: null, groundingScore: null, attemptsUsed: 1, latencyMs: 10 };
        return {
          ok: true, status: "found", confidence: 0.92, belowThreshold: false, groundingScore: 1, attemptsUsed: 1, latencyMs: 12,
          draft: { status: "found", title: next.title, startISO: next.startISO, endISO: next.endISO, location: next.location, partialTemporal: { knownDateISO: next.startISO.slice(0, 10), knownTime24h: next.startISO.slice(11, 16), meridiemHint: "am" }, missingFields: [], ambiguityNote: null, sourceSnippet: next.snippet }
        };
      },
      testConnection: vi.fn()
    })
  });
  return { local, client, httpLog, draftedQueue, orchestrator };
}

describe("Level 1 Direct Calendar Edit (PATCH) & Delete (DELETE)", () => {
  it("detects 'đổi là 9h sáng hẳn đi chạy bộ' and cancellation cues in Vietnamese prefilter", () => {
    expect(evaluateVietnameseIntent("8h sáng mai đi chạy bộ nhé").shouldExtract).toBe(true);
    expect(evaluateVietnameseIntent("đổi là 9h sáng hẳn đi chạy bộ").shouldExtract).toBe(true);
    expect(evaluateVietnameseIntent("đổi là 9h hẳn đi chạy bộ").shouldExtract).toBe(true);
    expect(evaluateVietnameseIntent("9h chạy bộ nhé").shouldExtract).toBe(true);
    expect(evaluatePrefilterWindow([
      { chatId: "c1", text: "8h sáng mai đi chạy bộ nhé", timestampMs: 1_000 },
      { chatId: "c1", text: "hủy buổi chạy bộ đi", timestampMs: 2_000 }
    ]).shouldExtract).toBe(true);
  });

  it("chains create (POST) -> reschedule (PATCH with 401 refresh & UI diff) -> cancel (DELETE) and fails closed on forgery or 404", async () => {
    let force401Once = true;
    const { local, client, httpLog, draftedQueue, orchestrator } = setupOrchestratorEnv({
      onCalendarHttp: (method, url) => {
        if (method === "PATCH" && url.includes("missing999")) return new Response("gone", { status: 404 });
        if (method === "PATCH" && force401Once) { force401Once = false; return new Response("unauthorized", { status: 401 }); }
        if (method === "DELETE") return new Response(null, { status: 204 });
        const idMatch = /\/events\/([a-v0-9]+)/.exec(url);
        return new Response(JSON.stringify({ id: idMatch?.[1] ?? "ev-created", htmlLink: "https://calendar.google.com/calendar/event?eid=updated1" }), { status: 200 });
      }
    });
    await local.set({ [STORAGE_KEYS.SETTINGS]: { schemaVersion: "1.0.0", geminiApiKey: "AIzaValidTestKey", model: "gemini-2.5-flash", defaultDurationMinutes: 60 } });
    await orchestrator.handleMessage({ version: 1, type: "SET_CONSENT", granted: true, acknowledgedTermsVersion: "rev3" }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "TOGGLE_CHAT_OPT_IN", chatId: "chat-run", label: "Nhóm Chạy", enabled: true }, POPUP);
    await orchestrator.handleMessage({ version: 1, type: "AUTH_CONNECT" }, POPUP);

    // 1. Initial save at 8h -> POST
    draftedQueue.push({ status: "found", title: "Đi chạy bộ", startISO: "2026-12-08T08:00:00+07:00", endISO: "2026-12-08T09:00:00+07:00", location: "Công viên", snippet: "8h sáng mai đi chạy bộ" });
    const ext1 = await orchestrator.handleMessage({ version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r1", chatId: "chat-run", messages: [{ chatId: "chat-run", sourceMessageId: "m1", text: "8h sáng mai đi chạy bộ", timestampMs: 1_000 }], referenceTimeISO: "2026-12-07T16:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" }, ZALO_TAB) as { ok: true; data: ContentExtractionReply };
    await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: ext1.data.suggestionId!, draftRevision: ext1.data.draftRevision!, expectedChatId: "chat-run", draft: { title: ext1.data.draft!.title!, startISO: ext1.data.draft!.startISO!, endISO: ext1.data.draft!.endISO!, location: ext1.data.draft!.location, sourceSnippet: ext1.data.draft!.sourceSnippet, missingFields: [] } }, ZALO_TAB);
    const savedEventId = /"id":"([a-v0-9]+)"/.exec(httpLog[0]!.body!)![1]!;
    expect(httpLog[0]?.method).toBe("POST");

    // 2. Reschedule 8h -> 9h -> card shows diff, Cập nhật lịch cũ & Tạo lịch mới, PATCH refreshes 401
    draftedQueue.push({ status: "found", title: "Đi chạy bộ", startISO: "2026-12-08T09:00:00+07:00", endISO: "2026-12-08T10:00:00+07:00", location: "Công viên", snippet: "đổi là 9h sáng hẳn đi chạy bộ" });
    const ext2 = await orchestrator.handleMessage({ version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r2", chatId: "chat-run", focusFromIndex: 1, messages: [{ chatId: "chat-run", sourceMessageId: "m1", text: "8h sáng mai đi chạy bộ", timestampMs: 1_000 }, { chatId: "chat-run", sourceMessageId: "m2", text: "đổi là 9h sáng hẳn đi chạy bộ", timestampMs: 2_000 }], referenceTimeISO: "2026-12-07T16:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" }, ZALO_TAB) as { ok: true; data: ContentExtractionReply };
    expect(ext2.data.targetEvent?.mode).toBe("update");
    expect(ext2.data.targetEvent?.calendarEventId).toBe(savedEventId);

    const queue = new SuggestionQueueStore();
    queue.enqueue({ suggestionId: ext2.data.suggestionId!, draftRevision: ext2.data.draftRevision!, chatId: "chat-run", origin: "automatic", draft: ext2.data.draft!, confidence: 0.92, status: "suggested", errorMessage: null, fallbackTemplateUrl: null, htmlLink: null, targetEvent: ext2.data.targetEvent });
    const saveCalls: Array<{ draft: CompleteEventDraft; saveMode?: "create_new" | "update_existing" }> = [];
    const card = new SuggestionCardController({ doc: document, queue, fallbackOffset: "+07:00", callbacks: { onSave: (p) => saveCalls.push({ draft: p.draft, ...(p.saveMode ? { saveMode: p.saveMode } : {}) }), onDelete: vi.fn(), onDismiss: vi.fn() } });
    card.render();
    const shadow = card.getShadowRoot()!;
    expect(shadow.querySelector("[data-role='saved-diff-banner']")?.textContent).toContain("08:00–09:00");
    expect(card.handleUserAction("update-existing", { isTrusted: false })).toBe(false);
    expect(card.handleUserAction("save", { isTrusted: true })).toBe(true);
    expect(saveCalls[0]?.saveMode).toBe("create_new");
    expect(card.handleUserAction("update-existing", { isTrusted: true })).toBe(true);
    expect(saveCalls[1]?.saveMode).toBe("update_existing");

    const patchRes = await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: ext2.data.suggestionId!, draftRevision: ext2.data.draftRevision!, expectedChatId: "chat-run", saveMode: "update_existing", draft: saveCalls[1]!.draft }, ZALO_TAB) as { ok: true; data: { saved: boolean; calendarEventId: string } };
    expect(patchRes.data.saved).toBe(true);
    expect(patchRes.data.calendarEventId).toBe(savedEventId);
    expect(httpLog.filter((h) => h.method === "PATCH")).toHaveLength(2);
    expect(httpLog.at(-1)?.body).toContain("2026-12-08T09:00:00+07:00");

    // 404 on missing remote event returns helpful message suggesting Tạo lịch mới
    const missing404 = await client.updateExistingEvent({ suggestionId: "s-404", fingerprint: "fp-404", calendarEventId: "a001missing999", draft: saveCalls[1]!.draft });
    expect(missing404.ok).toBe(false);
    if (!missing404.ok) expect(missing404.message).toContain("Tạo lịch mới");

    // 3. Chained cancel observes previous 09:00 and triggers DELETE (blocked from Options)
    draftedQueue.push({ status: "not_found", title: "", startISO: "", endISO: "", location: null, snippet: "" });
    const extCancel = await orchestrator.handleMessage({ version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r3", chatId: "chat-run", focusFromIndex: 2, messages: [{ chatId: "chat-run", sourceMessageId: "m1", text: "8h sáng mai đi chạy bộ", timestampMs: 1_000 }, { chatId: "chat-run", sourceMessageId: "m2", text: "đổi là 9h sáng hẳn đi chạy bộ", timestampMs: 2_000 }, { chatId: "chat-run", sourceMessageId: "m3", text: "hủy buổi chạy bộ mai nhé", timestampMs: 3_000 }], referenceTimeISO: "2026-12-07T16:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" }, ZALO_TAB) as { ok: true; data: ContentExtractionReply };
    expect(extCancel.data.targetEvent?.mode).toBe("cancel");
    expect(extCancel.data.targetEvent?.previousStartISO).toBe("2026-12-08T09:00:00+07:00");
    expect((await orchestrator.handleMessage({ version: 1, type: "DELETE_CALENDAR_EVENT", suggestionId: extCancel.data.suggestionId!, draftRevision: extCancel.data.draftRevision!, expectedChatId: "chat-run" }, OPTIONS)).ok).toBe(false);
    const delRes = await orchestrator.handleMessage({ version: 1, type: "DELETE_CALENDAR_EVENT", suggestionId: extCancel.data.suggestionId!, draftRevision: extCancel.data.draftRevision!, expectedChatId: "chat-run" }, ZALO_TAB) as { ok: true; data: { deleted: boolean } };
    expect(delRes.data.deleted).toBe(true);
    expect(httpLog.at(-1)?.method).toBe("DELETE");

    // 4. Forging update_existing or delete on a plain suggestion fails closed
    draftedQueue.push({ status: "found", title: "Họp mới", startISO: "2026-12-09T14:00:00+07:00", endISO: "2026-12-09T15:00:00+07:00", location: null, snippet: "Thứ 4 14h họp mới" });
    const extPlain = await orchestrator.handleMessage({ version: 1, type: "EXTRACT_AUTOMATIC", requestId: "r4", chatId: "chat-run", messages: [{ chatId: "chat-run", sourceMessageId: "m4", text: "Thứ 4 14h họp mới", timestampMs: 4_000 }], referenceTimeISO: "2026-12-07T16:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" }, ZALO_TAB) as { ok: true; data: ContentExtractionReply };
    expect((await orchestrator.handleMessage({ version: 1, type: "CREATE_CALENDAR_EVENT", suggestionId: extPlain.data.suggestionId!, draftRevision: extPlain.data.draftRevision!, expectedChatId: "chat-run", saveMode: "update_existing", draft: { title: "Họp mới", startISO: "2026-12-09T14:00:00+07:00", endISO: "2026-12-09T15:00:00+07:00", location: null, sourceSnippet: "Thứ 4 14h họp mới", missingFields: [] } }, ZALO_TAB)).ok).toBe(false);
    card.unmount();
  });
});
