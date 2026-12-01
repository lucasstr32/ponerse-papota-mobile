import { exportRescueBackup } from '@/features/backup/rescue';
import type { SaveResult } from '@/features/backup/files';
import { openDatabase } from '@/data/db';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

// The rescue opens the app database by default; the tests pass their own.
jest.mock('@/data/db', () => ({ openDatabase: jest.fn() }));

const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;

function handle(db: unknown = testDb.db) {
  return { db: db as never, close: jest.fn() };
}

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
      open: () => handle(),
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
    const result = await exportRescueBackup({ open: () => handle(), save });
    expect(result).toEqual({ status: 'canceled' });
  });

  it('closes the connection after reading and before saving', async () => {
    const order: string[] = [];
    const save = jest.fn(async () => {
      order.push('save');
      return { status: 'saved', name: 'x.gymbackup' } as SaveResult;
    });
    const result = await exportRescueBackup({
      open: () => ({ db: testDb.db as never, close: () => order.push('close') }),
      save,
    });
    expect(order).toEqual(['close', 'save']);
    expect(result.status).toBe('saved');
  });

  it('closes the connection when reading fails', async () => {
    const connection = handle({} as never);
    const save = jest.fn();
    const result = await exportRescueBackup({ open: () => connection, save });
    expect(result).toEqual({ status: 'failed' });
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('still gives the result when closing fails', async () => {
    const save = jest.fn().mockResolvedValue({ status: 'saved', name: 'x.gymbackup' });
    const result = await exportRescueBackup({
      open: () => ({
        db: testDb.db as never,
        close: () => {
          throw new Error('cannot close');
        },
      }),
      save,
    });
    expect(result).toEqual({ status: 'saved', name: 'x.gymbackup' });
    expect(console.warn).toHaveBeenCalled();
  });

  it('closes the default connection', async () => {
    const closeSync = jest.fn();
    jest.mocked(openDatabase).mockReturnValue({ $client: { closeSync } } as never);
    const result = await exportRescueBackup({ save: jest.fn() });
    expect(result).toEqual({ status: 'failed' });
    expect(closeSync).toHaveBeenCalledTimes(1);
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
