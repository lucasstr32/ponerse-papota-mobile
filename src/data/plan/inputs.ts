import { z } from 'zod';

import { PROGRESSION_MODES, WARMUP_LEVELS } from '@/data/enums';
import { fitsWeeks, MIN_WAVE_VALUE } from '@/data/routine/format';
import {
  boundedInt,
  exerciseId,
  increment,
  kg,
  MAX_BLOCK_WEEKS,
  MAX_KG,
  MAX_LABEL_CHARS,
  MAX_NAME_CHARS,
  MAX_NOTE_CHARS,
  MAX_WAVE_WEEKS_CHARS,
  restSeconds,
  reps,
  sets,
  weeks,
} from '@/data/validation';
import { checkWeeks } from '@/domain/weeks-check';
import { formatWeeks, parseWeeks } from '@/domain/weeks';

export type PlanEditErrorCode =
  'notFound' | 'invalid' | 'tooManyDays' | 'tooManySlots' | 'exerciseUnavailable';

/** One thing wrong with an input: where, what, and the line of the weeks text if it applies. */
export interface PlanEditIssue {
  path: (string | number)[];
  code: string;
  line?: number;
}

export class PlanEditError extends Error {
  constructor(
    readonly code: PlanEditErrorCode,
    readonly issues: PlanEditIssue[] = [],
  ) {
    super(code);
    this.name = 'PlanEditError';
  }
}

const name = z.string().trim().min(1).max(MAX_NAME_CHARS);
const label = z.string().trim().max(MAX_LABEL_CHARS);
const optionalLabel = label.nullable().transform((value) => (value === '' ? null : value));

export const programInput = z.strictObject({ name });

export const dayInput = z.strictObject({ name, weekday: boundedInt(1, 7).nullable() });

export const blockInput = z
  .strictObject({
    name,
    weeks,
    deloadWeek: boundedInt(0, MAX_BLOCK_WEEKS - 1).nullable(),
    rirByWeek: z.array(label.min(1)).max(MAX_BLOCK_WEEKS),
  })
  .superRefine((block, ctx) => {
    if (block.rirByWeek.length !== block.weeks) {
      ctx.addIssue({ code: 'custom', message: 'rirByWeekLength', path: ['rirByWeek'] });
    }
    if (block.deloadWeek !== null && block.deloadWeek >= block.weeks) {
      ctx.addIssue({ code: 'custom', message: 'deloadOutside', path: ['deloadWeek'] });
    }
  });

const WEEKS_LIMITS = {
  maxWeeks: MAX_BLOCK_WEEKS,
  maxSets: 20,
  maxReps: 999,
  minKg: MIN_WAVE_VALUE,
  maxKg: MAX_KG,
};

export const slotInput = z
  .strictObject({
    exerciseId,
    mode: z.enum(PROGRESSION_MODES),
    sets,
    repMin: reps,
    repMax: reps,
    kg: kg.nullable(),
    increment: increment.nullable(),
    warmup: z.enum(WARMUP_LEVELS),
    restSeconds,
    supersetGroup: optionalLabel,
    rirTarget: optionalLabel,
    note: z.string().max(MAX_NOTE_CHARS),
    weeks: z.string().max(MAX_WAVE_WEEKS_CHARS),
    autoDeload: z.boolean(),
  })
  .superRefine((slot, ctx) => {
    if (slot.repMax < slot.repMin) {
      ctx.addIssue({ code: 'custom', message: 'repMaxBelowRepMin', path: ['repMax'] });
    }
    if (slot.mode !== 'wave') return;
    for (const { problem, line } of checkWeeks(slot.weeks, WEEKS_LIMITS).errors) {
      ctx.addIssue({
        code: 'custom',
        message: problem,
        path: ['weeks'],
        params: line === null ? {} : { line },
      });
    }
    if (!fitsWeeks(formatWeeks(parseWeeks(slot.weeks)))) {
      ctx.addIssue({ code: 'custom', message: 'weeksTooLong', path: ['weeks'] });
    }
  });

export type ProgramInput = z.output<typeof programInput>;
export type DayInput = z.output<typeof dayInput>;
export type BlockInput = z.output<typeof blockInput>;
export type SlotInput = z.output<typeof slotInput>;

/**
 * What a slot is saved as: a cycle keeps its weeks rewritten the way the editor writes them (point
 * decimals, one line per week) and no kg of its own; any other mode keeps no weeks text.
 */
export function normalizeSlot(input: SlotInput): SlotInput {
  if (input.mode === 'wave') {
    return { ...input, kg: null, weeks: formatWeeks(parseWeeks(input.weeks)) };
  }
  return { ...input, weeks: '' };
}

export type Validated<T> = { ok: true; value: T } | { ok: false; issues: PlanEditIssue[] };

function issuesOf(error: z.ZodError): PlanEditIssue[] {
  return error.issues.map((issue) => {
    const params = (issue as { params?: { line?: unknown; code?: unknown } }).params;
    const code =
      typeof params?.code === 'string'
        ? params.code
        : issue.code === 'custom'
          ? issue.message
          : issue.code;
    const path = issue.path.filter((p): p is string | number => typeof p !== 'symbol');
    return typeof params?.line === 'number' ? { path, code, line: params.line } : { path, code };
  });
}

/** Checks `input` against `schema`. It never throws. */
export function validateWith<S extends z.ZodType>(
  schema: S,
  input: unknown,
): Validated<z.output<S>> {
  try {
    const result = schema.safeParse(input);
    if (result.success) return { ok: true, value: result.data };
    return { ok: false, issues: issuesOf(result.error) };
  } catch {
    return { ok: false, issues: [{ path: [], code: 'invalid_type' }] };
  }
}

/** Checks and normalizes the fields of a slot. It never throws. */
export function validateSlot(input: unknown): Validated<SlotInput> {
  const result = validateWith(slotInput, input);
  return result.ok ? { ok: true, value: normalizeSlot(result.value) } : result;
}

/** The checked input, or a `PlanEditError` with code `invalid`. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = validateWith(schema, input);
  if (!result.ok) throw new PlanEditError('invalid', result.issues);
  return result.value;
}

/** The checked and normalized slot fields, or a `PlanEditError` with code `invalid`. */
export function parseSlot(input: unknown): SlotInput {
  const result = validateSlot(input);
  if (!result.ok) throw new PlanEditError('invalid', result.issues);
  return result.value;
}
