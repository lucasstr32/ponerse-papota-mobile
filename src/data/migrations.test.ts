import { getTableColumns } from 'drizzle-orm';

import migrations from '@/data/migrations/migrations';
import * as schema from '@/data/schema';
import {
  applyMigrations,
  createTestDatabase,
  readMigrationFiles,
  type TestDatabase,
} from '@/data/test-db.fixtures';

const TABLES = {
  adjustment_logs: schema.adjustmentLogs,
  alternatives: schema.alternatives,
  app_meta: schema.appMeta,
  blocks: schema.blocks,
  days: schema.days,
  entries: schema.entries,
  exercises: schema.exercises,
  goals: schema.goals,
  programs: schema.programs,
  sessions: schema.sessions,
  set_logs: schema.setLogs,
  slots: schema.slots,
};

let testDb: TestDatabase;

function rows(sql: string): unknown[][] {
  return testDb.sqlite.exec(sql)[0]?.values ?? [];
}

beforeEach(async () => {
  testDb = await createTestDatabase();
});

afterEach(() => {
  testDb.close();
});

it('creates exactly the expected tables', () => {
  const names = rows(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name",
  ).map((row) => row[0]);
  expect(names).toEqual(Object.keys(TABLES).sort());
});

describe('columns', () => {
  it.each(Object.entries(TABLES))('%s matches the schema definition', (name, table) => {
    const actual = rows(`PRAGMA table_info(${name})`).map((row) => row[1]);
    const expected = Object.values(getTableColumns(table)).map((column) => column.name);
    expect([...actual].sort()).toEqual([...expected].sort());
  });
});

describe('defaults', () => {
  function defaultOf(table: string, column: string): unknown {
    return rows(`PRAGMA table_info(${table})`).find((row) => row[1] === column)?.[4];
  }

  it('sets the key defaults', () => {
    expect(defaultOf('slots', 'auto_deload')).toBe('1');
    expect(defaultOf('slots', 'offset_kg')).toBe('0');
    expect(defaultOf('slots', 'weeks')).toBe("''");
    expect(defaultOf('blocks', 'weeks')).toBe('4');
    expect(defaultOf('sessions', 'finished')).toBe('0');
    expect(defaultOf('sessions', 'note')).toBe("''");
    expect(defaultOf('set_logs', 'done')).toBe('0');
    expect(defaultOf('set_logs', 'failed')).toBe('0');
    expect(defaultOf('set_logs', 'is_pr')).toBe('0');
  });
});

describe('foreign keys', () => {
  it('cascade or restrict as designed', () => {
    const actual = Object.keys(TABLES).flatMap((table) =>
      rows(`PRAGMA foreign_key_list(${table})`).map(
        (row) => `${table}.${String(row[3])} -> ${String(row[2])} ${String(row[6])}`,
      ),
    );
    expect(actual.sort()).toEqual(
      [
        'adjustment_logs.session_id -> sessions CASCADE',
        'alternatives.alternative_id -> exercises CASCADE',
        'alternatives.exercise_id -> exercises CASCADE',
        'blocks.program_id -> programs CASCADE',
        'days.program_id -> programs CASCADE',
        'entries.exercise_id -> exercises RESTRICT',
        'entries.session_id -> sessions CASCADE',
        'goals.exercise_id -> exercises RESTRICT',
        'set_logs.entry_id -> entries CASCADE',
        'slots.day_id -> days CASCADE',
        'slots.exercise_id -> exercises RESTRICT',
      ].sort(),
    );
  });
});

it('does nothing when migrated twice', async () => {
  await applyMigrations(testDb.db);
  const applied = rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0];
  expect(applied).toBe(migrations.journal.entries.length);
});

describe('the session log migration', () => {
  it('only creates tables and indexes, so it recreates nothing', () => {
    const bundle = migrations.migrations as Record<string, string>;
    const statements = (bundle['m0001'] ?? '')
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter((statement) => statement !== '');
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement).toMatch(/^CREATE (TABLE|(UNIQUE )?INDEX) /);
    }
  });
});

describe('bundle and disk', () => {
  const files = readMigrationFiles();

  it('lists in the journal the same migrations as the .sql files', () => {
    expect(migrations.journal.entries.map((entry) => `${entry.tag}.sql`)).toEqual(
      files.map(({ file }) => file),
    );
    expect(migrations.journal.entries.map((entry) => entry.idx)).toEqual(files.map((_, i) => i));
  });

  it('bundles each migration with the content of its file', () => {
    const bundle = migrations.migrations as Record<string, string>;
    for (const [index, { sql }] of files.entries()) {
      expect(bundle[`m${String(index).padStart(4, '0')}`]).toBe(sql);
    }
    expect(Object.keys(bundle)).toHaveLength(files.length);
  });
});
