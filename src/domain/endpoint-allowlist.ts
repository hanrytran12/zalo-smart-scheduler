export const APPROVED_HOST_ORIGINS = {
  zaloWeb: "https://chat.zalo.me",
  geminiApi: "https://generativelanguage.googleapis.com",
  googleCalendarApi: "https://www.googleapis.com",
  googleOAuthRevoke: "https://oauth2.googleapis.com"
} as const;

const APPROVED_CALENDAR_WEB_ORIGINS = new Set([
  "https://calendar.google.com",
  "https://www.google.com"
]);

const GEMINI_PATH_RE = /^\/v1beta\/models\/[a-zA-Z0-9._-]+:generateContent$/;
const CALENDAR_EVENTS_PATH_RE =
  /^\/calendar\/v3\/calendars\/primary\/events(?:\/[a-v0-9]{5,1024})?$/;
const OAUTH_REVOKE_PATH = "/revoke";
const PATH_TRAVERSAL_RE = /(?:\.\.|\\|%2e|%2f|%5c)/i;
const FORBIDDEN_SECRET_QUERY_KEYS = new Set(["key", "api_key", "apikey", "access_token", "token"]);

function parseSafeHttpsUrl(rawUrl: string, allowFragment: boolean): URL {
  // Check traversal/encoded separators strictly on scheme+authority+path (before ? or #)
  // so legitimate URLSearchParams-encoded query values (%2F, ..) remain valid.
  const queryOrHashIdx = rawUrl.search(/[?#]/);
  const originAndPath = queryOrHashIdx === -1 ? rawUrl : rawUrl.slice(0, queryOrHashIdx);
  if (PATH_TRAVERSAL_RE.test(originAndPath)) {
    throw new Error("Blocked URL containing path traversal, backslash, or encoded separator");
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Malformed URL");
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Blocked non-HTTPS URL protocol: ${parsed.protocol}`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error("Blocked URL containing embedded credentials");
  }
  if (!allowFragment && parsed.hash !== "") {
    throw new Error("Blocked URL containing unexpected fragment");
  }
  return parsed;
}

function assertNoSecretQueryParams(url: URL): void {
  for (const paramKey of url.searchParams.keys()) {
    if (FORBIDDEN_SECRET_QUERY_KEYS.has(paramKey.toLowerCase())) {
      throw new Error(`Disallowed credential query parameter: ${paramKey}`);
    }
  }
}

export function assertAllowedGeminiEndpoint(rawUrl: string): URL {
  const url = parseSafeHttpsUrl(rawUrl, false);
  if (url.origin !== APPROVED_HOST_ORIGINS.geminiApi) {
    throw new Error(`Disallowed Gemini API origin: ${url.origin}`);
  }
  if (!GEMINI_PATH_RE.test(url.pathname)) {
    throw new Error(`Disallowed Gemini API path: ${url.pathname}`);
  }
  if (url.search !== "") {
    throw new Error("Gemini API URL must not contain query parameters; pass key in x-goog-api-key header");
  }
  return url;
}

export function assertAllowedCalendarEndpoint(rawUrl: string): URL {
  const url = parseSafeHttpsUrl(rawUrl, false);
  if (url.origin !== APPROVED_HOST_ORIGINS.googleCalendarApi) {
    throw new Error(`Disallowed Google Calendar API origin: ${url.origin}`);
  }
  if (!CALENDAR_EVENTS_PATH_RE.test(url.pathname)) {
    throw new Error(`Disallowed Google Calendar API path: ${url.pathname}`);
  }
  assertNoSecretQueryParams(url);
  return url;
}

export function assertAllowedOAuthRevokeEndpoint(rawUrl: string): URL {
  const url = parseSafeHttpsUrl(rawUrl, false);
  if (url.origin !== APPROVED_HOST_ORIGINS.googleOAuthRevoke) {
    throw new Error(`Disallowed OAuth revoke origin: ${url.origin}`);
  }
  if (url.pathname !== OAUTH_REVOKE_PATH) {
    throw new Error(`Disallowed OAuth revoke path: ${url.pathname}`);
  }
  if (url.search !== "") {
    throw new Error("OAuth revoke URL must not contain query parameters; send token in POST body");
  }
  return url;
}

export function isAllowedZaloPageUrl(rawUrl: string): boolean {
  try {
    const url = parseSafeHttpsUrl(rawUrl, true);
    return url.origin === APPROVED_HOST_ORIGINS.zaloWeb;
  } catch {
    return false;
  }
}

export function isAllowedCalendarLinkUrl(rawUrl: string): boolean {
  try {
    const url = parseSafeHttpsUrl(rawUrl, false);
    if (!APPROVED_CALENDAR_WEB_ORIGINS.has(url.origin)) {
      return false;
    }
    if (!url.pathname.startsWith("/calendar/")) {
      return false;
    }
    assertNoSecretQueryParams(url);
    return true;
  } catch {
    return false;
  }
}
