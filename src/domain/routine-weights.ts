import { round25, snapKg } from './math';
import { formatWeeks, parseWeeks, type WaveWeek } from './weeks';

/** The value the first working weight takes when the weeks are written relative to it. */
export const RELATIVE_BASE = 100;

/** kg of the first segment with kg > 0 and no `%`, in reading order; null if none. */
export function waveReference(text: string): number | null {
  for (const week of parseWeeks(text)) {
    for (const segment of week) {
      if (!segment.pct && segment.kg > 0) return segment.kg;
    }
  }
  return null;
}

function mapKg(weeks: readonly WaveWeek[], convert: (kg: number) => number): string {
  return formatWeeks(
    weeks.map((week) =>
      week.map((segment) => (segment.pct ? segment : { ...segment, kg: convert(segment.kg) })),
    ),
  );
}

/** Weeks with every kg segment as a share of the reference (reference = 100), 2 decimals. */
export function relativeWeeks(text: string): string {
  const weeks = parseWeeks(text);
  const reference = waveReference(text);
  if (reference === null) return formatWeeks(weeks);
  return mapKg(weeks, (kg) => snapKg((kg * RELATIVE_BASE) / reference));
}

/** Inverse: the reference becomes `startKg`, the rest round25(kg × startKg / 100). */
export function absoluteWeeks(text: string, startKg: number): string {
  if (!Number.isFinite(startKg) || startKg <= 0) {
    throw new RangeError('The starting weight must be a number above zero');
  }
  const weeks = parseWeeks(text);
  if (waveReference(text) === null) return formatWeeks(weeks);
  return mapKg(weeks, (kg) =>
    kg === RELATIVE_BASE ? startKg : round25((kg * startKg) / RELATIVE_BASE),
  );
}
