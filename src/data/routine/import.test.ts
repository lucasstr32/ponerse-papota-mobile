import { minimalBackup } from '@/data/backup/backup.fixtures';
import {
  importRoutine,
  previewRoutineImport,
  RoutineImportError,
  type RoutineImportErrorCode,
} from '@/data/routine/import';
import { minimalRoutine, validatedRoutine } from '@/data/routine/routine.fixtures';
import { blocks, days, exercises, programs, slots } from '@/data/schema';
import { toLocalIso } from '@/data/time';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import type { RoutineDocument } from '@/data/routine/format';
import { MAX_WAVE_WEEKS_CHARS } from '@/data/validation';
import { absoluteWeeks, relativeWeeks, waveReference } from '@/domain/routine-weights';
import { formatWeeks, parseWeeks } from '@/domain/weeks';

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
      slotExercises: ['Sentadilla trasera', 'Press banca', 'Press propio'],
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

  it('reuses an own exercise whose video link is only on the phone', () => {
    insertOwnPress({ videoUrl: 'file:///x' });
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

const SQUAT_AT_80 = '4x6@80\n4x5@85\n5x3@92.5\n1xmáx@92.5 + 2x5@70';

function counter(prefix = 'n'): () => string {
  let next = 0;
  return () => `${prefix}${next++}`;
}

function run(
  routine = valid(),
  over: Partial<Parameters<typeof importRoutine>[2]> = {},
): { programId: string } {
  return importRoutine(testDb.db, routine, {
    startKg: [75, 60, 40],
    activate: true,
    now: NOW,
    newId: counter(),
    ...over,
  });
}

function seedStarter(): string {
  let next = 0;
  return seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` }).programId;
}

function slotsOf(programId: string) {
  const dayRows = testDb.db
    .select()
    .from(days)
    .all()
    .filter((d) => d.programId === programId);
  const ids = new Set(dayRows.map((d) => d.id));
  return testDb.db
    .select()
    .from(slots)
    .all()
    .filter((s) => ids.has(s.dayId));
}

describe('importRoutine', () => {
  it('writes the program, the block, the days and the slots with new ids', () => {
    const { programId } = run();
    expect(programId).toBe('n0');
    const program = testDb.db
      .select()
      .from(programs)
      .all()
      .find((p) => p.id === programId);
    expect(program).toEqual({
      id: 'n0',
      name: 'Programa',
      active: true,
      createdAt: toLocalIso(NOW),
    });
    const dayRows = testDb.db.select().from(days).all();
    expect(dayRows.map((d) => [d.id, d.name, d.position, d.weekday])).toEqual([
      ['n2', 'Pierna', 0, 1],
      ['n3', 'Torso', 1, null],
    ]);
    const slotRows = slotsOf(programId);
    expect(slotRows.map((s) => [s.uid, s.dayId, s.position])).toEqual([
      ['n4', 'n2', 0],
      ['n5', 'n3', 0],
      ['n6', 'n3', 1],
    ]);
    expect(slotRows.every((s) => s.offsetKg === 0 && s.resetAt === null)).toBe(true);
    expect(slotRows.map((s) => s.exerciseId)).toEqual(['sq', 'bp', 'own-press']);
  });

  it('starts the block now, without a reference max', () => {
    run();
    expect(testDb.db.select().from(blocks).all()).toEqual([
      {
        id: 'n1',
        programId: 'n0',
        name: 'Bloque 1',
        weeks: 4,
        deloadWeek: 3,
        rirByWeek: ['3', '2', '1', 'control'],
        startAt: toLocalIso(NOW),
        endAt: null,
        refOneRm: {},
      },
    ]);
  });

  it('imports a routine without a block', () => {
    run(valid((doc) => (doc.blocks = [])));
    expect(testDb.db.select().from(blocks).all()).toEqual([]);
  });

  it('adds the own exercise as an own one, and nothing of the catalog', () => {
    run();
    const own = testDb.db
      .select()
      .from(exercises)
      .all()
      .find((e) => e.id === 'own-press');
    expect(own).toMatchObject({ isBase: false, archived: false, name: 'Press propio' });
    expect(testDb.db.select().from(exercises).all()).toHaveLength(91);
  });

  it('reuses an own exercise whose video link is only on the phone', () => {
    insertOwnPress({ videoUrl: 'file:///x' });
    run();
    expect(testDb.db.select().from(exercises).all()).toHaveLength(91);
    expect(
      testDb.db
        .select()
        .from(exercises)
        .all()
        .find((e) => e.id === 'own-press'),
    ).toMatchObject({ videoUrl: 'file:///x' });
  });

  it('adds an own exercise without a video link that is not a web one', () => {
    run(valid((doc) => (doc.customExercises[0]!.videoUrl = 'content://z')));
    const own = testDb.db
      .select()
      .from(exercises)
      .all()
      .find((e) => e.id === 'own-press');
    expect(own?.videoUrl).toBeNull();
  });

  describe('the active program', () => {
    it('replaces the active one when it activates', () => {
      const old = seedStarter();
      const { programId } = run();
      const rows = testDb.db.select().from(programs).all();
      expect(rows.filter((p) => p.active).map((p) => p.id)).toEqual([programId]);
      expect(rows.map((p) => p.id).sort()).toEqual([old, programId].sort());
    });

    it('keeps the active one when it does not', () => {
      const old = seedStarter();
      const { programId } = run(valid(), { activate: false });
      const rows = testDb.db.select().from(programs).all();
      expect(rows.filter((p) => p.active).map((p) => p.id)).toEqual([old]);
      expect(rows.find((p) => p.id === programId)?.active).toBe(false);
    });

    it('activates when there is none', () => {
      const { programId } = run();
      expect(testDb.db.select().from(programs).all()).toMatchObject([
        { id: programId, active: true },
      ]);
    });
  });

  describe('the weights', () => {
    function weeksOf(rows = slotsOf('n0')) {
      return rows.find((s) => s.mode === 'wave')!.weeks;
    }

    it('rescales the cycle to the starting weight', () => {
      run(valid(), { startKg: [80, null, null] });
      expect(weeksOf()).toBe(SQUAT_AT_80);
      expect(slotsOf('n0')[0]!.kg).toBeNull();
    });

    it('keeps the text when the starting weight is the one of the author', () => {
      run();
      expect(weeksOf()).toBe('4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65');
    });

    it('rescales a relative cycle from a routine without weights', () => {
      const doc = valid((d) => {
        d.weights = false;
        d.slots[0]!.weeks = '4x6@100\n4x5@106.67\n5x3@116.67\n1xmáx@116.67 + 2x5@86.67';
        for (const slot of d.slots) slot.kg = null;
      });
      run(doc, { startKg: [80, null, null] });
      expect(weeksOf()).toBe(SQUAT_AT_80);
    });

    it('sets kg of range slots from the starting weights, null or a number', () => {
      run(valid(), { startKg: [75, null, 62.5] });
      const rows = slotsOf('n0');
      expect(rows[1]!.kg).toBeNull();
      expect(rows[2]!.kg).toBe(62.5);
    });

    it('keeps the kg of a free slot', () => {
      const doc = valid((d) => {
        d.slots[1]!.mode = 'free';
        d.slots[1]!.kg = 55;
      });
      run(doc, { startKg: [75, 99, null] });
      expect(slotsOf('n0')[1]!.kg).toBe(55);
    });

    it("keeps the author's kg of a cycle when weights travel", () => {
      const doc = valid((d) => (d.slots[0]!.kg = 42.5));
      run(doc, { startKg: [80, null, null] });
      expect(slotsOf('n0')[0]!.kg).toBe(42.5);
      expect(weeksOf()).toBe(SQUAT_AT_80);
    });

    it('keeps the kg of a cycle without a reference', () => {
      const doc = valid((d) => {
        d.slots[0]!.weeks = '';
        d.slots[0]!.kg = 50;
      });
      run(doc, { startKg: [null, null, null] });
      expect(slotsOf('n0')[0]!.kg).toBe(50);
    });

    it('leaves a cycle without a reference for the first session when no weights travel', () => {
      const doc = valid((d) => {
        d.weights = false;
        d.slots[0]!.weeks = '';
        for (const slot of d.slots) slot.kg = null;
      });
      const preview = previewRoutineImport(testDb.db, doc);
      expect(preview.startWeights.map((w) => w.slot)).toEqual([1, 2]);
      run(doc, { startKg: [null, null, null] });
      expect(slotsOf('n0')[0]!.kg).toBeNull();
    });

    it('does not need a weight for a cycle without a reference', () => {
      const doc = valid((d) => (d.slots[0]!.weeks = '4x6@75%'));
      run(doc, { startKg: [null, null, null] });
      expect(weeksOf()).toBe('4x6@75%');
    });
  });

  describe('the exercises', () => {
    it('reuses an own exercise that is already there', () => {
      insertOwnPress();
      run();
      expect(testDb.db.select().from(exercises).all()).toHaveLength(91);
    });

    it('gives a new id to an own exercise with the same id and other content', () => {
      insertOwnPress({ increment: 1 });
      const { programId } = run();
      const rows = slotsOf(programId);
      expect(rows[2]!.exerciseId).toMatch(/^n\d+$/);
      expect(testDb.db.select().from(exercises).all()).toHaveLength(92);
    });

    it('restores a base exercise that was deleted', () => {
      testDb.sqlite.run('PRAGMA foreign_keys = OFF;');
      testDb.sqlite.run("DELETE FROM exercises WHERE id = 'sq'");
      testDb.sqlite.run('PRAGMA foreign_keys = ON;');
      run();
      const restored = testDb.db
        .select()
        .from(exercises)
        .all()
        .find((e) => e.id === 'sq');
      expect(restored).toMatchObject({ isBase: true, name: 'Sentadilla trasera' });
    });

    it('imports the same routine twice as two programs and one own exercise', () => {
      const first = run(valid(), { newId: counter('a') });
      const second = run(valid(), { newId: counter('b'), activate: false });
      expect(first.programId).not.toBe(second.programId);
      expect(testDb.db.select().from(programs).all()).toHaveLength(2);
      const own = testDb.db
        .select()
        .from(exercises)
        .all()
        .filter((e) => !e.isBase);
      expect(own.map((e) => e.id)).toEqual(['own-press']);
    });
  });

  describe('what it refuses', () => {
    it('refuses an exercise that is nowhere, and writes nothing', () => {
      const before = dumpTables(testDb.sqlite);
      const doc = valid((d) => (d.slots[1]!.exerciseId = 'zz-unknown'));
      expect(() => run(doc)).toThrow(RoutineImportError);
      try {
        run(doc);
      } catch (error) {
        expect((error as RoutineImportError).code).toBe('unknownExercise');
      }
      expect(dumpTables(testDb.sqlite)).toEqual(before);
    });

    it.each([null, 0, -5, -200, undefined])(
      'refuses a cycle without a starting weight (%s), and writes nothing',
      (value) => {
        const before = dumpTables(testDb.sqlite);
        const startKg = value === undefined ? [] : [value, 60, 40];
        let caught: unknown;
        try {
          run(valid(), { startKg });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(RoutineImportError);
        expect(caught).toMatchObject({ code: 'missingStartWeight', slot: 0 });
        expect(dumpTables(testDb.sqlite)).toEqual(before);
      },
    );

    it('takes the smallest valid weight as a starting weight', () => {
      const { programId } = run(valid(), { startKg: [0.01, 60, 40] });
      expect(waveReference(slotsOf(programId)[0]!.weeks)).toBe(0.01);
    });

    it('says which cycle has no starting weight', () => {
      const before = dumpTables(testDb.sqlite);
      const doc = valid((d) => {
        d.slots[2] = { ...d.slots[0]! };
      });
      let caught: unknown;
      try {
        run(doc, { startKg: [75, 60, null] });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RoutineImportError);
      expect(caught).toMatchObject({ code: 'missingStartWeight', slot: 2 });
      expect(dumpTables(testDb.sqlite)).toEqual(before);
    });

    it.each([
      [1.234, 1],
      [5000, 2],
    ])('refuses a weight that is not a valid kg (%s), and writes nothing', (value, index) => {
      const before = dumpTables(testDb.sqlite);
      const startKg = [75, 60, 40];
      startKg[index] = value;
      let caught: unknown;
      try {
        run(valid(), { startKg });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RoutineImportError);
      expect(caught).toMatchObject({ code: 'invalidStartWeight', slot: index });
      expect(dumpTables(testDb.sqlite)).toEqual(before);
    });

    describe('weeks that grow past the limit', () => {
      /** One canonical line of `size` characters: a first segment of 7 and others of 8 or 9. */
      function canonicalLine(size: number): string {
        const rest = size - 7;
        const long = rest % 8;
        const short = (rest - 9 * long) / 8;
        const text = `1x1@100${' + 1x1@5'.repeat(short)}${' + 1x1@10'.repeat(long)}`;
        expect(text).toHaveLength(size);
        expect(formatWeeks(parseWeeks(text))).toBe(text);
        return text;
      }

      function refuse(
        doc: RoutineDocument,
        startKg: (number | null)[],
        slot: number,
        code: RoutineImportErrorCode = 'weeksTooLong',
      ): void {
        const before = dumpTables(testDb.sqlite);
        let caught: unknown;
        try {
          run(validatedRoutine(doc), { startKg });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(RoutineImportError);
        expect(caught).toMatchObject({ code, slot });
        expect(dumpTables(testDb.sqlite)).toEqual(before);
      }

      function withoutWeights(weeks: string): RoutineDocument {
        const doc = minimalRoutine();
        doc.weights = false;
        for (const slot of doc.slots) slot.kg = null;
        doc.slots[0]!.weeks = weeks;
        return doc;
      }

      const COMPACT = `1x1@100${'+1x1@1'.repeat(665)}`;

      it('refuses a cycle whose rewritten text is longer than the limit', () => {
        expect(COMPACT).toHaveLength(3997);
        refuse(withoutWeights(COMPACT), [100, 60, 40], 0);
      });

      it('refuses a cycle that only passes the limit with the weight the user gives', () => {
        const text = `1x1@100${' + 1x1@100'.repeat(390)}`;
        expect(text).toHaveLength(3907);
        expect(relativeWeeks(text)).toBe(text);
        refuse(withoutWeights(text), [1000, 60, 40], 0);
      });

      it('refuses a text that is short but would export too long without weights', () => {
        const doc = minimalRoutine();
        doc.slots[1]!.weeks = COMPACT;
        refuse(doc, [75, 60, 40], 1);
      });

      it('measures the exported weeks of the text that is stored, not of the one in the file', () => {
        const text = `1x1@100${' + 1x1@90'.repeat(360)}`;
        const stored = absoluteWeeks(text, 3);
        expect(text).toHaveLength(3247);
        expect(relativeWeeks(text)).toBe(text);
        expect(stored).toHaveLength(3605);
        expect(relativeWeeks(stored)).toHaveLength(4327);
        expect(MAX_WAVE_WEEKS_CHARS).toBeGreaterThanOrEqual(stored.length);
        expect(MAX_WAVE_WEEKS_CHARS).toBeLessThan(relativeWeeks(stored).length);
        refuse(withoutWeights(text), [3, 60, 40], 0);
      });

      it('imports a canonical text of exactly the limit', () => {
        const text = canonicalLine(MAX_WAVE_WEEKS_CHARS);
        const { programId } = run(validatedRoutine(withoutWeights(text)), {
          startKg: [100, 60, 40],
        });
        expect(slotsOf(programId)[0]!.weeks).toBe(text);
      });

      it('refuses a text that is one character over the limit once rewritten', () => {
        const canonical = canonicalLine(MAX_WAVE_WEEKS_CHARS + 1);
        const raw = canonical.replace(' + ', '+');
        expect(raw).toHaveLength(MAX_WAVE_WEEKS_CHARS - 1);
        refuse(withoutWeights(raw), [100, 60, 40], 0);
      });

      it('refuses a cycle whose rescaled numbers pass the heaviest weight, and writes nothing', () => {
        const doc = minimalRoutine();
        doc.slots[0]!.weeks = '1x1@0.01 + 1x1@0.27';
        refuse(doc, [37.5, 60, 40], 0, 'weeksOutOfRange');
      });

      it('says which cycle passes the heaviest weight', () => {
        const doc = minimalRoutine();
        doc.slots[2] = { ...doc.slots[0]!, weeks: '1x1@0.01 + 1x1@0.27' };
        refuse(doc, [75, 60, 37.5], 2, 'weeksOutOfRange');
      });

      it('refuses a relative cycle that passes the heaviest weight only with the weight the user gives', () => {
        refuse(withoutWeights('1x1@100 + 1x1@1000'), [100.25, 60, 40], 0, 'weeksOutOfRange');
      });

      it('keeps no weeks for a slot that is not a cycle when the routine has no weights', () => {
        // A file from before this was the rule: relative weeks that pass the heaviest weight.
        const doc = withoutWeights('1x1@100');
        doc.slots[1]!.weeks = '1x1@100 + 1x1@2000';
        const { programId } = run(validatedRoutine(doc), { startKg: [100, 60, 40] });
        expect(slotsOf(programId)[1]!.weeks).toBe('');
        expect(slotsOf(programId)[0]!.weeks).toBe('1x1@100');
      });

      it('imports numbers at the heaviest weight, kg and %', () => {
        const text = '1x1@100 + 1x1@1000 + 1x1@1000%';
        expect(formatWeeks(parseWeeks(text))).toBe(text);
        const { programId } = run(validatedRoutine(withoutWeights(text)), {
          startKg: [100, 60, 40],
        });
        expect(slotsOf(programId)[0]!.weeks).toBe(text);
      });
    });

    it('is atomic: a failure halfway leaves nothing written', () => {
      seedStarter();
      testDb.sqlite.run('PRAGMA foreign_keys = OFF;');
      testDb.sqlite.run("DELETE FROM exercises WHERE id = 'sq'");
      testDb.sqlite.run('PRAGMA foreign_keys = ON;');
      const before = dumpTables(testDb.sqlite);
      // The second day repeats the id of the first: its primary key fails.
      const ids = ['p', 'b', 'd', 'd', 's1', 's2', 's3'];
      expect(() => run(valid(), { newId: () => ids.shift() ?? 'late' })).toThrow();
      expect(dumpTables(testDb.sqlite)).toEqual(before);
    });
  });
});
