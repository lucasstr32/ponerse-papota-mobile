import { asc } from 'drizzle-orm';

import { exportBackup } from '@/data/backup/export';
import { backupFingerprint } from '@/data/backup/fingerprint';
import type { ValidBackup } from '@/data/backup/format';
import { replaceAll } from '@/data/backup/import';
import { wipeAllData } from '@/data/backup/wipe';
import type { AppDatabase } from '@/data/db';
import { adjustmentLogRow, entryRow, exerciseRow, sessionRow, setLogRow } from '@/data/rows';
import {
  adjustmentLogs,
  blocks,
  days,
  entries,
  exercises,
  sessions,
  setLogs,
  slots,
} from '@/data/schema';
import type { CatalogRelease } from '@/data/seed/catalog';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { formatWithOffset, toLocalIso } from '@/data/time';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

interface SampleOptions {
  now: Date;
  newId: () => string;
  /** How many sessions to log; one per day going back from `now`. */
  sessions?: number;
}

/**
 * Replaces everything with a starter program, a custom exercise with awkward text and a log of
 * sessions that rotate through the days. One of them is written with a +05:30 offset. Development
 * only: it erases the data first. One transaction.
 */
export function loadDevSample<R>(
  db: AppDatabase<R>,
  { now, newId, sessions: sessionCount = 6 }: SampleOptions,
): void {
  db.transaction((tx) => {
    wipeAllData(tx);
    seedStarterProgram(tx, { now, newId });

    const custom = exerciseRow.parse({
      id: newId(),
      name: 'Press "raro" \\ ñ 💪',
      primaryGroup: 'chest',
      secondaryGroups: [{ group: 'triceps', weight: 0.5 }],
      equipment: 'barbell',
      increment: 2.5,
      unit: 'reps',
      bodyweight: false,
      fromFloor: false,
      unilateral: false,
      isBase: false,
      archived: false,
      techniqueNote: 'Primera línea\nSegunda línea',
      videoUrl: null,
    });
    tx.insert(exercises).values(custom).run();

    const block = tx.select().from(blocks).get()!;
    const dayRows = tx.select().from(days).orderBy(asc(days.position)).all();
    const slotRows = tx.select().from(slots).orderBy(asc(slots.position)).all();
    const exerciseById = new Map(
      tx
        .select()
        .from(exercises)
        .all()
        .map((row) => [row.id, row]),
    );

    for (let index = 0; index < sessionCount; index += 1) {
      const day = dayRows[index % dayRows.length]!;
      const at = new Date(now.getTime() - index * DAY_MS);
      const stamp = index === 1 ? formatWithOffset(at, 330) : toLocalIso(at);
      const end = new Date(at.getTime() + HOUR_MS);
      const endStamp = index === 1 ? formatWithOffset(end, 330) : toLocalIso(end);
      const session = sessionRow.parse({
        id: newId(),
        createdAt: stamp,
        date: stamp,
        programId: day.programId,
        blockId: block.id,
        blockWeek: 1,
        blockWeekDeload: false,
        dayId: day.id,
        dayName: day.name,
        finished: true,
        startAt: stamp,
        endAt: endStamp,
        note: '',
        srpe: 7,
      });
      tx.insert(sessions).values(session).run();

      const daySlots = slotRows.filter((slot) => slot.dayId === day.id);
      daySlots.forEach((slot, position) => {
        const exercise = exerciseById.get(slot.exerciseId)!;
        const entry = entryRow.parse({
          id: newId(),
          sessionId: session.id,
          slotUid: slot.uid,
          exerciseId: slot.exerciseId,
          replacesSlotUid: null,
          exerciseName: exercise.name,
          mode: slot.mode,
          restSeconds: slot.restSeconds,
          note: '',
          unit: exercise.unit,
          increment: slot.increment ?? exercise.increment,
          engineInfo:
            slot.mode === 'wave'
              ? {
                  mode: 'wave',
                  cycle: 1,
                  week: 1,
                  weeksCount: block.weeks,
                  deload: false,
                  invalidWeeks: false,
                }
              : { mode: 'range' },
          position,
        });
        tx.insert(entries).values(entry).run();
        for (let set = 0; set < slot.sets; set += 1) {
          const log = setLogRow.parse({
            id: newId(),
            entryId: entry.id,
            position: set,
            type: 'work',
            targetKg: slot.kg,
            targetReps: `${slot.repMin}-${slot.repMax}`,
            kg: 20 + position,
            reps: slot.repMin,
            rir: 2,
            done: true,
            failed: false,
            isPr: false,
            completedAt: stamp,
            videoUri: null,
          });
          tx.insert(setLogs).values(log).run();
        }
      });

      if (index === 0 && daySlots[0]) {
        const adjustment = adjustmentLogRow.parse({
          id: newId(),
          slotUid: daySlots[0].uid,
          sessionId: session.id,
          date: stamp,
          rule: 'up',
          offsetBefore: 0,
          offsetAfter: 2.5,
          accepted: true,
        });
        tx.insert(adjustmentLogs).values(adjustment).run();
      }
    }
  });
}

export interface RollbackProbe {
  replaceRolledBack: boolean;
  wipeRolledBack: boolean;
}

const CORRUPT_RELEASE: CatalogRelease = {
  version: 9999,
  exercises: [],
  alternatives: [{ exerciseId: 'probe-ghost-a', alternativeId: 'probe-ghost-b', position: 0 }],
};

/**
 * Checks that a failed replace and a failed wipe leave the database as it was, which proves
 * that transactions and savepoints roll back on this driver. Each operation gets a row the
 * database refuses; it passes if the operation throws and the fingerprint does not change.
 */
export function probeRollback<R>(db: AppDatabase<R>, now: Date): RollbackProbe {
  const fingerprint = () => backupFingerprint(exportBackup(db, { now }));
  const before = fingerprint();

  let replaceThrew = false;
  try {
    const doc = exportBackup(db, { now });
    const broken = {
      ...doc,
      setLogs: [
        ...doc.setLogs,
        {
          id: 'probe-set',
          entryId: 'probe-missing-entry',
          position: 0,
          type: 'work',
          targetKg: null,
          targetReps: '',
          kg: null,
          reps: null,
          rir: null,
          done: false,
          failed: false,
          isPr: false,
          completedAt: null,
          videoUri: null,
        },
      ],
    } as unknown as ValidBackup;
    replaceAll(db, broken);
  } catch {
    replaceThrew = true;
  }
  const afterReplace = fingerprint();

  let wipeThrew = false;
  try {
    wipeAllData(db, [CORRUPT_RELEASE]);
  } catch {
    wipeThrew = true;
  }
  const afterWipe = fingerprint();

  return {
    replaceRolledBack: replaceThrew && afterReplace === before,
    wipeRolledBack: wipeThrew && afterWipe === before,
  };
}
