import { describe, expect, it } from "vitest";
import {
  assertAllowedCalendarEndpoint,
  assertAllowedGeminiEndpoint,
  assertAllowedOAuthRevokeEndpoint,
  isAllowedCalendarLinkUrl,
  isAllowedZaloPageUrl
} from "../src/domain/endpoint-allowlist.js";
import {
  MAX_DIAGNOSTIC_LOG_ENTRIES,
  createPrivacySafeLogger
} from "../src/domain/logger.js";

describe("domain application-level endpoint allowlists (MV3 ignores host_permissions paths)", () => {
  it("accepts exact approved Gemini, Calendar, OAuth revoke, and Zalo URLs", () => {
    expect(
      assertAllowedGeminiEndpoint(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
      ).pathname
    ).toBe("/v1beta/models/gemini-2.5-flash:generateContent");

    expect(
      assertAllowedCalendarEndpoint(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events"
      ).pathname
    ).toBe("/calendar/v3/calendars/primary/events");

    expect(
      assertAllowedCalendarEndpoint(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events/a0010123456789abcdefghijk"
      ).pathname
    ).toContain("/events/a001");

    expect(assertAllowedOAuthRevokeEndpoint("https://oauth2.googleapis.com/revoke").pathname).toBe(
      "/revoke"
    );
    expect(isAllowedZaloPageUrl("https://chat.zalo.me/")).toBe(true);
    expect(isAllowedZaloPageUrl("https://chat.zalo.me/#conversation/123")).toBe(true);
    expect(isAllowedZaloPageUrl("https://chat.zalo.me/?redirect=a%2Fb#conversation/123")).toBe(true);
    expect(isAllowedCalendarLinkUrl("https://calendar.google.com/calendar/render?action=TEMPLATE")).toBe(true);
    expect(isAllowedCalendarLinkUrl("https://www.google.com/calendar/event?eid=synthetic")).toBe(true);

    // URLSearchParams-built Calendar Template URL containing %2F and ".." in query values.
    const tpl = new URL("https://calendar.google.com/calendar/render");
    tpl.searchParams.set("action", "TEMPLATE");
    tpl.searchParams.set("text", "Họp ngày 15/12...");
    tpl.searchParams.set("dates", "20261204T000000Z/20261204T010000Z");
    expect(isAllowedCalendarLinkUrl(tpl.toString())).toBe(true);
  });

  it("rejects malicious URLs, unexpected paths on approved origins, query secrets, backslashes, and unsafe links", () => {
    expect(() =>
      assertAllowedGeminiEndpoint(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=AIzaSyntheticSecret12345"
      )
    ).toThrow("query parameters");

    expect(() =>
      assertAllowedCalendarEndpoint("https://www.googleapis.com/drive/v3/files")
    ).toThrow("Disallowed Google Calendar API path");

    expect(() =>
      assertAllowedCalendarEndpoint(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events?access_token=ya29.synthetic"
      )
    ).toThrow("Disallowed credential query parameter");

    expect(() =>
      assertAllowedCalendarEndpoint(
        "https://www.googleapis.com/calendar/v3/calendars\\primary/events"
      )
    ).toThrow("backslash");

    expect(() =>
      assertAllowedCalendarEndpoint(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events/../../drive/v3/files"
      )
    ).toThrow("path traversal");

    expect(() =>
      assertAllowedOAuthRevokeEndpoint("https://oauth2.googleapis.com/tokeninfo")
    ).toThrow("Disallowed OAuth revoke path");

    expect(() =>
      assertAllowedOAuthRevokeEndpoint("https://oauth2.googleapis.com/revoke?token=ya29.synthetic")
    ).toThrow("query parameters");

    expect(() =>
      assertAllowedOAuthRevokeEndpoint("http://oauth2.googleapis.com/revoke")
    ).toThrow("non-HTTPS");

    expect(() =>
      assertAllowedGeminiEndpoint(
        "https://user:pass@generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
      )
    ).toThrow("embedded credentials");

    expect(isAllowedZaloPageUrl("https://chat.zalo.me.evil.com/")).toBe(false);
    expect(isAllowedZaloPageUrl("http://chat.zalo.me/")).toBe(false);
    expect(isAllowedCalendarLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedCalendarLinkUrl("data:text/html,<script>1</script>")).toBe(false);
    expect(isAllowedCalendarLinkUrl("http://calendar.google.com/calendar/render")).toBe(false);
    expect(isAllowedCalendarLinkUrl("https://evil.example.com/calendar/event")).toBe(false);
    expect(isAllowedCalendarLinkUrl("https://calendar.google.com/calendar/../evil")).toBe(false);
    expect(isAllowedCalendarLinkUrl("https://calendar.google.com/calendar/%2e%2e/evil")).toBe(false);
    expect(isAllowedCalendarLinkUrl("https://calendar.google.com/calendar\\render")).toBe(false);
    expect(isAllowedCalendarLinkUrl("https://calendar.google.com/calendar/render?access_token=ya29.x")).toBe(false);
  });
});

describe("domain privacy-safe structured logger", () => {
  it("enforces strict metadata allowlist, scrubs leaked token patterns, and bounds ring buffer", () => {
    let tick = 1_700_000_000_000;
    const logger = createPrivacySafeLogger(() => (tick += 1000));

    const entry = logger.record({
      correlationId: "req-AIzaSySyntheticLeakedKey99999",
      stage: "extraction",
      source: "automatic",
      status: "error",
      errorCode: "Bearer eyJhbGciOi_synthetic_token",
      latencyMs: 123.7,
      attemptCount: 2
    });

    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain("AIzaSySyntheticLeakedKey99999");
    expect(serialized).not.toContain("eyJhbGciOi_synthetic_token");
    expect(entry.latencyMs).toBe(124);
    expect(Object.keys(entry).sort()).toEqual([
      "attemptCount",
      "correlationId",
      "errorCode",
      "latencyMs",
      "source",
      "stage",
      "status",
      "timestampIso"
    ]);

    for (let i = 0; i < MAX_DIAGNOSTIC_LOG_ENTRIES + 5; i += 1) {
      logger.record({ correlationId: `c-${i}`, stage: "prefilter", status: "ok" });
    }
    expect(logger.getEntries()).toHaveLength(MAX_DIAGNOSTIC_LOG_ENTRIES);
  });
});
