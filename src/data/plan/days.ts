import { asc, count, eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { dayInput, parseInput, PlanEditError } from '@/data/plan/inputs';
import { dayRow, slotRow } from '@/data/rows';
import { days, programs, slots } from '@/data/schema';
import { MAX_ROUTINE_DAYS, MAX_ROUTINE_SLOTS } from '@/data/validation';
import { moveItem } from '@/domain/plan-edit';

/** How many slots a program has in all its days. */
export function countProgramSlots<R>(db: AppDatabase<R>, programId: string): number {
  const row = db
    .select({ total: count() })
    .from(slots)
    .innerJoin(days, eq(slots.dayId, days.id))
    .where(eq(days.programId, programId))
    .get();
  return row?.total ?? 0;
}

function programDays<R>(db: AppDatabase<R>, programId: string) {
  return db
    .select()
    .from(days)
    .where(eq(days.programId, programId))
    .orderBy(asc(days.position), asc(days.id))
    .all();
}

/**
 * Writes positions 0..n-1 to the days of the program, in the order of `ids`, touching only the
 * days that change.
 */
function writeDayOrder<R>(db: AppDatabase<R>, programId: string, ids: readonly string[]): void {
  const current = new Map(
    db
      .select({ id: days.id, position: days.position })
      .from(days)
      .where(eq(days.programId, programId))
      .all()
      .map((row) => [row.id, row.position]),
  );
  ids.forEach((id, position) => {
    if (current.get(id) !== position) {
      db.update(days).set({ position }).where(eq(days.id, id)).run();
    }
  });
}

function requireDay<R>(db: AppDatabase<R>, dayId: string) {
  const day = db.select().from(days).where(eq(days.id, dayId)).get();
  if (day === undefined) throw new PlanEditError('notFound');
  return day;
}

/**
 * Adds a day last and numbers the days of the program 0..n-1 (a restored copy may leave gaps).
 * `tooManyDays` at 30; `invalid` before writing if the input is not valid.
 */
export function addDay<R>(
  db: AppDatabase<R>,
  programId: string,
  input: unknown,
  { newId }: { newId: () => string },
): { dayId: string } {
  const value = parseInput(dayInput, input);
  return db.transaction((tx) => {
    if (tx.select().from(programs).where(eq(programs.id, programId)).get() === undefined) {
      throw new PlanEditError('notFound');
    }
    const existing = programDays(tx, programId);
    if (existing.length >= MAX_ROUTINE_DAYS) throw new PlanEditError('tooManyDays');
    const dayId = newId();
    tx.insert(days)
      .values(dayRow.parse({ id: dayId, programId, ...value, position: existing.length }))
      .run();
    writeDayOrder(tx, programId, [...existing.map((row) => row.id), dayId]);
    return { dayId };
  });
}

/** Changes the name and the weekday of a day. */
export function renameDay<R>(db: AppDatabase<R>, dayId: string, input: unknown): void {
  const value = parseInput(dayInput, input);
  db.transaction((tx) => {
    requireDay(tx, dayId);
    tx.update(days).set(value).where(eq(days.id, dayId)).run();
  });
}

/** Moves a day to `toIndex` (0-based) among the days of its program. */
export function moveDay<R>(db: AppDatabase<R>, dayId: string, toIndex: number): void {
  db.transaction((tx) => {
    const day = requireDay(tx, dayId);
    const ids = programDays(tx, day.programId).map((row) => row.id);
    let moved: string[];
    try {
      moved = moveItem(ids, ids.indexOf(dayId), toIndex);
    } catch {
      throw new PlanEditError('invalid', [{ path: ['toIndex'], code: 'out_of_bounds' }]);
    }
    writeDayOrder(tx, day.programId, moved);
  });
}

/**
 * Copies a day right after the original, with the name the caller gives, no weekday and its slots
 * under new uids, with no offset and no reset. `tooManyDays` or `tooManySlots` if the copy passes
 * the limits of a program. The copy keeps the exercises even if one is archived, as saving the
 * original unchanged would.
 */
export function duplicateDay<R>(
  db: AppDatabase<R>,
  dayId: string,
  { name, newId }: { name: string; newId: () => string },
): { dayId: string } {
  const value = parseInput(dayInput, { name, weekday: null });
  return db.transaction((tx) => {
    const original = requireDay(tx, dayId);
    const siblings = programDays(tx, original.programId);
    if (siblings.length >= MAX_ROUTINE_DAYS) throw new PlanEditError('tooManyDays');
    const originalSlots = tx
      .select()
      .from(slots)
      .where(eq(slots.dayId, dayId))
      .orderBy(asc(slots.position), asc(slots.uid))
      .all();
    if (countProgramSlots(tx, original.programId) + originalSlots.length > MAX_ROUTINE_SLOTS) {
      throw new PlanEditError('tooManySlots');
    }

    const copyId = newId();
    tx.insert(days)
      .values(
        dayRow.parse({
          id: copyId,
          programId: original.programId,
          ...value,
          position: original.position + 1,
        }),
      )
      .run();
    originalSlots.forEach((slot, position) => {
      tx.insert(slots)
        .values(
          slotRow.parse({
            ...slot,
            uid: newId(),
            dayId: copyId,
            position,
            offsetKg: 0,
            resetAt: null,
          }),
        )
        .run();
    });
    const ids = siblings.map((row) => row.id);
    ids.splice(ids.indexOf(dayId) + 1, 0, copyId);
    writeDayOrder(tx, original.programId, ids);
    return { dayId: copyId };
  });
}

/** Deletes a day and its slots, and closes the gap in the positions. */
export function deleteDay<R>(db: AppDatabase<R>, dayId: string): void {
  db.transaction((tx) => {
    const day = requireDay(tx, dayId);
    tx.delete(days).where(eq(days.id, dayId)).run();
    writeDayOrder(
      tx,
      day.programId,
      programDays(tx, day.programId).map((row) => row.id),
    );
  });
}
