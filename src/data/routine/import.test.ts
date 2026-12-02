import { minimalBackup } from '@/data/backup/backup.fixtures';
import { previewRoutineImport } from '@/data/routine/import';
import { minimalRoutine, validatedRoutine } from '@/data/routine/routine.fixtures';
import { exercises } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import type { RoutineDocument } from '@/data/routine/format';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function valid(edit: (doc: RoutineDocument) => void = () => undefined) {
  const doc = minimalRoutine();
  edit(doc);
  return validatedRoutine(doc);
}

function insertOwnPress(over: Partial<typeof exercises.$inferInsert> = {}): void {
  testDb.db
    .insert(exercises)
    .values({ ...minimalBackup().exercises[0]!, ...over })
    .run();
}

describe('previewRoutineImport', () => {
  it('counts what a routine brings and asks for the starting weights', () => {
    const preview = previewRoutineImport(testDb.db, valid());
    expect(preview).toEqual({
      programName: 'Programa',
      days: 2,
      slots: 3,
      weights: true,
      activeProgramName: null,
      exercises: {
        newCustom: ['Press propio'],
        reusedCustom: [],
        renamedCustom: [],
        restoredBase: [],
        unknown: [],
      },
      startWeights: [
        {
          slot: 0,
          day: 'Pierna',
          exercise: 'Sentadilla trasera',
          mode: 'wave',
          required: true,
          suggestedKg: 75,
        },
        {
          slot: 1,
          day: 'Torso',
          exercise: 'Press banca',
          mode: 'range',
          required: false,
          suggestedKg: 60,
        },
        {
          slot: 2,
          day: 'Torso',
          exercise: 'Press propio',
          mode: 'range',
          required: false,
          suggestedKg: 40,
        },
      ],
    });
  });

  it('suggests nothing without weights, and the cycle stays required', () => {
    const preview = previewRoutineImport(
      testDb.db,
      valid((doc) => {
        doc.weights = false;
        doc.slots[0]!.weeks = '4x6@100\n4x5@106.67';
        for (const slot of doc.slots) slot.kg = null;
      }),
    );
    expect(preview.weights).toBe(false);
    expect(preview.startWeights.map((w) => [w.required, w.suggestedKg])).toEqual([
      [true, null],
      [false, null],
      [false, null],
    ]);
  });

  it('does not ask for a weight in a cycle without a reference or in a free slot', () => {
    const preview = previewRoutineImport(
      testDb.db,
      valid((doc) => {
        doc.slots[0]!.weeks = '4x6@75%';
        doc.slots[1]!.mode = 'free';
        doc.slots[2]!.mode = 'linear';
      }),
    );
    expect(preview.startWeights.map((w) => [w.slot, w.mode, w.required])).toEqual([
      [2, 'linear', false],
    ]);
  });

  it('reuses an own exercise that is the same and renames one that is not', () => {
    insertOwnPress();
    expect(previewRoutineImport(testDb.db, valid()).exercises).toMatchObject({
      newCustom: [],
      reusedCustom: ['Press propio'],
      renamedCustom: [],
    });
  });

  it('flags an own exercise with the same id and other content', () => {
    insertOwnPress({ increment: 1 });
    const preview = previewRoutineImport(testDb.db, valid());
    expect(preview.exercises).toMatchObject({
      newCustom: [],
      reusedCustom: [],
      renamedCustom: ['Press propio'],
    });
  });

  it('restores a base exercise that was deleted, with the name of the catalog', () => {
    testDb.sqlite.run('PRAGMA foreign_keys = OFF;');
    testDb.sqlite.run("DELETE FROM exercises WHERE id = 'sq'");
    const preview = previewRoutineImport(testDb.db, valid());
    expect(preview.exercises.restoredBase).toEqual(['Sentadilla trasera']);
    expect(preview.startWeights[0]!.exercise).toBe('Sentadilla trasera');
  });

  it('lists an id that is nowhere', () => {
    const preview = previewRoutineImport(
      testDb.db,
      valid((doc) => (doc.slots[1]!.exerciseId = 'zz-unknown')),
    );
    expect(preview.exercises.unknown).toEqual(['zz-unknown']);
  });

  it('names the active program', () => {
    let next = 0;
    seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
    expect(previewRoutineImport(testDb.db, valid()).activeProgramName).toBe(
      'Torso / Pierna — 4 días',
    );
  });

  it('writes nothing', () => {
    insertOwnPress({ increment: 1 });
    const before = dumpTables(testDb.sqlite);
    previewRoutineImport(testDb.db, valid());
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});
