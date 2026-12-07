import { z } from "zod";
import { isAllowedCalendarLinkUrl } from "./endpoint-allowlist.js";
import { CALENDAR_EVENT_ID_RE } from "./event-id.js";
import { CandidateTargetListSchema, EventMatchMetadataSchema } from "./event-match.js";
import { EventDraftSchema, ExtractionSourceSchema, SavedEventTargetSchema } from "./schemas.js";
import { SemanticEventMetadataSchema } from "./semantic-lifecycle.js";

const SafeCalendarLinkSchema = z
  .string()
  .refine(isAllowedCalendarLinkUrl, "Invalid or unsafe Google Calendar HTTPS URL");
const ValidCalendarEventIdSchema = z
  .string()
  .regex(CALENDAR_EVENT_ID_RE, "Calendar Event ID must be lowercase base32hex (5..1024 chars)");

export const SuggestionStateSchema = z.enum([
  "Detected", "Extracting", "Suggested", "Saving", "Saved", "Dismissed", "Failed"
]);
export type SuggestionState = z.infer<typeof SuggestionStateSchema>;

export const ExtractionFailureMetaSchema = z
  .object({
    kind: z.literal("extraction"),
    code: z.enum([
      "RATE_LIMITED", "TIMEOUT", "TRUNCATED_OUTPUT", "SCHEMA_INVALID",
      "UNGROUNDED_OUTPUT", "PROVIDER_ERROR", "SW_RESTARTED", "CANCELLED_BY_WIPE"
    ]),
    retryable: z.boolean(),
    attemptsUsed: z.number().int().min(0).max(2),
    failedAt: z.number().int().nonnegative()
  })
  .strict();
export type ExtractionFailureMeta = z.infer<typeof ExtractionFailureMetaSchema>;

export const WriteOutcomeSchema = z.enum([
  "not_dispatched", "confirmed_not_created", "unknown_external_outcome"
]);
export type WriteOutcome = z.infer<typeof WriteOutcomeSchema>;

export const CalendarWriteFailureMetaSchema = z
  .object({
    kind: z.literal("calendar_write"),
    code: z.enum([
      "AUTH_REQUIRED", "FORBIDDEN", "RATE_LIMITED", "PRECONDITION_FAILED", "UNVERIFIED_ACCOUNT",
      "ACCOUNT_SWITCHED", "NETWORK_LOST", "EVENT_PREVIOUSLY_CANCELLED", "EVENT_ID_COLLISION",
      "PROVIDER_ERROR", "STORAGE_ISOLATION_UNAVAILABLE"
    ]),
    retryable: z.boolean(),
    writeOutcome: WriteOutcomeSchema,
    calendarEventId: ValidCalendarEventIdSchema.nullable(),
    fallbackTemplateUrl: SafeCalendarLinkSchema.nullable(),
    failedAt: z.number().int().nonnegative()
  })
  .strict();
export type CalendarWriteFailureMeta = z.infer<typeof CalendarWriteFailureMetaSchema>;

export const SuggestionFailureMetaSchema = z.discriminatedUnion("kind", [
  ExtractionFailureMetaSchema,
  CalendarWriteFailureMetaSchema
]);
export type SuggestionFailureMeta = z.infer<typeof SuggestionFailureMetaSchema>;

export const SuggestionRecordSchema = z
  .object({
    suggestionId: z.string().trim().min(1).max(128),
    fingerprint: z.string().trim().min(1).max(128),
    origin: ExtractionSourceSchema,
    tabId: z.number().int().nonnegative().nullable(),
    chatId: z.string().trim().min(1).max(128).nullable(),
    draftRevision: z.number().int().nonnegative(),
    state: SuggestionStateSchema,
    confidence: z.number().min(0).max(1).nullable(),
    draft: EventDraftSchema.nullable(),
    failure: SuggestionFailureMetaSchema.nullable(),
    calendarEventId: ValidCalendarEventIdSchema.nullable(),
    htmlLink: SafeCalendarLinkSchema.nullable(),
    targetEvent: SavedEventTargetSchema.optional(),
    candidateTargets: CandidateTargetListSchema.optional(),
    matchMetadata: EventMatchMetadataSchema.optional(),
    semanticLifecycle: SemanticEventMetadataSchema.optional(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative()
  })
  .strict();
export type SuggestionRecord = z.infer<typeof SuggestionRecordSchema>;

export const LEGAL_SUGGESTION_TRANSITIONS: Readonly<Record<SuggestionState, readonly SuggestionState[]>> = {
  Detected: ["Extracting", "Dismissed"],
  Extracting: ["Suggested", "Dismissed", "Failed"],
  Suggested: ["Saving", "Dismissed"],
  Saving: ["Saved", "Failed"],
  Failed: ["Extracting", "Saving", "Dismissed"],
  Saved: [],
  Dismissed: []
};

export function isTerminalSuggestionState(state: SuggestionState): boolean {
  return state === "Saved" || state === "Dismissed";
}

export function isLegalSuggestionTransition(from: SuggestionState, to: SuggestionState): boolean {
  return LEGAL_SUGGESTION_TRANSITIONS[from].includes(to);
}

export interface SuggestionTransitionPatch {
  readonly draft?: SuggestionRecord["draft"];
  readonly confidence?: number | null;
  readonly failure?: SuggestionFailureMeta | null;
  readonly calendarEventId?: string | null;
  readonly htmlLink?: string | null;
  readonly targetEvent?: SuggestionRecord["targetEvent"];
  readonly candidateTargets?: SuggestionRecord["candidateTargets"];
  readonly matchMetadata?: SuggestionRecord["matchMetadata"];
  readonly semanticLifecycle?: SuggestionRecord["semanticLifecycle"];
  readonly incrementRevision?: boolean;
}

export function transitionSuggestionRecord(
  record: SuggestionRecord, nextState: SuggestionState, patch: SuggestionTransitionPatch, nowMs: number
): SuggestionRecord {
  if (isTerminalSuggestionState(record.state)) throw new Error(`ERR_TERMINAL_STATE_REPLAY: Cannot transition from terminal state ${record.state}`);
  if (!isLegalSuggestionTransition(record.state, nextState)) throw new Error(`ERR_ILLEGAL_TRANSITION: ${record.state} -> ${nextState} is forbidden`);
  if (record.state === "Failed" && nextState !== "Dismissed") {
    if (record.failure?.retryable !== true) throw new Error("ERR_NON_RETRYABLE_FAILURE: Failed record is marked non-retryable");
    if (nextState === "Extracting" && record.failure.kind !== "extraction") throw new Error("ERR_ILLEGAL_TRANSITION: Only extraction failures may retry to Extracting");
    if (nextState === "Saving" && record.failure.kind !== "calendar_write") throw new Error("ERR_ILLEGAL_TRANSITION: Only calendar_write failures may retry to Saving");
  }
  if (nextState === "Failed") {
    if (patch.failure === undefined || patch.failure === null) throw new Error("ERR_MISSING_FAILURE_META: Transition to Failed requires structured failure metadata");
    if (record.state === "Extracting" && patch.failure.kind !== "extraction") throw new Error("ERR_FAILURE_KIND_MISMATCH: Extracting -> Failed requires extraction failure metadata");
    if (record.state === "Saving" && patch.failure.kind !== "calendar_write") throw new Error("ERR_FAILURE_KIND_MISMATCH: Saving -> Failed requires calendar_write failure metadata");
  }
  const nextDraft = patch.draft !== undefined ? patch.draft : record.draft;
  if (nextState === "Suggested" && nextDraft === null) throw new Error("ERR_MISSING_DRAFT: Transition to Suggested requires a non-null EventDraft");
  const nextTarget = patch.targetEvent !== undefined ? patch.targetEvent : record.targetEvent;
  const nextCandidates = patch.candidateTargets !== undefined ? patch.candidateTargets : record.candidateTargets;
  const nextMatchMeta = patch.matchMetadata !== undefined ? patch.matchMetadata : record.matchMetadata;
  const nextSemantic = patch.semanticLifecycle !== undefined ? patch.semanticLifecycle : record.semanticLifecycle;
  return SuggestionRecordSchema.parse({
    ...record,
    state: nextState,
    draftRevision: patch.incrementRevision === true ? record.draftRevision + 1 : record.draftRevision,
    draft: nextDraft,
    confidence: patch.confidence !== undefined ? patch.confidence : record.confidence,
    failure: nextState === "Failed" ? patch.failure : null,
    calendarEventId: patch.calendarEventId !== undefined ? patch.calendarEventId : record.calendarEventId,
    htmlLink: patch.htmlLink !== undefined ? patch.htmlLink : record.htmlLink,
    ...(nextTarget !== undefined ? { targetEvent: nextTarget } : {}),
    ...(nextCandidates !== undefined ? { candidateTargets: nextCandidates } : {}),
    ...(nextMatchMeta !== undefined ? { matchMetadata: nextMatchMeta } : {}),
    ...(nextSemantic !== undefined ? { semanticLifecycle: nextSemantic } : {}),
    updatedAt: nowMs
  });
}

export interface ConfirmationAuthContext {
  readonly origin: SuggestionRecord["origin"];
  readonly tabId: number | null;
  readonly chatId: string | null;
  readonly draftRevision: number;
}

export function assertConfirmationAuthorized(record: SuggestionRecord, ctx: ConfirmationAuthContext): void {
  if (isTerminalSuggestionState(record.state)) {
    throw new Error(`ERR_TERMINAL_STATE_REPLAY: Suggestion ${record.suggestionId} is already ${record.state}`);
  }
  const canRetryFailedWrite =
    record.state === "Failed" && record.failure?.kind === "calendar_write" && record.failure.retryable === true;
  if (record.state !== "Suggested" && !canRetryFailedWrite) {
    throw new Error(`ERR_CONFIRMATION_STATE_INVALID: State ${record.state} cannot confirm Calendar write`);
  }
  if (record.draftRevision !== ctx.draftRevision) {
    throw new Error("ERR_STALE_DRAFT_REVISION: Confirmation draftRevision does not match active suggestion");
  }
  if (record.origin !== ctx.origin) {
    throw new Error("ERR_CONFIRMATION_ORIGIN_MISMATCH: Sender origin does not match suggestion origin");
  }
  if (record.origin !== "manual_input" && (record.tabId === null || ctx.tabId === null || record.tabId !== ctx.tabId)) {
    throw new Error("ERR_CROSS_TAB_WRITE_FORBIDDEN: Missing or mismatched originating tabId");
  }
  if (record.origin === "automatic" && (record.chatId === null || ctx.chatId === null || record.chatId !== ctx.chatId)) {
    throw new Error("ERR_CHAT_MISMATCH: Missing or mismatched automatic suggestion chatId");
  }
}
