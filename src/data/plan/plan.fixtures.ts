import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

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
