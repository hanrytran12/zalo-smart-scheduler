const CALENDAR_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H_RE = /^(\d{2}):(\d{2})$/;
const ISO_DATETIME_OFFSET_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

const MIN_OFFSET_MINUTES = -12 * 60;
const MAX_OFFSET_MINUTES = 14 * 60;

interface ParsedIsoParts {
  readonly epochMs: number;
  readonly offsetMinutes: number;
  readonly offsetSuffix: string;
}

function isRealGregorianDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function isValidCalendarDate(dateIso: string): boolean {
  const match = CALENDAR_DATE_RE.exec(dateIso);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return isRealGregorianDate(year, month, day);
}

export function isValidTime24h(timeStr: string): boolean {
  const match = TIME_24H_RE.exec(timeStr);
  if (match === null) {
    return false;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function parseIsoDateTimeParts(iso: string): ParsedIsoParts | null {
  const match = ISO_DATETIME_OFFSET_RE.exec(iso);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const msRaw = match[7] ?? "0";
  const ms = Number(msRaw.padEnd(3, "0"));
  const offsetToken = match[8];

  if (!isRealGregorianDate(year, month, day)) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59 || offsetToken === undefined) {
    return null;
  }

  let offsetMinutes = 0;
  if (offsetToken !== "Z") {
    const sign = match[9] === "-" ? -1 : 1;
    const offHour = Number(match[10]);
    const offMin = Number(match[11]);
    if (offHour > 14 || offMin > 59) {
      return null;
    }
    offsetMinutes = sign * (offHour * 60 + offMin);
    if (offsetMinutes < MIN_OFFSET_MINUTES || offsetMinutes > MAX_OFFSET_MINUTES) {
      return null;
    }
  }

  const localAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const epochMs = localAsUtcMs - offsetMinutes * 60_000;
  if (!Number.isFinite(epochMs)) {
    return null;
  }
  return { epochMs, offsetMinutes, offsetSuffix: offsetToken };
}

export function isValidIsoDateTimeWithOffset(iso: string): boolean {
  return parseIsoDateTimeParts(iso) !== null;
}

export function parseIsoEpochMs(iso: string): number {
  const parts = parseIsoDateTimeParts(iso);
  if (parts === null) {
    throw new Error(`Invalid ISO 8601 datetime with offset: ${iso}`);
  }
  return parts.epochMs;
}

export function normalizeToCanonicalUtcInstant(iso: string): string {
  const epochMs = parseIsoEpochMs(iso);
  return new Date(epochMs).toISOString();
}

export function computeDurationMinutes(startISO: string, endISO: string): number {
  const startMs = parseIsoEpochMs(startISO);
  const endMs = parseIsoEpochMs(endISO);
  return (endMs - startMs) / 60_000;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function addMinutesToIsoPreservingOffset(iso: string, minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error("Duration minutes must be a positive finite number");
  }
  const parts = parseIsoDateTimeParts(iso);
  if (parts === null) {
    throw new Error(`Invalid ISO 8601 datetime with offset: ${iso}`);
  }
  const targetUtcMs = parts.epochMs + Math.round(minutes * 60_000);
  const shifted = new Date(targetUtcMs + parts.offsetMinutes * 60_000);
  const datePart = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
  const timePart = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
  return `${datePart}T${timePart}${parts.offsetSuffix}`;
}
