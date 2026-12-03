import {
  array,
  assert,
  asyncProperty,
  boolean,
  constant,
  constantFrom,
  integer,
  oneof,
  record,
  tuple,
} from 'fast-check';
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
import { importRoutine, previewRoutineImport, RoutineImportError } from '@/data/routine/import';
import { minimalRoutine, validatedRoutine, waveWeeksArb } from '@/data/routine/routine.fixtures';
import { blocks, days, exercises, programs, slots } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { MAX_WAVE_WEEKS_CHARS } from '@/data/validation';
import { snapKg } from '@/domain/math';
import { waveReference } from '@/domain/routine-weights';
import { parseWeeks } from '@/domain/weeks';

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
 * latest block.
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
        .map(({ uid, dayId, position, offsetKg, resetAt, ...slot }) => slot),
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

  it('comes back the same in a database without the own exercise and without a base one', () => {
    let next = 0;
    const { programId } = seedStarterProgram(source.db, {
      now: NOW,
      newId: () => `id${next++}`,
    });
    source.db.insert(exercises).values(minimalBackup().exercises[0]!).run();
    const first = source.db.select().from(days).where(eq(days.programId, programId)).get()!;
    source.db
      .insert(slots)
      .values({ ...minimalBackup().slots[0]!, uid: 'own', dayId: first.id, position: 9 })
      .run();
    target.sqlite.run('PRAGMA foreign_keys = OFF;');
    target.sqlite.run("DELETE FROM exercises WHERE id = 'sq'");
    target.sqlite.run('PRAGMA foreign_keys = ON;');

    const text = serializeRoutine(exportRoutine(source.db, programId, { includeWeights: true }));
    const importedId = importSuggested(target, text, counter());

    expect(normalized(target, importedId)).toEqual(normalized(source, programId));
    const rows = target.db.select().from(exercises).all();
    expect(rows.find((e) => e.id === 'sq')).toMatchObject({ isBase: true });
    expect(rows.find((e) => e.id === 'own-press')).toMatchObject({ isBase: false });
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

/** The sets, reps and kind of every segment of a cycle, without its weights. */
function shape(weeks: string) {
  return parseWeeks(weeks).map((week) => week.map((s) => [s.sets, s.reps, s.pct]));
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

  it('comes back the same in a database that has only the catalog, with the own ids', async () => {
    await assert(
      asyncProperty(backupArb, async (original) => {
        const doc = {
          ...original,
          exercises: original.exercises.map((row) => ({ ...row, isBase: false })),
        };
        replaceAll(source.db, validated(doc));
        // Only the catalog is left: no program and no own exercise.
        target.db.delete(slots).run();
        target.db.delete(days).run();
        target.db.delete(blocks).run();
        target.db.delete(programs).run();
        target.db.delete(exercises).where(eq(exercises.isBase, false)).run();
        let n = 0;
        const newId = () => `new${n++}`;
        for (const program of doc.programs) {
          const text = exportedText(source, program.id, true);
          if (text === null) continue;
          const importedId = importSuggested(target, text, newId);
          const expected = normalized(source, program.id);
          expect(normalized(target, importedId)).toEqual(expected);
          const present = new Map(
            target.db
              .select()
              .from(exercises)
              .all()
              .map((e) => [e.id, e]),
          );
          for (const slot of expected.days.flatMap((day) => day.slots)) {
            expect(present.get(slot.exerciseId)?.isBase).toBe(false);
          }
        }
      }),
      { numRuns: 25 },
    );
  });

  // A slot implies a day and a program with days, so that program can be exported.
  const withSlotArb = backupArb.filter((doc) => doc.slots.length > 0);
  const referencedWeeksArb = waveWeeksArb.filter((text) => waveReference(text) !== null);

  it('rescales every cycle to another starting weight and keeps the rest of the slot', async () => {
    const RUNS = 25;
    let cycles = 0;
    await assert(
      asyncProperty(
        tuple(withSlotArb, referencedWeeksArb, array(waveWeeksArb, { minLength: 3, maxLength: 3 })),
        async ([original, first, rest]) => {
          let rescaled = 0;
          const weeks = [first, ...rest];
          const doc = {
            ...original,
            slots: original.slots.map((slot, i) => ({
              ...slot,
              // The first slot is always a cycle with a reference, so every run rescales one.
              mode: i === 0 ? ('wave' as const) : slot.mode,
              weeks: weeks[i % weeks.length]!,
            })),
          };
          replaceAll(source.db, validated(doc));
          replaceAll(target.db, validated({ ...doc, ...EMPTY }));
          let n = 0;
          const newId = () => `new${n++}`;
          for (const program of doc.programs) {
            const text = exportedText(source, program.id, true);
            if (text === null) continue;
            const result = parseRoutine(text);
            if (!result.ok) throw new Error(result.issues.join('; '));
            const startKg: (number | null)[] = result.routine.slots.map(() => null);
            for (const start of previewRoutineImport(target.db, result.routine).startWeights) {
              startKg[start.slot] = start.required
                ? // Half as heavy again: weeks of up to 500 kg (the arbitraries) stay under MAX_KG once rescaled.
                  snapKg(start.suggestedKg! * 1.5)
                : start.suggestedKg;
            }
            const importedId = importRoutine(target.db, result.routine, {
              startKg,
              activate: false,
              now: NOW,
              newId,
            }).programId;

            const expected = normalized(source, program.id);
            const actual = normalized(target, importedId);
            expect({ ...actual, days: [] }).toEqual({ ...expected, days: [] });
            expect(actual.days.map((day) => day.slots.length)).toEqual(
              expected.days.map((day) => day.slots.length),
            );
            let index = 0;
            expected.days.forEach((day, d) => {
              day.slots.forEach(({ weeks: before, ...rest }, s) => {
                const { weeks: after, ...imported } = actual.days[d]!.slots[s]!;
                expect(imported).toEqual(rest);
                if (rest.mode === 'wave' && waveReference(before) !== null) {
                  cycles++;
                  rescaled++;
                  expect(shape(after)).toEqual(shape(before));
                  expect(waveReference(after)).toBe(startKg[index]);
                } else {
                  expect(after).toBe(before);
                }
                index++;
              });
            });
          }
          // Every run rescales a cycle; failing here, inside the property, prints the seed and the path.
          expect(rescaled).toBeGreaterThan(0);
        },
      ),
      { numRuns: RUNS },
    );
    // Also fails if the property ran fewer than RUNS times.
    expect(cycles).toBeGreaterThanOrEqual(RUNS);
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

describe('weeks near the limit', () => {
  const segmentArb = record({
    sets: integer({ min: 1, max: 30 }),
    reps: oneof(
      integer({ min: 1, max: 30 }).map(String),
      tuple(integer({ min: 1, max: 15 }), integer({ min: 16, max: 30 })).map(
        ([low, high]) => `${low}-${high}`,
      ),
      constant('máx'),
    ),
    cents: integer({ min: 1, max: 100_000 }),
    pct: boolean(),
    comma: boolean(),
  }).map(({ sets, reps, cents, pct, comma }) => {
    const kg = String(cents / 100);
    return `${sets}x${reps}@${comma ? kg.replace('.', ',') : kg}${pct ? '%' : ''}`;
  });

  /** Separators, one of the three styles or a mix: " + ", "+" without spaces, or a new line. */
  const separatorsArb = oneof(
    constantFrom(' + ', '+', '\n').map((one) => [one]),
    array(constantFrom(' + ', '+', '\n'), { minLength: 2, maxLength: 5 }),
  );

  /** A text of segments repeated until it is at most `longest` characters, and not much less. */
  function weeksNear(shortest: number, longest: number) {
    return tuple(
      array(segmentArb, { minLength: 1, maxLength: 8 }),
      separatorsArb,
      integer({ min: shortest, max: longest }),
    ).map(([segments, separators, target]) => {
      let text = '';
      for (let i = 0; ; i++) {
        const piece = segments[i % segments.length]!;
        const next = text === '' ? piece : `${text}${separators[i % separators.length]}${piece}`;
        if (next.length > target) return text;
        text = next;
      }
    });
  }

  type WeeksCase = [body: string, weights: boolean, choice: number, cents: number];

  // 498 segments of 7 characters: 3983 as typed, under the limit.
  const SEGMENTS = Array.from({ length: 498 }, () => '1x1@100');
  /** One week per line: its relative form is the same text, so it fits and imports. */
  const FITS: WeeksCase = [SEGMENTS.join('\n'), true, 0, 1];
  /** One week joined with "+": it fits as typed, but its relative form joins with " + " (4977). */
  const TOO_LONG_RELATIVE: WeeksCase = [SEGMENTS.join('+'), true, 0, 1];
  // A case fast-check found: 0.27 over a reference of 0.01 is 2700 relative, 1012.5 kg from 37.5.
  const OUT_OF_RANGE: WeeksCase = ['1x1@0.01 + 1x1@0.27', true, 2, 1];
  // Without weights, 2000 relative to 100 is 20000 kg from 1000.
  const OUT_OF_RANGE_RELATIVE: WeeksCase = ['1x1@2000', false, 3, 1];
  const EXAMPLES: [WeeksCase][] = [
    [FITS],
    [TOO_LONG_RELATIVE],
    [OUT_OF_RANGE],
    [OUT_OF_RANGE_RELATIVE],
  ];

  async function importOrRefuse(
    ...[body, weights, choice, cents]: WeeksCase
  ): Promise<'unparsed' | 'imported' | 'weeksTooLong' | 'weeksOutOfRange'> {
    const text = weights ? body : `1x1@100 + ${body}`;
    const doc = minimalRoutine();
    doc.weights = weights;
    doc.slots[0]!.weeks = text;
    if (!weights) for (const slot of doc.slots) slot.kg = null;
    const parsed = parseRoutine(JSON.stringify(doc));
    if (!parsed.ok) return 'unparsed';

    const start = [waveReference(text) ?? 75, 0.01, 37.5, 1000, cents / 100][choice]!;
    const db = await prepared();
    try {
      const before = dumpTables(db.sqlite);
      let importedId: string;
      try {
        importedId = importRoutine(db.db, parsed.routine, {
          startKg: [start, 60, 40],
          activate: true,
          now: NOW,
          newId: counter(),
        }).programId;
      } catch (error) {
        expect(error).toBeInstanceOf(RoutineImportError);
        expect(error).toMatchObject({ slot: 0 });
        const code = (error as RoutineImportError).code;
        expect(['weeksTooLong', 'weeksOutOfRange']).toContain(code);
        expect(dumpTables(db.sqlite)).toEqual(before);
        return code as 'weeksTooLong' | 'weeksOutOfRange';
      }
      for (const includeWeights of [true, false]) {
        const out = serializeRoutine(exportRoutine(db.db, importedId, { includeWeights }));
        const again = parseRoutine(out);
        if (!again.ok) throw new Error(`${includeWeights}: ${again.issues.join('; ')}`);
      }
      return 'imported';
    } finally {
      db.close();
    }
  }

  it('imports the example that fits as typed and in its relative form', async () => {
    expect(await importOrRefuse(...FITS)).toBe('imported');
  });

  it('refuses the example whose relative form passes the limit, and writes nothing', async () => {
    expect(await importOrRefuse(...TOO_LONG_RELATIVE)).toBe('weeksTooLong');
  });

  it.each([[OUT_OF_RANGE], [OUT_OF_RANGE_RELATIVE]])(
    'refuses the example whose numbers pass the heaviest weight once rescaled, and writes nothing',
    async (example) => {
      expect(await importOrRefuse(...example)).toBe('weeksOutOfRange');
    },
  );

  it('imports and exports again, or refuses with a typed error and writes nothing', async () => {
    let imported = 0;
    let tooLong = 0;
    let outOfRange = 0;
    await assert(
      asyncProperty(
        tuple(
          weeksNear(MAX_WAVE_WEEKS_CHARS - 400, MAX_WAVE_WEEKS_CHARS - 10),
          boolean(),
          integer({ min: 0, max: 4 }),
          integer({ min: 1, max: 100_000 }),
        ),
        async (args) => {
          const outcome = await importOrRefuse(...args);
          if (outcome === 'imported') imported++;
          if (outcome === 'weeksTooLong') tooLong++;
          if (outcome === 'weeksOutOfRange') outOfRange++;
        },
      ),
      {
        // The examples count inside numRuns, so it adds them to keep 25 random runs.
        numRuns: 25 + EXAMPLES.length,
        examples: EXAMPLES,
      },
    );
    expect(imported).toBeGreaterThan(0);
    expect(tooLong).toBeGreaterThan(0);
    expect(outOfRange).toBeGreaterThan(0);
  });

  it('exports a text up to a little over the limit, or refuses it with a typed error', async () => {
    await assert(
      asyncProperty(
        weeksNear(MAX_WAVE_WEEKS_CHARS - 400, MAX_WAVE_WEEKS_CHARS + 400),
        async (text) => {
          const db = await prepared();
          try {
            const { programId } = seedStarterProgram(db.db, { now: NOW, newId: counter() });
            const slot = db.db.select().from(slots).all()[0]!;
            db.db.update(slots).set({ weeks: text }).where(eq(slots.uid, slot.uid)).run();
            for (const includeWeights of [true, false]) {
              let out: string;
              try {
                out = serializeRoutine(exportRoutine(db.db, programId, { includeWeights }));
              } catch (error) {
                expect(error).toBeInstanceOf(RoutineExportError);
                expect(error).toMatchObject({ code: 'weeksTooLong' });
                continue;
              }
              const again = parseRoutine(out);
              if (!again.ok) throw new Error(`${includeWeights}: ${again.issues.join('; ')}`);
            }
          } finally {
            db.close();
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
