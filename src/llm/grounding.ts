export const GROUNDING_OVERLAP_THRESHOLD = 0.7;

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const NON_ALNUM_SPACE_RE = /[^a-z0-9\s]/g;
const WHITESPACE_RE = /\s+/g;

function normalizeForGrounding(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(COMBINING_MARKS_RE, "")
    .toLowerCase()
    .replace(NON_ALNUM_SPACE_RE, " ")
    .replace(WHITESPACE_RE, " ")
    .trim();
}

/**
 * Heuristic token-multiset overlap check between sourceSnippet and provided input messages.
 * Note (P0-07 / AC-14): This is a heuristic friction check against blatant hallucination or
 * prompt-injection fabrication, NOT a guarantee of factual correctness.
 */
export function computeSourceGroundingScore(
  sourceSnippet: string,
  sourceMessages: readonly string[]
): number {
  const normSnippet = normalizeForGrounding(sourceSnippet);
  if (normSnippet.length < 2) {
    return 0;
  }
  const snippetTokens = normSnippet.split(" ").filter((t) => t.length > 0);
  if (snippetTokens.length === 0) {
    return 0;
  }
  const corpusCounts = new Map<string, number>();
  for (const msg of sourceMessages) {
    const normMsg = normalizeForGrounding(msg);
    if (normMsg.length === 0) {
      continue;
    }
    for (const token of normMsg.split(" ")) {
      if (token.length > 0) {
        corpusCounts.set(token, (corpusCounts.get(token) ?? 0) + 1);
      }
    }
  }
  if (corpusCounts.size === 0) {
    return 0;
  }
  let matched = 0;
  for (const token of snippetTokens) {
    const remaining = corpusCounts.get(token) ?? 0;
    if (remaining > 0) {
      matched += 1;
      corpusCounts.set(token, remaining - 1);
    }
  }
  return matched / snippetTokens.length;
}
