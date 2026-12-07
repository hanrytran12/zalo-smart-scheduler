import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_CONFIDENCE_THRESHOLD, DEFAULT_GEMINI_MODEL } from "../llm/extractor-port.js";
import { GeminiExtractor } from "../llm/gemini-extractor.js";
import type { CalibrationReport } from "./calibration.js";
import { EvalSplitSchema, type EvalSplit } from "./eval-schema.js";
import { GoldenDatasetSchema, runSyntheticGoldenEvaluation, type GoldenEvalReport } from "./golden-runner.js";

const RUNTIME_P95_TARGET_MS = 3_000;
const DEFAULT_DATASET_PATH = "eval/benchmark-vietnamese-synthetic.json";

export interface LiveEvalSummary {
  readonly status: "COMPLETED" | "NOT_RUN_MISSING_KEY";
  readonly evalMode: "live_gemini";
  readonly model: string;
  readonly datasetPath: string;
  readonly split: "all" | EvalSplit;
  readonly executedAtISO: string;
  readonly privacyNote: string;
  readonly targetP95Ms: number;
  readonly targetMet?: boolean;
  readonly report?: GoldenEvalReport;
  readonly calibration?: CalibrationReport;
}

export interface LiveEvalOptions {
  readonly apiKey?: string;
  readonly model?: string;
  readonly datasetPath?: string;
  readonly split?: "all" | EvalSplit;
  readonly confidenceThreshold?: number;
  readonly includeCalibration?: boolean;
  readonly fetchFn?: typeof globalThis.fetch;
}

export function parseLiveEvalCliArgs(argv: readonly string[]): LiveEvalOptions {
  let datasetPath: string | undefined;
  let split: "all" | EvalSplit | undefined;
  let model: string | undefined;
  let confidenceThreshold: number | undefined;
  let includeCalibration = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const readVal = (flag: string): string => {
      const eq = `${flag}=`;
      if (arg.startsWith(eq)) return arg.slice(eq.length);
      const next = argv[i + 1];
      if (next === undefined) throw new Error(`Missing value for ${flag}`);
      i += 1;
      return next;
    };
    if (arg === "--calibrate") {
      includeCalibration = true;
    } else if (arg === "--dataset" || arg.startsWith("--dataset=")) {
      datasetPath = readVal("--dataset");
    } else if (arg === "--split" || arg.startsWith("--split=")) {
      const raw = readVal("--split");
      split = raw === "all" ? "all" : EvalSplitSchema.parse(raw);
    } else if (arg === "--model" || arg.startsWith("--model=")) {
      model = readVal("--model");
    } else if (arg === "--threshold" || arg.startsWith("--threshold=")) {
      const num = Number(readVal("--threshold"));
      if (!Number.isFinite(num) || num < 0 || num > 1) throw new Error("Invalid --threshold value");
      confidenceThreshold = num;
    }
  }
  return {
    ...(datasetPath !== undefined ? { datasetPath } : {}),
    ...(split !== undefined ? { split } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(confidenceThreshold !== undefined ? { confidenceThreshold } : {}),
    ...(includeCalibration ? { includeCalibration } : {})
  };
}

export async function runOptionalSyntheticLiveEval(options?: LiveEvalOptions): Promise<LiveEvalSummary> {
  const key = (options?.apiKey ?? process.env["GEMINI_API_KEY"] ?? "").trim();
  const model = options?.model ?? process.env["GEMINI_MODEL"] ?? DEFAULT_GEMINI_MODEL;
  const datasetPath = options?.datasetPath ?? process.env["EVAL_DATASET"] ?? DEFAULT_DATASET_PATH;
  const split = options?.split ?? "all";
  const privacyNote =
    "Synthetic-only opt-in evaluation (P0-08): never submit real user conversations to Unpaid/Free Tier Gemini endpoints.";

  if (key.length === 0) {
    return { status: "NOT_RUN_MISSING_KEY", evalMode: "live_gemini", model, datasetPath, split, executedAtISO: new Date().toISOString(), privacyNote, targetP95Ms: RUNTIME_P95_TARGET_MS };
  }

  const parsed = GoldenDatasetSchema.parse(JSON.parse(readFileSync(resolve(datasetPath), "utf8")) as unknown);
  if (!parsed.syntheticOnly || !parsed.cases.every((c) => c.id.startsWith("syn-"))) {
    throw new Error("Live evaluation refuses non-synthetic datasets per P0-08");
  }
  const extractor = new GeminiExtractor({ apiKey: key, model, fetchFn: options?.fetchFn });
  const report = await runSyntheticGoldenEvaluation(parsed, extractor, {
    split,
    evalMode: "live_gemini",
    confidenceThreshold: options?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD,
    includeCalibration: options?.includeCalibration
  });
  return {
    status: "COMPLETED",
    evalMode: "live_gemini",
    model,
    datasetPath,
    split,
    executedAtISO: new Date().toISOString(),
    privacyNote,
    targetP95Ms: RUNTIME_P95_TARGET_MS,
    targetMet: report.p95LatencyMs <= RUNTIME_P95_TARGET_MS,
    report,
    ...(report.calibration !== undefined ? { calibration: report.calibration } : {})
  };
}

export async function runLiveEvalCli(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const summary = await runOptionalSyntheticLiveEval(parseLiveEvalCliArgs(argv));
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
