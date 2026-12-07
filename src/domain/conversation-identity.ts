import { z } from "zod";

export const ConversationIdentityStatusSchema = z.enum(["verified", "unresolved"]);
export type ConversationIdentityStatus = z.infer<typeof ConversationIdentityStatusSchema>;

export const ConversationIdentitySourceSchema = z.enum([
  "dom_chat_root_attr",
  "dom_header_attr",
  "dom_active_conv_item_attr",
  "url_conversation_id",
  "none"
]);
export type ConversationIdentitySource = z.infer<typeof ConversationIdentitySourceSchema>;

export const UnresolvedIdentityReasonSchema = z.enum([
  "MISSING_STABLE_ID",
  "AMBIGUOUS_ACTIVE_ITEM",
  "UNRELIABLE_LEGACY_ID"
]);
export type UnresolvedIdentityReason = z.infer<typeof UnresolvedIdentityReasonSchema>;

export const LEGACY_NAME_HASH_CHAT_ID_RE = /^zalo_chat_[0-9a-f]{8}$/i;
export const UNRESOLVED_CHAT_ID_PREFIX = "unresolved:";
const CONTROL_OR_SPACE_RE = /[\s\x00-\x1f]/;

export function isLegacyUnreliableChatId(chatId: string): boolean {
  const trimmed = chatId.trim();
  return (
    LEGACY_NAME_HASH_CHAT_ID_RE.test(trimmed) ||
    trimmed.toLowerCase().startsWith(UNRESOLVED_CHAT_ID_PREFIX)
  );
}

export function isTrustworthyConversationId(chatId: string | null | undefined): chatId is string {
  if (typeof chatId !== "string") return false;
  const trimmed = chatId.trim();
  if (trimmed.length === 0 || trimmed.length > 128) return false;
  if (CONTROL_OR_SPACE_RE.test(trimmed)) return false;
  return !isLegacyUnreliableChatId(trimmed);
}

export interface ActiveChatContext {
  readonly chatId: string | null;
  readonly label: string;
  readonly identityStatus?: ConversationIdentityStatus;
  readonly source?: ConversationIdentitySource;
  readonly unresolvedReason?: UnresolvedIdentityReason;
}

export type NormalizedActiveChatContext =
  | {
      readonly identityStatus: "verified";
      readonly chatId: string;
      readonly label: string;
      readonly source?: ConversationIdentitySource;
    }
  | {
      readonly identityStatus: "unresolved";
      readonly chatId: null;
      readonly label: string;
      readonly unresolvedReason: UnresolvedIdentityReason;
    };

export function normalizeActiveChatContext(
  raw: ActiveChatContext | null
): NormalizedActiveChatContext | null {
  if (raw === null) return null;
  const trimmedLabel = raw.label.trim().slice(0, 120);
  const label = trimmedLabel.length > 0 ? trimmedLabel : "Zalo Chat";
  if (raw.identityStatus === "unresolved" || raw.chatId === null || !isTrustworthyConversationId(raw.chatId)) {
    const legacy = typeof raw.chatId === "string" && isLegacyUnreliableChatId(raw.chatId);
    const unresolvedReason: UnresolvedIdentityReason =
      raw.unresolvedReason ?? (legacy ? "UNRELIABLE_LEGACY_ID" : "MISSING_STABLE_ID");
    return { identityStatus: "unresolved", chatId: null, label, unresolvedReason };
  }
  return {
    identityStatus: "verified",
    chatId: raw.chatId.trim(),
    label,
    ...(raw.source !== undefined ? { source: raw.source } : {})
  };
}

export function sanitizeWatchedChatsMap<T>(chats: Readonly<Record<string, T>>): {
  readonly cleaned: Record<string, T>;
  readonly invalidatedChatIds: readonly string[];
} {
  const cleaned: Record<string, T> = {};
  const invalidatedChatIds: string[] = [];
  for (const [chatId, entry] of Object.entries(chats)) {
    if (isTrustworthyConversationId(chatId)) {
      cleaned[chatId.trim()] = entry;
    } else {
      invalidatedChatIds.push(chatId);
    }
  }
  return { cleaned, invalidatedChatIds };
}
