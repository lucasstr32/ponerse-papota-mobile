import { getTableColumns } from 'drizzle-orm';
import {
  array,
  assert,
  asyncProperty,
  boolean,
  constant,
  constantFrom,
  date as dateArb,
  integer,
  option,
  property,
  record,
  stringMatching,
  uniqueArray,
  type Arbitrary,
} from 'fast-check';

import {
  EQUIPMENT,
  GOAL_TYPES,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  WARMUP_LEVELS,
} from '@/data/enums';
import {
  adjustmentLogRow,
  alternativeRow,
  appMetaRow,
  blockRow,
  dayRow,
  entryRow,
  exerciseRow,
  goalRow,
  programRow,
  sessionRow,
  setLogRow,
  slotRow,
} from '@/data/rows';
import * as schema from '@/data/schema';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { toLocalIso } from '@/data/time';

const NOW = '2026-11-28T10:00:00.000-03:00';

const text = stringMatching(/^[A-Za-z0-9 ]{1,20}$/);
const idArb = stringMatching(/^[a-z][a-z0-9-]{0,15}$/);
const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const isoArb = dateArb({
  min: new Date('2000-01-01T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
}).map(toLocalIso);
const nullable = <T>(arb: Arbitrary<T>) => option(arb, { nil: null });

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(() => {
  testDb.close();
});

/** Empties every table and adds the rows the table under test points at. */
function reset(): void {
  for (const table of [
    'slots',
    'days',
    'blocks',
    'goals',
    'programs',
    'alternatives',
    'exercises',
    'app_meta',
  ]) {
    testDb.sqlite.run(`DELETE FROM ${table}`);
  }
  testDb.sqlite.run(
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('ex1', 'ex1', 'chest', 'barbell', 2.5), ('ex2', 'ex2', 'back', 'barbell', 2.5)",
  );
  testDb.sqlite.run(
    `INSERT INTO programs (id, name, created_at) VALUES ('prog1', 'prog1', '${NOW}')`,
  );
  testDb.sqlite.run(
    "INSERT INTO days (id, program_id, name, position) VALUES ('day1', 'prog1', 'day1', 0)",
  );
}

describe('row schemas', () => {
  it.each([
    ['exercises', schema.exercises, exerciseRow],
    ['alternatives', schema.alternatives, alternativeRow],
    ['programs', schema.programs, programRow],
    ['blocks', schema.blocks, blockRow],
    ['days', schema.days, dayRow],
    ['slots', schema.slots, slotRow],
    ['goals', schema.goals, goalRow],
    ['app_meta', schema.appMeta, appMetaRow],
    ['sessions', schema.sessions, sessionRow],
    ['entries', schema.entries, entryRow],
    ['set_logs', schema.setLogs, setLogRow],
    ['adjustment_logs', schema.adjustmentLogs, adjustmentLogRow],
  ] as const)('%s has the same keys as the table', (_name, table, row) => {
    expect(Object.keys(row.shape).sort()).toEqual(Object.keys(getTableColumns(table)).sort());
  });
});

describe('round trip through the database', () => {
  it('exercises', async () => {
    const arb = record({
      id: idArb,
      name: text,
      primaryGroup: constantFrom(...MUSCLE_GROUPS),
      secondaryGroups: array(
        record({
          group: constantFrom(...MUSCLE_GROUPS),
          weight: integer({ min: 1, max: 100 }).map((n) => n / 100),
        }),
        { maxLength: 3 },
      ),
      equipment: constantFrom(...EQUIPMENT),
      increment: cents(0, 5000),
      unit: constantFrom(...MEASURE_UNITS),
      bodyweight: boolean(),
      fromFloor: boolean(),
      unilateral: boolean(),
      isBase: boolean(),
      archived: boolean(),
      techniqueNote: text,
      videoUrl: nullable(text),
    });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.exercises).values(row).run();
        const stored = testDb.db
          .select()
          .from(schema.exercises)
          .all()
          .find((r) => r.id === row.id);
        expect(exerciseRow.parse(stored)).toEqual(row);
      }),
    );
  });

  it('alternatives', async () => {
    const arb = record({ position: integer({ min: 0, max: 50 }) });
    await assert(
      asyncProperty(arb, async ({ position }) => {
        reset();
        const row = { exerciseId: 'ex1', alternativeId: 'ex2', position };
        testDb.db.insert(schema.alternatives).values(row).run();
        expect(alternativeRow.parse(testDb.db.select().from(schema.alternatives).get())).toEqual(
          row,
        );
      }),
    );
  });

  it('programs', async () => {
    const arb = record({ id: idArb, name: text, active: boolean(), createdAt: isoArb });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.programs).values(row).run();
        const stored = testDb.db
          .select()
          .from(schema.programs)
          .all()
          .find((r) => r.id === row.id);
        expect(programRow.parse(stored)).toEqual(row);
      }),
    );
  });

  it('blocks, with the order of ref_one_rm kept', async () => {
    const arb = integer({ min: 1, max: 12 }).chain((weeks) =>
      record({
        id: idArb,
        programId: constant('prog1'),
        name: text,
        weeks: constant(weeks),
        deloadWeek: nullable(integer({ min: 0, max: weeks - 1 })),
        rirByWeek: array(text, { minLength: weeks, maxLength: weeks }),
        startAt: isoArb,
        endAt: nullable(isoArb),
        refOneRm: uniqueArray(idArb, { maxLength: 8 }).chain((ids) =>
          array(
            integer({ min: 1, max: 5000 }).map((n) => n / 10),
            {
              minLength: ids.length,
              maxLength: ids.length,
            },
          ).map((values) => Object.fromEntries(ids.map((key, i) => [key, values[i] as number]))),
        ),
      }),
    );
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.blocks).values(row).run();
        const parsed = blockRow.parse(testDb.db.select().from(schema.blocks).get());
        expect(parsed).toEqual(row);
        expect(Object.keys(parsed.refOneRm)).toEqual(Object.keys(row.refOneRm));
      }),
    );
  });

  it('days', async () => {
    const arb = record({
      id: idArb,
      programId: constant('prog1'),
      name: text,
      position: integer({ min: 0, max: 20 }),
      weekday: nullable(integer({ min: 1, max: 7 })),
    });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.sqlite.run('DELETE FROM days');
        testDb.db.insert(schema.days).values(row).run();
        expect(dayRow.parse(testDb.db.select().from(schema.days).get())).toEqual(row);
      }),
    );
  });

  it('slots', async () => {
    const arb = integer({ min: 1, max: 999 }).chain((repMin) =>
      record({
        uid: idArb,
        dayId: constant('day1'),
        exerciseId: constantFrom('ex1', 'ex2'),
        position: integer({ min: 0, max: 20 }),
        mode: constantFrom(...PROGRESSION_MODES),
        sets: integer({ min: 1, max: 20 }),
        repMin: constant(repMin),
        repMax: integer({ min: repMin, max: 999 }),
        kg: nullable(cents(-20000, 100000)),
        increment: nullable(cents(0, 5000)),
        warmup: constantFrom(...WARMUP_LEVELS),
        restSeconds: integer({ min: 0, max: 900 }),
        supersetGroup: nullable(text),
        rirTarget: nullable(text),
        note: text,
        weeks: text,
        offsetKg: cents(-20000, 100000),
        resetAt: nullable(isoArb),
        autoDeload: boolean(),
      }),
    );
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.slots).values(row).run();
        expect(slotRow.parse(testDb.db.select().from(schema.slots).get())).toEqual(row);
      }),
    );
  });

  it('goals', async () => {
    const rest = {
      bodyweightMultiple: nullable(integer({ min: 1, max: 500 }).map((n) => n / 100)),
      deadline: nullable(isoArb),
      achievedAt: nullable(isoArb),
      createdAt: isoArb,
    };
    const arb = constantFrom(...GOAL_TYPES).chain(
      (type): Arbitrary<typeof schema.goals.$inferSelect> =>
        type === 'strength'
          ? record({
              id: idArb,
              exerciseId: constantFrom('ex1', 'ex2'),
              type: constant(type),
              kg: cents(1, 100000),
              reps: integer({ min: 1, max: 999 }),
              ...rest,
            })
          : record({
              id: idArb,
              exerciseId: nullable(constantFrom('ex1', 'ex2')),
              type: constant(type),
              kg: nullable(cents(-20000, 100000)),
              reps: nullable(integer({ min: 1, max: 999 })),
              ...rest,
            }),
    );
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.goals).values(row).run();
        expect(goalRow.parse(testDb.db.select().from(schema.goals).get())).toEqual(row);
      }),
    );
  });

  it.each(GOAL_TYPES.filter((type) => type !== 'strength'))(
    'a %s goal with everything optional left null',
    (type) => {
      reset();
      const row = {
        id: 'g1',
        exerciseId: null,
        type,
        kg: null,
        reps: null,
        bodyweightMultiple: null,
        deadline: null,
        achievedAt: null,
        createdAt: NOW,
      };
      testDb.db.insert(schema.goals).values(row).run();
      expect(goalRow.parse(testDb.db.select().from(schema.goals).get())).toEqual(row);
    },
  );

  it('app_meta', async () => {
    const arb = record({ key: idArb, value: text });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.appMeta).values(row).run();
        expect(appMetaRow.parse(testDb.db.select().from(schema.appMeta).get())).toEqual(row);
      }),
    );
  });
});

describe('rejections', () => {
  const block = {
    id: 'b',
    programId: 'prog1',
    name: 'b',
    weeks: 4,
    deloadWeek: 3,
    rirByWeek: ['3', '2', '1', '5'],
    startAt: NOW,
    endAt: null,
    refOneRm: { sq: 99 },
  };

  it('rejects an rirByWeek whose length is not weeks', () => {
    assert(
      property(integer({ min: 1, max: 12 }), integer({ min: 0, max: 14 }), (weeks, length) => {
        const row = {
          ...block,
          weeks,
          deloadWeek: null,
          rirByWeek: Array.from({ length }, () => '2'),
        };
        expect(blockRow.safeParse(row).success).toBe(length === weeks);
      }),
    );
  });

  it('rejects an empty RIR label and accepts open ones', () => {
    const slot = {
      uid: 's',
      dayId: 'd',
      exerciseId: 'sq',
      position: 0,
      mode: 'range' as const,
      sets: 3,
      repMin: 8,
      repMax: 12,
      kg: null,
      increment: null,
      warmup: 'none' as const,
      restSeconds: 90,
      supersetGroup: null,
      rirTarget: null,
      note: '',
      weeks: '',
      offsetKg: 0,
      resetAt: null,
      autoDeload: true,
    };
    const withRir = (rirByWeek: string[]) => blockRow.safeParse({ ...block, rirByWeek }).success;
    expect(withRir(['3', '', '1', '5'])).toBe(false);
    expect(withRir(['1–2', 'control', '1', '5'])).toBe(true);
    expect(slotRow.safeParse({ ...slot, rirTarget: '' }).success).toBe(false);
    expect(slotRow.safeParse({ ...slot, rirTarget: '1–2' }).success).toBe(true);
    expect(slotRow.safeParse({ ...slot, rirTarget: 'control' }).success).toBe(true);
    expect(slotRow.safeParse({ ...slot, rirTarget: null }).success).toBe(true);
  });

  it('rejects a deloadWeek outside [0, weeks - 1]', () => {
    assert(
      property(integer({ min: 1, max: 12 }), integer({ min: -3, max: 15 }), (weeks, deloadWeek) => {
        const row = {
          ...block,
          weeks,
          deloadWeek,
          rirByWeek: Array.from({ length: weeks }, () => '2'),
        };
        expect(blockRow.safeParse(row).success).toBe(deloadWeek >= 0 && deloadWeek < weeks);
      }),
    );
  });

  it('rejects dates with Z', () => {
    expect(blockRow.safeParse({ ...block, startAt: '2026-11-28T10:00:00.000Z' }).success).toBe(
      false,
    );
  });

  it('rejects a strength goal without kg', () => {
    const goal = {
      id: 'g',
      exerciseId: 'ex1',
      type: 'strength' as const,
      kg: null,
      reps: 5,
      bodyweightMultiple: null,
      deadline: null,
      achievedAt: null,
      createdAt: NOW,
    };
    expect(goalRow.safeParse(goal).success).toBe(false);
    expect(goalRow.safeParse({ ...goal, type: 'reps' }).success).toBe(true);
  });
});
