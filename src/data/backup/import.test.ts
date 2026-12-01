import { assert, asyncProperty } from 'fast-check';

import {
  backupArb,
  minimalBackup,
  sortedLikeExport,
  validated,
} from '@/data/backup/backup.fixtures';
import { exportBackup } from '@/data/backup/export';
import type { ValidBackup } from '@/data/backup/format';
import { replaceAll } from '@/data/backup/import';
import type { CatalogRelease } from '@/data/seed/catalog';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function exported() {
  const { exportedAt: _exportedAt, ...rest } = exportBackup(testDb.db, { now: NOW });
  return rest;
}

describe('replaceAll', () => {
  it('leaves the database equal to any valid backup', async () => {
    await assert(
      asyncProperty(backupArb, async (doc) => {
        const backup = validated(doc);
        replaceAll(testDb.db, backup);
        expect(exported()).toEqual(sortedLikeExport(doc));
      }),
      { numRuns: 25 },
    );
  });

  it('seeds the catalog when the backup is older than it', () => {
    const doc = { ...minimalBackup(), catalogVersion: 0 };
    replaceAll(testDb.db, validated(doc));
    const result = exported();
    expect(result.catalogVersion).toBe(1);
    expect(result.exercises).toHaveLength(91);
    expect(result.alternatives).toHaveLength(46);
    expect(result.exercises.some((row) => row.id === 'own-press')).toBe(true);
  });

  it('adds only the releases newer than the backup', () => {
    const release: CatalogRelease = {
      version: 2,
      exercises: [{ ...minimalBackup().exercises[0]!, id: 'new-base', isBase: true }],
      alternatives: [],
    };
    const doc = minimalBackup();
    replaceAll(testDb.db, validated(doc), [release]);
    const result = exported();
    expect(result.catalogVersion).toBe(2);
    expect(result.exercises.map((row) => row.id).sort()).toEqual(['new-base', 'own-press']);
  });

  it('replaces the active program of the database without a clash', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const other = minimalBackup();
    other.programs[0] = { ...other.programs[0]!, id: 'p-other' };
    other.blocks[0] = { ...other.blocks[0]!, programId: 'p-other' };
    other.days[0] = { ...other.days[0]!, programId: 'p-other' };
    replaceAll(testDb.db, validated(other));
    expect(exported().programs.map((row) => row.id)).toEqual(['p-other']);
  });

  it('is atomic: a row the database refuses leaves everything as it was', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = dumpTables(testDb.sqlite);

    const brokenReference = minimalBackup();
    brokenReference.entries[0] = { ...brokenReference.entries[0]!, exerciseId: 'ghost' };
    expect(() => replaceAll(testDb.db, brokenReference as unknown as ValidBackup)).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);

    const brokenLastRow = minimalBackup();
    brokenLastRow.adjustments[0] = { ...brokenLastRow.adjustments[0]!, rule: 'sideways' as 'up' };
    expect(() => replaceAll(testDb.db, brokenLastRow as unknown as ValidBackup)).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('is atomic when a release is corrupt', () => {
    const before = dumpTables(testDb.sqlite);
    const corrupt: CatalogRelease = {
      version: 5,
      exercises: [],
      alternatives: [{ exerciseId: 'ghost', alternativeId: 'ghost2', position: 0 }],
    };
    expect(() => replaceAll(testDb.db, validated(minimalBackup()), [corrupt])).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});
