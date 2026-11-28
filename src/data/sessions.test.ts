import { eq } from 'drizzle-orm';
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
  record,
  stringMatching,
  tuple,
  uniqueArray,
  type Arbitrary,
} from 'fast-check';
import { ZodError } from 'zod';

import { engineInfoArb } from '@/data/arbitraries.fixtures';
import { ADJUSTMENT_RULES, MEASURE_UNITS, PROGRESSION_MODES, SET_TYPES } from '@/data/enums';
import * as schema from '@/data/schema';
import {
  adjustmentLogValues,
  sessionOrder,
  sessionRows,
  toAdjustmentLog,
  toSessionRecord,
  type EntryDetails,
  type SessionDetails,
} from '@/data/sessions';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { formatWithOffset } from '@/data/time';
import { compareByDate, exerciseSets, slotTimeline } from '@/domain/history';
import type {
  AdjustmentLog,
  EntryRecord,
  SessionRecord,
  SetRecord,
  SlotConfig,
} from '@/domain/types';

const NOW = '2026-11-28T10:00:00.000-03:00';

const text = stringMatching(/^[A-Za-z0-9 ]{1,20}$/);
const idArb = stringMatching(/^[a-z][a-z0-9-]{0,15}$/);
const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const nullable = <T>(arb: Arbitrary<T>) => option(arb, { nil: null });
const isoArb = dateArb({
  min: new Date('2000-01-01T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
}).chain((date) =>
  integer({ min: -720, max: 840 }).map((offset) => formatWithOffset(date, offset)),
);

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(() => {
  testDb.close();
});

function reset(): void {
  for (const table of [
    'adjustment_logs',
    'set_logs',
    'entries',
    'sessions',
    'slots',
    'days',
    'blocks',
    'programs',
    'exercises',
  ]) {
    testDb.sqlite.run(`DELETE FROM ${table}`);
  }
  testDb.sqlite.run(
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('ex1', 'ex1', 'chest', 'barbell', 2.5), ('ex2', 'ex2', 'back', 'barbell', 2.5)",
  );
}

/** A reordered copy: rows go into the database in an order that is not the logical one. */
function reordered<T>(items: readonly T[], keys: readonly number[]): T[] {
  return items
    .map((item, index) => ({ item, key: keys[index % keys.length] ?? 0, index }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map(({ item }) => item);
}

function save(session: SessionRecord, details: SessionDetails, keys: readonly number[] = [0]) {
  const rows = sessionRows(session, details);
  testDb.db.insert(schema.sessions).values(rows.session).run();
  for (const row of reordered(rows.entries, keys)) {
    testDb.db.insert(schema.entries).values(row).run();
  }
  for (const row of reordered(rows.sets, keys)) {
    testDb.db.insert(schema.setLogs).values(row).run();
  }
}

/** Reads a session. The rows are handed over in a shuffled order, as a query may return them. */
function load(sessionId: string, keys: readonly number[] = [0]): SessionRecord {
  const session = testDb.db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .get();
  if (!session) throw new Error('No such session');
  const entries = testDb.db
    .select()
    .from(schema.entries)
    .where(eq(schema.entries.sessionId, sessionId))
    .all();
  const entryIds = new Set(entries.map((entry) => entry.id));
  const sets = testDb.db
    .select()
    .from(schema.setLogs)
    .all()
    .filter((set) => entryIds.has(set.entryId));
  return toSessionRecord(session, reordered(entries, keys), reordered(sets, keys));
}

function issuePaths(fn: () => unknown): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof ZodError) return error.issues.map((issue) => issue.path.join('.'));
    throw error;
  }
  throw new Error('Expected a ZodError');
}

const setArb: Arbitrary<SetRecord> = record({
  type: constantFrom(...SET_TYPES),
  targetKg: nullable(cents(-20000, 100000)),
  targetReps: text,
  kg: nullable(cents(-20000, 100000)),
  reps: nullable(integer({ min: 0, max: 999 })),
  rir: nullable(integer({ min: 0, max: 5 })),
  done: boolean(),
  failed: boolean(),
});

const entryArb: Arbitrary<EntryRecord> = record({
  slotUid: nullable(idArb),
  replacesSlotUid: nullable(idArb),
  exerciseId: constantFrom('ex1', 'ex2'),
  sets: array(setArb, { maxLength: 4 }),
});

const sessionArb = (blockWeek: Arbitrary<SessionRecord['blockWeek']>): Arbitrary<SessionRecord> =>
  record({
    id: constant('se1'),
    createdAt: isoArb,
    date: isoArb,
    dayId: idArb,
    blockWeek,
    entries: array(entryArb, { maxLength: 4 }),
  });

/** What the rows hold beyond the record, for as many entries and sets as the record has. */
function detailsArb(session: SessionRecord): Arbitrary<SessionDetails> {
  const n = session.entries.length;
  const s = session.entries.reduce((total, entry) => total + entry.sets.length, 0);
  // Unique ids whose order has nothing to do with the positions, so a sort by id is not a sort
  // by position.
  return uniqueArray(idArb, { minLength: n + s, maxLength: n + s }).chain((ids) => {
    let offset = 0;
    const entries = session.entries.map((entry, index): Arbitrary<EntryDetails> => {
      const setsOffset = n + offset;
      offset += entry.sets.length;
      return record({
        exerciseName: text,
        mode: constantFrom(...PROGRESSION_MODES),
        restSeconds: integer({ min: 0, max: 900 }),
        note: text,
        unit: constantFrom(...MEASURE_UNITS),
        increment: cents(0, 5000),
        engineInfo: engineInfoArb,
        sets: tuple(
          ...entry.sets.map(() =>
            record({ isPr: boolean(), completedAt: nullable(isoArb), videoUri: nullable(text) }),
          ),
        ),
      }).map((detail) => ({
        ...detail,
        id: ids[index]!,
        sets: detail.sets.map((set, position) => ({ ...set, id: ids[setsOffset + position]! })),
      }));
    });
    return record({
      programId: idArb,
      blockId: session.blockWeek === null ? constant(null) : idArb,
      dayName: text,
      finished: boolean(),
      startAt: isoArb,
      endAt: nullable(isoArb),
      note: text,
      srpe: nullable(integer({ min: 1, max: 10 })),
      entries: tuple(...entries),
    });
  });
}

const orderKeys = array(integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 20 });

describe('the session record', () => {
  it.each([
    ['outside a block', constant(null)],
    ['inside a block', record({ week: integer({ min: 0, max: 51 }), deload: boolean() })],
  ])('survives a round trip through the database, %s', async (_name, blockWeek) => {
    const arb = sessionArb(blockWeek).chain((session) =>
      record({
        session: constant(session),
        details: detailsArb(session),
        keys: orderKeys,
      }),
    );
    await assert(
      asyncProperty(arb, async ({ session, details, keys }) => {
        reset();
        save(session, details, keys);
        expect(load(session.id, keys)).toEqual(session);
        expect(
          testDb.db
            .select()
            .from(schema.entries)
            .orderBy(schema.entries.position)
            .all()
            .map((row) => row.engineInfo),
        ).toEqual(details.entries.map((entry) => entry.engineInfo));
      }),
    );
  });

  it('rejects details that do not match the record', () => {
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: null,
      entries: [{ slotUid: null, replacesSlotUid: null, exerciseId: 'ex1', sets: [] }],
    };
    const details: SessionDetails = {
      programId: 'p1',
      blockId: null,
      dayName: 'Day 1',
      finished: true,
      startAt: NOW,
      endAt: null,
      note: '',
      srpe: null,
      entries: [],
    };
    expect(() => sessionRows(session, details)).toThrow('one item per entry');
  });

  it('rejects details with fewer sets than the entry', () => {
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: null,
      entries: [
        {
          slotUid: null,
          replacesSlotUid: null,
          exerciseId: 'ex1',
          sets: [
            {
              type: 'work',
              targetKg: null,
              targetReps: '8',
              kg: null,
              reps: null,
              rir: null,
              done: false,
              failed: false,
            },
          ],
        },
      ],
    };
    const details: SessionDetails = {
      programId: 'p1',
      blockId: null,
      dayName: 'Day 1',
      finished: true,
      startAt: NOW,
      endAt: null,
      note: '',
      srpe: null,
      entries: [
        {
          id: 'en0',
          exerciseName: 'ex1',
          mode: 'range',
          restSeconds: 90,
          note: '',
          unit: 'reps',
          increment: 2.5,
          engineInfo: { mode: 'range' },
          sets: [],
        },
      ],
    };
    expect(() => sessionRows(session, details)).toThrow('one item per set');
  });

  it('rejects an entry of another session and a set without its entry', () => {
    reset();
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: null,
      entries: [
        {
          slotUid: null,
          replacesSlotUid: null,
          exerciseId: 'ex1',
          sets: [
            {
              type: 'work',
              targetKg: null,
              targetReps: '8',
              kg: null,
              reps: null,
              rir: null,
              done: false,
              failed: false,
            },
          ],
        },
      ],
    };
    const details: SessionDetails = {
      programId: 'p1',
      blockId: null,
      dayName: 'Day 1',
      finished: false,
      startAt: NOW,
      endAt: null,
      note: '',
      srpe: null,
      entries: [
        {
          id: 'en0',
          exerciseName: 'ex1',
          mode: 'range',
          restSeconds: 90,
          note: '',
          unit: 'reps',
          increment: 2.5,
          engineInfo: { mode: 'range' },
          sets: [{ id: 'st0', isPr: false, completedAt: null, videoUri: null }],
        },
      ],
    };
    const rows = sessionRows(session, details);
    const entry = rows.entries[0]!;
    expect(() =>
      toSessionRecord(rows.session, [{ ...entry, sessionId: 'other' }], rows.sets),
    ).toThrow('another session');
    expect(() => toSessionRecord(rows.session, [], rows.sets)).toThrow('without its entry');
  });

  it('throws a ZodError at the path of an invalid row', () => {
    const base = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      programId: 'p1',
      blockId: null,
      blockWeek: null,
      blockWeekDeload: null,
      dayId: 'd1',
      dayName: 'Day 1',
      finished: false,
      startAt: NOW,
      endAt: null,
      note: '',
      srpe: null,
    };
    expect(issuePaths(() => toSessionRecord({ ...base, srpe: 0 }, [], []))).toEqual(['srpe']);
    expect(
      issuePaths(() => toSessionRecord({ ...base, date: '2026-11-28T10:00:00.000Z' }, [], [])),
    ).toEqual(['date']);
    const entry = {
      id: 'en1',
      sessionId: 'se1',
      slotUid: null,
      exerciseId: 'ex1',
      replacesSlotUid: null,
      exerciseName: 'ex1',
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
      targetKg: null,
      targetReps: '8',
      kg: null,
      reps: null,
      rir: 6,
      done: false,
      failed: false,
      isPr: false,
      completedAt: null,
      videoUri: null,
    };
    expect(issuePaths(() => toSessionRecord(base, [entry], [set]))).toEqual(['rir']);
  });
});

describe('the adjustment log', () => {
  it('survives a round trip through the database', async () => {
    const arb = record({
      log: record({
        slotUid: idArb,
        sessionId: constant('se1'),
        rule: constantFrom(...ADJUSTMENT_RULES),
        offsetBefore: cents(-20000, 100000),
        offsetAfter: cents(-20000, 100000),
        accepted: boolean(),
      }),
      id: idArb,
      date: isoArb,
    });
    await assert(
      asyncProperty(arb, async ({ log, id, date }) => {
        reset();
        testDb.sqlite.run(
          `INSERT INTO sessions (id, created_at, date, program_id, day_id, day_name, start_at) VALUES ('se1', '${NOW}', '${NOW}', 'p1', 'd1', 'd1', '${NOW}')`,
        );
        const values = adjustmentLogValues(log, { id, date });
        expect(values).toEqual({ ...log, id, date });
        testDb.db.insert(schema.adjustmentLogs).values(values).run();
        const stored = testDb.db.select().from(schema.adjustmentLogs).get();
        expect(toAdjustmentLog(stored!)).toEqual(log satisfies AdjustmentLog);
      }),
    );
  });
});

describe('what the history keeps when the plan changes', () => {
  const set: SetRecord = {
    type: 'work',
    targetKg: 100,
    targetReps: '8',
    kg: 100,
    reps: 8,
    rir: 2,
    done: true,
    failed: false,
  };
  const entryDetails = (index: number): EntryDetails => ({
    id: `en${index}`,
    exerciseName: 'ex',
    mode: 'range',
    restSeconds: 90,
    note: '',
    unit: 'reps',
    increment: 2.5,
    engineInfo: { mode: 'range' },
    sets: [{ id: `st${index}`, isPr: false, completedAt: NOW, videoUri: null }],
  });
  const details = (entries: EntryDetails[], blockId: string | null): SessionDetails => ({
    programId: 'p1',
    blockId,
    dayName: 'Day 1',
    finished: true,
    startAt: NOW,
    endAt: NOW,
    note: '',
    srpe: 7,
    entries,
  });
  const slot: SlotConfig = {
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

  function plan() {
    testDb.sqlite.run(`INSERT INTO programs (id, name, created_at) VALUES ('p1', 'p1', '${NOW}')`);
    testDb.sqlite.run(
      `INSERT INTO blocks (id, program_id, name, weeks, deload_week, rir_by_week, start_at) VALUES ('b1', 'p1', 'b1', 4, 3, '["3","2","1","5"]', '${NOW}')`,
    );
    testDb.sqlite.run(
      "INSERT INTO days (id, program_id, name, position) VALUES ('d1', 'p1', 'd1', 0)",
    );
  }

  it('keeps the deload flag copied into the session when the block changes', () => {
    reset();
    plan();
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: { week: 3, deload: true },
      entries: [{ slotUid: 's1', replacesSlotUid: null, exerciseId: 'ex1', sets: [set] }],
    };
    save(session, details([entryDetails(0)], 'b1'));
    testDb.db
      .update(schema.blocks)
      .set({ deloadWeek: null })
      .where(eq(schema.blocks.id, 'b1'))
      .run();
    expect(load('se1').blockWeek).toEqual({ week: 3, deload: true });
  });

  it('reads the same record before and after the program is deleted', () => {
    reset();
    plan();
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: { week: 1, deload: false },
      entries: [{ slotUid: 's1', replacesSlotUid: null, exerciseId: 'ex1', sets: [set] }],
    };
    save(session, details([entryDetails(0)], 'b1'));
    const before = load('se1');
    testDb.db.delete(schema.programs).where(eq(schema.programs.id, 'p1')).run();
    expect(testDb.db.select().from(schema.blocks).all()).toHaveLength(0);
    expect(load('se1')).toEqual(before);
    expect(before).toEqual(session);
  });

  it('ignores an added entry and a replaced one in the timeline of the original slot', () => {
    reset();
    const session: SessionRecord = {
      id: 'se1',
      createdAt: NOW,
      date: NOW,
      dayId: 'd1',
      blockWeek: null,
      entries: [
        { slotUid: null, replacesSlotUid: null, exerciseId: 'ex2', sets: [set] },
        { slotUid: 's1', replacesSlotUid: 's1', exerciseId: 'ex2', sets: [set] },
      ],
    };
    save(session, details([entryDetails(0), entryDetails(1)], null));
    const later = '2026-11-28T11:00:00.000-03:00';
    save(
      {
        id: 'se2',
        createdAt: later,
        date: later,
        dayId: 'd1',
        blockWeek: null,
        entries: [{ slotUid: 's1', replacesSlotUid: null, exerciseId: 'ex1', sets: [set] }],
      },
      details([entryDetails(2)], null),
    );
    const read = load('se1');
    const other = load('se2');
    expect(read.entries.map((entry) => [entry.slotUid, entry.replacesSlotUid])).toEqual([
      [null, null],
      ['s1', 's1'],
    ]);
    expect(slotTimeline([read], slot)).toEqual([]);
    // The control: an entry of the original slot does show up, so the empty result above is real.
    expect(slotTimeline([read, other], slot)).toEqual([
      { sessionId: 'se2', createdAt: later, entry: other.entries[0], deload: false },
    ]);
    expect(exerciseSets([read], 'ex2')).toHaveLength(2);
    expect(exerciseSets([read], 'ex1')).toHaveLength(0);
  });
});

describe('the order of sessions in the database', () => {
  function insertSession(id: string, date: string, createdAt: string): void {
    testDb.db
      .insert(schema.sessions)
      .values({
        id,
        createdAt,
        date,
        programId: 'p1',
        dayId: 'd1',
        dayName: 'Day 1',
        startAt: date,
      })
      .run();
  }

  function orderedIds(): string[] {
    return testDb.db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .orderBy(...sessionOrder)
      .all()
      .map((row) => row.id);
  }

  it('puts 10:00 at -03:00 after 12:30 at +00:00, which text order would reverse', () => {
    reset();
    insertSession('late', '2026-11-28T10:00:00.000-03:00', '2026-11-28T10:00:00.001-03:00');
    insertSession('early', '2026-11-28T12:30:00.000+00:00', '2026-11-28T12:30:00.001+00:00');
    expect(orderedIds()).toEqual(['early', 'late']);
  });

  it('matches compareByDate, ties included', async () => {
    const T0 = Date.parse('2026-11-28T12:00:00.000Z');
    // A few instants and offsets, so that dates and creation times often fall on the same instant.
    const instant = integer({ min: 0, max: 2 }).chain((step) =>
      constantFrom(-720, -180, 0, 330, 840).map((offset) =>
        formatWithOffset(new Date(T0 + step * 1_800_000), offset),
      ),
    );
    const arb = uniqueArray(
      record({ id: stringMatching(/^[a-z0-9]{1,6}$/), date: instant, createdAt: instant }),
      { minLength: 2, maxLength: 8, selector: (row) => row.id },
    ).map((rows) =>
      rows.filter((row, i) => rows.findIndex((r) => r.createdAt === row.createdAt) === i),
    );
    await assert(
      asyncProperty(arb, async (rows) => {
        reset();
        for (const row of rows) insertSession(row.id, row.date, row.createdAt);
        const expected = rows
          .map((row): SessionRecord => ({
            ...row,
            dayId: 'd1',
            blockWeek: null,
            entries: [],
          }))
          .sort(compareByDate)
          .map((row) => row.id);
        expect(orderedIds()).toEqual(expected);
      }),
    );
  });
});
