import {
  array,
  assert,
  asyncProperty,
  boolean,
  constant,
  constantFrom,
  integer,
  option,
  record,
  stringMatching,
} from 'fast-check';
import { ZodError } from 'zod';

import { blockWeekOf } from '@/domain/block-week';
import type { BlockConfig, SlotConfig } from '@/domain/types';
import { PROGRESSION_MODES, WARMUP_LEVELS } from '@/data/enums';
import {
  blockValues,
  slotValues,
  toBlockConfig,
  toExerciseInfo,
  toSlotConfig,
  toStrengthGoal,
} from '@/data/mappers';
import * as schema from '@/data/schema';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

const NOW = '2026-11-28T10:00:00.000-03:00';

const text = stringMatching(/^[A-Za-z0-9 ]{1,20}$/);
const idArb = stringMatching(/^[a-z][a-z0-9-]{0,15}$/);
const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(() => {
  testDb.close();
});

function reset(): void {
  for (const table of ['slots', 'days', 'blocks', 'goals', 'programs', 'exercises']) {
    testDb.sqlite.run(`DELETE FROM ${table}`);
  }
  testDb.sqlite.run(
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('ex1', 'ex1', 'chest', 'barbell', 2.5)",
  );
  testDb.sqlite.run(
    `INSERT INTO programs (id, name, created_at) VALUES ('prog1', 'prog1', '${NOW}')`,
  );
  testDb.sqlite.run(
    "INSERT INTO days (id, program_id, name, position) VALUES ('day1', 'prog1', 'day1', 0)",
  );
}

function issuePaths(fn: () => unknown): PropertyKey[][] {
  try {
    fn();
  } catch (error) {
    if (error instanceof ZodError) return error.issues.map((issue) => issue.path);
    throw error;
  }
  throw new Error('Expected a ZodError');
}

const placement = {
  dayId: 'day1',
  position: 0,
  restSeconds: 90,
  supersetGroup: null,
  rirTarget: null,
  note: '',
};

it('round-trips a slot config through the database', async () => {
  const arb = integer({ min: 1, max: 999 }).chain((repMin) =>
    record({
      uid: idArb,
      exerciseId: constant('ex1'),
      mode: constantFrom(...PROGRESSION_MODES),
      sets: integer({ min: 1, max: 20 }),
      repMin: constant(repMin),
      repMax: integer({ min: repMin, max: 999 }),
      kg: option(cents(-20000, 100000), { nil: null }),
      increment: option(cents(0, 5000), { nil: null }),
      warmup: constantFrom(...WARMUP_LEVELS),
      autoDeload: boolean(),
      weeks: text,
      offsetKg: cents(-20000, 100000),
      resetAt: option(constant(NOW), { nil: null }),
    }),
  );
  await assert(
    asyncProperty(arb, async (config: SlotConfig) => {
      reset();
      testDb.db.insert(schema.slots).values(slotValues(config, placement)).run();
      expect(toSlotConfig(testDb.db.select().from(schema.slots).get()!)).toEqual(config);
    }),
  );
});

it('round-trips a block config through the database', async () => {
  const arb = integer({ min: 1, max: 12 }).chain((weeks) =>
    record({
      weeks: constant(weeks),
      deloadWeek: option(integer({ min: 0, max: weeks - 1 }), { nil: null }),
      rirByWeek: array(text, { minLength: weeks, maxLength: weeks }),
    }),
  );
  await assert(
    asyncProperty(arb, async (config: BlockConfig) => {
      reset();
      const values = blockValues(config, {
        id: 'b1',
        programId: 'prog1',
        name: 'b1',
        startAt: NOW,
        endAt: null,
        refOneRm: {},
      });
      testDb.db.insert(schema.blocks).values(values).run();
      expect(toBlockConfig(testDb.db.select().from(schema.blocks).get()!)).toEqual(config);
    }),
  );
});

it('throws on an invalid row', () => {
  reset();
  const config: SlotConfig = {
    uid: 's1',
    exerciseId: 'ex1',
    mode: 'range',
    sets: 3,
    repMin: 8,
    repMax: 12,
    kg: null,
    increment: null,
    warmup: 'none',
    autoDeload: true,
    weeks: '',
    offsetKg: 0,
    resetAt: null,
  };
  expect(() => toSlotConfig(slotValues({ ...config, repMax: 5 }, placement))).toThrow();
  expect(() => toSlotConfig(slotValues({ ...config, kg: 80.123 }, placement))).toThrow();
  expect(() =>
    toBlockConfig(
      blockValues(
        { weeks: 4, deloadWeek: 3, rirByWeek: ['1'] },
        { id: 'b', programId: 'p', name: 'b', startAt: NOW, endAt: null, refOneRm: {} },
      ),
    ),
  ).toThrow();
  expect(
    issuePaths(() =>
      toBlockConfig(
        blockValues(
          { weeks: 4, deloadWeek: 3, rirByWeek: ['3', '', '1', '5'] },
          { id: 'b', programId: 'p', name: 'b', startAt: NOW, endAt: null, refOneRm: {} },
        ),
      ),
    ),
  ).toEqual([['rirByWeek', 1]]);
});

it('gives the deload week of the example block from the stored row', () => {
  reset();
  const values = blockValues(
    { weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1', 'control'] },
    {
      id: 'b1',
      programId: 'prog1',
      name: 'Block 1',
      startAt: NOW,
      endAt: null,
      refOneRm: { sq: 99 },
    },
  );
  testDb.db.insert(schema.blocks).values(values).run();
  const block = toBlockConfig(testDb.db.select().from(schema.blocks).get()!);
  expect(blockWeekOf(block, 3)).toEqual({ rir: 'control', deload: true });
});

it('maps an exercise and a strength goal', () => {
  reset();
  testDb.db
    .insert(schema.goals)
    .values({ id: 'g1', exerciseId: 'ex1', type: 'strength', kg: 100, reps: 5, createdAt: NOW })
    .run();
  testDb.db.insert(schema.goals).values({ id: 'g2', type: 'frequency', createdAt: NOW }).run();
  const [strength, other] = testDb.db.select().from(schema.goals).all();
  expect(toStrengthGoal(strength!)).toEqual({ exerciseId: 'ex1', kg: 100, reps: 5 });
  expect(() => toStrengthGoal(other!)).toThrow();
  const exercise = testDb.db.select().from(schema.exercises).get()!;
  expect(toExerciseInfo(exercise)).toEqual({
    id: 'ex1',
    equipment: 'barbell',
    increment: 2.5,
    unit: 'reps',
    bodyweight: false,
    fromFloor: false,
  });
});
