import type { ChatMessage } from "../domain/schemas.js";
import { normalizeVietnameseNfcLower, toAsciiVietnamese } from "./text-normalize.js";

export type IntentSignal = "clock_time" | "date_cue" | "part_of_day" | "event_action" | "reschedule";

export interface IntentEvaluation {
  readonly shouldExtract: boolean;
  readonly signals: readonly IntentSignal[];
  readonly reason: string;
}

const TELECOM_BAND_RE =
  /(?<![\p{L}\d])(?:mạng|mang|sim|wifi|sóng|song|data|gói|goi)\s+[3-6]g(?![\p{L}\d])/giu;

const CLOCK_TIME_RE =
  /(?<![\p{L}\d])(?:(?:[01]?\d|2[0-3])\s*(?:giờ|gio|h|g)(?:\s*(?:[0-5]\d|rưỡi|ruoi))?|(?:[01]?\d|2[0-3])\s*(?:rưỡi|ruoi)|(?:[01]?\d|2[0-3]):[0-5]\d|(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm))(?![\p{L}\d])/iu;

const RELATIVE_DATE_RE =
  /(?<![\p{L}\d])(?:hôm\s+nay|hom\s+nay|sáng\s+nay|sang\s+nay|trưa\s+nay|trua\s+nay|chiều\s+nay|chieu\s+nay|tối\s+nay|toi\s+nay|đêm\s+nay|dem\s+nay|ngày\s+mai|ngay\s+mai|sáng\s+mai|sang\s+mai|trưa\s+mai|trua\s+mai|chiều\s+mai|chieu\s+mai|tối\s+mai|toi\s+mai|mai|ngày\s+kia|ngay\s+kia|ngày\s+mốt|ngay\s+mot|mốt|tuần\s+này|tuan\s+nay|tuần\s+sau|tuan\s+sau|tuần\s+tới|tuan\s+toi|cuối\s+tuần|cuoi\s+tuan|tháng\s+sau|thang\s+sau)(?![\p{L}\d])/iu;

const WEEKDAY_RE =
  /(?<![\p{L}\d])(?:thứ\s*(?:[2-7]|hai|ba|tư|tu|năm|nam|sáu|sau|bảy|bay)|thu\s*(?:[2-7]|hai|ba|tu|nam|sau|bay)|chủ\s+nhật|chu\s+nhat|t[2-7]|cn)(?![\p{L}\d])/iu;

const EXPLICIT_DATE_RE =
  /(?<![\p{L}\d])(?:(?:0?[1-9]|[12]\d|3[01])[/-](?:0?[1-9]|1[0-2])(?:[/-]20\d{2})?|(?:ngày|ngay)\s+(?:0?[1-9]|[12]\d|3[01]))(?![\p{L}\d])/iu;

const PART_OF_DAY_RE =
  /(?<![\p{L}\d])(?:sáng|sang|trưa|trua|chiều|chieu|tối|toi\s+(?:nay|mai|t[2-7]|thứ|thu))(?![\p{L}\d])/iu;

const EVENT_ACTION_RE =
  /(?<![\p{L}\d])(?:họp|hop|meeting|meet|hẹn|hen|lịch|lich|gặp|gap|phỏng\s+vấn|phong\s+van|interview|review|demo|call|zoom|google\s+meet|teams|deadline|nộp|nop|khám|kham|tiêm|tiem|ăn\s+tối|an\s+toi|ăn\s+trưa|an\s+trua|đi\s+ăn|di\s+an|cà\s+phê|ca\s+phe|cafe|coffee|sinh\s+nhật|sinh\s+nhat|sự\s+kiện|su\s+kien|nhắc\s+lịch|nhac\s+lich|đặt\s+lịch|dat\s+lich|chốt\s+lịch|chot\s+lich|chốt|chot|bảo\s+vệ|bao\s+ve|báo\s+cáo|bao\s+cao|seminar|workshop|training|chuyến\s+bay|chuyen\s+bay|check\s*in|chạy\s+bộ|chay\s+bo|tập\s+gym|tap\s+gym|tập\s+thể\s+dục|tap\s+the\s+duc|đá\s+bóng|da\s+bong|đi\s+bơi|di\s+boi|cầu\s+lông|cau\s+long|tennis|pickleball|yoga|đi\s+chơi|di\s+choi|đi\s+thi|di\s+thi|học\s+nhóm|hoc\s+nhom|nhậu|nhau|tiệc|tiec)(?![\p{L}\d])/iu;

const RESCHEDULE_RE =
  /(?<![\p{L}\d])(?:dời|doi\s+(?:sang|qua|lại|lai|giờ|gio|lịch|lich)|lùi|lui\s+(?:sang|qua|lại|lai|thành|thanh)|(?:đổi|doi)\s+(?:giờ|gio|lịch|lich|ngày|ngay|sang|qua|là|la|thành|thanh|lại|lai)|(?:chuyển|chuyen)\s+(?:sang|qua|thành|thanh)|(?:hủy|huy)\s+(?:lịch|lich|buổi|buoi|cuộc|cuoc|họp|hop|hẹn|hen|kèo|keo)|bỏ\s+lịch|bo\s+lich|hoãn|hoan|(?:không|khong)\s+(?:đi|di|họp|hop|gặp|gap|chạy\s+bộ|chay\s+bo|tập|tap)\b.{0,24}\b(?:nữa|nua)|thôi\s+(?:dời|doi|lùi|lui|đổi|sang|qua|lúc|luc|\d)|thoi\s+(?:doi|lui|sang|qua|luc|\d))(?![\p{L}\d])/iu;

const PAST_ONLY_RE =
  /(?<![\p{L}\d])(?:hôm\s+qua|hom\s+qua|hôm\s+kia|tuần\s+trước|tuan\s+truoc)(?![\p{L}\d])/iu;

const OPEN_SCHEDULE_QUESTION_RE =
  /\b(?:may gio|khi nao|hom nao|ngay nao|luc nao|bao gio|bua nao|thu may)\b/;

function extractSignals(text: string): readonly IntentSignal[] {
  if (text.length === 0) {
    return [];
  }
  const clockSearchText = text.replace(TELECOM_BAND_RE, " ");
  const signals: IntentSignal[] = [];
  if (CLOCK_TIME_RE.test(clockSearchText)) {
    signals.push("clock_time");
  }
  if (RELATIVE_DATE_RE.test(text) || WEEKDAY_RE.test(text) || EXPLICIT_DATE_RE.test(text)) {
    signals.push("date_cue");
  }
  if (PART_OF_DAY_RE.test(text)) {
    signals.push("part_of_day");
  }
  if (EVENT_ACTION_RE.test(text)) {
    signals.push("event_action");
  }
  if (RESCHEDULE_RE.test(text)) {
    signals.push("reschedule");
  }
  return signals;
}

function hasSignal(signals: readonly IntentSignal[], signal: IntentSignal): boolean {
  return signals.includes(signal);
}

function isConciseDateFollowUp(normalizedText: string): boolean {
  return (
    normalizedText.length <= 32 &&
    (WEEKDAY_RE.test(normalizedText) || EXPLICIT_DATE_RE.test(normalizedText))
  );
}

export function evaluateVietnameseIntent(rawText: string): IntentEvaluation {
  const text = normalizeVietnameseNfcLower(rawText);
  if (text.length < 2) {
    return { shouldExtract: false, signals: [], reason: "TOO_SHORT" };
  }
  const signals = extractSignals(text);
  if (text.length < 3 && signals.length === 0) {
    return { shouldExtract: false, signals: [], reason: "TOO_SHORT" };
  }

  const hasClock = hasSignal(signals, "clock_time");
  const hasDate = hasSignal(signals, "date_cue");
  const hasPart = hasSignal(signals, "part_of_day");
  const hasAction = hasSignal(signals, "event_action");
  const hasReschedule = hasSignal(signals, "reschedule");

  if (PAST_ONLY_RE.test(text) && !hasDate && !hasReschedule) {
    return { shouldExtract: false, signals, reason: "PAST_TENSE_ONLY" };
  }
  if (!hasClock && OPEN_SCHEDULE_QUESTION_RE.test(toAsciiVietnamese(rawText))) {
    return { shouldExtract: false, signals, reason: "OPEN_SCHEDULE_QUESTION" };
  }
  if (hasClock && (hasDate || hasAction || hasPart || hasReschedule)) {
    return { shouldExtract: true, signals, reason: "CLOCK_AND_CONTEXT" };
  }
  if (hasDate && hasAction) {
    return { shouldExtract: true, signals, reason: "DATE_AND_ACTION" };
  }
  if (hasReschedule && (hasClock || hasDate)) {
    return { shouldExtract: true, signals, reason: "RESCHEDULE_CUE" };
  }
  return { shouldExtract: false, signals, reason: "INSUFFICIENT_SCHEDULE_SIGNALS" };
}

export function evaluatePrefilterWindow(messages: readonly ChatMessage[]): IntentEvaluation {
  if (messages.length === 0) {
    return { shouldExtract: false, signals: [], reason: "EMPTY_WINDOW" };
  }
  const latest = messages[messages.length - 1];
  if (latest === undefined) {
    return { shouldExtract: false, signals: [], reason: "EMPTY_WINDOW" };
  }
  const direct = evaluateVietnameseIntent(latest.text);
  if (direct.shouldExtract || direct.reason === "PAST_TENSE_ONLY") {
    return direct;
  }

  const normalizedLatest = normalizeVietnameseNfcLower(latest.text);
  const latestHasFollowUpCue =
    hasSignal(direct.signals, "reschedule") ||
    hasSignal(direct.signals, "clock_time") ||
    (hasSignal(direct.signals, "date_cue") && isConciseDateFollowUp(normalizedLatest));
  if (!latestHasFollowUpCue) {
    return direct;
  }

  const priorHasScheduleContext = messages.slice(0, -1).some((msg) => {
    const prior = evaluateVietnameseIntent(msg.text);
    return prior.shouldExtract || hasSignal(prior.signals, "event_action");
  });

  if (priorHasScheduleContext) {
    return {
      shouldExtract: true,
      signals: direct.signals,
      reason: "FOLLOW_UP_TIME_OR_RESCHEDULE"
    };
  }
  return direct;
}
