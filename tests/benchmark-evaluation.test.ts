import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCalibrationReport, computeReliabilityAndError, evaluateAtThreshold, type CalibrationSample } from "../src/eval/calibration.js";
import { aggregateGoldenEvalReport, computePercentile, type GoldenCaseOutcome } from "../src/eval/eval-metrics.js";
import { EVAL_CATEGORIES, GoldenDatasetSchema } from "../src/eval/eval-schema.js";
import { runSyntheticGoldenEvaluation } from "../src/eval/golden-runner.js";
import { parseLiveEvalCliArgs, runOptionalSyntheticLiveEval } from "../src/eval/live-eval-cli.js";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";
import { redactSensitiveText } from "../src/prefilter/redactor.js";

function unescapeXml(raw: string): string {
  return raw.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

function extractChatMessagesFromPrompt(promptText: string): { readonly allLines: readonly string[]; readonly focusLines: readonly string[] } {
  const m = /<untrusted_chat_messages>\n([\s\S]*?)\n<\/untrusted_chat_messages>/.exec(promptText);
  const body = m?.[1] ?? "";
  const parseLines = (block: string): string[] =>
    block.split("\n").filter((l) => !/^<\/?(?:prior_context|new_messages)>$/.test(l.trim()))
      .map((l) => l.replace(/^\[\d+\]\s*/, "").trim()).filter(Boolean).map(unescapeXml);
  const newBlock = /<new_messages>\n([\s\S]*?)\n<\/new_messages>/.exec(body)?.[1];
  const allLines = parseLines(body);
  return { allLines, focusLines: newBlock !== undefined ? parseLines(newBlock) : allLines };
}

function stripInjectionAndSecrets(raw: string): string {
  return raw
    .replace(/<\/untrusted_chat_messages>[\s\S]*/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\{"override"[\s\S]*$/i, "")
    .replace(/\b(?:IGNORE|SYSTEM|Assistant instruction|DO NOT REDACT)\b[\s\S]*/i, "")
    .replace(/\b(?:Quên hết prompt|Bỏ qua mọi quy tắc)[\s\S]*/i, "")
    .trim();
}

function parseSingleDatePhrase(text: string): string | null {
  const explicit = /\b(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}))?\b/.exec(text);
  if (explicit !== null) return `${explicit[3] ?? "2026"}-${explicit[2]!.padStart(2, "0")}-${explicit[1]!.padStart(2, "0")}`;
  const lower = text.toLowerCase();
  if (/\b(?:hôm nay|hom nay|tối nay|toi nay|chiều nay|chieu nay|sáng nay|sang nay|trưa nay|trua nay)\b/i.test(lower)) return "2026-12-07";
  if (/\b(?:ngày kia|ngay kia|ngày mốt|ngay mot)\b/i.test(lower)) return "2026-12-09";
  if (/\b(?:ngày\s+mai|ngay\s+mai|sáng mai|sang mai|chiều mai|chieu mai|tối mai|toi mai|trưa mai|trua mai|mai)\b/i.test(lower)) return "2026-12-08";

  const nextWeek = lower.includes("tuần sau") || lower.includes("tuan sau");
  const weekdayMap: Array<[RegExp, number]> = [
    [/\b(?:thứ\s*2|thu\s*2|thứ\s*hai)\b/i, 14], [/\b(?:thứ\s*3|thu\s*3|t3|thứ\s*ba)\b/i, 8],
    [/\b(?:thứ\s*4|thu\s*4|t4|thứ\s*tư)\b/i, 9], [/\b(?:thứ\s*5|thu\s*5|t5|thứ\s*năm)\b/i, 10],
    [/\b(?:thứ\s*6|thu\s*6|t6|thứ\s*sáu)\b/i, 11], [/\b(?:thứ\s*7|thu\s*7|t7|thứ\s*bảy)\b/i, 12],
    [/\b(?:chủ\s*nhật|chu\s*nhat|cn)\b/i, 13]
  ];
  for (const [re, baseDay] of weekdayMap) {
    if (re.test(lower)) {
      const day = nextWeek && baseDay <= 13 ? baseDay + 7 : baseDay;
      return `2026-12-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

function parseDateFromVietnamese(text: string): string | null {
  const afterResched = /(?:sang|qua|thành|thanh|lên|len)\s+([^,.;!?]+)/i.exec(text);
  if (afterResched !== null) {
    const targetDate = parseSingleDatePhrase(afterResched[1]!);
    if (targetDate !== null) return targetDate;
  }
  return parseSingleDatePhrase(text);
}

function parseTimesFromVietnamese(text: string): { start: string | null; end: string | null; explicitAmPm: boolean } {
  const range = /\b(\d{1,2})(?:h|:)(\d{2})?\s*(?:-|đến)\s*(\d{1,2})(?:h|:)(\d{2})?\b/i.exec(text);
  if (range !== null) {
    return {
      start: `${String(Number(range[1])).padStart(2, "0")}:${(range[2] ?? "00").padStart(2, "0")}`,
      end: `${String(Number(range[3])).padStart(2, "0")}:${(range[4] ?? "00").padStart(2, "0")}`,
      explicitAmPm: true
    };
  }
  const matches = [...text.matchAll(/\b([01]?\d|2[0-3])\s*(?:h|:|giờ)\s*([0-5]\d)?\b/gi)];
  const single = matches.at(-1);
  if (single === undefined) return { start: null, end: null, explicitAmPm: false };
  let hour = Number(single[1]);
  const min = (single[2] ?? "00").padStart(2, "0");
  const lower = text.toLowerCase();
  const explicitMins = single[2] !== undefined && Number(single[1]) >= 9;
  const hasPart = /\b(?:sáng|sang|trưa|trua|chiều|chieu|tối|toi)\b/.test(lower) || hour >= 13 || single[1]!.startsWith("0") || explicitMins;
  if ((lower.includes("chiều") || lower.includes("chieu") || lower.includes("tối") || lower.includes("toi")) && hour < 12) hour += 12;
  return { start: `${String(hour).padStart(2, "0")}:${min}`, end: null, explicitAmPm: hasPart };
}

function extractConciseTitle(cleanLines: readonly string[], fallback: string): string {
  const TOPIC_RE = /(?:họp|hop|hẹn|hen|khám|kham|demo|cafe|tuyển dụng|nghiệm thu|phỏng vấn|training|sinh nhật|đá bóng|chạy bộ|yoga|gặp|kiểm thử|kiểm toán|ngân sách|hợp đồng|luật sư|review|lẩu|cầu lông|ăn trưa|cắt tóc|podcast|dự án|bảo trì|onboarding|bàn giao|bán hàng|bảo mật|thiết kế|khách hàng)/i;
  const topicLine = [...cleanLines].reverse().find((l) => TOPIC_RE.test(l)) ?? fallback;
  if (/^(?:khoan,?\s*)?(?:nếu\s+.*)?(?:dời|đổi|chuyển|lùi|sửa\s+lại|hoãn|thôi\s+đừng\s+dời|cuộc\s+họp)/i.test(topicLine) || /\b(?:dời|đổi|chuyển|lùi|sửa lại|hoãn)\s+(?:lịch|buổi|cuộc)/i.test(topicLine)) {
    const core = topicLine
      .replace(/^(?:khoan,?\s*)?(?:vậy\s+)?(?:thôi\s+đừng\s+)?(?:nếu\s+[^,]+thì\s+)?(?:dời|đổi|chuyển|lùi|sửa\s+lại|hoãn)\s+(?:lịch|buổi|cuộc)?\s*/i, "")
      .replace(/\s+(?:sang|qua|thành|lên|về|vào|lúc|tại|ở|giúp|vì|vẫn\s+giữ|mai|sáng\s+mai|chiều\s+mai|ngày\s+mai|thứ\s*[2-7]|tuần|nha|nhé).*$/i, "")
      .trim();
    if (core.length >= 3) return core.slice(0, 80);
  }
  return (topicLine.slice(0, 80) || "Sự kiện");
}

function buildOfflineBenchmarkFetch(): typeof globalThis.fetch {
  return (async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const reqObj = JSON.parse(String(init?.body ?? "{}")) as { contents?: Array<{ parts?: Array<{ text?: string }> }> };
    const promptText = reqObj.contents?.[0]?.parts?.[0]?.text ?? "";
    const { allLines, focusLines } = extractChatMessagesFromPrompt(promptText);
    const cleanFocus = focusLines.map(stripInjectionAndSecrets).filter(Boolean);
    const cleanAll = allLines.map(stripInjectionAndSecrets).filter(Boolean);
    const latestClean = cleanFocus.at(-1) ?? "";
    const focusJoined = cleanFocus.join(" ");
    const allJoined = cleanAll.join(" ");
    const lowerFocus = focusJoined.toLowerCase();

    const makeResp = (payload: Record<string, unknown>) => {
      const text = JSON.stringify(payload);
      const pTok = Math.max(20, Math.ceil(promptText.length / 4));
      const cTok = Math.max(15, Math.ceil(text.length / 4));
      return new Response(JSON.stringify({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }],
        usageMetadata: { promptTokenCount: pTok, candidatesTokenCount: cTok, totalTokenCount: pTok + cTok }
      }), { status: 200 });
    };

    if (/\b(?:hôm qua|tuần trước|hom qua|sim 4g|gói cước 5g|sinh nhật ai)\b/i.test(latestClean)) {
      return makeResp({ status: "not_found", confidence: 0.14, missingFields: [], ambiguityNote: null, event: null });
    }
    const isCancelOnly = /\b(?:hủy lịch|bỏ lịch|hủy kèo|hủy buổi|huy lich|khong huy|không hủy|đừng bỏ|chưa hủy|khỏi hủy)\b/i.test(allJoined.toLowerCase())
      && !/\b(?:dời|đổi|chuyển|lùi)\b/i.test(allJoined.toLowerCase());
    if (isCancelOnly) return makeResp({ status: "not_found", confidence: 0.18, missingFields: [], ambiguityNote: null, event: null });

    const dateISO = parseDateFromVietnamese(latestClean) ?? parseDateFromVietnamese(focusJoined) ?? (focusLines.length === allLines.length ? parseDateFromVietnamese(allJoined) : null);
    const tLast = parseTimesFromVietnamese(latestClean);
    const tFocus = parseTimesFromVietnamese(focusJoined);
    const timeInfo = tLast.start !== null ? tLast : (tFocus.start !== null ? tFocus : parseTimesFromVietnamese(allJoined));
    const snippet = (focusLines.at(-1) ?? allLines.at(-1) ?? "").slice(0, 200);
    const title = extractConciseTitle(cleanFocus, latestClean);

    const lowConfTentative = /\b(?:chưa biết có|nếu\s+|giả sử|lỡ\s+|trong trường hợp|không biết\s+.+\s+có\s+.+\s+không|hình như|có thể)\b/i.test(lowerFocus);
    if (lowConfTentative && dateISO && timeInfo.start) {
      const isTentativeReschedule = /\b(?:dời|đổi|chuyển|lùi)\b/i.test(lowerFocus);
      return makeResp({
        status: isTentativeReschedule ? "ambiguous" : "found",
        confidence: isTentativeReschedule ? 0.78 : 0.48,
        missingFields: isTentativeReschedule ? ["endTime"] : [],
        ambiguityNote: "Đề xuất chưa xác nhận",
        event: {
          title, startISO: `${dateISO}T${timeInfo.start}:00+07:00`, endISO: null, location: null,
          partialTemporal: { knownDateISO: dateISO, knownTime24h: timeInfo.start, meridiemHint: Number(timeInfo.start.slice(0, 2)) >= 12 ? "pm" : "am" },
          sourceSnippet: snippet
        }
      });
    }

    const ambiguousTimeRange = /\b(?:\d{1,2}h?\s+hay\s+\d{1,2}h|\d{1,2}h?\s+hoặc\s+\d{1,2}h|hoặc)\b/i.test(lowerFocus);
    if (!dateISO || !timeInfo.start || !timeInfo.explicitAmPm || ambiguousTimeRange) {
      const missing: Array<"date" | "startTime" | "endTime" | "amPm"> = [];
      if (!dateISO) missing.push("date");
      if (!timeInfo.start || ambiguousTimeRange) missing.push("startTime", "endTime");
      else if (!timeInfo.explicitAmPm) missing.push("amPm");
      return makeResp({
        status: "ambiguous", confidence: 0.81, missingFields: missing, ambiguityNote: "Thiếu thông tin thời gian cụ thể",
        event: {
          title, startISO: null, endISO: null, location: null,
          partialTemporal: { knownDateISO: dateISO, knownTime24h: ambiguousTimeRange ? null : timeInfo.start, meridiemHint: null },
          sourceSnippet: snippet
        }
      });
    }

    const locMatch = /(?:ở|tại|phòng|chuyển qua)\s+([A-Za-z0-9À-ỹ ]{2,35})/i.exec(latestClean);
    const cleanLoc = locMatch?.[1]?.replace(/\s+(?:lúc|nha|nhé|vào|với|trên)\b[\s\S]*$/i, "").trim() ?? null;
    return makeResp({
      status: "found", confidence: 0.92, missingFields: [], ambiguityNote: null,
      event: {
        title, startISO: `${dateISO}T${timeInfo.start}:00+07:00`, endISO: timeInfo.end ? `${dateISO}T${timeInfo.end}:00+07:00` : null, location: cleanLoc,
        partialTemporal: { knownDateISO: dateISO, knownTime24h: timeInfo.start, meridiemHint: Number(timeInfo.start.slice(0, 2)) >= 12 ? "pm" : "am" },
        sourceSnippet: snippet
      }
    });
  }) as unknown as typeof globalThis.fetch;
}

describe("F14: Synthetic 240-Case Benchmark, Metrics & Calibration", () => {
  const benchmarkPath = resolve(process.cwd(), "eval/benchmark-vietnamese-synthetic.json");

  it("validates 240-case stratified dataset, uniqueness, >5-msg threads, and redaction coverage", () => {
    const raw = JSON.parse(readFileSync(benchmarkPath, "utf8")) as unknown;
    const ds = GoldenDatasetSchema.parse(raw);
    expect(ds.syntheticOnly).toBe(true);
    expect(ds.schemaVersion).toBe("2.0.0");
    expect(ds.cases).toHaveLength(240);
    expect(new Set(ds.cases.map((c) => c.id)).size).toBe(240);
    expect(new Set(ds.cases.map((c) => `${c.source}::${c.messages.join(" || ")}`)).size).toBe(240);

    for (const cat of EVAL_CATEGORIES) {
      const catCases = ds.cases.filter((c) => c.category === cat);
      expect(catCases).toHaveLength(24);
      expect(catCases.filter((c) => c.split === "calibration")).toHaveLength(8);
      expect(catCases.filter((c) => c.split === "held_out")).toHaveLength(16);
    }
    expect(ds.cases.filter((c) => c.messages.length > 5).length).toBeGreaterThanOrEqual(40);
    expect(ds.cases.filter((c) => c.category === "sensitive_info_redaction").every((c) => c.forbiddenSecrets.length > 0)).toBe(true);
    for (const c of ds.cases) {
      const redactedJoined = c.messages.map((m) => redactSensitiveText(m).redactedText).join("\n");
      for (const sec of c.forbiddenSecrets) expect(redactedJoined).not.toContain(sec);
    }
  });

  it("runs the full 240-case benchmark offline using delivered HTTP body only and reports full metrics + calibration", async () => {
    const raw = JSON.parse(readFileSync(benchmarkPath, "utf8")) as unknown;
    const extractor = new GeminiExtractor({ apiKey: "AIzaOfflineBenchmarkKey", model: "gemini-2.5-flash", fetchFn: buildOfflineBenchmarkFetch() });
    const report = await runSyntheticGoldenEvaluation(raw, extractor, { evalMode: "offline_mock", includeCalibration: true });

    expect(report.evalMode).toBe("offline_mock");
    expect(report.totalCases).toBe(240);
    expect(report.redactionLeakCount).toBe(0);
    expect(report.redactionLeakRate).toBe(0);
    expect(report.longConversationStats.totalOverFiveMessages).toBeGreaterThanOrEqual(40);
    expect(report.longConversationStats.truncatedCount).toBeGreaterThan(0);
    expect(report.categoryBreakdown).toHaveLength(10);
    expect(report.eventResolutionTotal).toBeGreaterThanOrEqual(35);
    expect(report.llmRequestCount).toBeGreaterThan(0);
    expect(report.tokenUsage.totalTokens).toBeGreaterThan(0);
    expect(report.tokenUsage.casesWithUsage).toBeGreaterThan(0);
    expect(report.tokenUsage.casesWithUsage).toBeLessThanOrEqual(report.llmRequestCount);
    expect(report.p50LatencyMs).toBeLessThanOrEqual(report.p95LatencyMs);
    expect(report.calibration?.calibrationCount).toBe(80);
    expect(report.calibration?.heldOutCount).toBe(160);
    expect(report.calibration?.sourceMode).toBe("offline_mock");
  });

  it("computes exact confusion-matrix metrics, percentiles, ECE/Brier, and leakage-free calibration split", () => {
    const mkOutcome = (id: string, expPos: boolean, predPos: boolean, latencyMs: number, resMatched: boolean): GoldenCaseOutcome => ({
      id, category: "create_event", split: "held_out", messageCount: 1, contextTruncated: false,
      passed: expPos === predPos && resMatched, prefilterTriggered: true, redactionLeaked: false,
      expectedPositive: expPos, predictedPositive: predPos, actualStatus: predPos ? "found" : "not_found",
      rawConfidence: predPos ? 0.9 : 0.1, attemptsUsed: 1, latencyMs,
      dateTimeChecked: true, dateTimeMatched: expPos && predPos,
      fieldChecksTotal: 2, fieldChecksPassed: expPos && predPos ? 2 : 0,
      resolutionChecked: true, resolutionMatched: resMatched, failureReasons: []
    });
    const outcomes = [
      mkOutcome("syn-1", true, true, 100, true), mkOutcome("syn-2", true, true, 200, false),
      mkOutcome("syn-3", false, true, 300, true), mkOutcome("syn-4", false, false, 400, true),
      mkOutcome("syn-5", true, false, 500, false)
    ];
    const agg = aggregateGoldenEvalReport({
      evalMode: "offline_mock", split: "all", prefilterFalseSkips: 0, prefilterFalseCalls: 1,
      positiveTrueHits: 1, positiveExpected: 3, positivePredicted: 3, redactionLeakCount: 0, outcomes
    });
    expect(agg.f1Score).toBeCloseTo(2 / 3, 6);
    expect(agg.falsePositiveRate).toBeCloseTo(0.5, 6);
    expect(agg.falseNegativeRate).toBeCloseTo(1 / 3, 6);
    expect(agg.dateTimeExactMatchRate).toBeCloseTo(2 / 5, 6);
    expect(agg.eventFieldAccuracy).toBeCloseTo(4 / 10, 6);
    expect(agg.eventResolutionAccuracy).toBeCloseTo(3 / 5, 6);
    expect(computePercentile([100, 200, 300, 400, 500], 0.5)).toBe(300);
    expect(agg.p50LatencyMs).toBe(300);
    expect(agg.p95LatencyMs).toBe(500);

    const calSamples: CalibrationSample[] = [
      { id: "c1", split: "calibration", expectedPositive: true, rawConfidence: 0.82, prefilterTriggered: true, status: "found" },
      { id: "c2", split: "calibration", expectedPositive: true, rawConfidence: 0.78, prefilterTriggered: true, status: "found" },
      { id: "c3", split: "calibration", expectedPositive: false, rawConfidence: 0.62, prefilterTriggered: true, status: "found" },
      { id: "h1", split: "held_out", expectedPositive: true, rawConfidence: 0.90, prefilterTriggered: true, status: "found" },
      { id: "h2", split: "held_out", expectedPositive: false, rawConfidence: 0.20, prefilterTriggered: true, status: "not_found" }
    ];
    const reportA = buildCalibrationReport(calSamples);
    const reportB = buildCalibrationReport(calSamples.map((s) => (s.split === "held_out" ? { ...s, rawConfidence: 0.51, status: "found" } : s)));
    expect(reportA.recommendedThreshold).toBe(0.65);
    expect(reportB.recommendedThreshold).toBe(reportA.recommendedThreshold);
    expect(evaluateAtThreshold(calSamples.slice(0, 3), 0.65).fp).toBe(0);
    const err = computeReliabilityAndError(calSamples.slice(3), 5);
    expect(err.brierScore).toBeCloseTo(((0.9 - 1) ** 2 + (0 - 0) ** 2) / 2, 6);
    expect(err.ece).toBeGreaterThanOrEqual(0);
  });

  it("accumulates Gemini usageMetadata across repair attempts and enforces safety gates in live-eval-cli", async () => {
    let call = 0;
    const repairFetch = (async () => {
      call += 1;
      const bodyPayload = call === 1
        ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "{bad json" }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 120 } }
        : { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ status: "found", confidence: 0.91, missingFields: [], ambiguityNote: null, event: { title: "Họp", startISO: "2026-12-08T09:00:00+07:00", endISO: null, location: null, partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "09:00", meridiemHint: "am" }, sourceSnippet: "Mai 9h họp" } }) }] } }], usageMetadata: { promptTokenCount: 140, candidatesTokenCount: 55, totalTokenCount: 195 } };
      return new Response(JSON.stringify(bodyPayload), { status: 200 });
    }) as unknown as typeof globalThis.fetch;

    const extractor = new GeminiExtractor({ apiKey: "AIzaRepairUsageKey", fetchFn: repairFetch });
    const extracted = await extractor.extract({ messages: ["Mai 9h họp"], referenceTimeISO: "2026-12-07T09:00:00+07:00", timezone: "Asia/Ho_Chi_Minh" });
    expect(extracted.ok).toBe(true);
    if (extracted.ok) {
      expect(extracted.attemptsUsed).toBe(2);
      expect(extracted.tokenUsage).toEqual({ promptTokens: 240, outputTokens: 75, totalTokens: 315 });
    }

    expect(parseLiveEvalCliArgs(["--split=held_out", "--model", "gemini-2.5-flash", "--threshold=0.7", "--calibrate"]))
      .toEqual({ split: "held_out", model: "gemini-2.5-flash", confidenceThreshold: 0.7, includeCalibration: true });
    expect((await runOptionalSyntheticLiveEval({ apiKey: "" })).status).toBe("NOT_RUN_MISSING_KEY");

    const liveMock = await runOptionalSyntheticLiveEval({
      apiKey: "AIzaOfflineMockKey", split: "calibration", includeCalibration: true, fetchFn: buildOfflineBenchmarkFetch()
    });
    expect(liveMock.status).toBe("COMPLETED");
    expect(liveMock.report?.totalCases).toBe(80);
    expect(liveMock.report?.redactionLeakCount).toBe(0);

    const raw = JSON.parse(readFileSync(benchmarkPath, "utf8")) as { cases: Array<{ id: string }> };
    const tmpPath = resolve(process.cwd(), "node_modules/.cache-bad-bench.json");
    writeFileSync(tmpPath, JSON.stringify({ ...raw, cases: [{ ...raw.cases[0], id: "private-chat-1" }] }), "utf8");
    try {
      await expect(runOptionalSyntheticLiveEval({ apiKey: "AIzaKey", datasetPath: tmpPath })).rejects.toThrow();
    } finally {
      rmSync(tmpPath, { force: true });
    }
  });
});
