import type { ChatMessage } from "../domain/schemas.js";
import {
  BEARER_RE,
  CONTIGUOUS_ACCOUNT_RE,
  CREDENTIAL_PATTERNS,
  EXPLICIT_TOKEN_RE,
  HYPHEN_GROUPED_ACCOUNT_RE,
  JWT_RE,
  OTP_FORWARD_RE,
  OTP_REVERSE_RE,
  PROVIDER_TOKEN_RE,
  SPACE_GROUPED_ACCOUNT_RE
} from "./redactor-patterns.js";
import { stripZeroWidthChars } from "./text-normalize.js";

export type RedactionCategory = "token" | "credential" | "otp" | "account_number";

export interface RedactionResult {
  readonly redactedText: string;
  readonly redactionCount: number;
  readonly categories: readonly RedactionCategory[];
}

export interface RedactedMessagesResult {
  readonly messages: readonly ChatMessage[];
  readonly redactionCount: number;
  readonly categories: readonly RedactionCategory[];
}

function countDigits(value: string): number {
  let digits = 0;
  for (const ch of value) {
    if (ch >= "0" && ch <= "9") {
      digits += 1;
    }
  }
  return digits;
}

function replaceAllAndCount(
  input: string,
  pattern: RegExp,
  replacement: string | ((match: string, ...args: string[]) => string),
  onHit: () => void
): string {
  return input.replace(pattern, (...args) => {
    const full = String(args[0]);
    if (typeof replacement === "string") {
      onHit();
      return replacement;
    }
    const next = replacement(full, ...args.slice(1).map(String));
    if (next !== full) {
      onHit();
    }
    return next;
  });
}

function replaceGroupedAccount(match: string): string {
  const digits = countDigits(match);
  return digits >= 9 && digits <= 19 ? "[REDACTED_ACCOUNT]" : match;
}

/**
 * Always-on mandatory sensitive data redactor (P0-07 / AC-08).
 * Intentionally exposes NO disable switch or opt-out flag.
 */
export function redactSensitiveText(rawText: string): RedactionResult {
  const categories = new Set<RedactionCategory>();
  let redactionCount = 0;
  const mark = (category: RedactionCategory): void => {
    redactionCount += 1;
    categories.add(category);
  };

  let text = stripZeroWidthChars(rawText).normalize("NFKC");

  text = replaceAllAndCount(text, JWT_RE, "[REDACTED_TOKEN]", () => mark("token"));
  text = replaceAllAndCount(text, BEARER_RE, "Bearer [REDACTED_TOKEN]", () => mark("token"));
  text = replaceAllAndCount(text, PROVIDER_TOKEN_RE, "[REDACTED_TOKEN]", () => mark("token"));
  text = replaceAllAndCount(
    text,
    EXPLICIT_TOKEN_RE,
    (_m, pre, label) => `${pre}${label}[REDACTED_TOKEN]`,
    () => mark("token")
  );

  for (const re of CREDENTIAL_PATTERNS) {
    text = replaceAllAndCount(
      text,
      re,
      (_m, pre, label) => `${pre}${label}[REDACTED_CREDENTIAL]`,
      () => mark("credential")
    );
  }

  text = replaceAllAndCount(
    text,
    OTP_FORWARD_RE,
    (_m, pre, label) => `${pre}${label}[REDACTED_OTP]`,
    () => mark("otp")
  );
  text = replaceAllAndCount(
    text,
    OTP_REVERSE_RE,
    (_m, pre, _digits, suffix) => `${pre}[REDACTED_OTP]${suffix}`,
    () => mark("otp")
  );

  text = replaceAllAndCount(text, CONTIGUOUS_ACCOUNT_RE, "[REDACTED_ACCOUNT]", () =>
    mark("account_number")
  );
  text = replaceAllAndCount(text, SPACE_GROUPED_ACCOUNT_RE, replaceGroupedAccount, () =>
    mark("account_number")
  );
  text = replaceAllAndCount(text, HYPHEN_GROUPED_ACCOUNT_RE, replaceGroupedAccount, () =>
    mark("account_number")
  );

  return { redactedText: text, redactionCount, categories: [...categories] };
}

export function redactChatMessages(messages: readonly ChatMessage[]): RedactedMessagesResult {
  const categories = new Set<RedactionCategory>();
  let totalCount = 0;
  const redacted: ChatMessage[] = [];
  for (const msg of messages) {
    const res = redactSensitiveText(msg.text);
    totalCount += res.redactionCount;
    for (const cat of res.categories) {
      categories.add(cat);
    }
    redacted.push({ ...msg, text: res.redactedText });
  }
  return { messages: redacted, redactionCount: totalCount, categories: [...categories] };
}
