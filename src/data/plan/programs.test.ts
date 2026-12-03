import { eq } from 'drizzle-orm';

import { counterIds, planDb, type PlanDatabase } from '@/data/plan/plan.fixtures';
import { PlanEditError } from '@/data/plan/inputs';
import {
  createProgram,
  deleteProgram,
  renameProgram,
  saveBlock,
  setActiveProgram,
} from '@/data/plan/programs';
import { readProgramPlan } from '@/data/plan/read';
import { blocks, days, programs, sessions, slots } from '@/data/schema';
import { dumpTables } from '@/data/test-db.fixtures';
import { toLocalIso } from '@/data/time';
import { DEFAULT_BLOCK } from '@/domain/plan-edit';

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

function activeIds(): string[] {
  return db
    .select({ id: programs.id })
    .from(programs)
    .where(eq(programs.active, true))
    .all()
    .map((row) => row.id);
}

describe('createProgram', () => {
  it('adds a program with the default block starting now and no days', () => {
    const { programId } = createProgram(
      db,
      { name: '  Fuerza  ', blockName: 'Bloque 1' },
      { activate: false, now: LATER, newId: counterIds('n') },
    );
    const plan = readProgramPlan(db, programId)!;
    expect(plan.program).toMatchObject({ name: 'Fuerza', active: false });
    expect(plan.block).toMatchObject({
      name: 'Bloque 1',
      weeks: DEFAULT_BLOCK.weeks,
      deloadWeek: DEFAULT_BLOCK.deloadWeek,
      rirByWeek: DEFAULT_BLOCK.rirByWeek,
      startAt: toLocalIso(LATER),
      endAt: null,
      refOneRm: {},
    });
    expect(plan.days).toEqual([]);
  });

  it('keeps the active program when activate is false', () => {
    createProgram(
      db,
      { name: 'Otro', blockName: 'B' },
      { activate: false, now: LATER, newId: counterIds('n') },
    );
    expect(activeIds()).toEqual([fixture.programId]);
  });

  it('leaves exactly one active program when it activates the new one', () => {
    const { programId } = createProgram(
      db,
      { name: 'Otro', blockName: 'B' },
      { activate: true, now: LATER, newId: counterIds('n') },
    );
    expect(activeIds()).toEqual([programId]);
  });

  it('writes nothing when a name is not valid', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    for (const input of [
      { name: '  ', blockName: 'B' },
      { name: 'x', blockName: '' },
    ]) {
      expect(() =>
        createProgram(db, input, { activate: true, now: LATER, newId: counterIds('n') }),
      ).toThrow(expect.objectContaining({ code: 'invalid' }));
    }
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('renameProgram', () => {
  it('renames, trimmed', () => {
    renameProgram(db, fixture.programId, { name: ' Nuevo ' });
    expect(readProgramPlan(db, fixture.programId)!.program.name).toBe('Nuevo');
  });

  it('is notFound or invalid without writing', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() => renameProgram(db, 'nope', { name: 'x' })).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(() => renameProgram(db, fixture.programId, { name: '' })).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('setActiveProgram', () => {
  it('leaves only the chosen program active', () => {
    const { programId } = createProgram(
      db,
      { name: 'Otro', blockName: 'B' },
      { activate: false, now: LATER, newId: counterIds('n') },
    );
    setActiveProgram(db, programId);
    expect(activeIds()).toEqual([programId]);
    setActiveProgram(db, fixture.programId);
    expect(activeIds()).toEqual([fixture.programId]);
  });

  it('is notFound without touching the active one', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    expect(() => setActiveProgram(db, 'nope')).toThrow(PlanEditError);
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});

describe('deleteProgram', () => {
  it('deletes its blocks, days and slots and leaves the sessions alone', () => {
    db.insert(sessions)
      .values({
        id: 's1',
        createdAt: '2026-11-30T10:00:00.000-03:00',
        date: '2026-11-30T10:00:00.000-03:00',
        programId: fixture.programId,
        blockId: null,
        blockWeek: null,
        blockWeekDeload: null,
        dayId: 'gone',
        dayName: 'Pierna A',
        finished: true,
        startAt: '2026-11-30T10:00:00.000-03:00',
        endAt: '2026-11-30T11:00:00.000-03:00',
        note: '',
        srpe: null,
      })
      .run();
    const before = dumpTables(fixture.testDb.sqlite).sessions;
    deleteProgram(db, fixture.programId);
    expect(db.select().from(programs).all()).toEqual([]);
    expect(db.select().from(blocks).all()).toEqual([]);
    expect(db.select().from(days).all()).toEqual([]);
    expect(db.select().from(slots).all()).toEqual([]);
    expect(dumpTables(fixture.testDb.sqlite).sessions).toEqual(before);
  });

  it('is notFound for an unknown id', () => {
    expect(() => deleteProgram(db, 'nope')).toThrow(expect.objectContaining({ code: 'notFound' }));
  });
});

describe('saveBlock', () => {
  const edit = { name: 'Bloque 2', weeks: 5, deloadWeek: 4, rirByWeek: ['3', '3', '2', '1', 'x'] };

  it('edits the current block and keeps its start, end and reference maxes', () => {
    const before = readProgramPlan(db, fixture.programId)!.block!;
    expect(before.refOneRm).toMatchObject({ sq: 99 });
    const { blockId } = saveBlock(db, fixture.programId, edit, {
      now: LATER,
      newId: counterIds('n'),
    });
    expect(blockId).toBe(before.id);
    expect(db.select().from(blocks).all()).toHaveLength(1);
    expect(readProgramPlan(db, fixture.programId)!.block).toEqual({ ...before, ...edit });
  });

  it('adds a block starting now when the program has none', () => {
    db.delete(blocks).where(eq(blocks.programId, fixture.programId)).run();
    const { blockId } = saveBlock(db, fixture.programId, edit, {
      now: LATER,
      newId: counterIds('n'),
    });
    expect(readProgramPlan(db, fixture.programId)!.block).toEqual({
      ...edit,
      id: blockId,
      programId: fixture.programId,
      startAt: toLocalIso(LATER),
      endAt: null,
      refOneRm: {},
    });
  });

  it('is invalid or notFound without writing', () => {
    const before = dumpTables(fixture.testDb.sqlite);
    const options = { now: LATER, newId: counterIds('n') };
    expect(() => saveBlock(db, fixture.programId, { ...edit, deloadWeek: 5 }, options)).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
    expect(() => saveBlock(db, 'nope', edit, options)).toThrow(
      expect.objectContaining({ code: 'notFound' }),
    );
    expect(dumpTables(fixture.testDb.sqlite)).toEqual(before);
  });
});
