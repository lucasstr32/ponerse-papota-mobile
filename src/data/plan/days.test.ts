import { eq } from 'drizzle-orm';

import { addDay, deleteDay, duplicateDay, moveDay, renameDay } from '@/data/plan/days';
import { counterIds, planDb, type PlanDatabase } from '@/data/plan/plan.fixtures';
import { readProgramPlan } from '@/data/plan/read';
import { days, exercises, slots } from '@/data/schema';
import { dumpTables } from '@/data/test-db.fixtures';
import { MAX_ROUTINE_DAYS, MAX_ROUTINE_SLOTS } from '@/data/validation';

let fixture: PlanDatabase;
let db: PlanDatabase['testDb']['db'];

beforeEach(async () => {
  fixture = await planDb();
  db = fixture.testDb.db;
});

afterEach(() => {
  fixture.testDb.close();
});

const plan = () => readProgramPlan(db, fixture.programId)!;
const names = () => plan().days.map((day) => day.name);
const positions = () => plan().days.map((day) => day.position);

/** Adds `count` slots to a day, copied from its first slot, straight into the table. */
function fillSlots(dayId: string, count: number): void {
  const [model] = db.select().from(slots).where(eq(slots.dayId, dayId)).all();
  const existing = db.select().from(slots).where(eq(slots.dayId, dayId)).all().length;
  for (let i = 0; i < count; i++) {
    db.insert(slots)
      .values({ ...model!, uid: `fill-${dayId}-${i}`, position: existing + i })
      .run();
  }
}

describe('addDay', () => {
  it('adds a day at the end', () => {
    const { dayId } = addDay(
      db,
      fixture.programId,
      { name: ' Brazos ', weekday: 6 },
      { newId: counterIds('n') },
    );
    expect(names()).toEqual(['Pierna A', 'Torso A', 'Pierna B', 'Torso B', 'Brazos']);
    expect(positions()).toEqual([0, 1, 2, 3, 4]);
    expect(plan().days[4]).toMatchObject({ id: dayId, weekday: 6, slots: [] });
  });

  it('holds 30 days and refuses the 31st', () => {
    const newId = counterIds('n');
    for (let i = plan().days.length; i < MAX_ROUTINE_DAYS; i++) {
      addDay(db, fixture.programId, { name: `D${i}`, weekday: null }, { newId });
    }
    expect(plan().days).toHaveLength(MAX_ROUTINE_DAYS);
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() =>
      addDay(db, fixture.programId, { name: 'Uno más', weekday: null }, { newId }),
    ).toThrow(expect.objectContaining({ code: 'tooManyDays' }));
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });

  it('is invalid or notFound without writing', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    const options = { newId: counterIds('n') };
    expect(() => addDay(db, fixture.programId, { name: '', weekday: null }, options)).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(() => addDay(db, 'nope', { name: 'x', weekday: null }, options)).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('renameDay', () => {
  it('changes the name and the weekday', () => {
    const id = plan().days[1]!.id;
    renameDay(db, id, { name: ' Empuje ', weekday: 3 });
    expect(plan().days[1]).toMatchObject({ name: 'Empuje', weekday: 3 });
    expect(() => renameDay(db, 'nope', { name: 'x', weekday: null })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
  });
});

describe('moveDay', () => {
  it('moves a day and keeps the positions contiguous', () => {
    const [a, b, c, d] = plan().days.map((day) => day.id);
    moveDay(db, d!, 0);
    expect(plan().days.map((day) => day.id)).toEqual([d, a, b, c]);
    moveDay(db, d!, 2);
    expect(plan().days.map((day) => day.id)).toEqual([a, b, d, c]);
    expect(positions()).toEqual([0, 1, 2, 3]);
  });

  it('is invalid out of bounds and notFound for an unknown day', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() => moveDay(db, plan().days[0]!.id, 4)).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(() => moveDay(db, 'nope', 0)).toThrow(expect.objectContaining({ code: 'notFound' }));
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('duplicateDay', () => {
  it('goes right after the original with new ids, no weekday, no offset and no reset', () => {
    const original = plan().days[0]!;
    db.update(slots)
      .set({ offsetKg: 7.5, resetAt: '2026-11-20T09:00:00.000-03:00' })
      .where(eq(slots.dayId, original.id))
      .run();
    const { dayId } = duplicateDay(db, original.id, {
      name: 'Pierna A (copia)',
      newId: counterIds('n'),
    });

    expect(names()).toEqual(['Pierna A', 'Pierna A (copia)', 'Torso A', 'Pierna B', 'Torso B']);
    expect(positions()).toEqual([0, 1, 2, 3, 4]);
    const copy = plan().days[1]!;
    const first = plan().days[0]!;
    expect(copy).toMatchObject({ id: dayId, weekday: null });
    expect(copy.slots).toHaveLength(first.slots.length);
    expect(copy.slots.map((s) => s.position)).toEqual(copy.slots.map((_, i) => i));
    const originalUids = new Set(first.slots.map((s) => s.uid));
    for (const [i, slot] of copy.slots.entries()) {
      expect(originalUids.has(slot.uid)).toBe(false);
      expect(slot).toMatchObject({ offsetKg: 0, resetAt: null, dayId });
      const { uid: _u, dayId: _d, offsetKg: _o, resetAt: _r, ...rest } = slot;
      const { uid: _u2, dayId: _d2, offsetKg: _o2, resetAt: _r2, ...base } = first.slots[i]!;
      expect(rest).toEqual(base);
    }
    expect(first.slots.every((s) => s.offsetKg === 7.5)).toBe(true);
  });

  it('copies a day that uses an archived exercise', () => {
    const original = plan().days[0]!;
    db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'sq')).run();
    const { dayId } = duplicateDay(db, original.id, { name: 'Copia', newId: counterIds('n') });
    const copy = plan().days.find((day) => day.id === dayId)!;
    expect(copy.slots.map((slot) => slot.exerciseId)).toEqual(
      original.slots.map((slot) => slot.exerciseId),
    );
    expect(copy.slots.some((slot) => slot.exerciseId === 'sq')).toBe(true);
  });

  it('refuses a 31st day', () => {
    const newId = counterIds('n');
    for (let i = plan().days.length; i < MAX_ROUTINE_DAYS; i++) {
      addDay(db, fixture.programId, { name: `D${i}`, weekday: null }, { newId });
    }
    expect(() => duplicateDay(db, plan().days[0]!.id, { name: 'x', newId })).toThrow(
      expect.objectContaining({ code: 'tooManyDays' }),
    );
  });

  it('holds 300 slots and refuses a copy that passes them', () => {
    const first = plan().days[0]!;
    const total = plan().days.reduce((sum, day) => sum + day.slots.length, 0);
    fillSlots(plan().days[3]!.id, MAX_ROUTINE_SLOTS - first.slots.length - total);
    const newId = counterIds('n');
    duplicateDay(db, first.id, { name: 'Copia', newId });
    expect(plan().days.flatMap((day) => day.slots)).toHaveLength(MAX_ROUTINE_SLOTS);

    const before = dumpTables(fixture.testDb.sqlite);
    expect(() => duplicateDay(db, first.id, { name: 'Otra', newId })).toThrow(
      expect.objectContaining({ code: 'tooManySlots' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });

  it('is invalid or notFound without writing', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() =>
      duplicateDay(db, plan().days[0]!.id, { name: ' ', newId: counterIds('n') }),
    ).toThrow(expect.objectContaining({ code: 'invalid' }));
    expect(() => duplicateDay(db, 'nope', { name: 'x', newId: counterIds('n') })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('deleteDay', () => {
  it('deletes the day with its slots and closes the gap', () => {
    const [a, b, c, d] = plan().days.map((day) => day.id);
    deleteDay(db, b!);
    expect(plan().days.map((day) => day.id)).toEqual([a, c, d]);
    expect(positions()).toEqual([0, 1, 2]);
    expect(db.select().from(slots).where(eq(slots.dayId, b!)).all()).toEqual([]);
    expect(db.select().from(days).where(eq(days.id, b!)).all()).toEqual([]);
  });

  it('is notFound for an unknown day', () => {
    expect(() => deleteDay(db, 'nope')).toThrow(expect.objectContaining({ code: 'notFound' }));
  });
});

describe('with gaps in the positions', () => {
  /** The four days of the program, numbered 2, 5, 9 and 14 as a restored copy can leave them. */
  function spreadDays(): string[] {
    const ids = plan().days.map((day) => day.id);
    ids.forEach((id, i) => {
      db.update(days)
        .set({ position: [2, 5, 9, 14][i]! })
        .where(eq(days.id, id))
        .run();
    });
    return ids;
  }
  const order = () => plan().days.map((day) => day.id);

  it('addDay adds the day last and numbers the days 0..n-1', () => {
    const ids = spreadDays();
    const { dayId } = addDay(
      db,
      fixture.programId,
      { name: 'Brazos', weekday: null },
      { newId: counterIds('n') },
    );
    expect(order()).toEqual([...ids, dayId]);
    expect(positions()).toEqual([0, 1, 2, 3, 4]);
  });

  it('duplicateDay puts the copy right after the original and numbers the days 0..n-1', () => {
    const [a, b, c, d] = spreadDays();
    const { dayId } = duplicateDay(db, b!, { name: 'Copia', newId: counterIds('n') });
    expect(order()).toEqual([a, b, dayId, c, d]);
    expect(positions()).toEqual([0, 1, 2, 3, 4]);
  });

  it('moveDay moves the day and numbers the days 0..n-1', () => {
    const [a, b, c, d] = spreadDays();
    moveDay(db, d!, 0);
    expect(order()).toEqual([d, a, b, c]);
    expect(positions()).toEqual([0, 1, 2, 3]);
  });

  it('deleteDay closes the gap and numbers the days 0..n-1', () => {
    const [a, b, c, d] = spreadDays();
    deleteDay(db, b!);
    expect(order()).toEqual([a, c, d]);
    expect(positions()).toEqual([0, 1, 2]);
  });
});
