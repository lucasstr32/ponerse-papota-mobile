import { getTableColumns } from 'drizzle-orm';

import migrations from '@/data/migrations/migrations';
import * as schema from '@/data/schema';
import {
  applyMigrations,
  bundleUpTo,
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

describe('upgrade with data', () => {
  const FIRST_VERSION_TABLES = [
    'alternatives',
    'app_meta',
    'blocks',
    'days',
    'exercises',
    'goals',
    'programs',
    'slots',
  ];

  const SEED = [
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('sq', 'Sentadilla', 'quads', 'barbell', 2.5), ('bp', 'Press banca', 'chest', 'barbell', 2.5)",
    "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('sq', 'bp', 0)",
    "INSERT INTO programs (id, name, active, created_at) VALUES ('p1', 'Programa', 1, '2026-11-28T10:00:00.000-03:00')",
    `INSERT INTO blocks (id, program_id, name, weeks, deload_week, rir_by_week, start_at, ref_one_rm) VALUES ('b1', 'p1', 'Bloque', 4, 3, '["3","2","1","5"]', '2026-11-28T10:00:00.000-03:00', '{"sq":140,"bp":100}')`,
    "INSERT INTO days (id, program_id, name, position) VALUES ('d1', 'p1', 'Dia 1', 0)",
    "INSERT INTO slots (uid, day_id, exercise_id, position, mode, sets, rep_min, rep_max, rest_seconds) VALUES ('s1', 'd1', 'sq', 0, 'range', 3, 8, 12, 90)",
    "INSERT INTO goals (id, exercise_id, type, kg, reps, created_at) VALUES ('g1', 'sq', 'strength', 100, 5, '2026-11-28T10:00:00.000-03:00')",
    "INSERT INTO goals (id, type, reps, created_at) VALUES ('g2', 'reps', 20, '2026-11-28T10:00:00.000-03:00')",
    "INSERT INTO app_meta (key, value) VALUES ('seeded', '1')",
  ];

  function dump(table: string): unknown[][] {
    return rows(`SELECT * FROM ${table} ORDER BY rowid`);
  }

  function definitions(): unknown[][] {
    const owners = FIRST_VERSION_TABLES.map((name) => `'${name}'`).join(', ');
    return rows(
      `SELECT type, name, tbl_name, sql FROM sqlite_master WHERE tbl_name IN (${owners}) ORDER BY type, name`,
    );
  }

  it('keeps every row and rule of the first version and adds the session log', async () => {
    testDb.close();
    testDb = await createTestDatabase({ migrate: false });
    const { db, sqlite } = testDb;

    // (a) the cut worked: only the first version exists.
    await applyMigrations(db, bundleUpTo(1));
    const created = rows(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name",
    ).map((row) => row[0]);
    expect(created).toEqual([...FIRST_VERSION_TABLES].sort());
    expect(rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0]).toBe(1);

    // (b) raw SQL, because the TypeScript schema is already the newest one.
    for (const statement of SEED) sqlite.run(statement);

    // (c) what the first version holds.
    const rowsBefore = FIRST_VERSION_TABLES.map(dump);
    const definitionsBefore = definitions();
    expect(rowsBefore.every((table) => table.length > 0)).toBe(true);

    // (d) the whole bundle with foreign keys on, as the app does.
    await applyMigrations(db);

    // (e) nothing was lost or rewritten.
    expect(FIRST_VERSION_TABLES.map(dump)).toEqual(rowsBefore);
    expect(definitions()).toEqual(definitionsBefore);
    expect(rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0]).toBe(
      migrations.journal.entries.length,
    );
    expect(sqlite.exec('PRAGMA foreign_key_check')).toEqual([]);
    expect(sqlite.exec('PRAGMA integrity_check')[0]?.values).toEqual([['ok']]);

    // (f) the new tables work and protect the seeded exercise.
    sqlite.run(
      "INSERT INTO sessions (id, created_at, date, program_id, day_id, day_name, start_at) VALUES ('se1', '2026-11-28T11:00:00.000-03:00', '2026-11-28T11:00:00.000-03:00', 'p1', 'd1', 'Dia 1', '2026-11-28T11:00:00.000-03:00')",
    );
    sqlite.run(
      `INSERT INTO entries (id, session_id, exercise_id, exercise_name, mode, rest_seconds, unit, increment, engine_info, position) VALUES ('en1', 'se1', 'sq', 'Sentadilla', 'range', 90, 'reps', 2.5, '{"mode":"range"}', 0)`,
    );
    expect(() => sqlite.run("DELETE FROM exercises WHERE id = 'sq'")).toThrow(
      'FOREIGN KEY constraint failed',
    );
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
