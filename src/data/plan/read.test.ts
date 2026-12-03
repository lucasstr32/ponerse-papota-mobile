import { eq } from 'drizzle-orm';

import { readProgramPlan } from '@/data/plan/read';
import { emptyPlanDb, planDb, type PlanDatabase } from '@/data/plan/plan.fixtures';
import { blocks, exercises, programs } from '@/data/schema';
import type { TestDatabase } from '@/data/test-db.fixtures';

let fixture: PlanDatabase;

beforeEach(async () => {
  fixture = await planDb();
});

afterEach(() => {
  fixture.testDb.close();
});

describe('readProgramPlan', () => {
  it('reads the starter program: block, 4 days in order and 28 slots', () => {
    const plan = readProgramPlan(fixture.testDb.db, fixture.programId)!;
    expect(plan.program.id).toBe(fixture.programId);
    expect(plan.block).toMatchObject({ name: 'Bloque 1', weeks: 4, deloadWeek: 3 });
    expect(plan.days).toHaveLength(4);
    expect(plan.days.map((day) => day.position)).toEqual([0, 1, 2, 3]);
    expect(plan.days.flatMap((day) => day.slots)).toHaveLength(28);
    for (const day of plan.days) {
      expect(day.slots.map((slot) => slot.position)).toEqual(day.slots.map((_, i) => i));
    }
    expect(plan.days.map((day) => day.name)).toEqual([
      'Pierna A',
      'Torso A',
      'Pierna B',
      'Torso B',
    ]);
    const squat = plan.days[0]!.slots.find((slot) => slot.exerciseId === 'sq')!;
    expect(squat).toMatchObject({ exerciseArchived: false });
    expect(squat.exerciseName.length).toBeGreaterThan(0);
  });

  it('flags an archived exercise', () => {
    const { db } = fixture.testDb;
    db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'sq')).run();
    const plan = readProgramPlan(db, fixture.programId)!;
    const squat = plan.days[0]!.slots.find((slot) => slot.exerciseId === 'sq')!;
    expect(squat.exerciseArchived).toBe(true);
  });

  it('gives null for a program that does not exist', () => {
    expect(readProgramPlan(fixture.testDb.db, 'nope')).toBeNull();
  });

  it('gives block null for a program with no block, and no days for one with none', () => {
    const { db } = fixture.testDb;
    db.delete(blocks).where(eq(blocks.programId, fixture.programId)).run();
    expect(readProgramPlan(db, fixture.programId)!.block).toBeNull();
  });
});

describe('readProgramPlan on a program without days', () => {
  let testDb: TestDatabase;

  beforeEach(async () => {
    testDb = await emptyPlanDb();
    testDb.db
      .insert(programs)
      .values({ id: 'p', name: 'Vacío', active: false, createdAt: '2026-12-01T09:00:00.000-03:00' })
      .run();
  });

  afterEach(() => {
    testDb.close();
  });

  it('reads it with no days', () => {
    expect(readProgramPlan(testDb.db, 'p')).toMatchObject({ block: null, days: [] });
  });
});
