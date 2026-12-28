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
