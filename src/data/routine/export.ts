import { asc, desc, eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import {
  ROUTINE_FORMAT,
  ROUTINE_VERSION,
  shareableVideoUrl,
  type RoutineDocument,
} from '@/data/routine/format';
import { blocks, days, exercises, programs, slots } from '@/data/schema';
import { MAX_WAVE_WEEKS_CHARS } from '@/data/validation';
import { relativeWeeks } from '@/domain/routine-weights';

export type RoutineExportErrorCode = 'notFound' | 'noDays' | 'weeksTooLong';

export class RoutineExportError extends Error {
  constructor(readonly code: RoutineExportErrorCode) {
    super(`The routine cannot be exported: ${code}`);
    this.name = 'RoutineExportError';
  }
}

export interface ProgramListItem {
  id: string;
  name: string;
  active: boolean;
  /** How many days the program has; one without days cannot be shared. */
  days: number;
}

/** The programs to choose from: the active one first, then by name and id. */
export function listPrograms<R>(db: AppDatabase<R>): ProgramListItem[] {
  const rows = db
    .select({ id: programs.id, name: programs.name, active: programs.active })
    .from(programs)
    .orderBy(desc(programs.active), asc(programs.name), asc(programs.id))
    .all();
  const counts = new Map<string, number>();
  for (const { programId } of db.select({ programId: days.programId }).from(days).all()) {
    counts.set(programId, (counts.get(programId) ?? 0) + 1);
  }
  return rows.map((row) => ({ ...row, days: counts.get(row.id) ?? 0 }));
}

/** The block that started last, by instant; the id breaks a tie. It does not change `rows`. */
export function currentBlock<T extends { id: string; startAt: string }>(
  rows: readonly T[],
): T | undefined {
  return [...rows].sort(
    (a, b) => Date.parse(b.startAt) - Date.parse(a.startAt) || (a.id < b.id ? 1 : -1),
  )[0];
}

/**
 * The routine of a program as a document: its current block, days, slots and the own exercises
 * the slots use. Every field is copied by name, so nothing else of a row can travel: no history,
 * dates, ids of the plan, offsets, resets or reference maxes. Without `includeWeights` every kg
 * is null, the weeks of a cycle are relative to its first weight and the other slots carry no
 * weeks. It throws a
 * `RoutineExportError`:
 * - `notFound` if the program does not exist;
 * - `noDays` if it has no days, because a program without days cannot be shared;
 * - `weeksTooLong` if the weeks of a slot, as written in the document, pass
 *   `MAX_WAVE_WEEKS_CHARS`: the document would not parse.
 */
export function exportRoutine<R>(
  db: AppDatabase<R>,
  programId: string,
  { includeWeights }: { includeWeights: boolean },
): RoutineDocument {
  const program = db.select().from(programs).where(eq(programs.id, programId)).get();
  if (program === undefined) throw new RoutineExportError('notFound');

  const current = currentBlock(
    db.select().from(blocks).where(eq(blocks.programId, programId)).all(),
  );

  const dayRows = db
    .select()
    .from(days)
    .where(eq(days.programId, programId))
    .orderBy(asc(days.position), asc(days.id))
    .all();
  if (dayRows.length === 0) throw new RoutineExportError('noDays');

  const slotRows = dayRows.flatMap((day) =>
    db
      .select()
      .from(slots)
      .where(eq(slots.dayId, day.id))
      .orderBy(asc(slots.position), asc(slots.uid))
      .all(),
  );
  const refOf = new Map(dayRows.map((day, index) => [day.id, `d${index + 1}`]));
  const used = new Set(slotRows.map((slot) => slot.exerciseId));

  const customExercises = db
    .select()
    .from(exercises)
    .where(eq(exercises.isBase, false))
    .orderBy(asc(exercises.id))
    .all()
    .filter((row) => used.has(row.id))
    .map((row) => ({
      id: row.id,
      name: row.name,
      primaryGroup: row.primaryGroup,
      secondaryGroups: row.secondaryGroups.map((g) => ({ group: g.group, weight: g.weight })),
      equipment: row.equipment,
      increment: row.increment,
      unit: row.unit,
      bodyweight: row.bodyweight,
      fromFloor: row.fromFloor,
      unilateral: row.unilateral,
      techniqueNote: row.techniqueNote,
      videoUrl: shareableVideoUrl(row.videoUrl),
    }));

  const outSlots = slotRows.map((slot) => ({
    day: refOf.get(slot.dayId)!,
    exerciseId: slot.exerciseId,
    mode: slot.mode,
    sets: slot.sets,
    repMin: slot.repMin,
    repMax: slot.repMax,
    kg: includeWeights ? slot.kg : null,
    increment: slot.increment,
    warmup: slot.warmup,
    restSeconds: slot.restSeconds,
    supersetGroup: slot.supersetGroup,
    rirTarget: slot.rirTarget,
    note: slot.note,
    weeks: includeWeights ? slot.weeks : slot.mode === 'wave' ? relativeWeeks(slot.weeks) : '',
    autoDeload: slot.autoDeload,
  }));
  if (outSlots.some((slot) => slot.weeks.length > MAX_WAVE_WEEKS_CHARS)) {
    throw new RoutineExportError('weeksTooLong');
  }

  return {
    format: ROUTINE_FORMAT,
    version: ROUTINE_VERSION,
    weights: includeWeights,
    program: { name: program.name },
    blocks:
      current === undefined
        ? []
        : [
            {
              name: current.name,
              weeks: current.weeks,
              deloadWeek: current.deloadWeek,
              rirByWeek: [...current.rirByWeek],
            },
          ],
    days: dayRows.map((day, index) => ({
      ref: `d${index + 1}`,
      name: day.name,
      weekday: day.weekday,
    })),
    slots: outSlots,
    customExercises,
  };
}
