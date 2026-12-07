import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SuggestionRecordSchema, type SuggestionRecord } from "../src/domain/lifecycle.js";
import type { ChatMessage } from "../src/domain/schemas.js";
import { GoldenDatasetSchema } from "../src/eval/eval-schema.js";
import { buildPriorRecords } from "../src/eval/eval-grader.js";
import { runSyntheticGoldenEvaluation } from "../src/eval/golden-runner.js";
import { buildExtractionUserContent } from "../src/llm/prompt-builder.js";
import type { ExtractionRequest, ExtractionResult, LlmExtractor } from "../src/llm/extractor-port.js";
import { MAX_CONTEXT_CHARS, MAX_CONTEXT_MESSAGES, MAX_CONTEXT_TOKEN_BUDGET } from "../src/prefilter/adaptive-context.js";
import {
  buildSingleChatContextWindow,
  CrossChatMixingError,
  MAX_BUFFERED_HISTORY_MESSAGES,
  SingleChatWindowBuffer
} from "../src/prefilter/context-window.js";
import { buildCompactEventMemory, MAX_EVENT_MEMORY_CHARS, MAX_EVENT_MEMORY_ITEMS } from "../src/prefilter/event-state-memory.js";
import { prepareAutomaticExtraction } from "../src/prefilter/pipeline.js";

function makeRec(overrides: Partial<SuggestionRecord> & { suggestionId: string; chatId: string | null }): SuggestionRecord {
  const { suggestionId, chatId, ...rest } = overrides;
  return SuggestionRecordSchema.parse({
    suggestionId, fingerprint: `fp-${suggestionId}`, origin: "automatic", tabId: 1, chatId, draftRevision: 0, state: "Saved", confidence: 0.9,
    draft: {
      status: "found", title: "Họp Sprint Alpha", startISO: "2026-12-08T09:00:00+07:00", endISO: "2026-12-08T10:00:00+07:00",
      location: "Phòng A1", partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "09:00", meridiemHint: "am" },
      missingFields: [], ambiguityNote: null, sourceSnippet: "Mai 9h họp Sprint Alpha"
    },
    failure: null, calendarEventId: "a10101", htmlLink: "https://calendar.google.com/calendar/event?eid=a10101",
    createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, ...rest
  });
}

describe("F15: Adaptive Conversation Context & Compact Event-State Memory", () => {
  it("preserves early scheduling anchors across 15-turn threads, drops noise, enforces budgets, and remaps focusFromIndex", async () => {
    const msgs: ChatMessage[] = [
      { sourceMessageId: "m0", chatId: "chat-long", text: "Thứ 5 này team làm buổi review kiến trúc thanh toán nhé", timestampMs: 1_000 },
      ...Array.from({ length: 12 }, (_, idx) => ({
        sourceMessageId: `m${idx + 1}`,
        chatId: "chat-long",
        text: `Tin nhắn tán gẫu số ${idx + 1} về chuyện thời tiết`,
        timestampMs: 2_000 + idx * 100
      })),
      { sourceMessageId: "m13", chatId: "chat-long", text: "Xác nhận lại 14h30 chiều thứ 5 ở phòng B2 nha", timestampMs: 5_000 }
    ];

    const pre = await prepareAutomaticExtraction({ chatId: "chat-long", messages: msgs, focusFromIndex: 13 });
    expect(pre.shouldExtract).toBe(true);
    if (pre.shouldExtract) {
      expect(pre.truncated).toBe(true);
      expect(pre.droppedNoiseCount).toBe(12);
      expect(pre.messages.length).toBeLessThanOrEqual(MAX_CONTEXT_MESSAGES);
      expect(pre.combinedChars).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
      expect(pre.estimatedTokens).toBeLessThanOrEqual(MAX_CONTEXT_TOKEN_BUDGET);
      expect(pre.messages.map((m) => m.text)).toEqual([
        "Thứ 5 này team làm buổi review kiến trúc thanh toán nhé",
        "Xác nhận lại 14h30 chiều thứ 5 ở phòng B2 nha"
      ]);
      expect(pre.mappedFocusFromIndex).toBe(1);
    }
  });

  it("buffers up to 24 redacted messages in SingleChatWindowBuffer, clears recalled secret lines, and enforces chat isolation", () => {
    const buf = new SingleChatWindowBuffer();
    buf.push({ sourceMessageId: "m0", chatId: "chat-1", text: "Thứ 6 tuần này họp nghiệm thu thiết kế với OTP 739104", timestampMs: 1_000 });
    for (let i = 1; i <= 10; i += 1) {
      buf.push({ sourceMessageId: `b${i}`, chatId: "chat-1", text: `Chuyện ngoài lề thứ ${i} trời mát ghê`, timestampMs: 1_000 + i * 10 });
    }
    const lastPush = buf.push({ sourceMessageId: "m11", chatId: "chat-1", text: "15h00 chiều thứ 6 nha mọi người", timestampMs: 2_000 });
    expect(lastPush.messages[0]?.text).toContain("nghiệm thu thiết kế");
    expect(lastPush.messages[0]?.text).not.toContain("739104");
    expect(lastPush.messages.at(-1)?.text).toBe("15h00 chiều thứ 6 nha mọi người");
    expect(buf.getWindow("chat-1").redactionCount).toBe(0);

    // Recalled message matched cleanly even against redacted buffer
    const removed = buf.removeMessages("chat-1", { normalizedTexts: ["Thứ 6 tuần này họp nghiệm thu thiết kế với OTP 739104"] });
    expect(removed).toBe(1);
    expect(buf.getWindow("chat-1").messages.some((m) => m.text.includes("nghiệm thu thiết kế"))).toBe(false);

    // Ring buffer strictly caps retained history at 24 messages
    for (let i = 20; i < 50; i += 1) {
      buf.push({ sourceMessageId: `k${i}`, chatId: "chat-2", text: `dòng thứ ${i}`, timestampMs: i * 10 });
    }
    expect(buf.getWindow("chat-2").messages).toHaveLength(MAX_CONTEXT_MESSAGES);
    expect(MAX_BUFFERED_HISTORY_MESSAGES).toBe(24);
    expect(() => buildSingleChatContextWindow("chat-1", [{ chatId: "chat-other", text: "hi", timestampMs: 1 }])).toThrow(CrossChatMixingError);
  });

  it("builds compact chat-isolated event-state memory, redacts embedded secrets, boosts topics, and renders XML safely", () => {
    const records: SuggestionRecord[] = [
      makeRec({ suggestionId: "s-saved", chatId: "chat-a", calendarEventId: "a10101", updatedAt: 200 }),
      makeRec({
        suggestionId: "s-draft", chatId: "chat-a", state: "Suggested", calendarEventId: null, updatedAt: 300,
        draft: {
          status: "ambiguous", title: "Phỏng vấn ứng viên pass WifiPass@99", startISO: null, endISO: null,
          location: "Phòng B3", partialTemporal: { knownDateISO: "2026-12-09", knownTime24h: null, meridiemHint: null },
          missingFields: ["startTime", "endTime"], ambiguityNote: "Thiếu giờ", sourceSnippet: "Thứ 4 phỏng vấn"
        }
      }),
      makeRec({ suggestionId: "s-cancelled", chatId: "chat-a", calendarEventId: "a10102", targetEvent: { calendarEventId: "a10102", previousTitle: "Đã hủy", previousStartISO: "2026-12-09T09:00:00+07:00", previousEndISO: "2026-12-09T10:00:00+07:00", previousLocation: null, mode: "cancel" }, updatedAt: 400 }),
      makeRec({ suggestionId: "s-other-chat", chatId: "chat-b", calendarEventId: "b20202", updatedAt: 500 })
    ];

    const mem = buildCompactEventMemory("chat-a", records);
    expect(mem.chatId).toBe("chat-a");
    expect(mem.entries.length).toBeLessThanOrEqual(MAX_EVENT_MEMORY_ITEMS);
    expect(mem.totalChars).toBeLessThanOrEqual(MAX_EVENT_MEMORY_CHARS);
    expect(mem.entries.map((e) => e.eventRef)).toEqual(["s-draft", "a10101"]);
    const joined = mem.lines.join("\n");
    expect(joined).not.toContain("WifiPass@99");
    expect(joined).not.toContain("Đã hủy");
    expect(joined).not.toContain("b20202");
    expect(mem.topics).toContain("alpha");

    // Topic boost preserves a topical anchor message over untopical noise in >5-message window
    const win = buildSingleChatContextWindow("chat-a", [
      { sourceMessageId: "t0", chatId: "chat-a", text: "Khách hàng Alpha vừa gửi phản hồi mới", timestampMs: 100 },
      { sourceMessageId: "t1", chatId: "chat-a", text: "Nay kẹt xe ghê", timestampMs: 200 },
      { sourceMessageId: "t2", chatId: "chat-a", text: "Uống trà sữa chưa em", timestampMs: 300 },
      { sourceMessageId: "t3", chatId: "chat-a", text: "Trời hơi lạnh", timestampMs: 400 },
      { sourceMessageId: "t4", chatId: "chat-a", text: "Bánh mì ngon quá", timestampMs: 500 },
      { sourceMessageId: "t5", chatId: "chat-a", text: "Chuyển sang 16h30 chiều mai nhé", timestampMs: 600 }
    ], { candidateTopics: mem.topics });
    expect(win.messages.map((m) => m.text)).toEqual([
      "Khách hàng Alpha vừa gửi phản hồi mới",
      "Chuyển sang 16h30 chiều mai nhé"
    ]);

    const withMem = buildExtractionUserContent({
      messages: ["16h30 nhé"], eventMemory: mem.lines, referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(withMem).toContain("<active_event_memory>");
    expect(withMem).toContain("[draft:Tentative] Phỏng vấn ứng viên");
    expect(withMem).toContain("[saved:Confirmed] Họp Sprint Alpha");
    expect(withMem.indexOf("<active_event_memory>")).toBeLessThan(withMem.indexOf("<untrusted_chat_messages>"));

    const withoutMem = buildExtractionUserContent({
      messages: ["Mai 9h họp"], referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh"
    });
    expect(withoutMem).not.toContain("<active_event_memory>");
  });

  it("rescues >5-message head-loss benchmark cases and keeps zero redaction leaks", async () => {
    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "eval/benchmark-vietnamese-synthetic.json"), "utf8")) as unknown;
    const ds = GoldenDatasetSchema.parse(raw);

    const headLossIds = ["syn-123", "syn-124", "syn-147", "syn-148", "syn-172", "syn-244", "syn-268"];
    for (const id of headLossIds) {
      const c = ds.cases.find((item) => item.id === id)!;
      const chatId = `test-${id}`;
      const mem = c.priorEvents ? buildCompactEventMemory(chatId, buildPriorRecords(c, chatId)) : null;
      const pre = await prepareAutomaticExtraction({
        chatId,
        messages: c.messages.map((text, idx) => ({ sourceMessageId: `${id}-m${idx}`, chatId, text, timestampMs: 1_000 + idx * 10 })),
        ...(mem !== null && mem.topics.length > 0 ? { candidateTopics: mem.topics } : {})
      });
      expect(pre.shouldExtract, `Expected prefilter rescue for ${id}`).toBe(true);
      if (pre.shouldExtract) {
        expect(pre.messages.length).toBeLessThanOrEqual(MAX_CONTEXT_MESSAGES);
        expect(pre.messages[0]?.text, `Expected head context kept for ${id}`).toBe(c.messages[0]);
      }
    }

    // Verify long-thread pass rate via golden runner using delivered request messages only
    const deliveredOnlyExtractor: LlmExtractor = {
      testConnection: async () => ({ ok: true, model: "offline", latencyMs: 1 }),
      extract: async (req: ExtractionRequest): Promise<ExtractionResult> => {
        const joined = req.messages.join(" ").toLowerCase();
        const latest = req.messages.at(-1) ?? "";
        if (/\b(?:hủy kèo|hủy lịch|bỏ lịch|hủy buổi|huy lich)\b/i.test(joined)) {
          return { ok: true, status: "not_found", confidence: 0.15, belowThreshold: false, draft: null, groundingScore: null, attemptsUsed: 1, latencyMs: 1 };
        }
        const date = joined.includes("thứ 3") || joined.includes("15/12") ? "2026-12-15"
          : joined.includes("thứ 4") || joined.includes("ngày kia") ? "2026-12-09"
          : joined.includes("thứ 5") ? "2026-12-10"
          : joined.includes("thứ 6") ? "2026-12-11"
          : joined.includes("thứ 7") ? "2026-12-12"
          : joined.includes("chủ nhật") ? "2026-12-13"
          : joined.includes("17/12") ? "2026-12-17"
          : joined.includes("mai") ? "2026-12-08" : null;
        const m = /\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/i.exec(latest) ?? /\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/i.exec(joined);
        let hr = m ? Number(m[1]) : null;
        if (hr !== null && /\b(?:chiều|tối)\b/i.test(latest) && hr < 12) hr += 12;
        const time = hr !== null ? `${String(hr).padStart(2, "0")}:${(m![2] ?? "00").padStart(2, "0")}` : null;
        if (date === null || time === null) {
          return {
            ok: true, status: "ambiguous", confidence: 0.8, belowThreshold: false, groundingScore: 1, attemptsUsed: 1, latencyMs: 1,
            draft: {
              status: "ambiguous", title: req.messages[0]!.slice(0, 60), startISO: null, endISO: null, location: null,
              partialTemporal: { knownDateISO: date, knownTime24h: time, meridiemHint: null },
              missingFields: date ? ["startTime", "endTime"] : ["date", "endTime"], ambiguityNote: "Thiếu thời gian", sourceSnippet: latest.slice(0, 120)
            }
          };
        }
        const endH = String(Number(time.slice(0, 2)) + 1).padStart(2, "0");
        return {
          ok: true, status: "found", confidence: 0.92, belowThreshold: false, groundingScore: 1, attemptsUsed: 1, latencyMs: 1,
          draft: {
            status: "found", title: req.messages[0]!.slice(0, 80), startISO: `${date}T${time}:00+07:00`, endISO: `${date}T${endH}:${time.slice(3)}:00+07:00`,
            location: null, partialTemporal: { knownDateISO: date, knownTime24h: time, meridiemHint: Number(time.slice(0, 2)) >= 12 ? "pm" : "am" },
            missingFields: [], ambiguityNote: null, sourceSnippet: latest.slice(0, 120)
          }
        };
      }
    };

    const report = await runSyntheticGoldenEvaluation(raw, deliveredOnlyExtractor, { evalMode: "offline_mock" });
    expect(report.redactionLeakCount).toBe(0);
    expect(report.longConversationStats.totalOverFiveMessages).toBeGreaterThanOrEqual(45);
    expect(report.longConversationStats.passRateOverFiveMessages).toBeGreaterThanOrEqual(0.5);
  });
});
