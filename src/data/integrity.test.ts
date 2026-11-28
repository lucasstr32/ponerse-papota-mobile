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
    expect(() =>
      testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run(),
    ).toThrow();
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
    expect(() =>
      testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run(),
    ).toThrow();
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
    expect(() => link('a', 'a', 0)).toThrow();
  });

  it('reject a repeated pair and a repeated position', () => {
    link('a', 'b', 0);
    expect(() => link('a', 'b', 1)).toThrow();
    expect(() => link('a', 'c', 0)).toThrow();
    link('a', 'c', 1);
    expect(countRows('alternatives')).toBe(2);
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
    expect(() => addProgram('p4', true)).toThrow();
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
    expect(() => addDay('d1', 'p1', 1)).toThrow();
    expect(() => addDay('d1', 'p2')).toThrow();
  });
});

describe('block checks', () => {
  beforeEach(() => addProgram('p1'));

  it('reject 0 weeks and a deload week that is not inside the block', () => {
    expect(() => addBlock('b1', 'p1', { weeks: 0, deloadWeek: null, rirByWeek: [] })).toThrow();
    expect(() => addBlock('b2', 'p1', { weeks: 4, deloadWeek: 4 })).toThrow();
    expect(() => addBlock('b3', 'p1', { weeks: 4, deloadWeek: -1 })).toThrow();
  });

  it('accept a null deload week and up to 52 weeks', () => {
    addBlock('b4', 'p1', { deloadWeek: null });
    addBlock('b5', 'p1', { weeks: 52, deloadWeek: 51 });
    expect(() => addBlock('b6', 'p1', { weeks: 53, deloadWeek: null })).toThrow();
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
    expect(() => addSlot('s1', 'd1', 'sq', { mode: 'nope' as never })).toThrow();
    expect(() => addSlot('s2', 'd1', 'sq', { repMin: 10, repMax: 8 })).toThrow();
    addSlot('s3', 'd1', 'sq', { repMin: 8, repMax: 8 });
    expect(countRows('slots')).toBe(1);
  });

  it('default to automatic deload on and no offset', () => {
    addSlot('s1', 'd1', 'sq');
    const slot = testDb.db.select().from(schema.slots).get();
    expect(slot).toMatchObject({ autoDeload: true, offsetKg: 0, weeks: '', warmup: 'none' });
  });
});
