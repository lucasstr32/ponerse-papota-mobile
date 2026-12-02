import { assert, asyncProperty } from 'fast-check';
import { asc, eq } from 'drizzle-orm';

import { backupArb, minimalBackup, validated } from '@/data/backup/backup.fixtures';
import { replaceAll } from '@/data/backup/import';
import {
  currentBlock,
  exportRoutine,
  listPrograms,
  RoutineExportError,
} from '@/data/routine/export';
import { parseRoutine, serializeRoutine } from '@/data/routine/format';
import { importRoutine, previewRoutineImport } from '@/data/routine/import';
import { validatedRoutine } from '@/data/routine/routine.fixtures';
import { blocks, days, exercises, programs, slots } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { waveReference } from '@/domain/routine-weights';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let source: TestDatabase;
let target: TestDatabase;

async function prepared(): Promise<TestDatabase> {
  const db = await createTestDatabase({ migrate: false });
  await prepareDatabase(db.db, () => applyMigrations(db.db));
  return db;
}

beforeEach(async () => {
  source = await prepared();
  target = await prepared();
});

afterEach(() => {
  source.close();
  target.close();
});

/**
 * A program as the routine keeps it: no ids, offsets, resets, reference maxes or dates, only the
 * latest block, and no kg for a cycle (the starting weight lives in its weeks).
 */
function normalized(db: TestDatabase, programId: string) {
  const program = db.db.select().from(programs).where(eq(programs.id, programId)).get()!;
  const block = currentBlock(
    db.db.select().from(blocks).where(eq(blocks.programId, programId)).all(),
  );
  const dayRows = db.db
    .select()
    .from(days)
    .where(eq(days.programId, programId))
    .orderBy(asc(days.position))
    .all();
  return {
    name: program.name,
    block:
      block === undefined
        ? null
        : {
            name: block.name,
            weeks: block.weeks,
            deloadWeek: block.deloadWeek,
            rirByWeek: block.rirByWeek,
          },
    days: dayRows.map((day) => ({
      name: day.name,
      weekday: day.weekday,
      slots: db.db
        .select()
        .from(slots)
        .where(eq(slots.dayId, day.id))
        .orderBy(asc(slots.position))
        .all()
        .map(({ uid, dayId, position, offsetKg, resetAt, ...slot }) => ({
          ...slot,
          kg: slot.mode === 'wave' ? null : slot.kg,
        })),
    })),
  };
}

/** Imports with the starting weights the preview suggests, as the user would accept them. */
function importSuggested(db: TestDatabase, text: string, newId: () => string): string {
  const result = parseRoutine(text);
  if (!result.ok) throw new Error(result.issues.join('; '));
  const preview = previewRoutineImport(db.db, result.routine);
  const startKg: (number | null)[] = result.routine.slots.map(() => null);
  for (const start of preview.startWeights) startKg[start.slot] = start.suggestedKg;
  return importRoutine(db.db, result.routine, {
    startKg,
    activate: false,
    now: NOW,
    newId,
  }).programId;
}

function counter(): () => string {
  let next = 0;
  return () => `new${next++}`;
}

describe('the routine of the starter program with an own exercise', () => {
  it('comes back the same after export and import in another database', () => {
    let next = 0;
    const { programId } = seedStarterProgram(source.db, {
      now: NOW,
      newId: () => `id${next++}`,
    });
    const own = minimalBackup().exercises[0]!;
    source.db.insert(exercises).values(own).run();
    target.db.insert(exercises).values(own).run();
    const first = source.db.select().from(days).where(eq(days.programId, programId)).get()!;
    source.db
      .insert(slots)
      .values({ ...minimalBackup().slots[0]!, uid: 'own', dayId: first.id, position: 9 })
      .run();

    const text = serializeRoutine(exportRoutine(source.db, programId, { includeWeights: true }));
    const importedId = importSuggested(target, text, counter());

    expect(normalized(target, importedId)).toEqual(normalized(source, programId));
    expect(normalized(target, importedId).days[0]!.slots).toHaveLength(8);
  });
});

/**
 * The text of a program, or null if it has no days: a routine needs at least one, so exporting
 * such a program must be refused.
 */
function exportedText(db: TestDatabase, programId: string, includeWeights: boolean): string | null {
  const item = listPrograms(db.db).find((program) => program.id === programId)!;
  const run = () => exportRoutine(db.db, programId, { includeWeights });
  if (item.days === 0) {
    expect(run).toThrow(RoutineExportError);
    expect(run).toThrow(expect.objectContaining({ code: 'noDays' }));
    return null;
  }
  return serializeRoutine(run());
}

describe('any program of any backup', () => {
  const EMPTY = {
    programs: [],
    blocks: [],
    days: [],
    slots: [],
    goals: [],
    sessions: [],
    entries: [],
    setLogs: [],
    adjustments: [],
  };

  it('comes back the same with weights', async () => {
    await assert(
      asyncProperty(backupArb, async (doc) => {
        replaceAll(source.db, validated(doc));
        replaceAll(target.db, validated({ ...doc, ...EMPTY }));
        let n = 0;
        const newId = () => `new${n++}`;
        for (const program of doc.programs) {
          const text = exportedText(source, program.id, true);
          if (text === null) continue;
          const importedId = importSuggested(target, text, newId);
          expect(normalized(target, importedId)).toEqual(normalized(source, program.id));
        }
      }),
      { numRuns: 25 },
    );
  });

  it('carries no kg and only relative weeks without weights', async () => {
    await assert(
      asyncProperty(backupArb, async (doc) => {
        replaceAll(source.db, validated(doc));
        for (const program of doc.programs) {
          const text = exportedText(source, program.id, false);
          if (text === null) continue;
          const routine = validatedRoutine(JSON.parse(text));
          expect(routine.weights).toBe(false);
          for (const slot of routine.slots) {
            expect(slot.kg).toBeNull();
            const reference = waveReference(slot.weeks);
            expect(reference === null || reference === 100).toBe(true);
          }
        }
      }),
      { numRuns: 25 },
    );
  });
});
