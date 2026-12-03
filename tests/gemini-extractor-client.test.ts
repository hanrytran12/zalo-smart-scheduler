import { describe, expect, it } from "vitest";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";
import type { FetchLike } from "../src/llm/gemini-http.js";

function makeGeminiResponse(payload: unknown, finishReason = "STOP", status = 200): Response {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return new Response(
    JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }),
    { status, headers: { "Content-Type": "application/json" } }
  );
}

const VALID_FOUND = {
  status: "found",
  confidence: 0.92,
  missingFields: [],
  ambiguityNote: null,
  event: {
    title: "Đi họp",
    startISO: "2026-12-04T07:00:00+07:00",
    endISO: null,
    location: null,
    partialTemporal: { knownDateISO: "2026-12-04", knownTime24h: "07:00", meridiemHint: "am" },
    sourceSnippet: "ngày mai đi họp vào lúc 7h sáng mai nhé"
  }
};

const BASE_REQ = {
  messages: ["ngày mai đi họp vào lúc 7h sáng mai nhé"],
  referenceTimeISO: "2026-12-03T20:00:00+07:00",
  timezone: "Asia/Ho_Chi_Minh"
};

describe("gemini-extractor HTTP client, retry budget, and rate-limit accounting", () => {
  it("sends API key strictly in x-goog-api-key header with zero query params and normalizes valid extraction", async () => {
    const calls: Array<{ url: string; headers: HeadersInit | undefined }> = [];
    let rateCount = 0;
    const extractor = new GeminiExtractor({
      apiKey: "AIzaSyTestSecretKey1234567890",
      model: "gemini-2.5-flash",
      fetchFn: async (url, init) => {
        calls.push({ url, headers: init.headers });
        return makeGeminiResponse(VALID_FOUND);
      },
      rateLimiter: { consumeAttempt: () => ({ allowed: (rateCount += 1) > 0 }) }
    });

    const res = await extractor.extract(BASE_REQ);
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(calls[0]?.url).not.toContain("?");
    expect((calls[0]?.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIzaSyTestSecretKey1234567890");
    expect(rateCount).toBe(1);
    if (res.ok) {
      expect(res.attemptsUsed).toBe(1);
      expect(res.draft?.endISO).toBe("2026-12-04T08:00:00+07:00");
    }
  });

  it("caps total attempts at <= 2 (non-additive across transient and repair retries) and counts retries in rateLimiter (AC-14)", async () => {
    let httpCalls = 0;
    let rateCalls = 0;
    const extractor1 = new GeminiExtractor({
      apiKey: "AIzaSyTestSecretKey1234567890",
      retryBaseMs: 0,
      retryJitterMs: 0,
      fetchFn: async () => {
        httpCalls += 1;
        return httpCalls === 1
          ? makeGeminiResponse({ ...VALID_FOUND, event: { ...VALID_FOUND.event, sourceSnippet: "fabricated text" } })
          : makeGeminiResponse(VALID_FOUND);
      },
      rateLimiter: { consumeAttempt: () => ({ allowed: (rateCalls += 1) > 0 }) }
    });
    const repaired = await extractor1.extract(BASE_REQ);
    expect(repaired.ok).toBe(true);
    expect(httpCalls).toBe(2);
    expect(rateCalls).toBe(2);

    // Non-additive cap: 503 on attempt 1 + malformed JSON on attempt 2 stops at 2 (never 3).
    let nonAddCalls = 0;
    const extractor2 = new GeminiExtractor({
      apiKey: "AIzaSyTestSecretKey1234567890",
      retryBaseMs: 0,
      retryJitterMs: 0,
      fetchFn: async () => {
        nonAddCalls += 1;
        return nonAddCalls === 1 ? new Response("err", { status: 503 }) : makeGeminiResponse("{bad json");
      }
    });
    const failed = await extractor2.extract(BASE_REQ);
    expect(failed.ok).toBe(false);
    expect(nonAddCalls).toBe(2);
    if (!failed.ok) {
      expect(failed.error.attemptsUsed).toBe(2);
      expect(failed.error.code).toBe("SCHEMA_INVALID");
    }

    // Rate-limit denial before retry attempt 2 stops before making a 2nd HTTP call.
    let quota = 1;
    let limitedCalls = 0;
    const retryDenied = await new GeminiExtractor({
      apiKey: "AIzaSyTestSecretKey1234567890",
      retryBaseMs: 0,
      retryJitterMs: 0,
      rateLimiter: { consumeAttempt: () => (quota-- > 0 ? { allowed: true } : { allowed: false }) },
      fetchFn: async () => {
        limitedCalls += 1;
        return new Response("err", { status: 503 });
      }
    }).extract(BASE_REQ);
    expect(retryDenied.ok).toBe(false);
    expect(limitedCalls).toBe(1);
    if (!retryDenied.ok) {
      expect(retryDenied.error.code).toBe("RATE_LIMITED");
      expect(retryDenied.error.attemptsUsed).toBe(1);
    }
  });

  it("performs 0 retries on 400/401/403/429/MAX_TOKENS/SAFETY/blockReason/abort/invalid-model and supports testConnection without leaking key", async () => {
    const secretKey = "AIzaSyNeverLeakThisKey123456789";
    const noRetryCases: Array<{ label: string; fetchFn: FetchLike; expectedCode: string }> = [
      { label: "400", fetchFn: async () => new Response("bad", { status: 400 }), expectedCode: "PROVIDER_ERROR" },
      { label: "401", fetchFn: async () => new Response("unauth", { status: 401 }), expectedCode: "PROVIDER_ERROR" },
      { label: "403", fetchFn: async () => new Response("forbid", { status: 403 }), expectedCode: "PROVIDER_ERROR" },
      { label: "429", fetchFn: async () => new Response("quota", { status: 429 }), expectedCode: "RATE_LIMITED" },
      { label: "MAX_TOKENS", fetchFn: async () => makeGeminiResponse(VALID_FOUND, "MAX_TOKENS"), expectedCode: "TRUNCATED_OUTPUT" },
      { label: "SAFETY", fetchFn: async () => makeGeminiResponse(VALID_FOUND, "SAFETY"), expectedCode: "PROVIDER_ERROR" },
      { label: "blockReason", fetchFn: async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 }), expectedCode: "PROVIDER_ERROR" }
    ];

    for (const tc of noRetryCases) {
      let calls = 0;
      const extractor = new GeminiExtractor({
        apiKey: secretKey,
        retryBaseMs: 0,
        retryJitterMs: 0,
        fetchFn: async (u, i) => {
          calls += 1;
          return tc.fetchFn(u, i);
        }
      });
      const res = await extractor.extract(BASE_REQ);
      expect(calls, `Unexpected retry on ${tc.label}`).toBe(1);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe(tc.expectedCode);
        expect(res.message).not.toContain(secretKey);
      }
    }

    const abortController = new AbortController();
    abortController.abort();
    const aborted = await new GeminiExtractor({ apiKey: secretKey }).extract({ ...BASE_REQ, signal: abortController.signal });
    expect(aborted.ok === false && aborted.error.code === "CANCELLED_BY_WIPE" && aborted.error.attemptsUsed === 0).toBe(true);

    let badModelCalls = 0;
    const badModel = await new GeminiExtractor({
      apiKey: secretKey,
      model: "../evil",
      fetchFn: async () => {
        badModelCalls += 1;
        return makeGeminiResponse(VALID_FOUND);
      }
    }).extract(BASE_REQ);
    expect(badModel.ok).toBe(false);
    expect(badModelCalls).toBe(0);

    const connOk = await new GeminiExtractor({ apiKey: secretKey, fetchFn: async () => makeGeminiResponse("pong") }).testConnection();
    expect(connOk.ok).toBe(true);
    const connFail = await new GeminiExtractor({ apiKey: secretKey, fetchFn: async () => new Response("denied", { status: 401 }) }).testConnection();
    expect(connFail.ok === false && connFail.code === "AUTH_FAILED" && !connFail.message.includes(secretKey)).toBe(true);
  });
});
