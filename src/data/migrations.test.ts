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
  alternatives: schema.alternatives,
  app_meta: schema.appMeta,
  blocks: schema.blocks,
  days: schema.days,
  exercises: schema.exercises,
  goals: schema.goals,
  programs: schema.programs,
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
        'alternatives.alternative_id -> exercises CASCADE',
        'alternatives.exercise_id -> exercises CASCADE',
        'blocks.program_id -> programs CASCADE',
        'days.program_id -> programs CASCADE',
        'goals.exercise_id -> exercises RESTRICT',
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
