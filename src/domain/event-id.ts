import type { AccountBinding } from "./account-binding.js";
import { isVerifiedAccountBinding } from "./account-binding.js";
import { normalizeToCanonicalUtcInstant } from "./temporal.js";

export const CALENDAR_EVENT_ID_RE = /^[a-v0-9]{5,1024}$/;
const BASE32HEX_LOWER = "0123456789abcdefghijklmnopqrstuv";
const EVENT_ID_PREFIX = "a001";
const EVENT_ID_HASH_CHARS = 48;

export interface DeterministicEventIdInput {
  readonly accountBinding: AccountBinding;
  readonly title: string;
  readonly startISO: string;
  readonly endISO: string;
  readonly location: string | null;
  readonly sourceFingerprint: string;
}

export interface MessageFingerprintInput {
  readonly chatId: string;
  readonly sourceMessageId?: string;
  readonly text: string;
  readonly timestampMs: number;
}

export function encodeBase32HexLower(bytes: Uint8Array): string {
  let output = "";
  let buffer = 0;
  let bitsLeft = 0;

  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      const index = (buffer >>> bitsLeft) & 0x1f;
      output += BASE32HEX_LOWER[index] ?? "0";
    }
  }
  if (bitsLeft > 0) {
    const index = (buffer << (5 - bitsLeft)) & 0x1f;
    output += BASE32HEX_LOWER[index] ?? "0";
  }
  return output;
}

async function sha256Bytes(value: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return new Uint8Array(digest);
}

function normalizeTextSegment(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export async function buildDeterministicCalendarEventId(
  input: DeterministicEventIdInput
): Promise<string> {
  if (!isVerifiedAccountBinding(input.accountBinding)) {
    throw new Error("Cannot generate deterministic Calendar Event ID without verified AccountBinding");
  }
  const canonicalStart = normalizeToCanonicalUtcInstant(input.startISO);
  const canonicalEnd = normalizeToCanonicalUtcInstant(input.endISO);
  const normalizedTitle = normalizeTextSegment(input.title);
  const normalizedLocation = input.location === null ? "" : normalizeTextSegment(input.location);
  const normalizedFingerprint = input.sourceFingerprint.trim();

  if (normalizedTitle.length === 0 || normalizedFingerprint.length === 0) {
    throw new Error("Event title and sourceFingerprint must be non-empty");
  }

  // JSON array framing eliminates delimiter-collision ambiguities across fields.
  const canonicalPayload = JSON.stringify([
    input.accountBinding.providerAccountId,
    input.accountBinding.calendarId,
    canonicalStart,
    canonicalEnd,
    normalizedTitle,
    normalizedLocation,
    normalizedFingerprint
  ]);

  const digest = await sha256Bytes(canonicalPayload);
  const eventId = `${EVENT_ID_PREFIX}${encodeBase32HexLower(digest).slice(0, EVENT_ID_HASH_CHARS)}`;
  if (!CALENDAR_EVENT_ID_RE.test(eventId)) {
    throw new Error("Generated Calendar Event ID failed base32hex invariant");
  }
  return eventId;
}

export async function buildMessageFingerprint(input: MessageFingerprintInput): Promise<string> {
  const chatId = input.chatId.trim();
  if (chatId.length === 0) {
    throw new Error("chatId must be non-empty");
  }
  const stableId = input.sourceMessageId?.trim();
  const payload =
    stableId !== undefined && stableId.length > 0
      ? JSON.stringify(["stable", chatId, stableId])
      : JSON.stringify([
          "fallback",
          chatId,
          Math.floor(input.timestampMs / 60_000),
          normalizeTextSegment(input.text)
        ]);
  const digest = await sha256Bytes(payload);
  return encodeBase32HexLower(digest).slice(0, 40);
}
