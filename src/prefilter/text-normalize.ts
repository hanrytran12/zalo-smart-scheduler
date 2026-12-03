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
