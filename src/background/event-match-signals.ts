import type { SuggestionRecord } from "../domain/lifecycle.js";
import type { EventDraft, SavedEventTarget } from "../domain/schemas.js";
import { normalizeToCanonicalUtcInstant } from "../domain/temporal.js";
import { toAsciiVietnamese } from "../prefilter/text-normalize.js";

export const RESCHEDULE_CUE_RE =
  /\b(?:doi sang|doi qua|doi lich|doi lai|doi gio|doi ngay|doi thanh|doi la|chuyen sang|chuyen qua|chuyen thanh|lui sang|lui qua|lui lai|lui thanh|han sang|han di|thoi\s+(?:doi|lui|sang|qua|luc|\d)|sua lai|cap nhat|thay doi|hoan|som hon|tre hon|(?:doi|chuyen|lui|hoan)\s+(?:lich|buoi|cuoc|gio|ngay|keo)|(?:doi|chuyen|lui)\b.{0,48}\b(?:sang|qua|thanh|len))\b/;
export const CANCEL_EVENT_CUE_RE =
  /\b(?:huy lich|huy buoi|huy cuoc|huy hop|huy hen|huy keo|bo lich|khong\s+(?:di|hop|gap|chay bo|tap)\b.{0,24}\bnua)\b/;

const NEGATED_CANCEL_RE =
  /\b(?:khong|ko|k|khong he|dung|cho|chua|khoi|khong can|khong phai)\s+(?:co\s+)?(?:huy|bo|nghi)\b|\b(?:huy|bo)\b.{0,18}\b(?:dau|nua dau|khong phai)\b|\bvan\s+(?:giu|hop|di|chay|tap|to chuc|dien ra)\b/;
const NEGATED_RESCHEDULE_RE =
  /\b(?:khong|ko|k|dung|chua|khoi|khong can)\s+(?:co\s+)?(?:doi|chuyen|lui|sua|cap nhat|thay doi|hoan)\b|\bvan\s+(?:giu|nhu cu|gio cu|ngay cu)\b/;
const HYPOTHETICAL_RE =
  /\b(?:neu|neu nhu|neu ma|gia su|gia nhu|nho dau|lo ma|lo co|trong truong hop|truong hop)\b/;
const TENTATIVE_QUESTION_RE =
  /\b(?:co nen|co can|co phai|co huy|co doi|hay la|co khi|co the|chua chac|khong biet co|duoc khong|khong nhi|chu nhi|khong a)\b|\b(?:huy|bo|doi|lui|hoan)\b.{0,24}\b(?:khong|ko|nhi|chu)\s*$/;
const FILLER_STOP_WORDS = new Set([
  "cuoc", "buoi", "lich", "su", "kien", "hen", "nhom", "team", "voi", "cua", "va", "o", "tai", "di", "nay", "mai", "nhe", "nha"
]);
const GENERIC_EVENT_WORDS = new Set(["hop", "gap", "an", "uong", "cafe", "ca", "phe"]);
const FOCUS_TEMPORAL_CUE_RE = /\b(?:hom nay|ngay mai|mai|ngay kia|mot|thu\s*[2-7]|chu nhat|cn|tuan sau|tuan toi|sang|chieu|toi)\b/;

export interface ModificationIntentAnalysis {
  readonly kind: "cancel" | "reschedule" | "none";
  readonly negated: boolean;
  readonly hypothetical: boolean;
  readonly questionOrTentative: boolean;
  readonly actionable: boolean;
}

export interface TitleMatchAssessment {
  readonly level: "exact" | "strong" | "weak" | "conflict" | "none";
  readonly score: number;
  readonly reason: string;
}

export interface ScoredSavedCandidate {
  readonly record: SuggestionRecord;
  readonly target: SavedEventTarget;
  readonly score: number;
  readonly signals: readonly string[];
  readonly titleConflict: boolean;
}

export function analyzeModificationIntent(focusTexts: readonly string[]): ModificationIntentAnalysis {
  const rawJoined = focusTexts.join(" ").trim();
  const ascii = toAsciiVietnamese(rawJoined);
  const kind: ModificationIntentAnalysis["kind"] = CANCEL_EVENT_CUE_RE.test(ascii)
    ? "cancel"
    : RESCHEDULE_CUE_RE.test(ascii)
      ? "reschedule"
      : "none";
  const negated = kind === "cancel" ? NEGATED_CANCEL_RE.test(ascii) : kind === "reschedule" ? NEGATED_RESCHEDULE_RE.test(ascii) : false;
  const hypothetical = kind !== "none" && HYPOTHETICAL_RE.test(ascii);
  const questionOrTentative = kind !== "none" && (rawJoined.includes("?") || TENTATIVE_QUESTION_RE.test(ascii));
  return { kind, negated, hypothetical, questionOrTentative, actionable: kind !== "none" && !negated && !hypothetical && !questionOrTentative };
}

export function tokenizeTitleContent(title: string | null): string[] {
  if (title === null) return [];
  return toAsciiVietnamese(title)
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 1 && !FILLER_STOP_WORDS.has(w));
}

export function assessTitleSimilarity(titleA: string | null, titleB: string | null): TitleMatchAssessment {
  if (titleA === null || titleB === null) return { level: "none", score: 0, reason: "missing_title" };
  const asciiA = toAsciiVietnamese(titleA);
  const asciiB = toAsciiVietnamese(titleB);
  if (asciiA.length === 0 || asciiB.length === 0) return { level: "none", score: 0, reason: "missing_title" };
  if (asciiA === asciiB) return { level: "exact", score: 0.45, reason: "exact_title" };

  const toksA = new Set(tokenizeTitleContent(titleA));
  const toksB = new Set(tokenizeTitleContent(titleB));
  if (toksA.size === 0 || toksB.size === 0) return { level: "none", score: 0, reason: "generic_or_missing_title" };

  const shared = Array.from(toksA).filter((t) => toksB.has(t));
  const onlyA = Array.from(toksA).filter((t) => !toksB.has(t) && !GENERIC_EVENT_WORDS.has(t));
  const onlyB = Array.from(toksB).filter((t) => !toksA.has(t) && !GENERIC_EVENT_WORDS.has(t));
  if (onlyA.length > 0 && onlyB.length > 0) return { level: "conflict", score: -0.35, reason: "conflicting_qualifiers" };
  if (shared.length === 0) return { level: "none", score: 0, reason: "no_title_overlap" };
  if (shared.every((t) => GENERIC_EVENT_WORDS.has(t))) return { level: "weak", score: 0.12, reason: "generic_topic_only" };

  const union = new Set([...toksA, ...toksB]).size;
  const jaccard = union > 0 ? shared.length / union : 0;
  if (jaccard >= 0.6) return { level: "strong", score: 0.38, reason: "strong_title_overlap" };
  if (jaccard >= 0.34) return { level: "weak", score: 0.22, reason: "partial_title_overlap" };
  return { level: "none", score: 0, reason: "low_title_overlap" };
}

export function extractDateKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownDateISO !== null) return draft.partialTemporal.knownDateISO;
  return draft.startISO !== null && /^\d{4}-\d{2}-\d{2}/.test(draft.startISO) ? draft.startISO.slice(0, 10) : null;
}

export function extractTimeKey(draft: EventDraft): string | null {
  if (draft.partialTemporal.knownTime24h !== null) return draft.partialTemporal.knownTime24h;
  return draft.startISO?.match(/T(\d{2}:\d{2})/)?.[1] ?? null;
}

export function isSameOrAdjacentDay(a: EventDraft, b: EventDraft): boolean {
  const oneDayMs = 24 * 60 * 60 * 1000;
  try {
    if (a.startISO && b.startISO) return Math.abs(Date.parse(normalizeToCanonicalUtcInstant(a.startISO)) - Date.parse(normalizeToCanonicalUtcInstant(b.startISO))) <= oneDayMs;
  } catch { /* fallback to date key */ }
  const dA = extractDateKey(a);
  const dB = extractDateKey(b);
  return dA !== null && dB !== null && (dA === dB || Math.abs(Date.parse(dA) - Date.parse(dB)) <= oneDayMs);
}

function extractExplicitHours(ascii: string): number[] {
  const hours: number[] = [];
  const hasPm = /\b(?:chieu|toi|dem)\b/.test(ascii);
  for (const m of ascii.matchAll(/\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/g)) {
    const h = Number.parseInt(m[1]!, 10);
    if (!Number.isNaN(h)) hours.push(hasPm && h >= 1 && h <= 11 ? h + 12 : h);
  }
  return hours;
}

function hasWordToken(haystack: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(haystack);
}

export function scoreSavedEventCandidate(params: {
  readonly rec: SuggestionRecord;
  readonly target: SavedEventTarget;
  readonly mode: "update" | "cancel";
  readonly currentChatId: string | null;
  readonly incomingDraft: EventDraft | null;
  readonly focusTexts: readonly string[];
  readonly intent: ModificationIntentAnalysis;
}): ScoredSavedCandidate {
  const { rec, target, mode, currentChatId, incomingDraft, focusTexts, intent } = params;
  if (currentChatId !== null && rec.chatId !== currentChatId) {
    return { record: rec, target, score: 0, signals: ["chat_mismatch"], titleConflict: true };
  }
  const focusAscii = toAsciiVietnamese(focusTexts.join(" "));
  const signals: string[] = [];
  let score = 0;
  let titleConflict = false;

  if (incomingDraft !== null && incomingDraft.title !== null) {
    const titleEval = assessTitleSimilarity(rec.draft?.title ?? null, incomingDraft.title);
    score += titleEval.score;
    signals.push(titleEval.reason);
    if (titleEval.level === "conflict") titleConflict = true;
  }
  const candTokens = tokenizeTitleContent(rec.draft?.title ?? null);
  const matchedTokens = candTokens.filter((tok) => hasWordToken(focusAscii, tok));
  if (matchedTokens.some((tok) => !GENERIC_EVENT_WORDS.has(tok))) {
    score += 0.35;
    signals.push("focus_mentions_title");
  } else if (matchedTokens.length > 0) {
    score += 0.12;
    signals.push("focus_mentions_generic_topic");
  }

  if (incomingDraft !== null && rec.draft !== null) {
    const dA = extractDateKey(rec.draft);
    const dB = extractDateKey(incomingDraft);
    if (dA !== null && dA === dB) { score += 0.22; signals.push("same_date"); }
    else if (isSameOrAdjacentDay(rec.draft, incomingDraft)) { score += 0.10; signals.push("adjacent_day"); }
  }
  if (mode === "cancel") {
    const candTime = rec.draft !== null ? extractTimeKey(rec.draft) : null;
    const candHour = candTime !== null ? Number.parseInt(candTime.slice(0, 2), 10) : null;
    const mentionedHours = extractExplicitHours(focusAscii);
    if (candHour !== null && mentionedHours.length > 0) {
      if (mentionedHours.includes(candHour)) { score += 0.28; signals.push("focus_mentions_event_time"); }
      else { score -= 0.30; signals.push("conflicting_time_mention"); }
    } else if (FOCUS_TEMPORAL_CUE_RE.test(focusAscii)) {
      score += 0.08;
      signals.push("focus_temporal_cue");
    }
  }
  if (intent.actionable && intent.kind === (mode === "cancel" ? "cancel" : "reschedule")) {
    score += 0.15;
    signals.push("explicit_modification_cue");
  }
  if (target.previousLocation && toAsciiVietnamese(target.previousLocation).length >= 2 && focusAscii.includes(toAsciiVietnamese(target.previousLocation))) {
    score += 0.15;
    signals.push("location_match");
  }
  const snippetTokens = tokenizeTitleContent(target.previousTitle);
  if (rec.draft?.sourceSnippet && snippetTokens.some((tok) => !GENERIC_EVENT_WORDS.has(tok) && hasWordToken(toAsciiVietnamese(rec.draft!.sourceSnippet), tok) && hasWordToken(focusAscii, tok))) {
    score += 0.08;
    signals.push("snippet_evidence");
  }
  return { record: rec, target, score: Math.max(0, Math.min(1, Math.round(score * 100) / 100)), signals, titleConflict };
}
