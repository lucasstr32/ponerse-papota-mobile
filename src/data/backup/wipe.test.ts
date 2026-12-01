import { minimalBackup } from '@/data/backup/backup.fixtures';
import { wipeAllData } from '@/data/backup/wipe';
import { exercises } from '@/data/schema';
import type { CatalogRelease } from '@/data/seed/catalog';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { insertLog } from '@/data/backup/roundtrip.fixtures';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let testDb: TestDatabase;

async function preparedDatabase(): Promise<TestDatabase> {
  const created = await createTestDatabase({ migrate: false });
  await prepareDatabase(created.db, () => applyMigrations(created.db));
  return created;
}

beforeEach(async () => {
  testDb = await preparedDatabase();
});

afterEach(() => {
  testDb.close();
});

describe('wipeAllData', () => {
  it('leaves the same data as a fresh install', async () => {
    const fresh = await preparedDatabase();
    const freshDump = dumpTables(fresh.sqlite);
    fresh.close();

    let next = 0;
    seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
    testDb.db.insert(exercises).values(minimalBackup().exercises).run();
    insertLog(testDb.db, {
      ...minimalBackup(),
      programs: [],
      blocks: [],
      days: [],
      slots: [],
      goals: [],
    });
    expect(dumpTables(testDb.sqlite)).not.toEqual(freshDump);

    wipeAllData(testDb.db);
    expect(dumpTables(testDb.sqlite)).toEqual(freshDump);
  });

  it('is atomic: a release the database refuses deletes nothing', () => {
    let next = 0;
    seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
    const before = dumpTables(testDb.sqlite);
    const corrupt: CatalogRelease = {
      version: 5,
      exercises: [],
      alternatives: [{ exerciseId: 'ghost', alternativeId: 'ghost2', position: 0 }],
    };
    expect(() => wipeAllData(testDb.db, [corrupt])).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});
