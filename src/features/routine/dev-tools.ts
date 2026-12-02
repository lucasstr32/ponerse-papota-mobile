import { and, asc, desc, eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { slotRow } from '@/data/rows';
import { days, exercises, sessions, slots } from '@/data/schema';
import { toLocalIso } from '@/data/time';
import { loadDevSample } from '@/features/backup/dev-tools';

/**
 * Replaces everything with the development sample of the backup tools and then makes it worth
 * sharing: a slot with the custom exercise and 40 kg at the end of "Pierna A", 100 kg on the leg
 * press, an offset and a reset on the squat, and a session note. These are what a shared routine
 * must leave out (or, with weights, keep only the kg). Development only: it erases the data first.
 * One transaction.
 */
export function loadDevRoutineSample<R>(
  db: AppDatabase<R>,
  { now, newId }: { now: Date; newId: () => string },
): void {
  db.transaction((tx) => {
    loadDevSample(tx, { now, newId, sessions: 6 });

    const day = tx.select().from(days).where(eq(days.name, 'Pierna A')).get()!;
    const own = tx.select().from(exercises).where(eq(exercises.isBase, false)).get()!;
    const last = tx
      .select()
      .from(slots)
      .where(eq(slots.dayId, day.id))
      .orderBy(desc(slots.position))
      .get()!;
    tx.insert(slots)
      .values(
        slotRow.parse({
          uid: newId(),
          dayId: day.id,
          exerciseId: own.id,
          position: last.position + 1,
          mode: 'range',
          sets: 3,
          repMin: 8,
          repMax: 12,
          kg: 40,
          increment: null,
          warmup: 'none',
          restSeconds: 90,
          supersetGroup: null,
          rirTarget: null,
          note: '',
          weeks: '',
          offsetKg: 0,
          resetAt: null,
          autoDeload: true,
        }),
      )
      .run();

    tx.update(slots)
      .set({ kg: 100 })
      .where(and(eq(slots.dayId, day.id), eq(slots.exerciseId, 'legpress')))
      .run();
    tx.update(slots)
      .set({ offsetKg: 7.5, resetAt: toLocalIso(now) })
      .where(and(eq(slots.dayId, day.id), eq(slots.exerciseId, 'sq')))
      .run();

    const first = tx.select().from(sessions).orderBy(asc(sessions.createdAt)).get();
    if (first) {
      tx.update(sessions)
        .set({ note: 'Nota de sesión de prueba' })
        .where(eq(sessions.id, first.id))
        .run();
    }
  });
}
