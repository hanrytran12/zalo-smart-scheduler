import { describe, expect, it } from "vitest";
import { normalizeExtractionToDraft } from "../src/domain/draft-normalizer.js";
import {
  CompleteEventDraftSchema,
  EventDraftSchema,
  ExtractionOutputSchema
} from "../src/domain/schemas.js";
import {
  addMinutesToIsoPreservingOffset,
  isValidCalendarDate,
  isValidIsoDateTimeWithOffset,
  normalizeToCanonicalUtcInstant
} from "../src/domain/temporal.js";

describe("domain temporal validation and canonical UTC normalization", () => {
  it("rejects impossible calendar dates and malformed offsets while allowing leap day", () => {
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(isValidIsoDateTimeWithOffset("2026-02-29T09:00:00+07:00")).toBe(false);
    expect(isValidIsoDateTimeWithOffset("2026-12-04T07:00:00")).toBe(false);
    expect(isValidIsoDateTimeWithOffset("2026-12-04T24:00:00Z")).toBe(false);
    expect(isValidIsoDateTimeWithOffset("2026-12-04T07:00:00+25:00")).toBe(false);
    expect(isValidIsoDateTimeWithOffset("2026-12-04T07:00:00+07:00")).toBe(true);
  });

  it("normalizes timezone-equivalent timestamps to the same canonical UTC instant", () => {
    expect(normalizeToCanonicalUtcInstant("2026-12-04T07:00:00+07:00")).toBe(
      "2026-12-04T00:00:00.000Z"
    );
    expect(normalizeToCanonicalUtcInstant("2026-12-04T00:00:00Z")).toBe(
      "2026-12-04T00:00:00.000Z"
    );
    expect(normalizeToCanonicalUtcInstant("2026-12-03T19:00:00-05:00")).toBe(
      "2026-12-04T00:00:00.000Z"
    );
  });

  it("adds default duration while preserving timezone offset across midnight rollover", () => {
    expect(addMinutesToIsoPreservingOffset("2026-12-04T23:30:00+07:00", 60)).toBe(
      "2026-12-05T00:30:00+07:00"
    );
  });
});

describe("domain 3-schema separation and normalization", () => {
  it("normalizes found extraction with null endISO using configurable default duration", () => {
    const raw = ExtractionOutputSchema.parse({
      status: "found",
      confidence: 0.92,
      missingFields: [],
      ambiguityNote: null,
      event: {
        title: "Họp nhóm",
        startISO: "2026-12-04T07:00:00+07:00",
        endISO: null,
        location: null,
        partialTemporal: { knownDateISO: "2026-12-04", knownTime24h: "07:00", meridiemHint: "am" },
        sourceSnippet: "ngày mai đi họp vào lúc 7h sáng mai nhé"
      }
    });

    const draft60 = normalizeExtractionToDraft(raw);
    const draft90 = normalizeExtractionToDraft(raw, 90);

    expect(draft60?.endISO).toBe("2026-12-04T08:00:00+07:00");
    expect(draft90?.endISO).toBe("2026-12-04T08:30:00+07:00");
  });

  it("preserves partial temporal fields on incomplete ambiguous drafts without guessing", () => {
    const raw = ExtractionOutputSchema.parse({
      status: "ambiguous",
      confidence: 0.72,
      missingFields: ["startTime"],
      ambiguityNote: "Thiếu giờ bắt đầu cụ thể",
      event: {
        title: "Họp dự án",
        startISO: null,
        endISO: null,
        location: "Phòng A",
        partialTemporal: { knownDateISO: "2026-12-04", knownTime24h: null, meridiemHint: null },
        sourceSnippet: "ngày mai họp dự án nhé"
      }
    });

    const draft = normalizeExtractionToDraft(raw);
    expect(draft).not.toBeNull();
    expect(draft?.status).toBe("ambiguous");
    expect(draft?.startISO).toBeNull();
    expect(draft?.endISO).toBeNull();
    expect(draft?.partialTemporal.knownDateISO).toBe("2026-12-04");
    expect(draft?.missingFields).toEqual(["startTime"]);

    // Incomplete ambiguous draft must fail CompleteEventDraftSchema (disables Save).
    expect(CompleteEventDraftSchema.safeParse(draft).success).toBe(false);
  });

  it("returns null when normalizing not_found extraction", () => {
    const raw = ExtractionOutputSchema.parse({
      status: "not_found",
      confidence: 0.1,
      missingFields: [],
      ambiguityNote: null,
      event: null
    });
    expect(normalizeExtractionToDraft(raw)).toBeNull();
  });

  it("rejects unknown fields, end time earlier than start time, and malformed durations", () => {
    const withUnknown = ExtractionOutputSchema.safeParse({
      status: "not_found",
      confidence: 0,
      missingFields: [],
      ambiguityNote: null,
      event: null,
      injectedField: "evil"
    });
    expect(withUnknown.success).toBe(false);

    const endBeforeStart = CompleteEventDraftSchema.safeParse({
      title: "Họp",
      startISO: "2026-12-04T09:00:00+07:00",
      endISO: "2026-12-04T08:00:00+07:00",
      location: null,
      sourceSnippet: "họp",
      missingFields: []
    });
    expect(endBeforeStart.success).toBe(false);

    const tooShort = EventDraftSchema.safeParse({
      status: "found",
      title: "Họp",
      startISO: "2026-12-04T09:00:00+07:00",
      endISO: "2026-12-04T09:02:00+07:00",
      location: null,
      partialTemporal: { knownDateISO: "2026-12-04", knownTime24h: "09:00", meridiemHint: "am" },
      missingFields: [],
      ambiguityNote: null,
      sourceSnippet: "họp 2 phút"
    });
    expect(tooShort.success).toBe(false);
  });

  it("returns safeParse failure without throwing on malformed ISO strings and impossible calendar dates", () => {
    const pt = { knownDateISO: null, knownTime24h: null, meridiemHint: null };
    const badExtract = ExtractionOutputSchema.safeParse({
      status: "found",
      confidence: 0.9,
      missingFields: [],
      ambiguityNote: null,
      event: {
        title: "A",
        startISO: "NOT_AN_ISO",
        endISO: "2026-12-04T08:00:00+07:00",
        location: null,
        partialTemporal: pt,
        sourceSnippet: "x"
      }
    });
    expect(badExtract.success).toBe(false);

    const badDraft = EventDraftSchema.safeParse({
      status: "found",
      title: "A",
      startISO: "2026-12-04T07:00:00+07:00",
      endISO: "2026-02-29T08:00:00+07:00",
      location: null,
      partialTemporal: pt,
      missingFields: [],
      ambiguityNote: null,
      sourceSnippet: "x"
    });
    expect(badDraft.success).toBe(false);

    const badComplete = CompleteEventDraftSchema.safeParse({
      title: "A",
      startISO: "2026-12-04T07:00:00",
      endISO: "2026-12-04T08:00:00+07:00",
      location: null,
      sourceSnippet: "x",
      missingFields: []
    });
    expect(badComplete.success).toBe(false);
  });
});
