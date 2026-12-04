import type { AppDatabase } from '@/data/db';
import { adjustmentLogs, entries, sessions, setLogs } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { sessionRows, adjustmentLogValues, toSessionRecord } from '@/data/sessions';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import type { SessionRecord } from '@/domain/types';

export const PLAN_NOW = new Date('2026-12-01T12:00:00.000Z');

/** A numbered id generator: `id0`, `id1`, … Pass a prefix to keep two generators apart. */
export function counterIds(prefix = 'id'): () => string {
  let next = 0;
  return () => `${prefix}${next++}`;
}

export interface PlanDatabase {
  testDb: TestDatabase;
  /** The starter program, the only one, active. */
  programId: string;
}

/** A migrated database with the catalog and the starter program (Bloque 1: 4 days, 28 slots). */
export async function planDb(): Promise<PlanDatabase> {
  const testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  const { programId } = seedStarterProgram(testDb.db, { now: PLAN_NOW, newId: counterIds('seed') });
  return { testDb, programId };
}

/** Same, without the starter program. */
export async function emptyPlanDb(): Promise<TestDatabase> {
  const testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  return testDb;
}

export interface SessionSpec {
  id: string;
  createdAt: string;
  programId: string;
  dayId: string;
  dayName: string;
  finished: boolean;
  /** One work set per entry. */
  entries: { slotUid: string; exerciseId: string; kg: number; reps: number }[];
  /** The uids of the slots that get an adjustment logged in this session. */
  adjustments?: string[];
}

/** Stores a session with one work set per entry, and returns it as the domain reads it. */
export function insertSession<R>(db: AppDatabase<R>, spec: SessionSpec): SessionRecord {
  const record: SessionRecord = {
    id: spec.id,
    createdAt: spec.createdAt,
    date: spec.createdAt,
    dayId: spec.dayId,
    blockWeek: null,
    entries: spec.entries.map((entry) => ({
      slotUid: entry.slotUid,
      replacesSlotUid: null,
      exerciseId: entry.exerciseId,
      sets: [
        {
          type: 'work',
          targetKg: entry.kg,
          targetReps: String(entry.reps),
          kg: entry.kg,
          reps: entry.reps,
          rir: 2,
          done: true,
          failed: false,
        },
      ],
    })),
  };
  const rows = sessionRows(record, {
    programId: spec.programId,
    blockId: null,
    dayName: spec.dayName,
    finished: spec.finished,
    startAt: spec.createdAt,
    endAt: spec.finished ? spec.createdAt : null,
    note: '',
    srpe: null,
    entries: spec.entries.map((entry, index) => ({
      id: `${spec.id}-e${index}`,
      exerciseName: entry.exerciseId,
      mode: 'range',
      restSeconds: 90,
      note: '',
      unit: 'reps',
      increment: 2.5,
      engineInfo: { mode: 'range' },
      sets: [{ id: `${spec.id}-e${index}-s0`, isPr: false, completedAt: null, videoUri: null }],
    })),
  });
  db.insert(sessions).values(rows.session).run();
  for (const row of rows.entries) db.insert(entries).values(row).run();
  for (const row of rows.sets) db.insert(setLogs).values(row).run();
  (spec.adjustments ?? []).forEach((slotUid, index) => {
    db.insert(adjustmentLogs)
      .values(
        adjustmentLogValues(
          {
            slotUid,
            sessionId: spec.id,
            rule: 'up',
            offsetBefore: 0,
            offsetAfter: 2.5,
            accepted: true,
          },
          { id: `${spec.id}-adj${index}`, date: spec.createdAt },
        ),
      )
      .run();
  });
  return toSessionRecord(rows.session, rows.entries, rows.sets);
}
