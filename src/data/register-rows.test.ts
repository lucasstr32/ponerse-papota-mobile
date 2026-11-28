import {
  assert,
  asyncProperty,
  boolean,
  constant,
  constantFrom,
  date as dateArb,
  integer,
  oneof,
  option,
  record,
  stringMatching,
  type Arbitrary,
} from 'fast-check';

import {
  ADJUSTMENT_RULES,
  LINEAR_OUTCOMES,
  MEASURE_UNITS,
  PROGRESSION_MODES,
  SET_TYPES,
} from '@/data/enums';
import { adjustmentLogRow, entryRow, setLogRow, sessionRow } from '@/data/rows';
import * as schema from '@/data/schema';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { formatWithOffset } from '@/data/time';
import type { EngineInfo } from '@/domain/types';

const NOW = '2026-11-28T10:00:00.000-03:00';

const text = stringMatching(/^[A-Za-z0-9 ]{1,20}$/);
const idArb = stringMatching(/^[a-z][a-z0-9-]{0,15}$/);
const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const nullable = <T>(arb: Arbitrary<T>) => option(arb, { nil: null });

// An explicit offset, so the arbitrary does not depend on the time zone of the machine.
const isoArb = dateArb({
  min: new Date('2000-01-01T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
}).chain((date) =>
  integer({ min: -720, max: 840 }).map((offset) => formatWithOffset(date, offset)),
);

const engineInfoArb: Arbitrary<EngineInfo> = oneof(
  constant<EngineInfo>({ mode: 'range' }),
  constant<EngineInfo>({ mode: 'free' }),
  record(
    {
      mode: constant('linear' as const),
      fails: integer({ min: 0, max: 50 }),
      lastOutcome: nullable(constantFrom(...LINEAR_OUTCOMES)),
    },
    { noNullPrototype: true },
  ),
  record(
    {
      mode: constant('wave' as const),
      cycle: integer({ min: 0, max: 20 }),
      week: integer({ min: 0, max: 20 }),
      weeksCount: integer({ min: 0, max: 20 }),
      deload: boolean(),
      invalidWeeks: boolean(),
    },
    { noNullPrototype: true },
  ),
);

const blockWeekArb = oneof(
  constant({ blockId: null, blockWeek: null, blockWeekDeload: null }),
  record({
    blockId: idArb,
    blockWeek: integer({ min: 0, max: 51 }),
    blockWeekDeload: boolean(),
  }),
);

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(() => {
  testDb.close();
});

function reset(): void {
  for (const table of ['adjustment_logs', 'set_logs', 'entries', 'sessions', 'exercises']) {
    testDb.sqlite.run(`DELETE FROM ${table}`);
  }
  testDb.sqlite.run(
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('ex1', 'ex1', 'chest', 'barbell', 2.5)",
  );
}

function addSession(): void {
  testDb.sqlite.run(
    `INSERT INTO sessions (id, created_at, date, program_id, day_id, day_name, start_at) VALUES ('se1', '${NOW}', '${NOW}', 'p1', 'd1', 'd1', '${NOW}')`,
  );
}

function addEntry(): void {
  addSession();
  testDb.sqlite.run(
    `INSERT INTO entries (id, session_id, exercise_id, exercise_name, mode, rest_seconds, unit, increment, engine_info, position) VALUES ('en1', 'se1', 'ex1', 'ex1', 'range', 90, 'reps', 2.5, '{"mode":"range"}', 0)`,
  );
}

describe('round trip through the database', () => {
  it('sessions', async () => {
    const arb = blockWeekArb.chain((week) =>
      record({
        id: idArb,
        createdAt: isoArb,
        date: isoArb,
        programId: idArb,
        blockId: constant(week.blockId),
        blockWeek: constant(week.blockWeek),
        blockWeekDeload: constant(week.blockWeekDeload),
        dayId: idArb,
        dayName: text,
        finished: boolean(),
        startAt: isoArb,
        endAt: nullable(isoArb),
        note: text,
        srpe: nullable(integer({ min: 1, max: 10 })),
      }),
    );
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        testDb.db.insert(schema.sessions).values(row).run();
        expect(sessionRow.parse(testDb.db.select().from(schema.sessions).get())).toEqual(row);
      }),
    );
  });

  it('entries', async () => {
    const arb = record({
      id: idArb,
      sessionId: constant('se1'),
      slotUid: nullable(idArb),
      exerciseId: constant('ex1'),
      replacesSlotUid: nullable(idArb),
      exerciseName: text,
      mode: constantFrom(...PROGRESSION_MODES),
      restSeconds: integer({ min: 0, max: 900 }),
      note: text,
      unit: constantFrom(...MEASURE_UNITS),
      increment: cents(0, 5000),
      engineInfo: engineInfoArb,
      position: integer({ min: 0, max: 20 }),
    });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        addSession();
        testDb.db.insert(schema.entries).values(row).run();
        expect(entryRow.parse(testDb.db.select().from(schema.entries).get())).toEqual(row);
      }),
    );
  });

  it('set_logs', async () => {
    const arb = record({
      id: idArb,
      entryId: constant('en1'),
      position: integer({ min: 0, max: 20 }),
      type: constantFrom(...SET_TYPES),
      targetKg: nullable(cents(-20000, 100000)),
      targetReps: text,
      kg: nullable(cents(-20000, 100000)),
      reps: nullable(integer({ min: 0, max: 999 })),
      rir: nullable(integer({ min: 0, max: 5 })),
      done: boolean(),
      failed: boolean(),
      isPr: boolean(),
      completedAt: nullable(isoArb),
      videoUri: nullable(text),
    });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        addEntry();
        testDb.db.insert(schema.setLogs).values(row).run();
        expect(setLogRow.parse(testDb.db.select().from(schema.setLogs).get())).toEqual(row);
      }),
    );
  });

  it('adjustment_logs', async () => {
    const arb = record({
      id: idArb,
      slotUid: idArb,
      sessionId: constant('se1'),
      date: isoArb,
      rule: constantFrom(...ADJUSTMENT_RULES),
      offsetBefore: cents(-20000, 100000),
      offsetAfter: cents(-20000, 100000),
      accepted: boolean(),
    });
    await assert(
      asyncProperty(arb, async (row) => {
        reset();
        addSession();
        testDb.db.insert(schema.adjustmentLogs).values(row).run();
        expect(
          adjustmentLogRow.parse(testDb.db.select().from(schema.adjustmentLogs).get()),
        ).toEqual(row);
      }),
    );
  });
});

describe('rejections', () => {
  const session = {
    id: 'se1',
    createdAt: NOW,
    date: NOW,
    programId: 'p1',
    blockId: 'b1',
    blockWeek: 2,
    blockWeekDeload: false,
    dayId: 'd1',
    dayName: 'Day 1',
    finished: true,
    startAt: NOW,
    endAt: null,
    note: '',
    srpe: null,
  };
  const entry = {
    id: 'en1',
    sessionId: 'se1',
    slotUid: 's1',
    exerciseId: 'sq',
    replacesSlotUid: null,
    exerciseName: 'Squat',
    mode: 'range' as const,
    restSeconds: 90,
    note: '',
    unit: 'reps' as const,
    increment: 2.5,
    engineInfo: { mode: 'range' as const },
    position: 0,
  };
  const set = {
    id: 'st1',
    entryId: 'en1',
    position: 0,
    type: 'work' as const,
    targetKg: 100,
    targetReps: '8',
    kg: 100,
    reps: 8,
    rir: 2,
    done: true,
    failed: false,
    isPr: false,
    completedAt: NOW,
    videoUri: null,
  };
  const adjustment = {
    id: 'a1',
    slotUid: 's1',
    sessionId: 'se1',
    date: NOW,
    rule: 'up' as const,
    offsetBefore: 0,
    offsetAfter: 2.5,
    accepted: true,
  };

  it('accepts the valid rows used as a base', () => {
    expect(sessionRow.safeParse(session).success).toBe(true);
    expect(entryRow.safeParse(entry).success).toBe(true);
    expect(setLogRow.safeParse(set).success).toBe(true);
    expect(adjustmentLogRow.safeParse(adjustment).success).toBe(true);
  });

  it('rejects dates with Z', () => {
    const utc = '2026-11-28T10:00:00.000Z';
    expect(sessionRow.safeParse({ ...session, date: utc }).success).toBe(false);
    expect(sessionRow.safeParse({ ...session, createdAt: utc }).success).toBe(false);
    expect(sessionRow.safeParse({ ...session, startAt: utc }).success).toBe(false);
    expect(sessionRow.safeParse({ ...session, endAt: utc }).success).toBe(false);
    expect(setLogRow.safeParse({ ...set, completedAt: utc }).success).toBe(false);
    expect(adjustmentLogRow.safeParse({ ...adjustment, date: utc }).success).toBe(false);
  });

  it('rejects a block week without its deload flag, and the other way round', () => {
    expect(sessionRow.safeParse({ ...session, blockWeekDeload: null }).success).toBe(false);
    expect(
      sessionRow.safeParse({ ...session, blockId: null, blockWeek: null, blockWeekDeload: true })
        .success,
    ).toBe(false);
  });

  it('rejects a block week without a block, and the other way round', () => {
    expect(sessionRow.safeParse({ ...session, blockId: null }).success).toBe(false);
    expect(
      sessionRow.safeParse({ ...session, blockWeek: null, blockWeekDeload: null }).success,
    ).toBe(false);
  });

  it('rejects a block week that is negative, fractional or beyond 51', () => {
    for (const blockWeek of [-1, 2.5, 52]) {
      expect(sessionRow.safeParse({ ...session, blockWeek }).success).toBe(false);
    }
  });

  it('rejects a session effort of 0', () => {
    expect(sessionRow.safeParse({ ...session, srpe: 0 }).success).toBe(false);
  });

  it('rejects a set with an RIR of 6, negative reps or more than 2 decimals of kg', () => {
    expect(setLogRow.safeParse({ ...set, rir: 6 }).success).toBe(false);
    expect(setLogRow.safeParse({ ...set, reps: -1 }).success).toBe(false);
    expect(setLogRow.safeParse({ ...set, kg: 82.505 }).success).toBe(false);
    expect(setLogRow.safeParse({ ...set, targetKg: 82.505 }).success).toBe(false);
  });

  it('accepts a set with no kg', () => {
    expect(setLogRow.safeParse({ ...set, kg: null, targetKg: null }).success).toBe(true);
  });

  it('rejects an engine info with an unknown mode or a wave without a cycle', () => {
    expect(entryRow.safeParse({ ...entry, engineInfo: { mode: 'x' } }).success).toBe(false);
    expect(
      entryRow.safeParse({
        ...entry,
        engineInfo: { mode: 'wave', week: 0, weeksCount: 4, deload: false, invalidWeeks: false },
      }).success,
    ).toBe(false);
  });

  it('rejects an empty exercise name', () => {
    expect(entryRow.safeParse({ ...entry, exerciseName: '' }).success).toBe(false);
  });
});
