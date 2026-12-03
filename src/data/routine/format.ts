import { z } from 'zod';

import { BACKUP_FORMAT } from '@/data/backup/format';
import {
  EQUIPMENT,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  WARMUP_LEVELS,
} from '@/data/enums';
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
  MAX_ROUTINE_DAYS,
  MAX_ROUTINE_SLOTS,
  MAX_URL_CHARS,
  MAX_WAVE_WEEKS_CHARS,
  restSeconds,
  reps,
  rirLabel,
  sets,
  waveWeeksText,
  weeks,
} from '@/data/validation';
import { relativeWeeks, waveReference } from '@/domain/routine-weights';
import { parseWeeks } from '@/domain/weeks';

export const ROUTINE_FORMAT = 'gymtracker-routine';
export const ROUTINE_VERSION = 1;
/** The longest routine text parseRoutine looks at, in UTF-16 characters of the string. */
export const MAX_ROUTINE_CHARS = 1024 * 1024;

/** The most issues `parseRoutine` reports, so a very broken file does not flood the caller. */
const MAX_ISSUES = 20;

/** The smallest number of the weeks that is not 0: a reference this small still divides safely. */
export const MIN_WAVE_VALUE = 0.01;
/**
 * The largest number of the weeks relative to a reference, without `%`: a segment of `MAX_KG`
 * over a reference of `MIN_WAVE_VALUE`, with the reference valued at 100.
 */
export const MAX_RELATIVE_WAVE_VALUE = 10_000_000;

/**
 * Whether every number of the weeks is 0 or in `[MIN_WAVE_VALUE, max]`. A `%` number is always
 * held to `MAX_KG`.
 */
export function weeksInRange(text: string, max: number): boolean {
  return parseWeeks(text)
    .flat()
    .every((segment) => {
      const top = segment.pct ? MAX_KG : max;
      return segment.kg === 0 || (segment.kg >= MIN_WAVE_VALUE && segment.kg <= top);
    });
}

/** Whether the weeks text, and what a reexport without weights would make of it, fit the limit. */
export function fitsWeeks(text: string): boolean {
  return text.length <= MAX_WAVE_WEEKS_CHARS && relativeWeeks(text).length <= MAX_WAVE_WEEKS_CHARS;
}

const name = z.string().min(1).max(MAX_NAME_CHARS);
const ref = z.string().min(1).max(MAX_LABEL_CHARS);
const label = rirLabel.max(MAX_LABEL_CHARS);

const routineShape = z.strictObject({
  format: z.literal(ROUTINE_FORMAT),
  version: z.literal(ROUTINE_VERSION),
  /** Whether the weights of the author travel. Without them every kg is null or relative. */
  weights: z.boolean(),
  program: z.strictObject({ name }),
  blocks: z
    .array(
      z.strictObject({
        name,
        weeks,
        deloadWeek: boundedInt(0, MAX_BLOCK_WEEKS - 1).nullable(),
        rirByWeek: z.array(label).max(MAX_BLOCK_WEEKS),
      }),
    )
    .max(1),
  days: z
    .array(
      z.strictObject({
        ref,
        name,
        weekday: boundedInt(1, 7).nullable(),
      }),
    )
    .min(1)
    .max(MAX_ROUTINE_DAYS),
  slots: z
    .array(
      z.strictObject({
        day: ref,
        exerciseId,
        mode: z.enum(PROGRESSION_MODES),
        sets,
        repMin: reps,
        repMax: reps,
        kg: kg.nullable(),
        increment: increment.nullable(),
        warmup: z.enum(WARMUP_LEVELS),
        restSeconds,
        supersetGroup: z.string().max(MAX_LABEL_CHARS).nullable(),
        rirTarget: label.nullable(),
        note: z.string().max(MAX_NOTE_CHARS),
        weeks: waveWeeksText,
        autoDeload: z.boolean(),
      }),
    )
    .max(MAX_ROUTINE_SLOTS),
  customExercises: z
    .array(
      z.strictObject({
        id: exerciseId,
        name,
        primaryGroup: z.enum(MUSCLE_GROUPS),
        secondaryGroups: z
          .array(z.strictObject({ group: z.enum(MUSCLE_GROUPS), weight: z.number().gt(0).max(1) }))
          .max(MUSCLE_GROUPS.length),
        equipment: z.enum(EQUIPMENT),
        increment,
        unit: z.enum(MEASURE_UNITS),
        bodyweight: z.boolean(),
        fromFloor: z.boolean(),
        unilateral: z.boolean(),
        techniqueNote: z.string().max(MAX_NOTE_CHARS),
        videoUrl: z.string().max(MAX_URL_CHARS).nullable(),
      }),
    )
    .max(MAX_ROUTINE_SLOTS),
});

/**
 * The video link of an own exercise as it may travel: only a web link (`http` or `https`). Any
 * other text, such as a file or content address of this phone, becomes null.
 */
export function shareableVideoUrl(url: string | null): string | null {
  return url !== null && /^https?:\/\//i.test(url) ? url : null;
}

/** A routine as written, validated or not. */
export type RoutineDocument = z.infer<typeof routineShape>;

type Path = (string | number)[];
type Report = (message: string, path: Path) => void;

/**
 * Runs only on typed data: zod skips refinements after a type issue and runs them after range
 * checks, whose data keeps its shape. It must not throw.
 */
function checkIntegrity(doc: RoutineDocument, report: Report): void {
  // T1: day references are unique.
  const refs = new Set<string>();
  doc.days.forEach((day, index) => {
    if (refs.has(day.ref)) report('Duplicated day reference', ['days', index, 'ref']);
    refs.add(day.ref);
  });

  // T2: every slot points at a day of the file.
  doc.slots.forEach((slot, index) => {
    if (!refs.has(slot.day))
      report('Points to a day that is not in the file', ['slots', index, 'day']);
  });

  // T3: own exercise ids are unique.
  const ids = new Set<string>();
  doc.customExercises.forEach((row, index) => {
    if (ids.has(row.id)) report('Duplicated exercise id', ['customExercises', index, 'id']);
    ids.add(row.id);
  });

  // T4: the range of reps is not upside down.
  doc.slots.forEach((slot, index) => {
    if (slot.repMax < slot.repMin)
      report('repMax cannot be below repMin', ['slots', index, 'repMax']);
  });

  // T5: one RIR label per week, and the deload week is inside the block.
  doc.blocks.forEach((block, index) => {
    if (block.rirByWeek.length !== block.weeks) {
      report('rirByWeek needs one entry per week', ['blocks', index, 'rirByWeek']);
    }
    if (block.deloadWeek !== null && block.deloadWeek >= block.weeks) {
      report('deloadWeek must be inside the block', ['blocks', index, 'deloadWeek']);
    }
  });

  // T7: every number of the weeks is 0 or inside the range that survives being rewritten.
  doc.slots.forEach((slot, index) => {
    if (slot.weeks.length > MAX_WAVE_WEEKS_CHARS) return;
    const max = doc.weights ? MAX_KG : MAX_RELATIVE_WAVE_VALUE;
    if (!weeksInRange(slot.weeks, max))
      report('A number of the weeks is out of range', ['slots', index, 'weeks']);
  });

  // T6: without weights no kg of the author travels.
  if (!doc.weights) {
    doc.slots.forEach((slot, index) => {
      if (slot.kg !== null) report('A routine without weights has no kg', ['slots', index, 'kg']);
      const reference = waveReference(slot.weeks);
      if (reference !== null && reference !== 100) {
        report('The weeks of a routine without weights are relative to 100', [
          'slots',
          index,
          'weeks',
        ]);
      }
    });
  }
}

/** A routine that passed the schema and the integrity rules: the only kind that can be imported. */
export const routineDocument = routineShape
  .superRefine((doc, ctx) => {
    checkIntegrity(doc, (message, path) => ctx.addIssue({ code: 'custom', message, path }));
  })
  .brand<'ValidRoutine'>();

export type ValidRoutine = z.infer<typeof routineDocument>;

export type RoutineError =
  'tooLarge' | 'notJson' | 'notARoutine' | 'isBackup' | 'newerVersion' | 'invalid';

export type RoutineParseResult =
  { ok: true; routine: ValidRoutine } | { ok: false; error: RoutineError; issues: string[] };

function fail(error: RoutineError, issues: string[] = []): RoutineParseResult {
  return { ok: false, error, issues };
}

/**
 * Reads the text of a routine file. It checks, in this order, the size, the JSON, the header
 * (a backup is `isBackup`, any other `format` is `notARoutine`, a newer `version` is
 * `newerVersion`), and the whole schema and integrity. A UTF-8 byte order mark at the very start
 * is ignored. It never throws and never touches the database.
 */
export function parseRoutine(input: string): RoutineParseResult {
  let source = input;
  if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);
  if (source.length > MAX_ROUTINE_CHARS) return fail('tooLarge');

  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return fail('notJson');
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('notARoutine');
  }
  const header = value as { format?: unknown; version?: unknown };
  if (header.format === BACKUP_FORMAT) return fail('isBackup');
  if (header.format !== ROUTINE_FORMAT) return fail('notARoutine');
  if (
    typeof header.version === 'number' &&
    Number.isInteger(header.version) &&
    header.version > ROUTINE_VERSION
  ) {
    return fail('newerVersion');
  }

  const result = routineDocument.safeParse(value);
  if (result.success) return { ok: true, routine: result.data };
  return fail(
    'invalid',
    result.error.issues
      .slice(0, MAX_ISSUES)
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  );
}

export function serializeRoutine(doc: RoutineDocument): string {
  return JSON.stringify(doc);
}
