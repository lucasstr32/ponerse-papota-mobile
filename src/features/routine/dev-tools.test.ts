import { exportRoutine, listPrograms } from '@/data/routine/export';
import { parseRoutine, serializeRoutine } from '@/data/routine/format';
import { sessions, slots } from '@/data/schema';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { loadDevRoutineSample } from '@/features/routine/dev-tools';

const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;
let counter: number;

function newId(): string {
  counter += 1;
  return `id${String(counter).padStart(6, '0')}`;
}

beforeEach(async () => {
  counter = 0;
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function load() {
  loadDevRoutineSample(testDb.db, { now: NOW, newId });
  const [program] = listPrograms(testDb.db);
  return program!.id;
}

function shared(includeWeights: boolean): string {
  return serializeRoutine(exportRoutine(testDb.db, load(), { includeWeights }));
}

describe('loadDevRoutineSample', () => {
  it('shares nothing personal, with or without weights', () => {
    for (const includeWeights of [false, true]) {
      const text = shared(includeWeights);
      expect(text).not.toMatch(/offsetKg"?:\s*7\.5/);
      expect(text).not.toContain('Nota de sesión de prueba');
      expect(text).not.toContain('refOneRm');
      expect(text).not.toContain('offsetKg');
      expect(text).not.toContain('resetAt');
      expect(parseRoutine(text).ok).toBe(true);
    }
  });

  it('puts the personal data in the database, so that leaving it out means something', () => {
    load();
    const rows = testDb.db.select().from(slots).all();
    expect(rows.some((row) => row.offsetKg === 7.5 && row.resetAt !== null)).toBe(true);
    expect(
      testDb.db
        .select()
        .from(sessions)
        .all()
        .map((s) => s.note),
    ).toContain('Nota de sesión de prueba');
  });

  it('adds a custom exercise slot with 40 kg at the end of the first leg day', () => {
    const doc = exportRoutine(testDb.db, load(), { includeWeights: true });
    const own = doc.slots.filter((slot) => slot.kg === 40);
    expect(own).toHaveLength(1);
    expect(own[0]!.mode).toBe('range');
    expect(doc.customExercises.map((row) => row.id)).toContain(own[0]!.exerciseId);
    const legDay = doc.slots.filter((slot) => slot.day === own[0]!.day);
    expect(legDay[legDay.length - 1]).toBe(own[0]);
    expect(doc.slots.filter((slot) => slot.exerciseId === 'legpress')[0]!.kg).toBe(100);
  });

  it('exports without weights with every kg null', () => {
    const doc = exportRoutine(testDb.db, load(), { includeWeights: false });
    expect(doc.slots.every((slot) => slot.kg === null)).toBe(true);
  });

  it('can be loaded twice', () => {
    loadDevRoutineSample(testDb.db, { now: NOW, newId });
    expect(() => loadDevRoutineSample(testDb.db, { now: NOW, newId })).not.toThrow();
    expect(listPrograms(testDb.db)).toHaveLength(1);
  });
});
