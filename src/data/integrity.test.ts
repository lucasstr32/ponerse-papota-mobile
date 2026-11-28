import { eq } from 'drizzle-orm';

import * as schema from '@/data/schema';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

const NOW = '2026-11-28T10:00:00.000-03:00';

let testDb: TestDatabase;

function addExercise(id: string, overrides: Partial<typeof schema.exercises.$inferInsert> = {}) {
  testDb.db
    .insert(schema.exercises)
    .values({
      id,
      name: id,
      primaryGroup: 'chest',
      equipment: 'barbell',
      increment: 2.5,
      ...overrides,
    })
    .run();
}

function addProgram(id: string, active = false) {
  testDb.db.insert(schema.programs).values({ id, name: id, active, createdAt: NOW }).run();
}

function addDay(id: string, programId: string, position = 0) {
  testDb.db.insert(schema.days).values({ id, programId, name: id, position }).run();
}

function addSlot(
  uid: string,
  dayId: string,
  exerciseId: string,
  overrides: Partial<typeof schema.slots.$inferInsert> = {},
) {
  testDb.db
    .insert(schema.slots)
    .values({
      uid,
      dayId,
      exerciseId,
      position: 0,
      mode: 'range',
      sets: 3,
      repMin: 8,
      repMax: 12,
      restSeconds: 90,
      ...overrides,
    })
    .run();
}

function addBlock(
  id: string,
  programId: string,
  overrides: Partial<typeof schema.blocks.$inferInsert> = {},
) {
  testDb.db
    .insert(schema.blocks)
    .values({
      id,
      programId,
      name: id,
      weeks: 4,
      deloadWeek: 3,
      rirByWeek: ['3', '2', '1', '5'],
      startAt: NOW,
      ...overrides,
    })
    .run();
}

/** SQLite names the broken rule in its message, so each case pins the exact constraint. */
function expectViolation(fn: () => unknown, message: string) {
  expect(fn).toThrow(message);
}

const FK_FAILED = 'FOREIGN KEY constraint failed';

function countRows(name: string): number {
  return Number(testDb.sqlite.exec(`SELECT count(*) FROM ${name}`)[0]?.values[0]?.[0]);
}

beforeEach(async () => {
  testDb = await createTestDatabase();
});

afterEach(() => {
  testDb.close();
});

describe('exercises used by the plan', () => {
  beforeEach(() => {
    addExercise('sq');
    addProgram('p1');
    addDay('d1', 'p1');
  });

  it('cannot be deleted when a slot uses them, but can be archived', () => {
    addSlot('s1', 'd1', 'sq');
    expectViolation(
      () => testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run(),
      FK_FAILED,
    );
    testDb.db
      .update(schema.exercises)
      .set({ archived: true })
      .where(eq(schema.exercises.id, 'sq'))
      .run();
    expect(countRows('slots')).toBe(1);
    expect(countRows('exercises')).toBe(1);
  });

  it('cannot be deleted when a goal uses them', () => {
    testDb.db
      .insert(schema.goals)
      .values({ id: 'g1', exerciseId: 'sq', type: 'strength', kg: 100, reps: 5, createdAt: NOW })
      .run();
    expectViolation(
      () => testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run(),
      FK_FAILED,
    );
  });

  it('can be deleted when nothing uses them', () => {
    addExercise('free');
    testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'free')).run();
    expect(countRows('exercises')).toBe(1);
  });
});

describe('alternatives', () => {
  beforeEach(() => {
    addExercise('a');
    addExercise('b');
    addExercise('c');
  });

  function link(exerciseId: string, alternativeId: string, position: number) {
    testDb.db.insert(schema.alternatives).values({ exerciseId, alternativeId, position }).run();
  }

  it('are deleted with either exercise', () => {
    link('a', 'b', 0);
    link('c', 'a', 0);
    testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'a')).run();
    expect(countRows('alternatives')).toBe(0);
    expect(countRows('exercises')).toBe(2);
  });

  it('reject an exercise as its own alternative', () => {
    expectViolation(
      () => link('a', 'a', 0),
      'CHECK constraint failed: alternatives_distinct_check',
    );
  });

  it('reject a repeated pair and a repeated position', () => {
    link('a', 'b', 0);
    expectViolation(
      () => link('a', 'b', 1),
      'UNIQUE constraint failed: alternatives.exercise_id, alternatives.alternative_id',
    );
    expectViolation(
      () => link('a', 'c', 0),
      'UNIQUE constraint failed: alternatives.exercise_id, alternatives.position',
    );
    link('a', 'c', 1);
    expect(countRows('alternatives')).toBe(2);
  });

  it('reject a negative position', () => {
    expectViolation(
      () => link('a', 'b', -1),
      'CHECK constraint failed: alternatives_position_check',
    );
  });
});

describe('planning cascades', () => {
  beforeEach(() => {
    addExercise('sq');
    addProgram('p1');
    addDay('d1', 'p1', 0);
    addDay('d2', 'p1', 1);
    addSlot('s1', 'd1', 'sq');
    addSlot('s2', 'd2', 'sq');
    addBlock('b1', 'p1');
  });

  it('deleting a day deletes its slots only', () => {
    testDb.db.delete(schema.days).where(eq(schema.days.id, 'd1')).run();
    expect(
      testDb.db
        .select()
        .from(schema.slots)
        .all()
        .map((slot) => slot.uid),
    ).toEqual(['s2']);
  });

  it('deleting a program deletes its days, slots and blocks', () => {
    testDb.db.delete(schema.programs).where(eq(schema.programs.id, 'p1')).run();
    expect(countRows('days')).toBe(0);
    expect(countRows('slots')).toBe(0);
    expect(countRows('blocks')).toBe(0);
    expect(countRows('exercises')).toBe(1);
  });
});

describe('programs', () => {
  it('accept only one active program', () => {
    addProgram('p1', true);
    addProgram('p2', false);
    addProgram('p3', false);
    expectViolation(() => addProgram('p4', true), 'UNIQUE constraint failed: programs.active');
    testDb.db
      .update(schema.programs)
      .set({ active: false })
      .where(eq(schema.programs.id, 'p1'))
      .run();
    testDb.db
      .update(schema.programs)
      .set({ active: true })
      .where(eq(schema.programs.id, 'p2'))
      .run();
    expect(countRows('programs')).toBe(3);
  });
});

describe('days', () => {
  it('reject a repeated day id', () => {
    addProgram('p1');
    addProgram('p2');
    addDay('d1', 'p1');
    expectViolation(() => addDay('d1', 'p1', 1), 'UNIQUE constraint failed: days.id');
    expectViolation(() => addDay('d1', 'p2'), 'UNIQUE constraint failed: days.id');
  });

  it('reject a weekday outside 1 to 7 and a negative position', () => {
    addProgram('p1');
    const add = (id: string, position: number, weekday: number | null) =>
      testDb.db
        .insert(schema.days)
        .values({ id, programId: 'p1', name: id, position, weekday })
        .run();
    expectViolation(() => add('d0', 0, 0), 'CHECK constraint failed: days_weekday_check');
    expectViolation(() => add('d8', 0, 8), 'CHECK constraint failed: days_weekday_check');
    expectViolation(() => add('dn', -1, null), 'CHECK constraint failed: days_position_check');
    add('d1', 0, 1);
    add('d7', 1, 7);
    add('dz', 2, null);
    expect(countRows('days')).toBe(3);
  });
});

describe('exercise checks', () => {
  it('reject ids that do not start with a lowercase letter', () => {
    for (const id of ['1abc', 'Abc', '']) {
      expectViolation(() => addExercise(id), 'CHECK constraint failed: exercises_id_check');
    }
    addExercise('a1');
    expect(countRows('exercises')).toBe(1);
  });

  it('reject values outside the allowed lists and a negative increment', () => {
    expectViolation(
      () => addExercise('x1', { primaryGroup: 'nope' as never }),
      'CHECK constraint failed: exercises_primary_group_check',
    );
    expectViolation(
      () => addExercise('x2', { equipment: 'nope' as never }),
      'CHECK constraint failed: exercises_equipment_check',
    );
    expectViolation(
      () => addExercise('x3', { unit: 'nope' as never }),
      'CHECK constraint failed: exercises_unit_check',
    );
    expectViolation(
      () => addExercise('x4', { increment: -0.5 }),
      'CHECK constraint failed: exercises_increment_check',
    );
    addExercise('x5', { increment: 0 });
    expect(countRows('exercises')).toBe(1);
  });
});

describe('block checks', () => {
  beforeEach(() => addProgram('p1'));

  it('reject 0 weeks and a deload week that is not inside the block', () => {
    expectViolation(
      () => addBlock('b1', 'p1', { weeks: 0, deloadWeek: null, rirByWeek: [] }),
      'CHECK constraint failed: blocks_weeks_check',
    );
    expectViolation(
      () => addBlock('b2', 'p1', { weeks: 4, deloadWeek: 4 }),
      'CHECK constraint failed: blocks_deload_week_check',
    );
    expectViolation(
      () => addBlock('b3', 'p1', { weeks: 4, deloadWeek: -1 }),
      'CHECK constraint failed: blocks_deload_week_check',
    );
  });

  it('accept a null deload week and up to 52 weeks', () => {
    addBlock('b4', 'p1', { deloadWeek: null });
    addBlock('b5', 'p1', { weeks: 52, deloadWeek: 51 });
    expectViolation(
      () => addBlock('b6', 'p1', { weeks: 53, deloadWeek: null }),
      'CHECK constraint failed: blocks_weeks_check',
    );
    expect(countRows('blocks')).toBe(2);
  });
});

describe('slot checks', () => {
  beforeEach(() => {
    addExercise('sq');
    addProgram('p1');
    addDay('d1', 'p1');
  });

  it('reject an invalid mode and a rep_max below rep_min', () => {
    expectViolation(
      () => addSlot('s1', 'd1', 'sq', { mode: 'nope' as never }),
      'CHECK constraint failed: slots_mode_check',
    );
    expectViolation(
      () => addSlot('s2', 'd1', 'sq', { repMin: 10, repMax: 8 }),
      'CHECK constraint failed: slots_rep_max_check',
    );
    addSlot('s3', 'd1', 'sq', { repMin: 8, repMax: 8 });
    expect(countRows('slots')).toBe(1);
  });

  it('reject a warmup level that does not exist', () => {
    expectViolation(
      () => addSlot('s1', 'd1', 'sq', { warmup: 'nope' as never }),
      'CHECK constraint failed: slots_warmup_check',
    );
  });

  it('reject a negative position, a rep_min below 1 and a negative increment', () => {
    expectViolation(
      () => addSlot('s1', 'd1', 'sq', { position: -1 }),
      'CHECK constraint failed: slots_position_check',
    );
    expectViolation(
      () => addSlot('s2', 'd1', 'sq', { repMin: 0, repMax: 5 }),
      'CHECK constraint failed: slots_rep_min_check',
    );
    expectViolation(
      () => addSlot('s3', 'd1', 'sq', { increment: -1 }),
      'CHECK constraint failed: slots_increment_check',
    );
    addSlot('s4', 'd1', 'sq', { increment: 0 });
    addSlot('s5', 'd1', 'sq', { increment: null });
    expect(countRows('slots')).toBe(2);
  });

  it('limit sets to 1 through 20', () => {
    expectViolation(
      () => addSlot('s0', 'd1', 'sq', { sets: 0 }),
      'CHECK constraint failed: slots_sets_check',
    );
    expectViolation(
      () => addSlot('s21', 'd1', 'sq', { sets: 21 }),
      'CHECK constraint failed: slots_sets_check',
    );
    addSlot('s1', 'd1', 'sq', { sets: 1 });
    addSlot('s20', 'd1', 'sq', { sets: 20 });
    expect(countRows('slots')).toBe(2);
  });

  it('limit rest to 0 through 900 seconds and require it', () => {
    expectViolation(
      () => addSlot('s901', 'd1', 'sq', { restSeconds: 901 }),
      'CHECK constraint failed: slots_rest_seconds_check',
    );
    expectViolation(
      () => addSlot('sn', 'd1', 'sq', { restSeconds: null as never }),
      'NOT NULL constraint failed: slots.rest_seconds',
    );
    addSlot('s0', 'd1', 'sq', { restSeconds: 0 });
    addSlot('s900', 'd1', 'sq', { restSeconds: 900 });
    expect(countRows('slots')).toBe(2);
  });

  it('default to automatic deload on and no offset', () => {
    addSlot('s1', 'd1', 'sq');
    const slot = testDb.db.select().from(schema.slots).get();
    expect(slot).toMatchObject({ autoDeload: true, offsetKg: 0, weeks: '', warmup: 'none' });
  });
});

describe('goal checks', () => {
  it('reject a type that does not exist', () => {
    expectViolation(
      () =>
        testDb.db
          .insert(schema.goals)
          .values({ id: 'g1', type: 'weight' as never, createdAt: NOW })
          .run(),
      'CHECK constraint failed: goals_type_check',
    );
  });

  describe('of type strength', () => {
    beforeEach(() => addExercise('sq'));

    const valid = { exerciseId: 'sq', kg: 100, reps: 5 };

    function addGoal(
      id: string,
      type: (typeof schema.goals.$inferInsert)['type'],
      overrides: Partial<typeof schema.goals.$inferInsert> = {},
    ) {
      testDb.db
        .insert(schema.goals)
        .values({ id, type, createdAt: NOW, ...overrides })
        .run();
    }

    it.each([
      ['kg', { kg: null }],
      ['reps', { reps: null }],
      ['exercise_id', { exerciseId: null }],
      ['a kg of 0', { kg: 0 }],
      ['reps of 0', { reps: 0 }],
    ])('reject a goal with null or zero %s', (_label, overrides) => {
      expectViolation(
        () => addGoal('g1', 'strength', { ...valid, ...overrides }),
        'CHECK constraint failed: goals_strength_check',
      );
    });

    it('accept a complete goal', () => {
      addGoal('g1', 'strength', valid);
      expect(countRows('goals')).toBe(1);
    });

    it.each(['reps', 'frequency', 'bodyweight'] as const)(
      'is not required for %s goals, which can leave everything null',
      (type) => {
        addGoal('g1', type);
        expect(countRows('goals')).toBe(1);
      },
    );
  });
});
