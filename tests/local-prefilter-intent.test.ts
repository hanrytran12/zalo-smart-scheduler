import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../src/domain/schemas.js";
import {
  evaluatePrefilterWindow,
  evaluateVietnameseIntent
} from "../src/prefilter/intent-filter.js";
import { prepareAutomaticExtraction } from "../src/prefilter/pipeline.js";
import { toAsciiVietnamese } from "../src/prefilter/text-normalize.js";

describe("local-prefilter Vietnamese schedule intent filter", () => {
  it("returns shouldExtract=false for irrelevant casual chats, prices, telecom 5g, past-only recaps, and diacritic traps", () => {
    expect(toAsciiVietnamese("Ngày mai đi họp lúc 7h")).toBe("ngay mai di hop luc 7h");

    const irrelevantSamples = [
      "ok bạn nhé",
      "haha buồn cười quá",
      "ừ cảm ơn nhiều nha",
      "gửi file cho bạn rồi đó",
      "cái này 100k nhé",
      "chuyển khoản 500k rồi",
      "hôm qua trời mưa to quá",
      "hôm qua 7h họp xong rồi",
      "tuần trước 9h gặp khách hàng rồi",
      "hôm qua 15h đi ăn rồi",
      "nhớ mãi không quên",
      "mua một cái hộp sữa",
      "tôi đang đi học",
      "chiều nay nắng quá",
      "tối nay mưa to quá",
      "mạng 5g chậm quá",
      "số 15 đường Lê Lợi",
      "9h",
      "ok"
    ];

    for (const sample of irrelevantSamples) {
      const res = evaluateVietnameseIntent(sample);
      expect(res.shouldExtract, `Expected false for: ${sample}`).toBe(false);
    }
  });

  it("passes diacritic and ASCII Vietnamese relative dates (including sang/trua/chieu/toi nay), times, ambiguous date+action, and rescheduling cues", () => {
    const schedulingSamples = [
      "ngày mai đi họp vào lúc 7h sáng mai nhé",
      "ngay mai hop luc 7h sang",
      "chiều nay họp nhé",
      "tối nay đi ăn nhé",
      "sáng nay gặp khách nhé",
      "trưa nay ăn trưa không",
      "chieu nay hop team nha",
      "toi nay an toi nhe",
      "dời sang chiều nay đi",
      "chuyển qua thứ 5 nhé",
      "chiều T6 15h review đồ án",
      "chieu thu 6 15:00 review do an",
      "ngày mai họp nhé",
      "thứ 3 tuần sau phỏng vấn lúc 9 rưỡi",
      "chốt 20/12 lúc 8g30 gặp khách nhé",
      "thôi dời sang 8h30 đi",
      "doi sang thu 4 nhe",
      "lùi lịch sang 14:30 chiều nay",
      "tối nay 7pm ăn tối nhé"
    ];

    for (const sample of schedulingSamples) {
      const res = evaluateVietnameseIntent(sample);
      expect(res.shouldExtract, `Expected true for: ${sample}`).toBe(true);
      expect(res.signals.length).toBeGreaterThan(0);
    }
  });

  it("supports multi-message 2-char clock, weekday, and rescheduling follow-ups while blocking past-tense recaps and telecom 5g chatter", async () => {
    const baseMsg: ChatMessage = {
      sourceMessageId: "m-1",
      chatId: "chat-a",
      text: "mai họp lúc mấy giờ?",
      timestampMs: 1_700_000_000_000
    };

    expect(
      evaluatePrefilterWindow([
        baseMsg,
        { sourceMessageId: "m-2", chatId: "chat-a", text: "9h", timestampMs: 1_700_000_015_000 }
      ]).shouldExtract
    ).toBe(true);

    expect(
      evaluatePrefilterWindow([
        baseMsg,
        { sourceMessageId: "m-3", chatId: "chat-a", text: "thôi 8h30 đi", timestampMs: 1_700_000_030_000 }
      ]).shouldExtract
    ).toBe(true);

    expect(
      evaluatePrefilterWindow([
        { chatId: "chat-a", text: "tuần này họp nhé", timestampMs: 1_700_000_000_000 },
        { chatId: "chat-a", text: "thứ 5 đi", timestampMs: 1_700_000_020_000 }
      ]).shouldExtract
    ).toBe(true);

    const pastFollowUp = await prepareAutomaticExtraction({
      chatId: "chat-a",
      messages: [
        baseMsg,
        { chatId: "chat-a", text: "hôm qua 7h họp xong rồi", timestampMs: 1_700_000_040_000 }
      ]
    });
    expect(pastFollowUp.shouldExtract).toBe(false);

    expect(
      evaluatePrefilterWindow([
        baseMsg,
        { chatId: "chat-a", text: "mạng 5g chậm quá", timestampMs: 1_700_000_050_000 }
      ]).shouldExtract
    ).toBe(false);

    expect(
      evaluatePrefilterWindow([
        baseMsg,
        { sourceMessageId: "m-4", chatId: "chat-a", text: "ok bạn nhé", timestampMs: 1_700_000_060_000 }
      ]).shouldExtract
    ).toBe(false);

    expect(evaluatePrefilterWindow([]).shouldExtract).toBe(false);
  });
});
