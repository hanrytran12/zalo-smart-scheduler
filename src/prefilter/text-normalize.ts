const INVISIBLE_FORMAT_RE = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const WHITESPACE_RE = /\s+/g;

export function stripZeroWidthChars(text: string): string {
  return text.replace(INVISIBLE_FORMAT_RE, "");
}

export function normalizeWhitespace(text: string): string {
  return stripZeroWidthChars(text).normalize("NFKC").replace(WHITESPACE_RE, " ").trim();
}

export function normalizeVietnameseNfcLower(text: string): string {
  return normalizeWhitespace(text).normalize("NFC").toLowerCase();
}

export function toAsciiVietnamese(text: string): string {
  return normalizeWhitespace(text)
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(COMBINING_MARKS_RE, "")
    .toLowerCase();
}

const TOGGLE_SUFFIX_RE = /\s*(?:(?:\.\.\.|…)\s*)?(?:xem thêm|thu gọn|see more|see less)\s*$/iu;
const ELLIPSIS_SUFFIX_RE = /(?:\s*(?:\.\.\.|…))+\s*$/u;
const RECALLED_PATTERNS: readonly RegExp[] = [
  /^tin nhan da (?:duoc thu hoi|bi thu hoi|bi xoa)$/,
  /^ban da (?:thu hoi|xoa)(?: mot)? tin nhan$/,
  /^.+ da thu hoi(?: mot)? tin nhan$/,
  /^(?:this )?message (?:has been |was )?(?:recalled|deleted)$/,
  /^you (?:recalled|deleted) (?:a|this) message$/
];

export function isRecalledMessageText(rawText: string): boolean {
  const cleaned = toAsciiVietnamese(rawText)
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length === 0 || cleaned.length > 80) return false;
  return RECALLED_PATTERNS.some((pattern) => pattern.test(cleaned));
}

export function extractExpandCollapseCoreText(rawText: string): string {
  return normalizeWhitespace(rawText)
    .replace(TOGGLE_SUFFIX_RE, "")
    .replace(ELLIPSIS_SUFFIX_RE, "")
    .replace(TOGGLE_SUFFIX_RE, "")
    .trim();
}

export function compareExpandCollapseText(
  previousText: string,
  nextText: string
): "same" | "expanded" | "collapsed" {
  const prevCore = extractExpandCollapseCoreText(previousText);
  const nextCore = extractExpandCollapseCoreText(nextText);
  const prevLower = normalizeVietnameseNfcLower(prevCore);
  const nextLower = normalizeVietnameseNfcLower(nextCore);
  if (nextLower.length === 0 || nextLower === prevLower) return "same";
  if (nextCore.length < prevCore.length && prevLower.startsWith(nextLower)) return "collapsed";
  if (nextCore.length > prevCore.length) return "expanded";
  return nextLower === prevLower ? "same" : "expanded";
}

export function safeSliceUtf16(text: string, maxChars: number): string {
  if (maxChars <= 0) {
    return "";
  }
  if (text.length <= maxChars) {
    return text;
  }
  let end = maxChars;
  const openTokenIdx = text.lastIndexOf("[REDACTED_", end - 1);
  if (openTokenIdx !== -1) {
    const closeTokenIdx = text.indexOf("]", openTokenIdx);
    if (closeTokenIdx === -1 || closeTokenIdx >= end) {
      end = openTokenIdx;
    }
  }
  if (end > 0) {
    const lastCodeUnit = text.charCodeAt(end - 1);
    if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
      end -= 1;
    }
  }
  return text.slice(0, Math.max(0, end));
}
