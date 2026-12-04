import { eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import type { ProgressionMode } from '@/data/enums';
import {
  fitsWeeks,
  shareableVideoUrl,
  type ValidRoutine,
  weeksInRange,
} from '@/data/routine/format';
import { blockRow, dayRow, exerciseRow, programRow, slotRow } from '@/data/rows';
import { blocks, days, exercises, programs, slots } from '@/data/schema';
import { CATALOG_RELEASES } from '@/data/seed/catalog';
import { toLocalIso } from '@/data/time';
import { kg, MAX_KG } from '@/data/validation';
import { planRoutineExercises, type RoutineExercisePlan } from '@/domain/routine-exercises';
import { absoluteWeeks, relativeWeeks, waveReference } from '@/domain/routine-weights';

/** The fields of an exercise that make its content, without id, origin or archived flag. */
interface ExerciseContent {
  name: string;
  primaryGroup: string;
  secondaryGroups: readonly { group: string; weight: number }[];
  equipment: string;
  increment: number;
  unit: string;
  bodyweight: boolean;
  fromFloor: boolean;
  unilateral: boolean;
  techniqueNote: string;
  videoUrl: string | null;
}

/** Two exercises with the same key are the same exercise, whatever their id. */
export function exerciseContentKey(row: ExerciseContent): string {
  return JSON.stringify([
    row.name,
    row.primaryGroup,
    row.secondaryGroups.map((g) => [g.group, g.weight]),
    row.equipment,
    row.increment,
    row.unit,
    row.bodyweight,
    row.fromFloor,
    row.unilateral,
    row.techniqueNote,
    shareableVideoUrl(row.videoUrl),
  ]);
}

export interface StartWeight {
  /** Index of the slot in the file. */
  slot: number;
  day: string;
  exercise: string;
  mode: ProgressionMode;
  /** A cycle cannot start without a weight; the others can wait for the first session. */
  required: boolean;
  suggestedKg: number | null;
}

export interface RoutinePreview {
  programName: string;
  days: number;
  slots: number;
  weights: boolean;
  activeProgramName: string | null;
  exercises: {
    newCustom: string[];
    reusedCustom: string[];
    renamedCustom: string[];
    restoredBase: string[];
    /** Ids that are neither on the phone nor in the catalog. */
    unknown: string[];
  };
  /** The name of the exercise of each slot of the file, by slot index. */
  slotExercises: string[];
  startWeights: StartWeight[];
}

const CATALOG_NAMES: ReadonlyMap<string, string> = new Map(
  CATALOG_RELEASES.flatMap((release) =>
    release.exercises.map((row) => [row.id, row.name] as const),
  ),
);

/** What an import would do with the exercises of the routine on this database. */
export function planExercises<R>(
  db: AppDatabase<R>,
  routine: ValidRoutine,
  newId: () => string,
): { plan: RoutineExercisePlan; names: Map<string, string> } {
  const localRows = db.select().from(exercises).all();
  const localNames = new Map(localRows.map((row) => [row.id, row.name]));
  const plan = planRoutineExercises({
    used: routine.slots.map((slot) => slot.exerciseId),
    custom: new Map(routine.customExercises.map((row) => [row.id, exerciseContentKey(row)])),
    local: new Map(localRows.map((row) => [row.id, exerciseContentKey(row)])),
    catalog: new Set(CATALOG_NAMES.keys()),
    newId,
  });
  const fileNames = new Map(routine.customExercises.map((row) => [row.id, row.name]));
  const names = new Map<string, string>();
  for (const id of plan.ids.keys()) {
    names.set(id, fileNames.get(id) ?? localNames.get(id) ?? CATALOG_NAMES.get(id) ?? id);
  }
  return { plan, names };
}

/** What the routine holds and what importing it would add, without writing anything. */
export function previewRoutineImport<R>(db: AppDatabase<R>, routine: ValidRoutine): RoutinePreview {
  let counter = 0;
  const { plan, names } = planExercises(db, routine, () => `preview-${counter++}`);
  const nameOf = (id: string) => names.get(id) ?? id;
  const active = db.select().from(programs).where(eq(programs.active, true)).get();
  const dayNames = new Map(routine.days.map((day) => [day.ref, day.name]));

  const startWeights: StartWeight[] = [];
  routine.slots.forEach((slot, index) => {
    const reference = slot.mode === 'wave' ? waveReference(slot.weeks) : null;
    const optional = slot.mode === 'range' || slot.mode === 'linear';
    if (!optional && reference === null) return;
    startWeights.push({
      slot: index,
      day: dayNames.get(slot.day) ?? slot.day,
      exercise: nameOf(slot.exerciseId),
      mode: slot.mode,
      required: !optional,
      suggestedKg: optional ? slot.kg : routine.weights ? reference : null,
    });
  });

  return {
    programName: routine.program.name,
    days: routine.days.length,
    slots: routine.slots.length,
    weights: routine.weights,
    activeProgramName: active?.name ?? null,
    exercises: {
      newCustom: plan.addCustom.filter((a) => a.id === a.from).map((a) => nameOf(a.from)),
      reusedCustom: plan.reuseCustom.map(nameOf),
      renamedCustom: plan.addCustom.filter((a) => a.id !== a.from).map((a) => nameOf(a.from)),
      restoredBase: plan.restoreBase.map(nameOf),
      unknown: plan.unknown,
    },
    slotExercises: routine.slots.map((slot) => nameOf(slot.exerciseId)),
    startWeights,
  };
}

export type RoutineImportErrorCode =
  | 'unknownExercise'
  | 'missingStartWeight'
  | 'invalidStartWeight'
  | 'weeksTooLong'
  | 'weeksOutOfRange';

export class RoutineImportError extends Error {
  /** `slot` is the index in the file of the slot a starting weight or weeks come from, if any. */
  constructor(
    readonly code: RoutineImportErrorCode,
    readonly slot: number | null = null,
  ) {
    super(code);
    this.name = 'RoutineImportError';
  }
}

export interface RoutineImportOptions {
  /** The starting weight of each slot, by its index in the file; null or missing means none. */
  startKg: readonly (number | null | undefined)[];
  /** Whether the new program becomes the active one, replacing the previous. */
  activate: boolean;
  now: Date;
  newId: () => string;
}

/**
 * Adds the routine as a new program, with new ids, the starting weights of the user and a block
 * that starts now. The exercises it needs are added, reused or restored from the catalog. In one
 * transaction: if anything fails nothing is written. It throws `RoutineImportError` before
 * writing:
 * - `unknownExercise` when an exercise is nowhere;
 * - `invalidStartWeight`, with `slot`, when a starting weight is not a valid kg;
 * - `missingStartWeight`, with `slot`, when a cycle with a reference has no positive starting
 *   weight (zero and negatives count as missing);
 * - `weeksTooLong`, with `slot`, when the weeks to save, or their relative form (what exporting
 *   without weights writes), pass `MAX_WAVE_WEEKS_CHARS`;
 * - `weeksOutOfRange`, with `slot`, when a number of the weeks to save is not 0 and is not in
 *   `[MIN_WAVE_VALUE, MAX_KG]`: a cycle after the rescale, or as it comes when nothing is
 *   rescaled; a slot that is not a cycle as it comes in a routine with weights (without weights
 *   its weeks are dropped).
 *
 * The kg of a `free` or `wave` slot is the one of the file (null when no weights travel); a
 * cycle takes its weeks from the starting weight and keeps that kg as it came.
 */
export function importRoutine<R>(
  db: AppDatabase<R>,
  routine: ValidRoutine,
  { startKg, activate, now, newId }: RoutineImportOptions,
): { programId: string } {
  const { plan } = planExercises(db, routine, newId);
  if (plan.unknown.length > 0) throw new RoutineImportError('unknownExercise');

  const prepared = routine.slots.map((slot, index) => {
    const start = startKg[index] ?? null;
    if (start !== null && !kg.safeParse(start).success) {
      throw new RoutineImportError('invalidStartWeight', index);
    }
    const needed = slot.mode === 'wave' && waveReference(slot.weeks) !== null;
    if (needed && (start === null || start <= 0)) {
      throw new RoutineImportError('missingStartWeight', index);
    }

    // Without weights, the weeks of a slot that is not a cycle are not the author's to bring: a
    // file written before this was the rule can carry some, and they are not kept.
    let weeks = slot.mode === 'wave' || routine.weights ? slot.weeks : '';
    if (slot.mode === 'wave') {
      const reference = waveReference(weeks);
      if (reference !== null && start !== null && !(routine.weights && start === reference)) {
        weeks = absoluteWeeks(routine.weights ? relativeWeeks(weeks) : weeks, start);
      }
    }
    if (!fitsWeeks(weeks)) throw new RoutineImportError('weeksTooLong', index);
    // The weeks to save are kg: a number past MAX_KG would not export again.
    if (!weeksInRange(weeks, MAX_KG)) throw new RoutineImportError('weeksOutOfRange', index);
    return { start, weeks };
  });

  const at = toLocalIso(now);
  const catalog = new Map(
    CATALOG_RELEASES.flatMap((release) => release.exercises).map((row) => [row.id, row] as const),
  );
  const own = new Map(routine.customExercises.map((row) => [row.id, row]));

  return db.transaction((tx) => {
    for (const id of plan.restoreBase) {
      tx.insert(exercises)
        .values(exerciseRow.parse(catalog.get(id)))
        .run();
    }
    for (const { from, id } of plan.addCustom) {
      const fields = own.get(from)!;
      tx.insert(exercises)
        .values(
          exerciseRow.parse({
            ...fields,
            id,
            videoUrl: shareableVideoUrl(fields.videoUrl),
            isBase: false,
            archived: false,
          }),
        )
        .run();
    }

    if (activate) tx.update(programs).set({ active: false }).where(eq(programs.active, true)).run();
    const programId = newId();
    tx.insert(programs)
      .values(
        programRow.parse({
          id: programId,
          name: routine.program.name,
          active: activate,
          createdAt: at,
        }),
      )
      .run();

    const block = routine.blocks[0];
    if (block !== undefined) {
      tx.insert(blocks)
        .values(
          blockRow.parse({
            id: newId(),
            programId,
            name: block.name,
            weeks: block.weeks,
            deloadWeek: block.deloadWeek,
            rirByWeek: block.rirByWeek,
            startAt: at,
            endAt: null,
            refOneRm: {},
          }),
        )
        .run();
    }

    const dayIds = new Map<string, string>();
    routine.days.forEach((day, position) => {
      const id = newId();
      dayIds.set(day.ref, id);
      tx.insert(days)
        .values(dayRow.parse({ id, programId, name: day.name, position, weekday: day.weekday }))
        .run();
    });

    const placed = new Map<string, number>();
    routine.slots.forEach((slot, index) => {
      const dayId = dayIds.get(slot.day)!;
      const position = placed.get(dayId) ?? 0;
      placed.set(dayId, position + 1);
      const { start, weeks } = prepared[index]!;
      const slotKg = slot.mode === 'free' || slot.mode === 'wave' ? slot.kg : start;

      tx.insert(slots)
        .values(
          slotRow.parse({
            uid: newId(),
            dayId,
            exerciseId: plan.ids.get(slot.exerciseId)!,
            position,
            mode: slot.mode,
            sets: slot.sets,
            repMin: slot.repMin,
            repMax: slot.repMax,
            kg: slotKg,
            increment: slot.increment,
            warmup: slot.warmup,
            restSeconds: slot.restSeconds,
            supersetGroup: slot.supersetGroup,
            rirTarget: slot.rirTarget,
            note: slot.note,
            weeks,
            offsetKg: 0,
            resetAt: null,
            autoDeload: slot.autoDeload,
          }),
        )
        .run();
    });
    return { programId };
  });
}
