/**
 * @fileoverview OKF v0.3 timestamp parsing and freshness evaluation utilities (§5, §5.5).
 *
 * Runtime-agnostic utilities for parsing `YYYY-MM-DD` and RFC 3339 date-time timestamps
 * without JS Date rollover, and evaluating concept freshness against `stale_after`.
 *
 * @packageDocumentation
 */

/**
 * Validates calendar date components (year, month, day) without JS Date rollover.
 */
function isValidCalendarDate(
  year: number,
  month: number,
  day: number
): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses an OKF v0.3 timestamp (`YYYY-MM-DD` or RFC 3339 `date-time`) into UTC epoch milliseconds.
 * Per §5, date-only values represent the start of that day in UTC (`T00:00:00.000Z`).
 * Strictly rejects out-of-range calendar dates, clock times, and timezone offsets (no JS rollover).
 *
 * @param value - Timestamp string to parse.
 * @returns Epoch milliseconds, or `NaN` if the value is not a valid OKF timestamp.
 */
export function parseOkfTimestampMs(value?: string): number {
  if (!value || typeof value !== 'string') return NaN;
  const trimmed = value.trim();

  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) return NaN;
    return Date.UTC(year, month - 1, day);
  }

  const dt = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/
  );
  if (!dt) return NaN;

  const year = Number(dt[1]);
  const month = Number(dt[2]);
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = Number(dt[6]);

  if (!isValidCalendarDate(year, month, day)) return NaN;
  if (hour > 23 || minute > 59 || second > 60) return NaN;

  if (!dt[8]) {
    const offHour = Number(dt[10]);
    const offMin = Number(dt[11]);
    if (offHour > 23 || offMin > 59) return NaN;
  }

  const normalized = trimmed.replace(' ', 'T');
  return Date.parse(normalized);
}

/**
 * Determines whether a concept document is fresh according to its `stale_after` instant (§5.5).
 *
 * - Absent, empty, or null `stale_after` → `true` (fresh).
 * - Date-only `YYYY-MM-DD` → start of that day in UTC (`T00:00:00.000Z`, §5).
 * - Unparseable `stale_after` → `false` (MUST NOT be treated as fresh, §5.5).
 * - Concept is stale when `now >= stale_after` (fresh iff `now < stale_after`).
 *
 * @param stale_after - RFC 3339 date-time or `YYYY-MM-DD` string.
 * @param now - Reference instant (defaults to current time).
 * @returns `true` if fresh, `false` if stale or malformed.
 */
export function isFresh(
  stale_after?: string | null,
  now: Date = new Date()
): boolean {
  if (stale_after === undefined || stale_after === null || stale_after === '') {
    return true;
  }
  const expirationMs = parseOkfTimestampMs(stale_after);
  if (isNaN(expirationMs)) return false;
  return now.getTime() < expirationMs;
}
