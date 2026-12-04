import { asc, eq } from 'drizzle-orm';
import { array, assert, boolean, constantFrom, integer, property, record } from 'fast-check';

import { backupArb, validated } from '@/data/backup/backup.fixtures';
import { replaceAll } from '@/data/backup/import';
import { addDay, deleteDay, duplicateDay, moveDay, renameDay } from '@/data/plan/days';
import { PlanEditError } from '@/data/plan/inputs';
import { counterIds, insertSession, planDb, type PlanDatabase } from '@/data/plan/plan.fixtures';
import {
  createProgram,
  deleteProgram,
  renameProgram,
  saveBlock,
  setActiveProgram,
} from '@/data/plan/programs';
import { readProgramPlan, type PlanSlot } from '@/data/plan/read';
import { addSlot, deleteSlot, duplicateSlot, moveSlot, updateSlot } from '@/data/plan/slots';
import { days, entries, exercises, programs, sessions, setLogs, slots } from '@/data/schema';
import { toSessionRecord } from '@/data/sessions';
import { dumpTables } from '@/data/test-db.fixtures';

const NOW = new Date('2026-12-05T10:00:00.000Z');

/** The tables the editor must never change. */
const UNTOUCHED = [
  'sessions',
  'entries',
  'set_logs',
  'adjustment_logs',
  'goals',
  'exercises',
  'alternatives',
  'app_meta',
] as const;

let fixture: PlanDatabase;
let db: PlanDatabase['testDb']['db'];

beforeEach(async () => {
  fixture = await planDb();
  db = fixture.testDb.db;
});

afterEach(() => {
  fixture.testDb.close();
});

function untouched(): Record<string, unknown[][]> {
  const dump = dumpTables(fixture.testDb.sqlite);
  return Object.fromEntries(UNTOUCHED.map((table) => [table, dump[table]!]));
}

function sessionRecords() {
  return db
    .select()
    .from(sessions)
    .orderBy(asc(sessions.id))
    .all()
    .map((session) =>
      toSessionRecord(
        session,
        db.select().from(entries).where(eq(entries.sessionId, session.id)).all(),
        db
          .select()
          .from(setLogs)
          .all()
          .filter((set) => set.entryId.startsWith(`${session.id}-`)),
      ),
    );
}

function slotFields(slot: PlanSlot, over: Record<string, unknown> = {}) {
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

describe('editing the plan with a session in progress', () => {
  it('never changes the log, whatever happens to the slots, the day and the program', () => {
    const plan = readProgramPlan(db, fixture.programId)!;
    const day = plan.days[0]!;
    const squat = day.slots.find((slot) => slot.exerciseId === 'sq')!;
    const other = day.slots.find((slot) => slot.uid !== squat.uid)!;
    insertSession(db, {
      id: 'live',
      createdAt: '2026-12-04T09:00:00.000-03:00',
      programId: fixture.programId,
      dayId: day.id,
      dayName: day.name,
      finished: false,
      entries: [
        { slotUid: squat.uid, exerciseId: squat.exerciseId, kg: 100, reps: 6 },
        { slotUid: other.uid, exerciseId: other.exerciseId, kg: 60, reps: 8 },
      ],
      adjustments: [squat.uid, other.uid],
    });
    const dump = untouched();
    const records = sessionRecords();
    expect(records).toHaveLength(1);
    expect(dump['adjustment_logs']).toHaveLength(2);
    const newId = counterIds('n');

    let created = '';
    const steps: (() => void)[] = [
      () =>
        expect(
          updateSlot(db, squat.uid, slotFields(squat, { weeks: '4x6@77.5\n4x5@82.5' }), {
            now: NOW,
          }),
        ).toEqual({ reset: true }),
      () =>
        updateSlot(
          db,
          squat.uid,
          slotFields(squat, { exerciseId: 'dl', mode: 'range', weeks: '', kg: 100 }),
          { now: NOW },
        ),
      () => addSlot(db, day.id, slotFields(other), { newId }),
      () => duplicateSlot(db, squat.uid, { newId }),
      () => moveSlot(db, squat.uid, 0),
      () => deleteSlot(db, other.uid),
      () => moveDay(db, day.id, 3),
      () => renameDay(db, day.id, { name: 'Otro nombre', weekday: null }),
      () => duplicateDay(db, day.id, { name: 'Copia', newId }),
      () => addDay(db, fixture.programId, { name: 'Día nuevo', weekday: null }, { newId }),
      () =>
        saveBlock(
          db,
          fixture.programId,
          { name: 'B', weeks: 2, deloadWeek: null, rirByWeek: ['2', '1'] },
          { now: NOW, newId },
        ),
      () => {
        created = createProgram(
          db,
          { name: 'Nuevo', blockName: 'Bloque' },
          { activate: true, now: NOW, newId },
        ).programId;
      },
      () => setActiveProgram(db, fixture.programId),
      () => deleteDay(db, day.id),
      () => renameProgram(db, fixture.programId, { name: 'Renombrado' }),
      () => deleteProgram(db, fixture.programId),
      () => deleteProgram(db, created),
    ];
    for (const step of steps) {
      step();
      expect(untouched()).toEqual(dump);
      expect(sessionRecords()).toEqual(records);
      if (readProgramPlan(db, fixture.programId) !== null) {
        expect(isClean(fixture.programId)).toBe(true);
      }
    }
    expect(db.select().from(programs).all()).toEqual([]);
  });
});

type OpKind =
  | 'addSlot'
  | 'updateSlot'
  | 'moveSlot'
  | 'duplicateSlot'
  | 'deleteSlot'
  | 'addDay'
  | 'renameDay'
  | 'moveDay'
  | 'duplicateDay'
  | 'deleteDay'
  | 'createProgram'
  | 'renameProgram'
  | 'setActiveProgram'
  | 'saveBlock'
  | 'deleteProgram';

const OP_KINDS: OpKind[] = [
  'addSlot',
  'updateSlot',
  'moveSlot',
  'duplicateSlot',
  'deleteSlot',
  'addDay',
  'renameDay',
  'moveDay',
  'duplicateDay',
  'deleteDay',
  'createProgram',
  'renameProgram',
  'setActiveProgram',
  'saveBlock',
  'deleteProgram',
];

/** Every operation once; moving and copying a day or a slot, twice; adding one, three times. */
const OP_KINDS_WEIGHTED: OpKind[] = [
  ...OP_KINDS,
  ...(['addSlot', 'addDay', 'moveSlot', 'moveDay', 'duplicateDay', 'duplicateSlot'] as const),
  ...(['addSlot', 'addDay'] as const),
];

const opArb = record({
  kind: constantFrom(...OP_KINDS_WEIGHTED),
  a: integer({ min: 0, max: 1000 }),
  b: integer({ min: 0, max: 1000 }),
});

const nth = <T>(rows: readonly T[], index: number): T | undefined =>
  rows.length === 0 ? undefined : rows[index % rows.length];

/** What a successful operation renumbered, and what it added, so the property can check it. */
interface Effect {
  programDays?: string;
  daySlots?: string[];
  added?: { kind: 'day' | 'slot'; id: string; parent: string };
  /** The day or slot the operation placed somewhere else on purpose. */
  moved?: string;
}

function apply(op: { kind: OpKind; a: number; b: number }, newId: () => string): Effect {
  const allPrograms = db.select().from(programs).orderBy(asc(programs.id)).all();
  if (op.kind === 'createProgram') {
    createProgram(
      db,
      { name: 'Nuevo', blockName: 'Bloque' },
      { activate: op.b % 2 === 0, now: NOW, newId },
    );
    return {};
  }
  const program = nth(allPrograms, op.a);
  if (program === undefined) return {};
  const plan = readProgramPlan(db, program.id)!;
  const day = nth(plan.days, op.b);
  const slot = nth(
    plan.days.flatMap((d) => d.slots),
    op.b,
  );
  const available = db
    .select({ id: exercises.id })
    .from(exercises)
    .where(eq(exercises.archived, false))
    .orderBy(asc(exercises.id))
    .all();
  const exerciseId = nth(available, op.a + op.b)?.id ?? 'unknown';
  const newSlot = {
    exerciseId,
    mode: 'range',
    sets: 3,
    repMin: 8,
    repMax: 12,
    kg: 40,
    increment: null,
    warmup: 'none',
    restSeconds: 90,
    supersetGroup: null,
    rirTarget: null,
    note: '',
    weeks: '',
    autoDeload: true,
  };

  switch (op.kind) {
    case 'addSlot':
      if (day === undefined) return {};
      return {
        daySlots: [day.id],
        added: { kind: 'slot', id: addSlot(db, day.id, newSlot, { newId }).uid, parent: day.id },
      };
    case 'updateSlot':
      if (slot !== undefined) updateSlot(db, slot.uid, { ...newSlot, sets: 4 }, { now: NOW });
      return {};
    case 'moveSlot':
      if (slot === undefined) return {};
      moveSlot(db, slot.uid, op.a % 5);
      return { daySlots: [slot.dayId], moved: slot.uid };
    case 'duplicateSlot':
      if (slot === undefined) return {};
      duplicateSlot(db, slot.uid, { newId });
      return { daySlots: [slot.dayId] };
    case 'deleteSlot':
      if (slot === undefined) return {};
      deleteSlot(db, slot.uid);
      return { daySlots: [slot.dayId] };
    case 'addDay':
      return {
        programDays: program.id,
        added: {
          kind: 'day',
          id: addDay(db, program.id, { name: 'Día', weekday: null }, { newId }).dayId,
          parent: program.id,
        },
      };
    case 'renameDay':
      if (day !== undefined) renameDay(db, day.id, { name: 'Renombrado', weekday: 2 });
      return {};
    case 'moveDay':
      if (day === undefined) return {};
      moveDay(db, day.id, op.a % 4);
      return { programDays: program.id, moved: day.id };
    case 'duplicateDay':
      if (day === undefined) return {};
      return {
        programDays: program.id,
        daySlots: [duplicateDay(db, day.id, { name: 'Copia', newId }).dayId],
      };
    case 'deleteDay':
      if (day === undefined) return {};
      deleteDay(db, day.id);
      return { programDays: program.id };
    case 'renameProgram':
      renameProgram(db, program.id, { name: 'Renombrado' });
      return {};
    case 'setActiveProgram':
      setActiveProgram(db, program.id);
      return {};
    case 'saveBlock':
      saveBlock(
        db,
        program.id,
        { name: 'B', weeks: 2, deloadWeek: null, rirByWeek: ['2', '1'] },
        { now: NOW, newId },
      );
      return {};
    case 'deleteProgram':
      deleteProgram(db, program.id);
      return {};
  }
}

function positionsOf(programId: string): { days: number[]; slots: number[][] } {
  const plan = readProgramPlan(db, programId)!;
  return {
    days: plan.days.map((day) => day.position),
    slots: plan.days.map((day) => day.slots.map((slot) => slot.position)),
  };
}

/** The ids of the days of each program and of the slots of each day, in order. */
function orders(): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const row of db.select().from(days).orderBy(asc(days.position), asc(days.id)).all()) {
    const key = `p:${row.programId}`;
    result.set(key, [...(result.get(key) ?? []), row.id]);
  }
  for (const row of db.select().from(slots).orderBy(asc(slots.position), asc(slots.uid)).all()) {
    const key = `d:${row.dayId}`;
    result.set(key, [...(result.get(key) ?? []), row.uid]);
  }
  return result;
}

const isContiguous = (values: readonly number[]) => values.every((value, i) => value === i);

function isClean(programId: string): boolean {
  const { days, slots } = positionsOf(programId);
  return isContiguous(days) && slots.every(isContiguous);
}

/** The ids of the programs whose days and slots are numbered 0..n-1. */
function cleanPrograms(): Set<string> {
  return new Set(
    db
      .select({ id: programs.id })
      .from(programs)
      .all()
      .map((row) => row.id)
      .filter(isClean),
  );
}

describe('any sequence of editor operations', () => {
  const checked = { orders: 0, added: 0, relative: 0 };

  it('leaves the log, goals, exercises, alternatives and metadata as they were', () => {
    assert(
      property(
        backupArb.filter((doc) => doc.programs.length >= 1),
        array(opArb, { maxLength: 8 }),
        boolean(),
        (doc, ops, spread) => {
          replaceAll(db, validated(doc));
          // A restored copy may leave gaps in the positions: spread them, keeping the order.
          if (spread) {
            for (const row of db.select().from(days).all()) {
              db.update(days)
                .set({ position: row.position * 3 + 2 })
                .where(eq(days.id, row.id))
                .run();
            }
            for (const row of db.select().from(slots).all()) {
              db.update(slots)
                .set({ position: row.position * 3 + 1 })
                .where(eq(slots.uid, row.uid))
                .run();
            }
          }
          // A session that uses the first slots, finished or in progress, with an adjustment each.
          const used = db.select().from(slots).orderBy(asc(slots.uid)).all().slice(0, 6);
          if (used.length > 0) {
            insertSession(db, {
              id: 'iso-live',
              createdAt: '2031-01-01T09:00:00.000-03:00',
              programId: doc.programs[0]!.id,
              dayId: used[0]!.dayId,
              dayName: 'Día',
              finished: ops.length % 2 === 0,
              entries: used.map((s) => ({
                slotUid: s.uid,
                exerciseId: s.exerciseId,
                kg: 50,
                reps: 5,
              })),
              adjustments: used.map((s) => s.uid),
            });
          }
          const before = untouched();
          // A backup may number its days and slots across programs; the editor keeps contiguous
          // the ones that were, and the ones it creates. Besides, every operation that succeeds in
          // changing an order leaves what it touched numbered 0..n-1, with what it added last,
          // and keeps the relative order of what was already there (except what it moved).
          const initial = db
            .select({ id: programs.id })
            .from(programs)
            .all()
            .map((row) => row.id);
          const clean = cleanPrograms();
          const newId = counterIds('op-');
          const orderedPrograms = new Set<string>();
          const orderedDays = new Set<string>();
          for (const op of ops) {
            let effect: Effect;
            const beforeOrders = orders();
            try {
              effect = apply(op, newId);
            } catch (error) {
              if (!(error instanceof PlanEditError)) throw error;
              continue;
            }
            const after = orders();
            for (const [key, previous] of beforeOrders) {
              const now = after.get(key);
              if (now === undefined) continue;
              const expected = previous.filter((id) => id !== effect.moved && now.includes(id));
              const kept = now.filter((id) => id !== effect.moved && previous.includes(id));
              expect(kept).toEqual(expected);
              const touched =
                key === `p:${effect.programDays}` ||
                (key.startsWith('d:') && (effect.daySlots ?? []).includes(key.slice(2)));
              if (touched && expected.length >= 2) checked.relative += 1;
            }
            if (effect.programDays !== undefined) orderedPrograms.add(effect.programDays);
            for (const dayId of effect.daySlots ?? []) orderedDays.add(dayId);
            for (const programId of orderedPrograms) {
              const plan = readProgramPlan(db, programId);
              if (plan === null) continue;
              checked.orders += 1;
              expect(isContiguous(plan.days.map((d) => d.position))).toBe(true);
            }
            for (const dayId of orderedDays) {
              const row = db.select().from(days).where(eq(days.id, dayId)).get();
              if (row === undefined) continue;
              checked.orders += 1;
              const day = readProgramPlan(db, row.programId)!.days.find((d) => d.id === dayId)!;
              expect(isContiguous(day.slots.map((s) => s.position))).toBe(true);
            }
            if (effect.added !== undefined) {
              checked.added += 1;
              const { kind, id, parent } = effect.added;
              if (kind === 'day') {
                expect(readProgramPlan(db, parent)!.days.at(-1)!.id).toBe(id);
              } else {
                const dayRow = db.select().from(days).where(eq(days.id, parent)).get()!;
                const day = readProgramPlan(db, dayRow.programId)!.days.find(
                  (d) => d.id === parent,
                )!;
                expect(day.slots.at(-1)!.uid).toBe(id);
              }
            }
          }
          expect(untouched()).toEqual(before);
          for (const { id } of db.select({ id: programs.id }).from(programs).all()) {
            if (clean.has(id) || !initial.includes(id)) expect(isClean(id)).toBe(true);
          }
        },
      ),
      { numRuns: 60 },
    );
    // The property looked at orders and at what was added, and not at nothing.
    expect(checked.orders).toBeGreaterThan(0);
    expect(checked.added).toBeGreaterThan(0);
    expect(checked.relative).toBeGreaterThan(0);
  });
});
