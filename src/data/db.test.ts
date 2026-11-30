import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';

import { openDatabase } from '@/data/db';
import { databaseDiagnostics } from '@/data/diagnostics';
import migrations from '@/data/migrations/migrations';
import { prepareDatabase } from '@/data/startup';

jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn() }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: jest.fn() }));
jest.mock('@/data/startup', () => ({ prepareDatabase: jest.fn() }));
jest.mock('@/data/diagnostics', () => ({ databaseDiagnostics: jest.fn() }));

const execSync = jest.fn();

// `startDatabase` keeps its promise between calls, so each test gets a fresh copy of the module.
function freshModule(): typeof import('@/data/db') {
  let loaded: typeof import('@/data/db') | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual('@/data/db');
  });
  return loaded!;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.mocked(openDatabaseSync).mockReturnValue({ execSync } as never);
  jest.mocked(prepareDatabase).mockResolvedValue(undefined);
  jest.mocked(databaseDiagnostics).mockReturnValue({ sqliteVersion: '3.50.0' } as never);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('opens the database with WAL and foreign keys enabled', () => {
  expect(openDatabase()).toBeDefined();

  expect(openDatabaseSync).toHaveBeenCalledWith('gym-tracker.db');
  expect(execSync).toHaveBeenCalledWith('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
});

describe('startDatabase', () => {
  it('opens and prepares the database once, however many times it is called', async () => {
    const { startDatabase: start } = freshModule();
    const [first, second] = await Promise.all([start(), start()]);
    await start();

    expect(first).toBe(second);
    expect(openDatabaseSync).toHaveBeenCalledTimes(1);
    expect(prepareDatabase).toHaveBeenCalledTimes(1);
  });

  it('prepares the database with the bundled migrations', async () => {
    const { startDatabase: start } = freshModule();
    const db = await start();

    const [prepared, runMigrations] = jest.mocked(prepareDatabase).mock.calls[0]!;
    expect(prepared).toBe(db);
    jest.mocked(migrate).mockResolvedValue(undefined);
    await runMigrations();
    expect(migrate).toHaveBeenCalledWith(db, migrations);
  });

  it('tries again after a failure', async () => {
    const { startDatabase: start } = freshModule();
    jest.mocked(prepareDatabase).mockRejectedValueOnce(new Error('disk full'));

    await expect(start()).rejects.toThrow('disk full');
    await expect(start()).resolves.toBeDefined();
    expect(prepareDatabase).toHaveBeenCalledTimes(2);
    expect(openDatabaseSync).toHaveBeenCalledTimes(2);
  });

  it('keeps a good startup when the diagnostics fail', async () => {
    const { startDatabase: start } = freshModule();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failure = new Error('no julianday');
    jest.mocked(databaseDiagnostics).mockImplementation(() => {
      throw failure;
    });

    await expect(start()).resolves.toBeDefined();
    expect(warn).toHaveBeenCalledWith('[database] diagnostics failed', failure);
    await start();
    expect(openDatabaseSync).toHaveBeenCalledTimes(1);
  });

  it('logs the diagnostics in development only', async () => {
    const info = jest.mocked(console.info);
    await freshModule().startDatabase();
    expect(info).toHaveBeenCalledWith('[database]', { sqliteVersion: '3.50.0' });

    info.mockClear();
    const flags = globalThis as unknown as { __DEV__: boolean };
    const previous = flags.__DEV__;
    flags.__DEV__ = false;
    try {
      await freshModule().startDatabase();
    } finally {
      flags.__DEV__ = previous;
    }
    expect(info).not.toHaveBeenCalled();
  });
});
