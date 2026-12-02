import { minimalBackup } from '@/data/backup/backup.fixtures';
import { exportBackup } from '@/data/backup/export';
import { parseBackup, serializeBackup } from '@/data/backup/format';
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
import { toLocalIso } from '@/data/time';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

describe('exportBackup', () => {
  it('writes the catalog of a fresh install and nothing else', () => {
    const doc = exportBackup(testDb.db, { now: NOW });
    expect(doc.format).toBe('gymtracker-backup');
    expect(doc.version).toBe(1);
    expect(doc.exportedAt).toBe(toLocalIso(NOW));
    expect(doc.exportedAt).toMatch(/^2026-12-01T\d\d:00:00\.000[+-]\d\d:\d\d$/);
    expect(Date.parse(doc.exportedAt)).toBe(NOW.getTime());
    expect(doc.catalogVersion).toBe(1);
    expect(doc.exercises).toHaveLength(90);
    expect(doc.alternatives).toHaveLength(46);
    for (const table of [
      'programs',
      'blocks',
      'days',
      'slots',
      'goals',
      'sessions',
      'entries',
      'setLogs',
      'adjustments',
    ] as const) {
      expect(doc[table]).toEqual([]);
    }
    expect(parseBackup(serializeBackup(doc)).ok).toBe(true);
  });

  it('writes the starter program', () => {
    let next = 0;
    seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
    const doc = exportBackup(testDb.db, { now: NOW });
    expect(doc.programs).toHaveLength(1);
    expect(doc.blocks).toHaveLength(1);
    expect(doc.days).toHaveLength(4);
    expect(doc.slots).toHaveLength(28);
    expect(doc.goals).toHaveLength(3);
    expect(parseBackup(serializeBackup(doc)).ok).toBe(true);
  });

  it('writes the log and gives a text the parser accepts', () => {
    insertMinimalLog();
    const doc = exportBackup(testDb.db, { now: NOW });
    expect(doc.sessions).toHaveLength(1);
    expect(doc.entries).toHaveLength(1);
    expect(doc.setLogs).toHaveLength(1);
    expect(doc.adjustments).toHaveLength(1);
    const result = parseBackup(serializeBackup(doc));
    if (!result.ok) throw new Error(result.issues.join('\n'));
  });

  it('gives the same text twice', () => {
    insertMinimalLog();
    const first = serializeBackup(exportBackup(testDb.db, { now: NOW }));
    const second = serializeBackup(exportBackup(testDb.db, { now: NOW }));
    expect(second).toBe(first);
  });

  it('still writes a database with a broken reference, which the parser then rejects', () => {
    testDb.sqlite.run('PRAGMA foreign_keys = OFF');
    testDb.sqlite.run(
      "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('squat-ghost', 'box', 0)",
    );
    testDb.sqlite.run('PRAGMA foreign_keys = ON');
    const doc = exportBackup(testDb.db, { now: NOW });
    expect(doc.alternatives).toContainEqual({
      exerciseId: 'squat-ghost',
      alternativeId: 'box',
      position: 0,
    });
    const result = parseBackup(serializeBackup(doc));
    expect(result).toMatchObject({ ok: false, error: 'invalid' });
    expect(result.ok ? [] : result.issues.join('\n')).toContain('alternatives.');
  });
});

describe('exportBackup with broken JSON cells', () => {
  it('writes a broken exercise cell as its raw text and keeps the rest of the row', () => {
    const before = exportBackup(testDb.db, { now: NOW }).exercises.find((row) => row.id === 'bp')!;
    testDb.sqlite.run("UPDATE exercises SET secondary_groups = '[oops' WHERE id = 'bp'");
    const doc = exportBackup(testDb.db, { now: NOW });
    const row = doc.exercises.find((item) => item.id === 'bp')!;
    expect(row.secondaryGroups).toBe('[oops');
    expect({ ...row, secondaryGroups: before.secondaryGroups }).toEqual(before);
    expect(parseBackup(serializeBackup(doc))).toMatchObject({ ok: false, error: 'invalid' });
  });

  it.each(['rir_by_week', 'ref_one_rm'] as const)(
    'writes a broken blocks.%s cell as its raw text',
    (column) => {
      insertMinimalLog();
      testDb.sqlite.run(`UPDATE blocks SET ${column} = '[oops' WHERE id = 'b1'`);
      const doc = exportBackup(testDb.db, { now: NOW });
      const row = doc.blocks[0]!;
      expect(column === 'rir_by_week' ? row.rirByWeek : row.refOneRm).toBe('[oops');
      expect(row.name).toBe('Bloque 1');
      expect(parseBackup(serializeBackup(doc))).toMatchObject({ ok: false, error: 'invalid' });
    },
  );

  it('writes a broken entries.engine_info cell as its raw text', () => {
    insertMinimalLog();
    testDb.sqlite.run("UPDATE entries SET engine_info = '[oops' WHERE id = 'en1'");
    const doc = exportBackup(testDb.db, { now: NOW });
    expect(doc.entries[0]!.engineInfo).toBe('[oops');
    expect(doc.entries[0]!.exerciseName).toBe('Press propio');
    expect(parseBackup(serializeBackup(doc))).toMatchObject({ ok: false, error: 'invalid' });
  });
});

/** The log and plan of the minimal backup, inserted row by row. */
function insertMinimalLog(): void {
  const doc = minimalBackup();
  const { db } = testDb;
  db.insert(exercises).values(doc.exercises).run();
  db.insert(programs).values(doc.programs).run();
  db.insert(blocks).values(doc.blocks).run();
  db.insert(days).values(doc.days).run();
  db.insert(slots).values(doc.slots).run();
  db.insert(goals).values(doc.goals).run();
  db.insert(sessions).values(doc.sessions).run();
  db.insert(entries).values(doc.entries).run();
  db.insert(setLogs).values(doc.setLogs).run();
  db.insert(adjustmentLogs).values(doc.adjustments).run();
}
