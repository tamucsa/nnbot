const DURATION_UNITS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/**
 * Parses a duration like "24h", "90m", "1d12h", or "2w" into milliseconds.
 * Returns null when the input is invalid or zero.
 */
export function parseDurationMs(input: string): number | null {
  const cleaned = input.trim().toLowerCase().replace(/\s+/g, "");
  if (!/^(?:\d+[smhdw])+$/.test(cleaned)) return null;

  let total = 0;
  for (const match of cleaned.matchAll(/(\d+)([smhdw])/g)) {
    const amount = Number(match[1]);
    const unit = match[2];
    total += amount * DURATION_UNITS[unit];
  }

  return total > 0 && Number.isFinite(total) ? total : null;
}

/**
 * Parses a date/time string. Accepts ISO 8601 values and local-time values
 * such as "2026-12-27 18:00" or "2026-12-27".
 */
export function parseDateTime(input: string): Date | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const localMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(
    trimmed
  );
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4] ?? "0");
    const minute = Number(localMatch[5] ?? "0");
    const second = Number(localMatch[6] ?? "0");

    const date = new Date(year, month - 1, day, hour, minute, second);
    const isValid =
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day &&
      date.getHours() === hour &&
      date.getMinutes() === minute &&
      date.getSeconds() === second;

    return isValid ? date : null;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function discordTimestamp(
  date: Date,
  style: "t" | "T" | "d" | "D" | "f" | "F" | "R" = "f"
): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}

/**
 * Parses a clock time such as "07:40 PM", "7:40pm", or "19:40" into "HH:mm".
 */
export function parseClockTime(input: string): string | null {
  const match = /^(\d{1,2}):(\d{2})(?:\s*([ap])\.?m\.?)?$/i.exec(input.trim());
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }

  const suffix = match[3]?.toLowerCase();
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === "a" && hour === 12) hour = 0;
    if (suffix === "p" && hour !== 12) hour += 12;
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  const value = timeZone.trim();
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return localAsUtc - truncated;
}

function parseIsoDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Converts a local date ("YYYY-MM-DD") and clock time ("HH:mm") in an IANA
 * timezone into the corresponding UTC Date.
 */
export function localDateTimeToUtc(
  dateStr: string,
  clock: string,
  timeZone: string
): Date | null {
  const dateParts = parseIsoDateParts(dateStr);
  const clockMatch = /^(\d{2}):(\d{2})$/.exec(clock.trim());
  if (!dateParts || !clockMatch || !isValidTimeZone(timeZone)) return null;

  const hour = Number(clockMatch[1]);
  const minute = Number(clockMatch[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  const localAsUtc = Date.UTC(
    dateParts.year,
    dateParts.month - 1,
    dateParts.day,
    hour,
    minute,
    0
  );

  let timestamp = localAsUtc - getTimeZoneOffsetMs(new Date(localAsUtc), timeZone);
  const secondOffset = getTimeZoneOffsetMs(new Date(timestamp), timeZone);
  timestamp = localAsUtc - secondOffset;
  return new Date(timestamp);
}

export function getDateStringInTimeZone(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(
    2,
    "0"
  )}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) return dateStr;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the next UTC instant at which the local clock time occurs in the
 * given IANA timezone, strictly after `now`.
 */
export function nextOccurrenceOfLocalTime(
  clock: string,
  timeZone: string,
  now: Date = new Date()
): Date | null {
  const normalized = parseClockTime(clock);
  if (!normalized || !isValidTimeZone(timeZone)) return null;

  const today = getDateStringInTimeZone(now, timeZone);
  const candidate = localDateTimeToUtc(today, normalized, timeZone);
  if (candidate && candidate.getTime() > now.getTime()) return candidate;

  const tomorrow = addDaysToDateString(today, 1);
  return localDateTimeToUtc(tomorrow, normalized, timeZone);
}
