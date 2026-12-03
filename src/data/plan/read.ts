import { asc, eq, inArray } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { currentBlock } from '@/data/routine/export';
import { blocks, days, exercises, programs, slots } from '@/data/schema';

export type ProgramRecord = typeof programs.$inferSelect;
export type BlockRecord = typeof blocks.$inferSelect;
export type DayRecord = typeof days.$inferSelect;
export type SlotRecord = typeof slots.$inferSelect;

export interface PlanSlot extends SlotRecord {
  exerciseName: string;
  exerciseArchived: boolean;
}

export interface PlanDay extends DayRecord {
  slots: PlanSlot[];
}

export interface ProgramPlan {
  program: ProgramRecord;
  /** The block that started last, if the program has one. */
  block: BlockRecord | null;
  /** By position, then id. */
  days: PlanDay[];
}

/** A program as the editor shows it, or null if there is none with that id. */
export function readProgramPlan<R>(db: AppDatabase<R>, programId: string): ProgramPlan | null {
  const program = db.select().from(programs).where(eq(programs.id, programId)).get();
  if (program === undefined) return null;

  const block = currentBlock(db.select().from(blocks).where(eq(blocks.programId, programId)).all());
  const dayRows = db
    .select()
    .from(days)
    .where(eq(days.programId, programId))
    .orderBy(asc(days.position), asc(days.id))
    .all();

  const slotRows =
    dayRows.length === 0
      ? []
      : db
          .select()
          .from(slots)
          .where(
            inArray(
              slots.dayId,
              dayRows.map((day) => day.id),
            ),
          )
          .orderBy(asc(slots.position), asc(slots.uid))
          .all();
  const exerciseRows = new Map(
    (slotRows.length === 0
      ? []
      : db
          .select({ id: exercises.id, name: exercises.name, archived: exercises.archived })
          .from(exercises)
          .where(inArray(exercises.id, [...new Set(slotRows.map((slot) => slot.exerciseId))]))
          .all()
    ).map((row) => [row.id, row] as const),
  );

  return {
    program,
    block: block ?? null,
    days: dayRows.map((day) => ({
      ...day,
      slots: slotRows
        .filter((slot) => slot.dayId === day.id)
        .map((slot) => ({
          ...slot,
          exerciseName: exerciseRows.get(slot.exerciseId)?.name ?? slot.exerciseId,
          exerciseArchived: exerciseRows.get(slot.exerciseId)?.archived ?? false,
        })),
    })),
  };
}
