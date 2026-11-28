function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/**
 * Formats an instant as ISO 8601 with an explicit numeric offset
 * (`2026-11-28T18:30:00.000-03:00`). It never ends in `Z`.
 */
export function formatWithOffset(date: Date, offsetMinutes: number): string {
  const shifted = new Date(date.getTime() + offsetMinutes * 60_000);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const day = `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  const time = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}.${pad(shifted.getUTCMilliseconds(), 3)}`;
  return `${day}T${time}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * Local date and time as ISO 8601 with a numeric offset (`2026-11-28T18:30:00.000-03:00`).
 * It never ends in `Z`: the offset keeps the local day the user trained on.
 */
export function toLocalIso(date: Date): string {
  return formatWithOffset(date, -date.getTimezoneOffset());
}
