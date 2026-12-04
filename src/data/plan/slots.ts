import { asc, eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { countProgramSlots } from '@/data/plan/days';
import { parseSlot, PlanEditError, normalizeSlot, type SlotInput } from '@/data/plan/inputs';
import { slotRow } from '@/data/rows';
import { days, exercises, slots } from '@/data/schema';
import { toLocalIso } from '@/data/time';
import { MAX_ROUTINE_SLOTS } from '@/data/validation';
import { moveItem, resetsProgression } from '@/domain/plan-edit';

type SlotRecord = typeof slots.$inferSelect;

function daySlots<R>(db: AppDatabase<R>, dayId: string): SlotRecord[] {
  return db
    .select()
    .from(slots)
    .where(eq(slots.dayId, dayId))
    .orderBy(asc(slots.position), asc(slots.uid))
    .all();
}

/** Writes positions 0..n-1 in the order of `rows`, touching only the slots that change. */
function writeSlotOrder<R>(db: AppDatabase<R>, rows: readonly SlotRecord[]): void {
  rows.forEach((row, position) => {
    if (row.position !== position) {
      db.update(slots).set({ position }).where(eq(slots.uid, row.uid)).run();
    }
  });
}

function requireSlot<R>(db: AppDatabase<R>, uid: string): SlotRecord {
  const slot = db.select().from(slots).where(eq(slots.uid, uid)).get();
  if (slot === undefined) throw new PlanEditError('notFound');
  return slot;
}

/** The exercise must exist and not be archived: `exerciseUnavailable` otherwise. */
function requireAvailableExercise<R>(db: AppDatabase<R>, exerciseId: string): void {
  const row = db
    .select({ archived: exercises.archived })
    .from(exercises)
    .where(eq(exercises.id, exerciseId))
    .get();
  if (row === undefined || row.archived) throw new PlanEditError('exerciseUnavailable');
}

function requireRoomForSlots<R>(db: AppDatabase<R>, programId: string, extra: number): void {
  if (countProgramSlots(db, programId) + extra > MAX_ROUTINE_SLOTS) {
    throw new PlanEditError('tooManySlots');
  }
}

/**
 * Adds a slot last in a day and numbers the slots of the day 0..n-1 (a restored copy may leave
 * gaps). It throws `PlanEditError`, before writing: `invalid` for the
 * input, `notFound` for the day, `exerciseUnavailable` for a missing or archived exercise and
 * `tooManySlots` at 300 in the program.
 */
export function addSlot<R>(
  db: AppDatabase<R>,
  dayId: string,
  input: unknown,
  { newId }: { newId: () => string },
): { uid: string } {
  const value = parseSlot(input);
  return db.transaction((tx) => {
    const day = tx.select().from(days).where(eq(days.id, dayId)).get();
    if (day === undefined) throw new PlanEditError('notFound');
    requireAvailableExercise(tx, value.exerciseId);
    requireRoomForSlots(tx, day.programId, 1);
    const uid = newId();
    const rows = daySlots(tx, dayId);
    const row = slotRow.parse({
      ...value,
      uid,
      dayId,
      position: rows.length,
      offsetKg: 0,
      resetAt: null,
    });
    tx.insert(slots).values(row).run();
    writeSlotOrder(tx, [...rows, row]);
    return { uid };
  });
}

function progressionOf(slot: Pick<SlotInput, 'exerciseId' | 'mode' | 'kg' | 'weeks'>) {
  const { exerciseId, mode, kg, weeks } = slot;
  return { exerciseId, mode, kg, weeks };
}

/**
 * Saves the fields of a slot. If the exercise, mode, kg or weeks change (compared as they are
 * saved), the progression restarts: `resetAt` is now and `offsetKg` goes back to 0, and the
 * result says so. An archived exercise can stay; changing to one that is archived or missing is
 * `exerciseUnavailable`.
 */
export function updateSlot<R>(
  db: AppDatabase<R>,
  uid: string,
  input: unknown,
  { now }: { now: Date },
): { reset: boolean } {
  const value = parseSlot(input);
  return db.transaction((tx) => {
    const before = requireSlot(tx, uid);
    if (value.exerciseId !== before.exerciseId) requireAvailableExercise(tx, value.exerciseId);
    const reset = resetsProgression(progressionOf(normalizeSlot(before)), progressionOf(value));
    const next = slotRow.parse({
      ...value,
      uid,
      dayId: before.dayId,
      position: before.position,
      offsetKg: reset ? 0 : before.offsetKg,
      resetAt: reset ? toLocalIso(now) : before.resetAt,
    });
    tx.update(slots).set(next).where(eq(slots.uid, uid)).run();
    return { reset };
  });
}

/** Moves a slot to `toIndex` (0-based) within its day. */
export function moveSlot<R>(db: AppDatabase<R>, uid: string, toIndex: number): void {
  db.transaction((tx) => {
    const slot = requireSlot(tx, uid);
    const rows = daySlots(tx, slot.dayId);
    let moved: SlotRecord[];
    try {
      moved = moveItem(
        rows,
        rows.findIndex((row) => row.uid === uid),
        toIndex,
      );
    } catch {
      throw new PlanEditError('invalid', [{ path: ['toIndex'], code: 'out_of_bounds' }]);
    }
    writeSlotOrder(tx, moved);
  });
}

/**
 * Copies a slot right after the original, under a new uid, with no offset and no reset.
 * `tooManySlots` at 300 in the program. The copy keeps the exercise even if it is archived, as
 * saving the original unchanged would.
 */
export function duplicateSlot<R>(
  db: AppDatabase<R>,
  uid: string,
  { newId }: { newId: () => string },
): { uid: string } {
  return db.transaction((tx) => {
    const original = requireSlot(tx, uid);
    const day = tx.select().from(days).where(eq(days.id, original.dayId)).get()!;
    requireRoomForSlots(tx, day.programId, 1);
    const copyUid = newId();
    const copy = slotRow.parse({
      ...original,
      uid: copyUid,
      position: original.position + 1,
      offsetKg: 0,
      resetAt: null,
    });
    tx.insert(slots).values(copy).run();
    const rows = daySlots(tx, original.dayId).filter((row) => row.uid !== copyUid);
    rows.splice(rows.findIndex((row) => row.uid === uid) + 1, 0, { ...copy });
    writeSlotOrder(tx, rows);
    return { uid: copyUid };
  });
}

/** Deletes a slot and closes the gap in the positions of its day. */
export function deleteSlot<R>(db: AppDatabase<R>, uid: string): void {
  db.transaction((tx) => {
    const slot = requireSlot(tx, uid);
    tx.delete(slots).where(eq(slots.uid, uid)).run();
    writeSlotOrder(tx, daySlots(tx, slot.dayId));
  });
}
