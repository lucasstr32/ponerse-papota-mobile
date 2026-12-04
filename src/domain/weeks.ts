import { formatDecimal, num } from './num';
import { formatRepTarget } from './reps';

export interface WaveSegment {
  sets: number;
  /** Normalized target: "6", "8–10" or "máx". */
  reps: string;
  /** Weight in kg, or the percentage of the reference max when `pct` is true. */
  kg: number;
  pct: boolean;
}

export type WaveWeek = WaveSegment[];

// Lowercasing the line first keeps "Á" handling out of the regex flags (Hermes).
// The lookbehind keeps a failed match from restarting inside a run of digits: linear time on any
// text.
const SEGMENT = /(?<!\d)(\d+)\s*[x×]\s*(máx|max|\d+(?:\s*[–-]\s*\d+)?)\s*@\s*(\d+(?:[.,]\d+)?%?)/gi;
const RANGE = /^(\d+)\s*[–-]\s*(\d+)$/;

function normalizeReps(raw: string): string {
  if (raw === 'máx' || raw === 'max') return 'máx';
  const m = RANGE.exec(raw);
  if (m === null) return String(Number(raw));
  return formatRepTarget(Number(m[1]), Number(m[2]));
}

/** The raw segment matches of one line, in the lowercase the parser reads. */
export function segmentMatches(line: string): RegExpExecArray[] {
  return [...line.toLowerCase().matchAll(SEGMENT)];
}

/** Parses the weekly wave text: one week per line, segments joined by "+". */
export function parseWeeks(text: string): WaveWeek[] {
  const weeks: WaveWeek[] = [];
  for (const line of text.split(/\r?\n/)) {
    const segments: WaveSegment[] = [];
    for (const m of segmentMatches(line)) {
      const sets = Number(m[1]);
      if (sets === 0 || sets >= 1000) continue;
      const rawKg = m[3] ?? '';
      const pct = rawKg.endsWith('%');
      const kg = num(pct ? rawKg.slice(0, -1) : rawKg);
      if (kg === null) continue;
      segments.push({ sets, reps: normalizeReps(m[2] ?? ''), kg, pct });
    }
    if (segments.length > 0) weeks.push(segments);
  }
  return weeks;
}

/** Writes weeks back as text: one line per week, segments joined by " + ", point decimals. */
export function formatWeeks(weeks: readonly WaveWeek[]): string {
  return weeks
    .map((week) =>
      week
        .map(
          (s) => `${s.sets}x${s.reps}@${formatDecimal(s.kg).replace(',', '.')}${s.pct ? '%' : ''}`,
        )
        .join(' + '),
    )
    .join('\n');
}
