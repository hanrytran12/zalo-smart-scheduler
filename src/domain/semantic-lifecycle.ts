import { z } from "zod";

export const SemanticEventStateSchema = z.enum(["Tentative", "Confirmed", "Rescheduled", "Cancelled"]);
export type SemanticEventState = z.infer<typeof SemanticEventStateSchema>;

export const ExtractionIntentActionSchema = z.enum(["CREATE", "UPDATE", "CANCEL", "NO_ACTION"]);
export type ExtractionIntentAction = z.infer<typeof ExtractionIntentActionSchema>;

export const ConversationSpeechActSchema = z.enum([
  "proposal", "question", "negotiation", "confirmation", "modification", "cancellation", "none"
]);
export type ConversationSpeechAct = z.infer<typeof ConversationSpeechActSchema>;

export const SemanticStateTransitionSchema = z
  .object({
    from: SemanticEventStateSchema.nullable(),
    to: SemanticEventStateSchema,
    action: ExtractionIntentActionSchema,
    speechAct: ConversationSpeechActSchema,
    evidenceSnippet: z.string().trim().min(1).max(240),
    reason: z.string().trim().min(1).max(120),
    at: z.number().int().nonnegative()
  })
  .strict();
export type SemanticStateTransition = z.infer<typeof SemanticStateTransitionSchema>;

export const SemanticEventMetadataSchema = z
  .object({
    semanticState: SemanticEventStateSchema,
    intentAction: ExtractionIntentActionSchema,
    speechAct: ConversationSpeechActSchema,
    evidenceSnippet: z.string().trim().min(1).max(240),
    transitions: z.array(SemanticStateTransitionSchema).min(1).max(12).readonly()
  })
  .strict();
export type SemanticEventMetadata = z.infer<typeof SemanticEventMetadataSchema>;

export const LEGAL_SEMANTIC_TRANSITIONS: Readonly<Record<SemanticEventState, readonly SemanticEventState[]>> = {
  Tentative: ["Tentative", "Confirmed", "Rescheduled", "Cancelled"],
  Confirmed: ["Confirmed", "Rescheduled", "Cancelled"],
  Rescheduled: ["Rescheduled", "Confirmed", "Cancelled"],
  Cancelled: []
};

export function isLegalSemanticTransition(from: SemanticEventState | null, to: SemanticEventState): boolean {
  return from === null ? true : LEGAL_SEMANTIC_TRANSITIONS[from].includes(to);
}

export function appendSemanticTransition(
  previous: SemanticEventMetadata | undefined,
  next: {
    readonly to: SemanticEventState;
    readonly action: ExtractionIntentAction;
    readonly speechAct: ConversationSpeechAct;
    readonly evidenceSnippet: string;
    readonly reason: string;
    readonly at: number;
  }
): SemanticEventMetadata {
  const from = previous?.semanticState ?? null;
  if (!isLegalSemanticTransition(from, next.to)) {
    throw new Error(`ERR_ILLEGAL_SEMANTIC_TRANSITION: ${String(from)} -> ${next.to} is forbidden`);
  }
  const snippet = next.evidenceSnippet.trim().slice(0, 240) || "Zalo chat message";
  const reason = next.reason.trim().slice(0, 120) || "lifecycle_update";
  const entry = SemanticStateTransitionSchema.parse({
    from,
    to: next.to,
    action: next.action,
    speechAct: next.speechAct,
    evidenceSnippet: snippet,
    reason,
    at: Math.max(0, Math.floor(next.at))
  });
  const history = [...(previous?.transitions ?? []), entry].slice(-12);
  return SemanticEventMetadataSchema.parse({
    semanticState: next.to,
    intentAction: next.action,
    speechAct: next.speechAct,
    evidenceSnippet: snippet,
    transitions: history
  });
}

function toAsciiCompact(raw: string): string {
  return raw.normalize("NFKC").replace(/[đĐ]/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const CONFIRM_RE = /\b(?:chot|xac nhan|dong y|done|da coc|da book|thong nhat|chac chan|duyet roi)\b/;
const UNCERTAIN_RE = /\b(?:chua|chua biet|chua chac|chua chot|chua ro|khong chac)\b/;
const TENTATIVE_RE = /\b(?:de xuat|chua chac|chua chot|chua ro|vote|cho xac nhan|co khi|hinh nhu|duoc khong|duoc ko|khong nhi|chu nhi|co the|hay\s+\d|hoac)\b/;

export interface ConversationSemanticInput {
  readonly focusTexts: readonly string[];
  readonly draftStatus: "found" | "ambiguous" | "not_found";
  readonly modelIntentAction?: ExtractionIntentAction;
  readonly modelSemanticState?: SemanticEventState;
  readonly modificationKind: "cancel" | "reschedule" | "none";
  readonly modificationActionable: boolean;
  readonly negated: boolean;
  readonly hypothetical: boolean;
  readonly questionOrTentative: boolean;
}

export interface ConversationSemanticDecision {
  readonly semanticState: SemanticEventState | null;
  readonly intentAction: ExtractionIntentAction;
  readonly speechAct: ConversationSpeechAct;
  readonly reason: string;
}

export function classifyConversationSemantics(input: ConversationSemanticInput): ConversationSemanticDecision {
  if (input.negated) {
    return { semanticState: null, intentAction: "NO_ACTION", speechAct: "none", reason: "negated_modification_suppressed" };
  }
  const latestRaw = input.focusTexts.at(-1) ?? "";
  const latestAscii = toAsciiCompact(latestRaw);
  const allAscii = toAsciiCompact(input.focusTexts.join(" "));
  const latestConfirmed = CONFIRM_RE.test(latestAscii) && !latestRaw.includes("?") && !UNCERTAIN_RE.test(latestAscii);

  const cancelByCue = input.modificationKind === "cancel" && input.modificationActionable;
  const cancelByModel = input.modelIntentAction === "CANCEL" && !input.hypothetical && !input.questionOrTentative;
  if (cancelByCue || cancelByModel) {
    return { semanticState: "Cancelled", intentAction: "CANCEL", speechAct: "cancellation", reason: "explicit_cancellation" };
  }

  const hasContent = input.draftStatus !== "not_found" || input.modificationKind !== "none";
  const tentativeSignal =
    input.hypothetical ||
    input.questionOrTentative ||
    input.draftStatus === "ambiguous" ||
    input.modelSemanticState === "Tentative" ||
    (!latestConfirmed && TENTATIVE_RE.test(latestAscii));

  if (hasContent && tentativeSignal) {
    const speechAct: ConversationSpeechAct = latestRaw.includes("?")
      ? "question"
      : input.modificationKind !== "none" || /\b(?:hay|hoac|vote)\b/.test(allAscii)
        ? "negotiation"
        : "proposal";
    return { semanticState: "Tentative", intentAction: "CREATE", speechAct, reason: "unresolved_or_tentative_proposal" };
  }

  const reschedByCue = input.modificationKind === "reschedule" && input.modificationActionable;
  const reschedByModel = input.modelIntentAction === "UPDATE" && !input.hypothetical && !input.questionOrTentative;
  if (reschedByCue || reschedByModel) {
    return { semanticState: "Rescheduled", intentAction: "UPDATE", speechAct: "modification", reason: "actionable_modification" };
  }

  if (input.draftStatus === "found") {
    const speechAct: ConversationSpeechAct = latestConfirmed || CONFIRM_RE.test(allAscii) ? "confirmation" : "proposal";
    return { semanticState: "Confirmed", intentAction: "CREATE", speechAct, reason: "confirmed_schedule_agreement" };
  }
  return { semanticState: null, intentAction: "NO_ACTION", speechAct: "none", reason: "no_scheduling_intent" };
}
