import { eq } from 'drizzle-orm';
import {
  array,
  assert,
  boolean,
  constant,
  constantFrom,
  integer,
  oneof,
  option,
  property,
  record,
  string,
} from 'fast-check';

import { PROGRESSION_MODES, WARMUP_LEVELS } from '@/data/enums';
import { validateSlot, type PlanEditError } from '@/data/plan/inputs';
import { counterIds, insertSession, planDb, type PlanDatabase } from '@/data/plan/plan.fixtures';
import { readProgramPlan } from '@/data/plan/read';
import { addSlot, deleteSlot, duplicateSlot, moveSlot, updateSlot } from '@/data/plan/slots';
import { toSlotConfig } from '@/data/mappers';
import { exportRoutine } from '@/data/routine/export';
import { parseRoutine, serializeRoutine } from '@/data/routine/format';
import { exercises, slots } from '@/data/schema';
import { dumpTables } from '@/data/test-db.fixtures';
import { toLocalIso } from '@/data/time';
import { MAX_ROUTINE_SLOTS, MAX_WAVE_WEEKS_CHARS } from '@/data/validation';
import { slotHistory } from '@/domain/history';
import type { SessionRecord } from '@/domain/types';
import { formatWeeks, parseWeeks } from '@/domain/weeks';

const LATER = new Date('2026-12-05T10:00:00.000Z');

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
const squatSlot = () => plan().days[0]!.slots.find((slot) => slot.exerciseId === 'sq')!;

function input(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    exerciseId: 'bp',
    mode: 'range',
    sets: 3,
    repMin: 8,
    repMax: 12,
    kg: 60,
    increment: null,
    warmup: 'none',
    restSeconds: 90,
    supersetGroup: null,
    rirTarget: null,
    note: '',
    weeks: '',
    autoDeload: true,
    ...over,
  };
}

/** The editable fields of a stored slot, as the editor would send them back. */
function fieldsOf(slot: ReturnType<typeof squatSlot>, over: Record<string, unknown> = {}) {
  return {
    exerciseId: slot.exerciseId,
    mode: slot.mode,
    sets: slot.sets,
    repMin: slot.repMin,
    repMax: slot.repMax,
    kg: slot.kg,
    increment: slot.increment,
    warmup: slot.warmup,
    restSeconds: slot.restSeconds,
    supersetGroup: slot.supersetGroup,
    rirTarget: slot.rirTarget,
    note: slot.note,
    weeks: slot.weeks,
    autoDeload: slot.autoDeload,
    ...over,
  };
}

function dayPositions(dayIndex: number): number[] {
  return plan().days[dayIndex]!.slots.map((slot) => slot.position);
}

describe('addSlot', () => {
  it('adds a slot at the end of the day with no offset and no reset', () => {
    const before = plan().days[1]!.slots.length;
    const { uid } = addSlot(db, plan().days[1]!.id, input(), { newId: counterIds('n') });
    const added = plan().days[1]!.slots.at(-1)!;
    expect(added).toMatchObject({ uid, position: before, offsetKg: 0, resetAt: null });
    expect(dayPositions(1)).toEqual(Array.from({ length: before + 1 }, (_, i) => i));
  });

  it('normalizes a cycle on the way in', () => {
    const { uid } = addSlot(
      db,
      plan().days[0]!.id,
      input({ mode: 'wave', kg: 60, weeks: ' 4 x 6 @ 52,5\nbasura' }),
      { newId: counterIds('n') },
    );
    expect(db.select().from(slots).where(eq(slots.uid, uid)).get()).toMatchObject({
      weeks: '4x6@52.5',
      kg: null,
    });
  });

  it('refuses an archived or missing exercise, an unknown day and a bad input', () => {
    db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'bp')).run();
    const before = dumpTables(fixture.testDb.sqlite);
    const day = plan().days[0]!.id;
    const options = { newId: counterIds('n') };
    expect(() => addSlot(db, day, input(), options)).toThrow(
      expect.objectContaining({ code: 'exerciseUnavailable' }),
    );
    expect(() => addSlot(db, day, input({ exerciseId: 'nope' }), options)).toThrow(
      expect.objectContaining({ code: 'exerciseUnavailable' }),
    );
    expect(() => addSlot(db, 'nope', input({ exerciseId: 'sq' }), options)).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(() => addSlot(db, day, input({ exerciseId: 'sq', sets: 0 }), options)).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });

  it('holds 300 slots in a program and refuses the 301st', () => {
    const options = { newId: counterIds('n') };
    const day = plan().days[0]!.id;
    const total = () => plan().days.reduce((sum, d) => sum + d.slots.length, 0);
    const missing = MAX_ROUTINE_SLOTS - total();
    for (let i = 0; i < missing; i += 1) addSlot(db, day, input({ exerciseId: 'sq' }), options);
    expect(total()).toBe(MAX_ROUTINE_SLOTS);
    expect(() => addSlot(db, day, input({ exerciseId: 'sq' }), options)).toThrow(
      expect.objectContaining({ code: 'tooManySlots' }),
    );
  });
});

describe('updateSlot and the restart of the progression', () => {
  let trained: SessionRecord;

  /** A finished session of Pierna A, before the edits, with the squat done. */
  function trainSquat(): void {
    trained = insertSession(db, {
      id: 'sess1',
      createdAt: '2026-11-30T10:00:00.000-03:00',
      programId: fixture.programId,
      dayId: plan().days[0]!.id,
      dayName: 'Pierna A',
      finished: true,
      entries: [{ slotUid: squatSlot().uid, exerciseId: 'sq', kg: 100, reps: 6 }],
    });
  }

  function historyOf(uid: string) {
    const row = db.select().from(slots).where(eq(slots.uid, uid)).get()!;
    return slotHistory([trained], toSlotConfig(row));
  }

  it('empties the history of a slot whose weeks change, and sets the reset and the offset', () => {
    trainSquat();
    const squat = squatSlot();
    db.update(slots).set({ offsetKg: 7.5 }).where(eq(slots.uid, squat.uid)).run();
    expect(historyOf(squat.uid)).toHaveLength(1);

    const result = updateSlot(db, squat.uid, fieldsOf(squat, { weeks: '4x6@77.5\n4x5@82.5' }), {
      now: LATER,
    });
    expect(result).toEqual({ reset: true });
    const after = db.select().from(slots).where(eq(slots.uid, squat.uid)).get()!;
    expect(after).toMatchObject({
      resetAt: toLocalIso(LATER),
      offsetKg: 0,
      position: squat.position,
    });
    expect(historyOf(squat.uid)).toEqual([]);
  });

  it('keeps the offset and the history when only the sets change', () => {
    trainSquat();
    const squat = squatSlot();
    db.update(slots).set({ offsetKg: 7.5 }).where(eq(slots.uid, squat.uid)).run();

    const result = updateSlot(db, squat.uid, fieldsOf(squat, { sets: 5, note: 'más series' }), {
      now: LATER,
    });
    expect(result).toEqual({ reset: false });
    const after = db.select().from(slots).where(eq(slots.uid, squat.uid)).get()!;
    expect(after).toMatchObject({ sets: 5, note: 'más series', offsetKg: 7.5, resetAt: null });
    expect(historyOf(squat.uid)).toHaveLength(1);
  });

  it('does not restart for spaces or the decimal comma in the weeks', () => {
    const squat = squatSlot();
    const result = updateSlot(
      db,
      squat.uid,
      fieldsOf(squat, { weeks: ` ${squat.weeks.replace('87.5', '87,5')} \n` }),
      { now: LATER },
    );
    expect(result).toEqual({ reset: false });
  });

  it('saves an imported cycle as the editor writes it, and an unchanged save does not restart', () => {
    const raw = ' 4 x 6 @ 75 \n4X5@80\n5x3@87,5';
    expect(formatWeeks(parseWeeks(raw))).not.toBe(raw);
    db.update(slots)
      .set({ kg: 100, weeks: raw, offsetKg: 7.5 })
      .where(eq(slots.uid, squatSlot().uid))
      .run();
    const stored = squatSlot();

    expect(updateSlot(db, stored.uid, fieldsOf(stored), { now: LATER })).toEqual({ reset: false });
    expect(db.select().from(slots).where(eq(slots.uid, stored.uid)).get()).toMatchObject({
      kg: null,
      weeks: formatWeeks(parseWeeks(raw)),
      offsetKg: 7.5,
      resetAt: null,
    });
  });

  it('empties the weeks of a slot that is not a cycle without restarting it', () => {
    const range = plan().days[1]!.slots.find((slot) => slot.mode === 'range')!;
    db.update(slots).set({ weeks: '4x6@75', offsetKg: 5 }).where(eq(slots.uid, range.uid)).run();
    const stored = plan().days[1]!.slots.find((slot) => slot.uid === range.uid)!;

    expect(updateSlot(db, stored.uid, fieldsOf(stored), { now: LATER })).toEqual({ reset: false });
    expect(db.select().from(slots).where(eq(slots.uid, stored.uid)).get()).toMatchObject({
      weeks: '',
      offsetKg: 5,
      resetAt: null,
    });
    expect(
      updateSlot(db, stored.uid, fieldsOf(stored, { weeks: '3x5@90' }), { now: LATER }),
    ).toEqual({ reset: false });
    expect(db.select().from(slots).where(eq(slots.uid, stored.uid)).get()).toMatchObject({
      weeks: '',
      offsetKg: 5,
      resetAt: null,
    });
  });

  it('restarts for a new exercise, a new mode or a new kg', () => {
    const bench = plan().days[1]!.slots.find((slot) => slot.mode === 'range' && slot.kg === null)!;
    expect(updateSlot(db, bench.uid, fieldsOf(bench, { kg: 60 }), { now: LATER })).toEqual({
      reset: true,
    });
    expect(updateSlot(db, bench.uid, fieldsOf(bench, { kg: 60 }), { now: LATER })).toEqual({
      reset: false,
    });
    expect(
      updateSlot(db, bench.uid, fieldsOf(bench, { kg: 60, mode: 'free' }), { now: LATER }),
    ).toEqual({ reset: true });
    expect(
      updateSlot(db, bench.uid, fieldsOf(bench, { kg: 60, mode: 'free', exerciseId: 'dl' }), {
        now: LATER,
      }),
    ).toEqual({ reset: true });
  });

  it('lets an archived exercise stay, and refuses a change to one', () => {
    const squat = squatSlot();
    db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'sq')).run();
    expect(updateSlot(db, squat.uid, fieldsOf(squat, { sets: 5 }), { now: LATER })).toEqual({
      reset: false,
    });
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() =>
      updateSlot(db, plan().days[1]!.slots[0]!.uid, input({ exerciseId: 'sq' }), { now: LATER }),
    ).toThrow(expect.objectContaining({ code: 'exerciseUnavailable' }));
    expect(() => updateSlot(db, squat.uid, fieldsOf(squat, { sets: 99 }), { now: LATER })).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(() => updateSlot(db, 'nope', input(), { now: LATER })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('moveSlot, duplicateSlot and deleteSlot', () => {
  it('moves a slot within its day and keeps the positions contiguous', () => {
    const uids = plan().days[0]!.slots.map((slot) => slot.uid);
    moveSlot(db, uids[0]!, 2);
    expect(plan().days[0]!.slots.map((slot) => slot.uid)).toEqual([
      uids[1],
      uids[2],
      uids[0],
      ...uids.slice(3),
    ]);
    expect(dayPositions(0)).toEqual(uids.map((_, i) => i));
    expect(() => moveSlot(db, uids[0]!, uids.length)).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(() => moveSlot(db, 'nope', 0)).toThrow(expect.objectContaining({ code: 'notFound' }));
  });

  it('duplicates a slot right after the original without its offset or reset', () => {
    const original = squatSlot();
    db.update(slots)
      .set({ offsetKg: 7.5, resetAt: '2026-11-20T09:00:00.000-03:00' })
      .where(eq(slots.uid, original.uid))
      .run();
    const { uid } = duplicateSlot(db, original.uid, { newId: counterIds('n') });
    const day = plan().days[0]!;
    const at = day.slots.findIndex((slot) => slot.uid === original.uid);
    expect(day.slots[at + 1]).toMatchObject({
      uid,
      exerciseId: 'sq',
      weeks: original.weeks,
      offsetKg: 0,
      resetAt: null,
    });
    expect(dayPositions(0)).toEqual(day.slots.map((_, i) => i));
  });

  it('copies a slot whose exercise is archived', () => {
    const original = squatSlot();
    db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'sq')).run();
    const { uid } = duplicateSlot(db, original.uid, { newId: counterIds('n') });
    expect(db.select().from(slots).where(eq(slots.uid, uid)).get()).toMatchObject({
      exerciseId: 'sq',
    });
  });

  it('refuses a copy at 300 slots', () => {
    const options = { newId: counterIds('n') };
    const day = plan().days[0]!.id;
    const total = () => plan().days.reduce((sum, d) => sum + d.slots.length, 0);
    const missing = MAX_ROUTINE_SLOTS - total();
    for (let i = 0; i < missing; i += 1) addSlot(db, day, input({ exerciseId: 'sq' }), options);
    expect(total()).toBe(MAX_ROUTINE_SLOTS);
    expect(() => duplicateSlot(db, squatSlot().uid, options)).toThrow(
      expect.objectContaining({ code: 'tooManySlots' }),
    );
  });

  it('deletes a slot and closes the gap', () => {
    const uids = plan().days[0]!.slots.map((slot) => slot.uid);
    deleteSlot(db, uids[1]!);
    expect(plan().days[0]!.slots.map((slot) => slot.uid)).toEqual(
      uids.filter((uid) => uid !== uids[1]),
    );
    expect(dayPositions(0)).toEqual(uids.slice(1).map((_, i) => i));
    expect(() => deleteSlot(db, uids[1]!)).toThrow(expect.objectContaining({ code: 'notFound' }));
  });
});

describe('a cycle that came in outside the editor limits', () => {
  it.each([
    ['4x6@75%\n4x5@80%', 'percent'],
    ['25x5@80', 'setsOutOfRange'],
    [Array.from({ length: 13 }, () => '3x8@60').join('\n'), 'tooManyWeeks'],
    ['3x1000@60', 'repsOutOfRange'],
  ])('must be fixed before saving anything else of the slot (%j gives %s)', (weeks, code) => {
    const squat = squatSlot();
    db.update(slots).set({ weeks }).where(eq(slots.uid, squat.uid)).run();
    const stored = squatSlot();
    const before = dumpTables(fixture.testDb.sqlite);

    let error: unknown;
    try {
      updateSlot(db, squat.uid, fieldsOf(stored, { restSeconds: 120 }), { now: LATER });
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({ code: 'invalid' });
    expect((error as PlanEditError).issues).toContainEqual(
      expect.objectContaining({ path: ['weeks'], code }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);

    const fixedInput = fieldsOf(stored, { restSeconds: 120, weeks: '3x8@60' });
    expect(updateSlot(db, squat.uid, fixedInput, { now: LATER })).toEqual({ reset: true });
  });
});

describe('with gaps in the positions', () => {
  /** The slots of the second day, numbered 1, 4, 7, ... as a restored copy can leave them. */
  function spreadSlots(): string[] {
    const uids = plan().days[1]!.slots.map((slot) => slot.uid);
    uids.forEach((uid, i) => {
      db.update(slots)
        .set({ position: i * 3 + 1 })
        .where(eq(slots.uid, uid))
        .run();
    });
    return uids;
  }
  const order = () => plan().days[1]!.slots.map((slot) => slot.uid);

  it('addSlot adds the slot last and numbers the slots 0..n-1', () => {
    const uids = spreadSlots();
    const { uid } = addSlot(db, plan().days[1]!.id, input(), { newId: counterIds('n') });
    expect(order()).toEqual([...uids, uid]);
    expect(dayPositions(1)).toEqual(Array.from({ length: uids.length + 1 }, (_, i) => i));
  });

  it('duplicateSlot puts the copy right after the original and numbers the slots 0..n-1', () => {
    const uids = spreadSlots();
    const { uid } = duplicateSlot(db, uids[1]!, { newId: counterIds('n') });
    expect(order()).toEqual([uids[0], uids[1], uid, ...uids.slice(2)]);
    expect(dayPositions(1)).toEqual(Array.from({ length: uids.length + 1 }, (_, i) => i));
  });

  it('moveSlot moves the slot and numbers the slots 0..n-1', () => {
    const uids = spreadSlots();
    moveSlot(db, uids.at(-1)!, 0);
    expect(order()).toEqual([uids.at(-1), ...uids.slice(0, -1)]);
    expect(dayPositions(1)).toEqual(uids.map((_, i) => i));
  });

  it('deleteSlot closes the gap and numbers the slots 0..n-1', () => {
    const uids = spreadSlots();
    deleteSlot(db, uids[1]!);
    expect(order()).toEqual(uids.filter((uid) => uid !== uids[1]));
    expect(dayPositions(1)).toEqual(uids.slice(1).map((_, i) => i));
  });
});

const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const text = string({ maxLength: 12 });
const spaceArb = constantFrom('', ' ');
const rawSegmentArb = record({
  sets: integer({ min: 1, max: 20 }),
  x: constantFrom('x', 'X', '×'),
  reps: constantFrom('5', '8-10', '8–10', 'máx', 'MAX'),
  kg: cents(0, 100000).filter((kg) => kg === 0 || kg >= 0.01),
  sep: constantFrom('.', ','),
  s1: spaceArb,
  s2: spaceArb,
  s3: spaceArb,
  s4: spaceArb,
}).map(
  ({ sets, x, reps, kg, sep, s1, s2, s3, s4 }) =>
    `${sets}${s1}${x}${s2}${reps}${s3}@${s4}${String(kg).replace('.', sep)}`,
);

/**
 * The weeks as someone writes them: any `x`, spaces, comma or point decimals, `+` with or without
 * spaces, CRLF, a line that is not a week, spaces at the end, and padding up to the length limit.
 */
const rawWeeksArb = record({
  lines: array(
    record({
      segments: array(rawSegmentArb, { minLength: 1, maxLength: 3 }),
      joiner: constantFrom(' + ', '+', ' +', '+ '),
      tail: constantFrom('', ' ', '  '),
    }).map(({ segments, joiner, tail }) => `${segments.join(joiner)}${tail}`),
    { minLength: 1, maxLength: 12 },
  ),
  junk: option(constantFrom('basura', '3x', '@@', '12'), { nil: null }),
  eol: constantFrom('\n', '\r\n'),
  padTo: option(integer({ min: 3500, max: MAX_WAVE_WEEKS_CHARS }), { nil: null }),
}).map(({ lines, junk, eol, padTo }) => {
  const all = junk === null ? lines : [...lines, junk];
  let joined = all.join(eol);
  if (padTo !== null)
    joined += `${eol}${'·'.repeat(Math.max(0, padTo - joined.length - eol.length))}`;
  return joined;
});

const slotInputArb = record({
  exerciseId: constantFrom('sq', 'bp', 'dl'),
  // A cycle half the time, so a padded one shows up in every run.
  mode: oneof(
    { arbitrary: constant('wave' as const), weight: 2 },
    { arbitrary: constantFrom(...PROGRESSION_MODES), weight: 2 },
  ),
  sets: integer({ min: 1, max: 20 }),
  repMin: integer({ min: 1, max: 20 }),
  repExtra: integer({ min: 0, max: 20 }),
  kg: option(cents(-20000, 100000), { nil: null }),
  increment: option(cents(0, 5000), { nil: null }),
  warmup: constantFrom(...WARMUP_LEVELS),
  restSeconds: integer({ min: 0, max: 900 }),
  supersetGroup: option(text, { nil: null }),
  rirTarget: option(text, { nil: null }),
  note: text,
  weeks: rawWeeksArb,
  autoDeload: boolean(),
})
  .map(({ repExtra, ...rest }) => ({ ...rest, repMax: rest.repMin + repExtra }))
  .filter((value) => validateSlot(value).ok);

describe('what the editor saves can always be exported', () => {
  it('exports with and without weights and parses back', () => {
    const newId = counterIds('p');
    let waves = 0;
    let paddedWaves = 0;
    assert(
      property(slotInputArb, (value) => {
        const day = plan().days[0]!.id;
        const { uid } = addSlot(db, day, value, { newId });
        if (value.mode === 'wave') waves += 1;
        if (value.mode === 'wave' && value.weeks.length >= 3500) paddedWaves += 1;
        const saved = db.select().from(slots).where(eq(slots.uid, uid)).get()!;
        expect(saved.weeks).toBe(value.mode === 'wave' ? formatWeeks(parseWeeks(value.weeks)) : '');
        for (const includeWeights of [true, false]) {
          const doc = exportRoutine(db, fixture.programId, { includeWeights });
          const parsed = parseRoutine(serializeRoutine(doc));
          expect(parsed.ok ? [] : parsed.issues).toEqual([]);
        }
        const positions = plan().days[0]!.slots.map((slot) => slot.position);
        expect(positions).toEqual(positions.map((_, i) => i));
        deleteSlot(db, plan().days[0]!.slots.at(-1)!.uid);
      }),
      { numRuns: 25 },
    );
    expect(waves).toBeGreaterThan(0);
    expect(paddedWaves).toBeGreaterThan(0);
  });
});
