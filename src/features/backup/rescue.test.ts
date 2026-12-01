import { exportRescueBackup } from '@/features/backup/rescue';
import type { SaveResult } from '@/features/backup/files';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

// The rescue opens the app database by default; the tests pass their own.
jest.mock('@/data/db', () => ({ openDatabase: jest.fn() }));

const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  let next = 0;
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
  testDb.sqlite.run('PRAGMA foreign_keys = OFF');
  testDb.sqlite.run(
    "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('squat-ghost', 'orphan-alt', 0)",
  );
  testDb.sqlite.run("UPDATE blocks SET rir_by_week = '[oops'");
});

afterEach(() => {
  testDb.close();
});

describe('exportRescueBackup', () => {
  it('saves a copy of a database with a broken reference and a broken JSON cell', async () => {
    const save = jest.fn<Promise<SaveResult>, [string, string]>().mockResolvedValue({
      status: 'saved',
      name: 'x.gymbackup',
    });
    const result = await exportRescueBackup({
      open: () => testDb.db as never,
      now: () => NOW,
      save,
    });
    expect(result).toEqual({ status: 'saved', name: 'x.gymbackup' });
    expect(save).toHaveBeenCalledTimes(1);
    const [text, name] = save.mock.calls[0]!;
    expect(name).toBe('gymtracker-2026-12-01-0905.gymbackup');
    expect(text).toContain('orphan-alt');
    expect(text).toContain('"rirByWeek":"[oops"');
  });

  it('passes on what the save gives, canceled included', async () => {
    const save = jest.fn().mockResolvedValue({ status: 'canceled' });
    const result = await exportRescueBackup({ open: () => testDb.db as never, save });
    expect(result).toEqual({ status: 'canceled' });
  });

  it('fails when the database cannot be opened, and saves nothing', async () => {
    const save = jest.fn();
    const result = await exportRescueBackup({
      open: () => {
        throw new Error('cannot open');
      },
      save,
    });
    expect(result).toEqual({ status: 'failed' });
    expect(save).not.toHaveBeenCalled();
  });
});
