import { eq } from 'drizzle-orm';

import * as schema from '@/data/schema';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

const NOW = '2026-11-28T10:00:00.000-03:00';
const FK_FAILED = 'FOREIGN KEY constraint failed';

let testDb: TestDatabase;
let clock = 0;

/** A distinct instant per call, so `created_at` never collides by accident. */
function tick(): string {
  clock += 1;
  return `2026-11-28T10:00:${String(Math.floor(clock / 1000)).padStart(2, '0')}.${String(clock % 1000).padStart(3, '0')}-03:00`;
}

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

function addSession(id: string, overrides: Partial<typeof schema.sessions.$inferInsert> = {}) {
  const at = tick();
  testDb.db
    .insert(schema.sessions)
    .values({
      id,
      createdAt: at,
      date: at,
      programId: 'p1',
      dayId: 'd1',
      dayName: 'Day 1',
      startAt: at,
      ...overrides,
    })
    .run();
}

function addEntry(
  id: string,
  sessionId: string,
  exerciseId: string,
  overrides: Partial<typeof schema.entries.$inferInsert> = {},
) {
  testDb.db
    .insert(schema.entries)
    .values({
      id,
      sessionId,
      exerciseId,
      exerciseName: exerciseId,
      mode: 'range',
      restSeconds: 90,
      unit: 'reps',
      increment: 2.5,
      engineInfo: { mode: 'range' },
      position: 0,
      ...overrides,
    })
    .run();
}

function addSet(
  id: string,
  entryId: string,
  overrides: Partial<typeof schema.setLogs.$inferInsert> = {},
) {
  testDb.db
    .insert(schema.setLogs)
    .values({ id, entryId, position: 0, type: 'work', targetReps: '8-12', ...overrides })
    .run();
}

function addAdjustment(
  id: string,
  sessionId: string,
  overrides: Partial<typeof schema.adjustmentLogs.$inferInsert> = {},
) {
  testDb.db
    .insert(schema.adjustmentLogs)
    .values({
      id,
      slotUid: 's1',
      sessionId,
      date: NOW,
      rule: 'up',
      offsetBefore: 0,
      offsetAfter: 2.5,
      accepted: true,
      ...overrides,
    })
    .run();
}

/** SQLite names the broken rule in its message, so each case pins the exact constraint. */
function expectViolation(fn: () => unknown, message: string) {
  expect(fn).toThrow(message);
}

function count(table: string) {
  return Number(testDb.sqlite.exec(`SELECT count(*) FROM ${table}`)[0]?.values[0]?.[0]);
}

/** A session with one entry, one set and one adjustment. */
function addFullSession(id: string, exerciseId: string) {
  addSession(id);
  addEntry(`${id}-e`, id, exerciseId, { slotUid: 's1' });
  addSet(`${id}-st`, `${id}-e`);
  addAdjustment(`${id}-a`, id);
}

beforeEach(async () => {
  testDb = await createTestDatabase();
  addExercise('sq');
  addExercise('bp');
});

afterEach(() => {
  testDb.close();
});

describe('history of exercises', () => {
  it('does not delete an exercise used in an entry, and archives it instead', () => {
    addSession('se1');
    addEntry('en1', 'se1', 'sq');
    expectViolation(
      () => testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run(),
      FK_FAILED,
    );
    testDb.db
      .update(schema.exercises)
      .set({ archived: true })
      .where(eq(schema.exercises.id, 'sq'))
      .run();
    expect(testDb.db.select().from(schema.entries).all()).toHaveLength(1);
    expect(
      testDb.db.select().from(schema.exercises).where(eq(schema.exercises.id, 'sq')).get(),
    ).toMatchObject({
      archived: true,
    });
  });

  it('does not delete an exercise that stood in for another one', () => {
    addSession('se1');
    addEntry('en1', 'se1', 'bp', { slotUid: 's1', replacesSlotUid: 's1' });
    expectViolation(
      () => testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'bp')).run(),
      FK_FAILED,
    );
  });

  it('lets the exercise go once its session is deleted', () => {
    addSession('se1');
    addEntry('en1', 'se1', 'sq');
    testDb.db.delete(schema.sessions).where(eq(schema.sessions.id, 'se1')).run();
    testDb.db.delete(schema.exercises).where(eq(schema.exercises.id, 'sq')).run();
    expect(count('exercises')).toBe(1);
  });
});

describe('the log does not depend on the plan', () => {
  function planned() {
    testDb.db.insert(schema.programs).values({ id: 'p1', name: 'p1', createdAt: NOW }).run();
    testDb.db
      .insert(schema.blocks)
      .values({
        id: 'b1',
        programId: 'p1',
        name: 'b1',
        rirByWeek: ['3', '2', '1', '5'],
        startAt: NOW,
      })
      .run();
    testDb.db
      .insert(schema.days)
      .values({ id: 'd1', programId: 'p1', name: 'd1', position: 0 })
      .run();
    testDb.db
      .insert(schema.slots)
      .values({
        uid: 's1',
        dayId: 'd1',
        exerciseId: 'sq',
        position: 0,
        mode: 'range',
        sets: 3,
        repMin: 8,
        repMax: 12,
        restSeconds: 90,
      })
      .run();
    addSession('se1', { blockId: 'b1', blockWeek: 2, blockWeekDeload: false });
    addEntry('en1', 'se1', 'sq', { slotUid: 's1' });
    addSet('st1', 'en1');
    addAdjustment('a1', 'se1');
  }

  it('keeps the session, entries and sets when the slot, day, block or program goes', () => {
    planned();
    const before = testDb.db.select().from(schema.sessions).get();
    testDb.db.delete(schema.slots).where(eq(schema.slots.uid, 's1')).run();
    testDb.db.delete(schema.days).where(eq(schema.days.id, 'd1')).run();
    testDb.db.delete(schema.blocks).where(eq(schema.blocks.id, 'b1')).run();
    testDb.db.delete(schema.programs).where(eq(schema.programs.id, 'p1')).run();

    expect(testDb.db.select().from(schema.sessions).get()).toEqual(before);
    expect(count('entries')).toBe(1);
    expect(count('set_logs')).toBe(1);
    expect(count('adjustment_logs')).toBe(1);
    expect(testDb.db.select().from(schema.entries).get()?.slotUid).toBe('s1');
    expect(before).toMatchObject({ programId: 'p1', blockId: 'b1', dayId: 'd1' });
    expect(testDb.sqlite.exec('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('accepts ids that point to nothing', () => {
    addSession('se1', {
      programId: 'nope',
      dayId: 'nope',
      blockId: 'nope',
      blockWeek: 0,
      blockWeekDeload: false,
    });
    addEntry('en1', 'se1', 'sq', { slotUid: 'nope' });
    addAdjustment('a1', 'se1', { slotUid: 'nope' });
    expect(count('sessions')).toBe(1);
    expect(count('adjustment_logs')).toBe(1);
  });

  it('accepts an added entry with no slot and a replacement with another exercise', () => {
    addSession('se1');
    addEntry('added', 'se1', 'bp', { slotUid: null, position: 0 });
    addEntry('replaced', 'se1', 'bp', { slotUid: 's1', replacesSlotUid: 's1', position: 1 });
    expect(testDb.db.select().from(schema.entries).all()).toHaveLength(2);
  });

  it('accepts a set with no target and no logged weight', () => {
    addSession('se1');
    addEntry('en1', 'se1', 'sq');
    addSet('st1', 'en1', { targetKg: null, kg: null });
    expect(testDb.db.select().from(schema.setLogs).get()).toMatchObject({
      targetKg: null,
      kg: null,
    });
  });
});

describe('cascades', () => {
  it('deleting a session deletes its entries, sets and adjustments, and only those', () => {
    addFullSession('one', 'sq');
    addFullSession('two', 'sq');
    testDb.db.delete(schema.sessions).where(eq(schema.sessions.id, 'one')).run();
    expect(count('sessions')).toBe(1);
    expect(count('entries')).toBe(1);
    expect(count('set_logs')).toBe(1);
    expect(count('adjustment_logs')).toBe(1);
    expect(testDb.db.select().from(schema.entries).get()?.id).toBe('two-e');
  });

  it('deleting an entry deletes only its sets', () => {
    addSession('se1');
    addEntry('en1', 'se1', 'sq', { position: 0 });
    addEntry('en2', 'se1', 'bp', { position: 1 });
    addSet('st1', 'en1');
    addSet('st2', 'en2');
    testDb.db.delete(schema.entries).where(eq(schema.entries.id, 'en1')).run();
    expect(
      testDb.db
        .select()
        .from(schema.setLogs)
        .all()
        .map((row) => row.id),
    ).toEqual(['st2']);
    expect(count('sessions')).toBe(1);
    expect(count('adjustment_logs')).toBe(0);
  });
});

describe('unique and check rules', () => {
  it('rejects a repeated created_at', () => {
    addSession('se1', { createdAt: NOW });
    expectViolation(
      () => addSession('se2', { createdAt: NOW }),
      'UNIQUE constraint failed: sessions.created_at',
    );
  });

  it('checks the block week', () => {
    addSession('zero', { blockId: 'b1', blockWeek: 0, blockWeekDeload: false });
    addSession('none');
    expectViolation(
      () => addSession('neg', { blockId: 'b1', blockWeek: -1, blockWeekDeload: false }),
      'CHECK constraint failed: sessions_block_week_check',
    );
  });

  it('requires the week and its deload flag to be both set or both null', () => {
    expectViolation(
      () => addSession('a', { blockId: 'b1', blockWeek: 1, blockWeekDeload: null }),
      'CHECK constraint failed: sessions_block_week_deload_check',
    );
    expectViolation(
      () => addSession('b', { blockId: 'b1', blockWeek: null, blockWeekDeload: true }),
      'CHECK constraint failed: sessions_block_week_deload_check',
    );
  });

  it('requires the block id and the week to be both set or both null', () => {
    expectViolation(
      () => addSession('a', { blockId: null, blockWeek: 1, blockWeekDeload: false }),
      'CHECK constraint failed: sessions_block_id_check',
    );
    expectViolation(
      () => addSession('b', { blockId: 'b1', blockWeek: null, blockWeekDeload: null }),
      'CHECK constraint failed: sessions_block_id_check',
    );
  });

  it('checks the session effort', () => {
    addSession('lo', { srpe: 1 });
    addSession('hi', { srpe: 10 });
    for (const srpe of [0, 11]) {
      expectViolation(
        () => addSession(`bad${srpe}`, { srpe }),
        'CHECK constraint failed: sessions_srpe_check',
      );
    }
  });

  describe('entries', () => {
    beforeEach(() => addSession('se1'));

    it('checks position, mode, unit, rest and increment', () => {
      addEntry('edge', 'se1', 'sq', { position: 0, restSeconds: 900, increment: 0 });
      expectViolation(
        () => addEntry('a', 'se1', 'sq', { position: -1 }),
        'CHECK constraint failed: entries_position_check',
      );
      expectViolation(
        () => addEntry('b', 'se1', 'sq', { mode: 'x' as 'range' }),
        'CHECK constraint failed: entries_mode_check',
      );
      expectViolation(
        () => addEntry('c', 'se1', 'sq', { unit: 'x' as 'reps' }),
        'CHECK constraint failed: entries_unit_check',
      );
      expectViolation(
        () => addEntry('d', 'se1', 'sq', { restSeconds: 901 }),
        'CHECK constraint failed: entries_rest_seconds_check',
      );
      expectViolation(
        () => addEntry('e', 'se1', 'sq', { increment: -1 }),
        'CHECK constraint failed: entries_increment_check',
      );
    });
  });

  describe('set logs', () => {
    beforeEach(() => {
      addSession('se1');
      addEntry('en1', 'se1', 'sq');
    });

    it('checks position and type', () => {
      expectViolation(
        () => addSet('a', 'en1', { position: -1 }),
        'CHECK constraint failed: set_logs_position_check',
      );
      expectViolation(
        () => addSet('b', 'en1', { type: 'x' as 'work' }),
        'CHECK constraint failed: set_logs_type_check',
      );
    });

    it('checks the logged reps', () => {
      addSet('zero', 'en1', { reps: 0 });
      addSet('top', 'en1', { reps: 999 });
      for (const reps of [-1, 1000]) {
        expectViolation(
          () => addSet(`bad${reps}`, 'en1', { reps }),
          'CHECK constraint failed: set_logs_reps_check',
        );
      }
    });

    it('checks the RIR', () => {
      addSet('lo', 'en1', { rir: 0 });
      addSet('hi', 'en1', { rir: 5 });
      addSet('none', 'en1', { rir: null });
      for (const rir of [-1, 6]) {
        expectViolation(
          () => addSet(`bad${rir}`, 'en1', { rir }),
          'CHECK constraint failed: set_logs_rir_check',
        );
      }
    });
  });

  it('checks the adjustment rule', () => {
    addSession('se1');
    for (const rule of ['up', 'hold', 'down'] as const)
      addAdjustment(`ok-${rule}`, 'se1', { rule });
    expectViolation(
      () => addAdjustment('bad', 'se1', { rule: 'x' as 'up' }),
      'CHECK constraint failed: adjustment_logs_rule_check',
    );
  });
});
