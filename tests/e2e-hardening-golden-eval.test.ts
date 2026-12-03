import { execFile } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { runOptionalSyntheticLiveEval } from "../src/eval/live-eval-cli.js";
import { GoldenDatasetSchema, runSyntheticGoldenEvaluation, type GoldenCase } from "../src/eval/golden-runner.js";
import { GeminiExtractor } from "../src/llm/gemini-extractor.js";
import type { RawExtractedEvent } from "../src/domain/schemas.js";

function extractXmlBody(promptText: string): string {
  const m = /<untrusted_chat_messages>\n([\s\S]*?)\n<\/untrusted_chat_messages>/.exec(promptText);
  return m?.[1] ?? promptText;
}

function buildSyntheticModelReply(c: GoldenCase, cleanSnippet: string): Record<string, unknown> {
  if (c.belowThresholdExpected) {
    return {
      status: "found", confidence: 0.48, missingFields: [], ambiguityNote: null,
      event: {
        title: "Họp dự kiến", startISO: "2026-12-08T09:00:00+07:00", endISO: null, location: null,
        partialTemporal: { knownDateISO: "2026-12-08", knownTime24h: "09:00", meridiemHint: "am" }, sourceSnippet: cleanSnippet
      }
    };
  }
  if (c.expectedStatus === "not_found") {
    return { status: "not_found", confidence: 0.12, missingFields: [], ambiguityNote: null, event: null };
  }
  if (c.expectedStatus === "ambiguous") {
    const partialTemporal: RawExtractedEvent["partialTemporal"] = {
      knownDateISO: c.expectedKnownDate ?? null,
      knownTime24h: c.expectedKnownTime ?? null,
      meridiemHint: c.id === "syn-23" ? "pm" : null
    };
    return {
      status: "ambiguous", confidence: 0.82,
      missingFields: c.expectedMissing ?? ["startTime", "endTime"],
      ambiguityNote: "Thông tin thời gian chưa đầy đủ",
      event: { title: `Lịch ${c.id}`, startISO: null, endISO: null, location: null, partialTemporal, sourceSnippet: cleanSnippet }
    };
  }
  const date = c.expectedDate ?? "2026-12-08";
  const time = c.expectedStartTime ?? "09:00";
  const endTime = c.id === "syn-05" ? "21:00" : c.id === "syn-10" ? "15:30" : null;
  return {
    status: "found", confidence: 0.93, missingFields: [], ambiguityNote: null,
    event: {
      title: `Sự kiện ${c.id}`,
      startISO: `${date}T${time}:00+07:00`,
      endISO: endTime === null ? null : `${date}T${endTime}:00+07:00`,
      location: c.id === "syn-16" ? "The Coffee House CMT8" : "Văn phòng",
      partialTemporal: { knownDateISO: date, knownTime24h: time, meridiemHint: Number(time.slice(0, 2)) >= 12 ? "pm" : "am" },
      sourceSnippet: cleanSnippet
    }
  };
}

describe("e2e-hardening: 40-Case Synthetic Vietnamese Golden Evaluation & Calibration", () => {
  it("evaluates all 40 synthetic Vietnamese cases offline with 0 leaks, 0 prefilter false skips/calls, and 0.65 calibration", async () => {
    const rawJson = JSON.parse(readFileSync(resolve(process.cwd(), "eval/golden-vietnamese-synthetic.json"), "utf8")) as unknown;
    const dataset = GoldenDatasetSchema.parse(rawJson);
    expect(dataset.cases).toHaveLength(40);
    expect(dataset.syntheticOnly).toBe(true);

    const httpPromptBodies: string[] = [];

    const fetchFn = async (_url: string, init: RequestInit): Promise<Response> => {
      const reqObj = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
      const promptText = reqObj.contents[0]?.parts[0]?.text ?? "";
      httpPromptBodies.push(promptText);
      const body = extractXmlBody(promptText);
      const firstCleanLine = (body.split("\n")[0] ?? "").replace(/^\[\d+\]\s*/, "").trim();
      const matched = dataset.cases.find((c) => {
        if (!c.expectedPrefilter) return false;
        const prefix = c.messages[0]!.slice(0, Math.min(c.messages[0]!.length, 22));
        return firstCleanLine.startsWith(prefix);
      });
      expect(matched).toBeDefined();
      const lastCleanLine = (body.split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? body)
        .replace(/^\[\d+\]\s*/, "")
        .trim();
      const reply = buildSyntheticModelReply(matched!, lastCleanLine.slice(0, 200));
      return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200 });
    };

    const extractor = new GeminiExtractor({ apiKey: "AIzaGoldenOfflineSyntheticKey", model: "gemini-2.5-flash", fetchFn });
    const report = await runSyntheticGoldenEvaluation(dataset, extractor);

    expect(report.totalCases).toBe(40);
    expect(report.outcomes.filter((o) => !o.passed)).toEqual([]);
    expect(report.passedCases).toBe(40);
    expect(report.prefilterFalseSkips).toBe(0);
    expect(report.prefilterFalseCalls).toBe(0);
    expect(report.redactionLeakCount).toBe(0);
    expect(report.positivePrecision).toBe(1);
    expect(report.positiveRecall).toBe(1);

    // Irrelevant 9 cases caused 0 Gemini HTTP calls (31 total HTTP calls: 40 - 9)
    const irrelevantCount = dataset.cases.filter((c) => !c.expectedPrefilter).length;
    expect(irrelevantCount).toBe(9);
    expect(httpPromptBodies).toHaveLength(31);
    const joinedHttp = httpPromptBodies.join("\n");
    for (const c of dataset.cases) {
      for (const secret of c.forbiddenSecrets) expect(joinedHttp).not.toContain(secret);
    }
  });

  it("safely abstains when GEMINI_API_KEY is absent and refuses non-synthetic live evaluation datasets per P0-08", async () => {
    const skipped = await runOptionalSyntheticLiveEval({ apiKey: "" });
    expect(skipped.status).toBe("NOT_RUN_MISSING_KEY");
    expect(skipped.privacyNote.toLowerCase()).toContain("synthetic");
    expect(skipped.targetP95Ms).toBe(3_000);

    const raw = JSON.parse(readFileSync(resolve(process.cwd(), "eval/golden-vietnamese-synthetic.json"), "utf8")) as { cases: Array<{ id: string }> };
    const badPath = resolve(process.cwd(), "node_modules/.cache-bad-eval.json");
    const tampered = { ...raw, cases: raw.cases.map((c, idx) => (idx === 0 ? { ...c, id: "real-user-chat-1" } : c)) };
    writeFileSync(badPath, JSON.stringify(tampered), "utf8");
    try {
      await expect(runOptionalSyntheticLiveEval({ apiKey: "AIzaFakeKey123", datasetPath: badPath })).rejects.toThrow();
    } finally {
      rmSync(badPath, { force: true });
    }
  });

  it("executes the documented README CLI command in a subprocess and prints NOT_RUN_MISSING_KEY JSON cleanly", async () => {
    const readme = readFileSync(resolve(process.cwd(), "README.md"), "utf8");
    const cmdMatch = /node --input-type=module -e "([^"]+)"/.exec(readme);
    expect(cmdMatch?.[1]).toContain("runLiveEvalCli()");
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "-e", cmdMatch![1]!], {
      cwd: process.cwd(),
      timeout: 12_000,
      env: { ...process.env, GEMINI_API_KEY: "" }
    });
    const parsed = JSON.parse(stdout) as { status: string; targetP95Ms: number; privacyNote: string };
    expect(parsed.status).toBe("NOT_RUN_MISSING_KEY");
    expect(parsed.targetP95Ms).toBe(3_000);
    expect(parsed.privacyNote.toLowerCase()).toContain("synthetic");
  }, 15_000);
});
