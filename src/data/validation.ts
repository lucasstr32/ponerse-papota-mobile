import { z } from 'zod';

import { MAX_BLOCK_WEEKS } from '@/domain/plan-edit';

/** ISO 8601 date and time with a numeric offset. `Z` is rejected: local time is what counts. */
export const localDateTime = z.iso
  .datetime({ offset: true, precision: 3 })
  .refine((value) => !value.endsWith('Z'), { message: 'Use a numeric offset, not Z' });

/** Starts with a letter and is never numeric, so `Object.entries` keeps insertion order. */
export const exerciseId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

function maxTwoDecimals(value: number): boolean {
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

/** The most characters of a name (program, block, day or exercise), in the editor and in files. */
export const MAX_NAME_CHARS = 100;
/** The most characters of a short label (day reference, superset group, RIR), same use. */
export const MAX_LABEL_CHARS = 40;
/** The most characters of a note, same use. */
export const MAX_NOTE_CHARS = 2000;
/** The most characters of a video link, same use. */
export const MAX_URL_CHARS = 2000;
/** The most days of a routine, same use. */
export const MAX_ROUTINE_DAYS = 30;
/** The most slots, and the most own exercises, of a routine, same use. */
export const MAX_ROUTINE_SLOTS = 300;

/** The most kg a weight can hold. */
export const MAX_KG = 1000;

/** The issue of a number with more than 2 decimals; `code` is what the editor reports. */
const twoDecimals = { message: 'At most 2 decimals', params: { code: 'maxTwoDecimals' } };

/** kg of weight; negative means assistance. At most 2 decimals. */
export const kg = z.number().min(-200).max(MAX_KG).refine(maxTwoDecimals, twoDecimals);

/** Plate or step increment in kg. At most 2 decimals. */
export const increment = z.number().min(0).max(50).refine(maxTwoDecimals, twoDecimals);

export function boundedInt(min: number, max: number) {
  return z.number().int().min(min).max(max);
}

/** The most sets of a slot, in the editor and in files. */
export const MAX_SETS = 20;
/** The most reps of a set, planned or logged. */
export const MAX_REPS = 999;
export const sets = boundedInt(1, MAX_SETS);
export const reps = boundedInt(1, MAX_REPS);
export { MAX_BLOCK_WEEKS };
export const weeks = boundedInt(1, MAX_BLOCK_WEEKS);

/**
 * The longest weekly wave text of a slot, in characters. A block has at most `MAX_BLOCK_WEEKS`
 * weeks (`weeks`); that many lines of about 75 characters take about 900. The rest is room for the
 * `+` and decimals that rewriting adds; import and export check the rewritten text against this
 * limit.
 */
export const MAX_WAVE_WEEKS_CHARS = 4000;
export const waveWeeksText = z.string().max(MAX_WAVE_WEEKS_CHARS);
export const restSeconds = boundedInt(0, 900);

/** Reps actually logged; 0 counts as logged. */
export const loggedReps = boundedInt(0, MAX_REPS);

/** Reps in reserve of a logged set only; the RIR of a block or slot is `rirLabel`. */
export const rir = boundedInt(0, 5);

/** Session perceived effort, 1 to 10. */
export const srpe = boundedInt(1, 10);

/** An open label such as `'2'`, `'1–2'` or `'control'`: only the empty string is rejected. */
export const rirLabel = z.string().min(1);

/** One-rep max by exercise id, in kg. */
export const refOneRm = z.record(exerciseId, z.number().finite().positive());
