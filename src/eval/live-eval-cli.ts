import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { GeminiExtractor } from "../llm/gemini-extractor.js";
import { GoldenDatasetSchema, runSyntheticGoldenEvaluation, type GoldenEvalReport } from "./golden-runner.js";

const RUNTIME_P95_TARGET_MS = 3_000;

export interface LiveEvalSummary {
  readonly status: "COMPLETED" | "NOT_RUN_MISSING_KEY";
  readonly privacyNote: string;
  readonly targetP95Ms: number;
  readonly targetMet?: boolean;
  readonly report?: GoldenEvalReport;
}

export async function runOptionalSyntheticLiveEval(options?: {
  readonly apiKey?: string;
  readonly model?: string;
  readonly datasetPath?: string;
  readonly fetchFn?: typeof globalThis.fetch;
}): Promise<LiveEvalSummary> {
  const key = (options?.apiKey ?? process.env["GEMINI_API_KEY"] ?? "").trim();
  const privacyNote =
    "Synthetic-only opt-in evaluation (P0-08): never submit real user conversations to Unpaid/Free Tier Gemini endpoints.";
  if (key.length === 0) {
    return { status: "NOT_RUN_MISSING_KEY", privacyNote, targetP95Ms: RUNTIME_P95_TARGET_MS };
  }
  const datasetFile = resolve(options?.datasetPath ?? "eval/golden-vietnamese-synthetic.json");
  const parsed = GoldenDatasetSchema.parse(JSON.parse(readFileSync(datasetFile, "utf8")) as unknown);
  if (!parsed.syntheticOnly || !parsed.cases.every((c) => c.id.startsWith("syn-"))) {
    throw new Error("Live evaluation refuses non-synthetic datasets per P0-08");
  }
  const extractor = new GeminiExtractor({
    apiKey: key,
    model: options?.model ?? process.env["GEMINI_MODEL"] ?? "gemini-2.5-flash",
    fetchFn: options?.fetchFn
  });
  const report = await runSyntheticGoldenEvaluation(parsed, extractor);
  return {
    status: "COMPLETED",
    privacyNote,
    targetP95Ms: RUNTIME_P95_TARGET_MS,
    targetMet: report.p95LatencyMs <= RUNTIME_P95_TARGET_MS,
    report
  };
}

export async function runLiveEvalCli(): Promise<void> {
  const summary = await runOptionalSyntheticLiveEval();
  console.log(JSON.stringify(summary, null, 2));
  if (summary.status === "COMPLETED" && (summary.report?.redactionLeakCount ?? 0) > 0) {
    process.exitCode = 1;
  }
}

const isCliEntry =
  typeof process !== "undefined" &&
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  void runLiveEvalCli();
}
