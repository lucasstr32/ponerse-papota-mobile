import { eq } from 'drizzle-orm';

import { minimalBackup } from '@/data/backup/backup.fixtures';
import {
  currentBlock,
  exportRoutine,
  listPrograms,
  RoutineExportError,
} from '@/data/routine/export';
import { parseRoutine, serializeRoutine } from '@/data/routine/format';
import {
  adjustmentLogs,
  blocks,
  days,
  entries,
  exercises,
  goals,
  programs,
  sessions,
  setLogs,
  slots,
} from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { MAX_WAVE_WEEKS_CHARS } from '@/data/validation';
import { waveReference } from '@/domain/routine-weights';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const SQUAT = '4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65';

let testDb: TestDatabase;
let programId: string;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  let next = 0;
  programId = seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` }).programId;
});

afterEach(() => {
  testDb.close();
});

/** An own exercise used by a new slot at the end of the last day, and another that nobody uses. */
function addOwnExercises(): void {
  const own = minimalBackup().exercises[0]!;
  testDb.db
    .insert(exercises)
    .values([
      { ...own, videoUrl: 'file:///sdcard/VIDEO-PRIVADO.mp4' },
      { ...own, id: 'own-unused', name: 'Sin usar' },
      {
        ...own,
        id: 'own-archived',
        name: 'Archivado',
        archived: true,
        videoUrl: 'content://media/VIDEO-CONTENT',
      },
    ])
    .run();
  const lastDay = testDb.db
    .select()
    .from(days)
    .all()
    .find((d) => d.name === 'Torso B')!;
  const slot = minimalBackup().slots[0]!;
  testDb.db
    .insert(slots)
    .values([
      { ...slot, uid: 'own-slot', dayId: lastDay.id, position: 7, exerciseId: 'own-press' },
      { ...slot, uid: 'own-slot2', dayId: lastDay.id, position: 8, exerciseId: 'own-archived' },
    ])
    .run();
}

/** The code of the `RoutineExportError` that `run` throws; it fails if it throws anything else. */
function exportError(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof RoutineExportError) return error.code;
    throw error;
  }
  throw new Error('It did not throw');
}

describe('currentBlock', () => {
  it('gives nothing for no blocks', () => {
    expect(currentBlock([])).toBeUndefined();
  });

  it('takes the latest instant even when its text is smaller', () => {
    const early = { id: 'a', startAt: '2030-01-01T06:00:00.000+05:00' }; // 01:00Z
    const late = { id: 'b', startAt: '2030-01-01T03:00:00.000-03:00' }; // 06:00Z
    expect(currentBlock([early, late])).toBe(late);
    expect(currentBlock([late, early])).toBe(late);
  });

  it('breaks a tie of instants with the greater id', () => {
    const a = { id: 'a', startAt: '2030-01-01T06:00:00.000+00:00' };
    const b = { id: 'b', startAt: '2030-01-01T03:00:00.000-03:00' };
    expect(currentBlock([a, b])).toBe(b);
    expect(currentBlock([b, a])).toBe(b);
  });

  it('does not change the array it is given', () => {
    const rows = [
      { id: 'a', startAt: '2030-01-01T00:00:00.000Z' },
      { id: 'b', startAt: '2031-01-01T00:00:00.000Z' },
    ];
    const copy = [...rows];
    currentBlock(rows);
    expect(rows).toEqual(copy);
  });
});

describe('listPrograms', () => {
  it('lists the active program first, then by name and id', () => {
    testDb.db
      .insert(programs)
      .values([
        { id: 'b', name: 'B', active: false, createdAt: '2026-11-01T10:00:00.000-03:00' },
        { id: 'a2', name: 'A', active: false, createdAt: '2026-11-01T10:00:00.000-03:00' },
        { id: 'a1', name: 'A', active: false, createdAt: '2026-11-01T10:00:00.000-03:00' },
      ])
      .run();
    expect(listPrograms(testDb.db)).toEqual([
      { id: programId, name: 'Torso / Pierna — 4 días', active: true, days: 4 },
      { id: 'a1', name: 'A', active: false, days: 0 },
      { id: 'a2', name: 'A', active: false, days: 0 },
      { id: 'b', name: 'B', active: false, days: 0 },
    ]);
  });
});

describe('exportRoutine with weights', () => {
  it('writes the program, the block, the days in order and every slot', () => {
    addOwnExercises();
    const doc = exportRoutine(testDb.db, programId, { includeWeights: true });
    expect(doc.format).toBe('gymtracker-routine');
    expect(doc.version).toBe(1);
    expect(doc.weights).toBe(true);
    expect(doc.program).toEqual({ name: 'Torso / Pierna — 4 días' });
    expect(doc.blocks).toEqual([
      { name: 'Bloque 1', weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1–2', 'control'] },
    ]);
    expect(doc.days).toEqual([
      { ref: 'd1', name: 'Pierna A', weekday: 1 },
      { ref: 'd2', name: 'Torso A', weekday: 2 },
      { ref: 'd3', name: 'Pierna B', weekday: 4 },
      { ref: 'd4', name: 'Torso B', weekday: 5 },
    ]);
    expect(doc.slots).toHaveLength(30);
    expect(doc.slots.filter((s) => s.day === 'd1')).toHaveLength(7);
    expect(doc.slots[1]!.exerciseId).toBe('sq');
    expect(doc.slots[1]!.weeks).toBe(SQUAT);
    expect(doc.slots.at(-2)!.exerciseId).toBe('own-press');
    expect(doc.slots.at(-1)!.exerciseId).toBe('own-archived');
  });

  it('writes only the own exercises that a slot uses, an archived one included', () => {
    addOwnExercises();
    const doc = exportRoutine(testDb.db, programId, { includeWeights: true });
    expect(doc.customExercises.map((e) => e.id)).toEqual(['own-archived', 'own-press']);
    expect(Object.keys(doc.customExercises[0]!).sort()).toEqual(
      [
        'id',
        'name',
        'primaryGroup',
        'secondaryGroups',
        'equipment',
        'increment',
        'unit',
        'bodyweight',
        'fromFloor',
        'unilateral',
        'techniqueNote',
        'videoUrl',
      ].sort(),
    );
  });

  it('keeps the video links of the phone out and the web ones in', () => {
    addOwnExercises();
    const own = minimalBackup().exercises[0]!;
    testDb.db
      .insert(exercises)
      .values({ ...own, id: 'own-web', name: 'Con enlace', videoUrl: 'https://example.com/v' })
      .run();
    const lastDay = testDb.db
      .select()
      .from(days)
      .all()
      .find((d) => d.name === 'Torso B')!;
    testDb.db
      .insert(slots)
      .values({
        ...minimalBackup().slots[0]!,
        uid: 'own-slot3',
        dayId: lastDay.id,
        position: 9,
        exerciseId: 'own-web',
      })
      .run();
    const doc = exportRoutine(testDb.db, programId, { includeWeights: true });
    const text = serializeRoutine(doc);
    for (const sentinel of ['VIDEO-PRIVADO', 'VIDEO-CONTENT', 'file://', 'content://']) {
      expect(text).not.toContain(sentinel);
    }
    expect(text).toContain('https://example.com/v');
    expect(doc.customExercises.map((e) => [e.id, e.videoUrl])).toEqual([
      ['own-archived', null],
      ['own-press', null],
      ['own-web', 'https://example.com/v'],
    ]);
  });

  it('gives a text the parser accepts and is the same every time', () => {
    addOwnExercises();
    const first = serializeRoutine(exportRoutine(testDb.db, programId, { includeWeights: true }));
    const second = serializeRoutine(exportRoutine(testDb.db, programId, { includeWeights: true }));
    expect(second).toBe(first);
    expect(parseRoutine(first).ok).toBe(true);
  });

  it('takes the block that started last, by instant and not by text', () => {
    const base = testDb.db.select().from(blocks).where(eq(blocks.programId, programId)).get()!;
    testDb.db
      .insert(blocks)
      .values([
        // The first has the greater text but the earlier instant (01:00Z against 06:00Z).
        { ...base, id: 'x', name: 'Texto', startAt: '2030-01-01T06:00:00.000+05:00' },
        { ...base, id: 'y', name: 'Empate A', startAt: '2030-01-01T03:00:00.000-03:00' },
        // Same instant as the one before: the greater id wins.
        { ...base, id: 'z', name: 'Empate B', startAt: '2030-01-01T06:00:00.000+00:00' },
      ])
      .run();
    const doc = exportRoutine(testDb.db, programId, { includeWeights: true });
    expect(doc.blocks.map((b) => b.name)).toEqual(['Empate B']);
  });

  it('writes no block for a program without one', () => {
    testDb.db.delete(blocks).run();
    expect(exportRoutine(testDb.db, programId, { includeWeights: true }).blocks).toEqual([]);
  });

  it('throws for a program that does not exist', () => {
    expect(exportError(() => exportRoutine(testDb.db, 'ghost', { includeWeights: true }))).toBe(
      'notFound',
    );
  });

  it('refuses a program without days', () => {
    testDb.db.delete(slots).run();
    testDb.db.delete(days).run();
    expect(exportError(() => exportRoutine(testDb.db, programId, { includeWeights: true }))).toBe(
      'noDays',
    );
  });
});

describe('exportRoutine without weights', () => {
  it('has no kg and weeks relative to 100', () => {
    addOwnExercises();
    const doc = exportRoutine(testDb.db, programId, { includeWeights: false });
    expect(doc.weights).toBe(false);
    expect(doc.slots.every((s) => s.kg === null)).toBe(true);
    expect(doc.slots[1]!.weeks).toBe('4x6@100\n4x5@106.67\n5x3@116.67\n1xmáx@116.67 + 2x5@86.67');
    for (const slot of doc.slots) {
      const reference = waveReference(slot.weeks);
      expect(reference === null || reference === 100).toBe(true);
    }
    expect(parseRoutine(serializeRoutine(doc)).ok).toBe(true);
  });

  it('removes the kg of a range slot', () => {
    testDb.db.update(slots).set({ kg: 62.5, mode: 'range' }).where(eq(slots.uid, 'id7')).run();
    const slot = testDb.db.select().from(slots).where(eq(slots.uid, 'id7')).get();
    expect(slot?.kg).toBe(62.5);
    const doc = exportRoutine(testDb.db, programId, { includeWeights: false });
    expect(doc.slots.some((s) => s.kg !== null)).toBe(false);
  });

  it('carries no weeks for a slot that is not a cycle', () => {
    testDb.db
      .update(slots)
      .set({ mode: 'range', weeks: '4x6@75\n4x5@80' })
      .where(eq(slots.uid, 'id7'))
      .run();
    const cycles = testDb.db
      .select()
      .from(slots)
      .all()
      .filter((slot) => slot.mode === 'wave').length;
    const withWeeks = (includeWeights: boolean) =>
      exportRoutine(testDb.db, programId, { includeWeights }).slots.filter((s) => s.weeks !== '');

    expect(withWeeks(false)).toHaveLength(cycles);
    expect(withWeeks(false).every((s) => s.mode === 'wave')).toBe(true);
    // With weights nothing changes: the text of the slot travels as it is.
    expect(withWeeks(true)).toHaveLength(cycles + 1);
  });
});

describe('exportRoutine with weeks past the limit', () => {
  /** The table has no limit on `weeks`: a copy or a rewrite can leave a longer text. */
  function setWeeks(weeks: string): void {
    testDb.db.update(slots).set({ weeks }).where(eq(slots.uid, 'id4')).run();
  }

  function refused(includeWeights: boolean): unknown {
    try {
      exportRoutine(testDb.db, programId, { includeWeights });
    } catch (error) {
      return error;
    }
    return undefined;
  }

  it.each([true, false])('refuses a text over the limit (weights: %s)', (includeWeights) => {
    const text = `1x1@100${' + 1x1@5'.repeat(497)}${' + 1x1@10'.repeat(2)}`;
    expect(text).toHaveLength(MAX_WAVE_WEEKS_CHARS + 1);
    setWeeks(text);
    const error = refused(includeWeights);
    expect(error).toBeInstanceOf(RoutineExportError);
    expect(error).toMatchObject({ code: 'weeksTooLong' });
  });

  it('exports a text of exactly the limit', () => {
    const text = `1x1@100${' + 1x1@5'.repeat(498)}${' + 1x1@10'}`;
    expect(text).toHaveLength(MAX_WAVE_WEEKS_CHARS);
    setWeeks(text);
    expect(refused(true)).toBeUndefined();
    expect(refused(false)).toBeUndefined();
  });

  it('exports a short text with weights and refuses it without, when it grows', () => {
    const text = `1x1@100${'+1x1@1'.repeat(665)}`;
    expect(text).toHaveLength(3997);
    setWeeks(text);
    const doc = exportRoutine(testDb.db, programId, { includeWeights: true });
    expect(parseRoutine(serializeRoutine(doc)).ok).toBe(true);
    const error = refused(false);
    expect(error).toBeInstanceOf(RoutineExportError);
    expect(error).toMatchObject({ code: 'weeksTooLong' });
  });
});

describe('what never leaves the phone', () => {
  const FORBIDDEN_KEYS = [
    'offsetKg',
    'refOneRm',
    'resetAt',
    'createdAt',
    'startAt',
    'endAt',
    'sessions',
    'goals',
    'adjustments',
    'active',
    'uid',
    'programId',
    'dayId',
    'entries',
    'setLogs',
    'sessionId',
    'entryId',
  ];

  function plantSentinels(): void {
    addOwnExercises();
    testDb.db
      .update(slots)
      .set({
        offsetKg: 7.77,
        resetAt: '2026-11-20T10:00:00.000-03:00',
        weeks: '4x6@93.75\n4x5@100',
      })
      .where(eq(slots.uid, 'id4'))
      .run();
    testDb.db
      .update(blocks)
      .set({ refOneRm: { sq: 123.45 } })
      .run();
    testDb.db
      .update(programs)
      .set({ createdAt: '2001-01-01T10:00:00.000-03:00' })
      .where(eq(programs.id, programId))
      .run();
    const backup = minimalBackup();
    testDb.db
      .insert(sessions)
      .values({ ...backup.sessions[0]!, programId, note: 'NOTA-SECRETA' })
      .run();
    testDb.db
      .insert(entries)
      .values({ ...backup.entries[0]!, slotUid: 'id7', note: 'NOTA-ENTRADA' })
      .run();
    testDb.db
      .insert(setLogs)
      .values({
        ...backup.setLogs[0]!,
        entryId: backup.entries[0]!.id,
        kg: 444.44,
        targetReps: 'REPS-SECRETAS',
      })
      .run();
    testDb.db
      .insert(adjustmentLogs)
      .values({ ...backup.adjustments[0]!, slotUid: 'id7' })
      .run();
    testDb.db.update(goals).set({ kg: 321.5 }).run();
  }

  it.each([true, false])('keeps history and personal data out (weights: %s)', (includeWeights) => {
    plantSentinels();
    const text = serializeRoutine(exportRoutine(testDb.db, programId, { includeWeights }));
    for (const sentinel of [
      '7.77',
      '123.45',
      'NOTA-SECRETA',
      '2001-',
      '321.5',
      'NOTA-ENTRADA',
      '444.44',
      'REPS-SECRETAS',
    ]) {
      expect(text).not.toContain(sentinel);
    }
    for (const key of FORBIDDEN_KEYS) expect(text).not.toContain(`"${key}"`);
    expect(text).not.toContain(programId);
  });

  it('keeps the weight of the author out when weights are not included', () => {
    plantSentinels();
    const text = serializeRoutine(exportRoutine(testDb.db, programId, { includeWeights: false }));
    expect(text).not.toContain('93.75');
    const withWeights = serializeRoutine(
      exportRoutine(testDb.db, programId, { includeWeights: true }),
    );
    expect(withWeights).toContain('93.75');
  });
});
