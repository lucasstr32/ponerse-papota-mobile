import { num } from './num';
import { parseWeeks, segmentMatches } from './weeks';

export interface WeeksLimits {
  maxWeeks: number;
  maxSets: number;
  maxReps: number;
  minKg: number;
  maxKg: number;
}

export type WeeksProblem =
  | 'noWeeks'
  | 'tooManyWeeks'
  | 'setsOutOfRange'
  | 'repsOutOfRange'
  | 'kgOutOfRange'
  | 'kgDecimals'
  | 'percent';

export type WeeksNotice = 'ignoredLine' | 'leftoverText';

export interface WeeksCheck {
  errors: { problem: WeeksProblem; line: number | null }[];
  warnings: { notice: WeeksNotice; line: number }[];
}

const REP_RANGE = /^(\d+)\s*[–-]\s*(\d+)$/;

function maxTwoDecimals(value: number): boolean {
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

function repsInRange(raw: string, maxReps: number): boolean {
  if (raw === 'máx' || raw === 'max') return true;
  const range = REP_RANGE.exec(raw);
  const low = Number(range === null ? raw : range[1]);
  const high = Number(range === null ? raw : range[2]);
  return low >= 1 && high <= maxReps && low <= high;
}

/** Checks the weekly wave text an editor is about to save. Lines are 1-based. Never throws. */
export function checkWeeks(text: string, limits: WeeksLimits): WeeksCheck {
  const errors: WeeksCheck['errors'] = [];
  const warnings: WeeksCheck['warnings'] = [];

  const weeks = parseWeeks(text);
  if (weeks.length === 0) errors.push({ problem: 'noWeeks', line: null });
  if (weeks.length > limits.maxWeeks) errors.push({ problem: 'tooManyWeeks', line: null });

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === '') return;
    const lower = raw.toLowerCase();
    const matches = segmentMatches(raw);

    let leftover = '';
    let from = 0;
    for (const m of matches) {
      leftover += lower.slice(from, m.index);
      from = m.index + m[0].length;

      const sets = Number(m[1]);
      if (!(sets >= 1 && sets <= limits.maxSets)) errors.push({ problem: 'setsOutOfRange', line });
      if (!repsInRange(m[2] ?? '', limits.maxReps))
        errors.push({ problem: 'repsOutOfRange', line });

      const rawKg = m[3] ?? '';
      if (rawKg.endsWith('%')) {
        errors.push({ problem: 'percent', line });
        continue;
      }
      const kg = num(rawKg);
      if (kg === null || !(kg === 0 || (kg >= limits.minKg && kg <= limits.maxKg))) {
        errors.push({ problem: 'kgOutOfRange', line });
      } else if (!maxTwoDecimals(kg)) {
        errors.push({ problem: 'kgDecimals', line });
      }
    }
    leftover += lower.slice(from);

    if (matches.length === 0) warnings.push({ notice: 'ignoredLine', line });
    else if (leftover.replace(/[+\s]/g, '') !== '') warnings.push({ notice: 'leftoverText', line });
  });

  return { errors, warnings };
}
