import type { ExtractionSource } from "./schemas.js";

export const MAX_DIAGNOSTIC_LOG_ENTRIES = 20;

const SECRET_PATTERN_RE =
  /(?:AIza[0-9A-Za-z_-]{10,}|ya29\.[0-9A-Za-z._-]+|sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|Bearer\s+[A-Za-z0-9._~+/=-]+)/gi;

export type DiagnosticStage =
  | "storage_barrier"
  | "prefilter"
  | "extraction"
  | "confirmation"
  | "calendar_write"
  | "reconciliation"
  | "data_wipe";

export type DiagnosticStatus = "ok" | "skipped" | "rejected" | "error";

export interface DiagnosticEventInput {
  readonly correlationId: string;
  readonly stage: DiagnosticStage;
  readonly source?: ExtractionSource | "system";
  readonly status: DiagnosticStatus;
  readonly errorCode?: string;
  readonly latencyMs?: number;
  readonly attemptCount?: number;
}

export interface DiagnosticLogEntry {
  readonly timestampIso: string;
  readonly correlationId: string;
  readonly stage: DiagnosticStage;
  readonly source: ExtractionSource | "system";
  readonly status: DiagnosticStatus;
  readonly errorCode: string | null;
  readonly latencyMs: number | null;
  readonly attemptCount: number | null;
}

export interface PrivacySafeLogger {
  record(event: DiagnosticEventInput): DiagnosticLogEntry;
  getEntries(): readonly DiagnosticLogEntry[];
  clear(): void;
}

function sanitizeIdentifier(raw: string, maxLen: number): string {
  const scrubbed = raw.replace(SECRET_PATTERN_RE, "[REDACTED_TOKEN]").trim();
  const safeChars = scrubbed.replace(/[^A-Za-z0-9_.:/-]/g, "_");
  return safeChars.slice(0, maxLen) || "unknown";
}

export function createPrivacySafeLogger(
  nowMs: () => number = () => Date.now(),
  sink?: (entry: DiagnosticLogEntry) => void
): PrivacySafeLogger {
  const buffer: DiagnosticLogEntry[] = [];

  return {
    record(event: DiagnosticEventInput): DiagnosticLogEntry {
      const entry: DiagnosticLogEntry = {
        timestampIso: new Date(nowMs()).toISOString(),
        correlationId: sanitizeIdentifier(event.correlationId, 64),
        stage: event.stage,
        source: event.source ?? "system",
        status: event.status,
        errorCode:
          event.errorCode === undefined ? null : sanitizeIdentifier(event.errorCode, 64),
        latencyMs:
          event.latencyMs !== undefined && Number.isFinite(event.latencyMs) && event.latencyMs >= 0
            ? Math.round(event.latencyMs)
            : null,
        attemptCount:
          event.attemptCount !== undefined &&
          Number.isInteger(event.attemptCount) &&
          event.attemptCount >= 0
            ? event.attemptCount
            : null
      };

      buffer.push(entry);
      if (buffer.length > MAX_DIAGNOSTIC_LOG_ENTRIES) {
        buffer.shift();
      }
      if (sink !== undefined) {
        sink(entry);
      }
      return entry;
    },

    getEntries(): readonly DiagnosticLogEntry[] {
      return [...buffer];
    },

    clear(): void {
      buffer.length = 0;
    }
  };
}
