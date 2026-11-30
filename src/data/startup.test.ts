import { generateSQLiteMigration } from 'drizzle-kit/api';

import migrations from '@/data/migrations/migrations';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { ForeignKeyViolationError, isForeignKeyViolation, prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  readLatestSnapshot,
  withExtraMigration,
  type MigrationBundle,
  type TestDatabase,
} from '@/data/test-db.fixtures';

type SnapshotArg = Parameters<typeof generateSQLiteMigration>[0];

interface Snapshot {
  tables: Record<string, { checkConstraints: Record<string, { name: string; value: string }> }>;
}

let testDb: TestDatabase;

beforeEach(async () => {
  // Foreign keys are on from the start, as the app opens its database.
  testDb = await createTestDatabase({ migrate: false });
});

afterEach(() => {
  testDb.close();
});

function scalar(sql: string): unknown {
  return testDb.sqlite.exec(sql)[0]?.values[0]?.[0];
}

function rows(sql: string): unknown[][] {
  return testDb.sqlite.exec(sql)[0]?.values ?? [];
}

const COUNTS = ['exercises', 'alternatives', 'slots', 'goals'];

function counts(): number[] {
  return COUNTS.map((table) => Number(scalar(`SELECT count(*) FROM ${table}`)));
}

function open(bundle: MigrationBundle = migrations) {
  return prepareDatabase(testDb.db, () => applyMigrations(testDb.db, bundle));
}

describe('prepareDatabase', () => {
  it('migrates and seeds an empty database', async () => {
    await open();
    expect(
      scalar(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'",
      ),
    ).toBe(12);
    expect(rows('SELECT created_at FROM __drizzle_migrations ORDER BY id')).toEqual(
      migrations.journal.entries.map((entry) => [entry.when]),
    );
    expect(scalar('PRAGMA foreign_keys')).toBe(1);
    expect(rows('PRAGMA foreign_key_check')).toEqual([]);
    expect(scalar('SELECT count(*) FROM exercises')).toBe(90);
    expect(scalar('SELECT count(*) FROM alternatives')).toBe(46);
    expect(scalar("SELECT value FROM app_meta WHERE key = 'catalog_version'")).toBe('1');
  });

  it('does nothing on a second opening', async () => {
    await open();
    const before = {
      migrations: rows('SELECT * FROM __drizzle_migrations'),
      exercises: rows('SELECT * FROM exercises ORDER BY id'),
      alternatives: rows('SELECT * FROM alternatives ORDER BY exercise_id, position'),
      meta: rows('SELECT * FROM app_meta'),
    };
    await open();
    expect({
      migrations: rows('SELECT * FROM __drizzle_migrations'),
      exercises: rows('SELECT * FROM exercises ORDER BY id'),
      alternatives: rows('SELECT * FROM alternatives ORDER BY exercise_id, position'),
      meta: rows('SELECT * FROM app_meta'),
    }).toEqual(before);
    expect(scalar('PRAGMA foreign_keys')).toBe(1);
  });

  it('recreates a parent table without losing the rows that depend on it', async () => {
    await open();
    seedStarterProgram(testDb.db, { now: new Date('2026-11-30T12:00:00.000Z'), newId: counter() });
    const before = counts();
    expect(before).toEqual([90, 46, 28, 3]);

    const previous = JSON.parse(JSON.stringify(readLatestSnapshot())) as Snapshot;
    const next = JSON.parse(JSON.stringify(previous)) as Snapshot;
    next.tables['exercises']!.checkConstraints['exercises_probe_check'] = {
      name: 'exercises_probe_check',
      value: '1 = 1',
    };
    const statements = await generateSQLiteMigration(
      previous as unknown as SnapshotArg,
      next as unknown as SnapshotArg,
    );
    expect(statements.join('\n')).toContain('__new_exercises');

    await open(withExtraMigration(statements));

    expect(scalar("SELECT sql FROM sqlite_master WHERE name = 'exercises'")).toContain(
      'exercises_probe_check',
    );
    expect(counts()).toEqual(before);
    expect(rows('PRAGMA foreign_key_check')).toEqual([]);
    expect(scalar('PRAGMA foreign_keys')).toBe(1);
  });

  it('throws on a migration that leaves a foreign key violation, with the keys back on', async () => {
    const ghost = withExtraMigration([
      "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('ghost', 'phantom', 0)",
    ]);
    const error: unknown = await open(ghost).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(isForeignKeyViolation(error)).toBe(true);
    // One row per broken key: the orphan row points at two missing exercises.
    expect((error as ForeignKeyViolationError).violations).toBe(2);
    expect((error as Error).message).toContain('foreign key');
    expect(scalar('PRAGMA foreign_keys')).toBe(1);
    expect(rows('SELECT * FROM app_meta')).toEqual([]);
    expect(scalar('SELECT count(*) FROM exercises')).toBe(0);
  });

  it('fails again on every later opening', async () => {
    // The ghost migration stays registered and its orphan row stays in place, so opening the
    // app again cannot fix it: the way out is to export the data, not to retry.
    const ghost = withExtraMigration([
      "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('ghost', 'phantom', 0)",
    ]);
    for (let attempt = 0; attempt < 2; attempt++) {
      const error: unknown = await open(ghost).then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(isForeignKeyViolation(error)).toBe(true);
      expect(scalar('PRAGMA foreign_keys')).toBe(1);
      expect(rows('SELECT * FROM app_meta')).toEqual([]);
      expect(scalar('SELECT count(*) FROM exercises')).toBe(0);
      expect(scalar('SELECT count(*) FROM alternatives')).toBe(1);
      expect(scalar('SELECT count(*) FROM __drizzle_migrations')).toBe(
        ghost.journal.entries.length,
      );
    }
  });

  it('passes on the error of the migrator, with the keys back on', async () => {
    const failure = new Error('migration exploded');
    await expect(prepareDatabase(testDb.db, () => Promise.reject(failure))).rejects.toBe(failure);
    expect(scalar('PRAGMA foreign_keys')).toBe(1);
    expect(scalar("SELECT count(*) FROM sqlite_master WHERE type = 'table'")).toBe(0);
  });
});

describe('isForeignKeyViolation', () => {
  it('recognizes an error by its name', () => {
    const error = new Error('anything');
    error.name = 'ForeignKeyViolationError';
    expect(isForeignKeyViolation(error)).toBe(true);
  });

  it('rejects an error with another name', () => {
    const error = new Error('anything');
    error.name = 'OtherError';
    expect(isForeignKeyViolation(error)).toBe(false);
  });
});

function counter(): () => string {
  let n = 0;
  return () => `id${String(++n).padStart(3, '0')}`;
}
