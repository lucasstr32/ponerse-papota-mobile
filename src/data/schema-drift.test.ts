import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api';

import migrations from '@/data/migrations/migrations';
import * as schema from '@/data/schema';
import {
  applyMigrations,
  createTestDatabase,
  readLatestSnapshot,
  type MigrationBundle,
} from '@/data/test-db.fixtures';

type SnapshotArg = Parameters<typeof generateSQLiteMigration>[0];

interface Snapshot {
  tables: Record<
    string,
    {
      checkConstraints: Record<string, { name: string; value: string }>;
      indexes: Record<string, { where?: string }>;
    }
  >;
}

function latestSnapshot(): Snapshot {
  return readLatestSnapshot() as unknown as Snapshot;
}

describe('schema drift', () => {
  it('matches the latest migration snapshot', async () => {
    const previous = readLatestSnapshot() as SnapshotArg;
    const current = await generateSQLiteDrizzleJson(schema);
    expect(await generateSQLiteMigration(previous, current)).toEqual([]);
  });
});

describe('table recreation', () => {
  // drizzle-kit rewrites `"table".` to `"__new_table".` in CHECK expressions when it
  // recreates a table, using a plain text replacement. Unqualified column names do not
  // depend on that rewrite.
  it('has no qualified column names in CHECK constraints or partial indexes', () => {
    const qualified = /"\w+"\s*\.\s*"/;
    const offenders: string[] = [];
    for (const [table, definition] of Object.entries(latestSnapshot().tables)) {
      for (const check of Object.values(definition.checkConstraints)) {
        if (qualified.test(check.value)) offenders.push(`${table}.${check.name}`);
      }
      for (const [name, index] of Object.entries(definition.indexes)) {
        if (index.where && qualified.test(index.where)) offenders.push(`${table}.${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  const SEED = [
    "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('sq', 'sq', 'chest', 'barbell', 2.5), ('bp', 'bp', 'chest', 'barbell', 2.5)",
    "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('sq', 'bp', 0)",
    "INSERT INTO programs (id, name, active, created_at) VALUES ('p1', 'p1', 1, '2026-11-28T10:00:00.000-03:00')",
    "INSERT INTO days (id, program_id, name, position) VALUES ('d1', 'p1', 'd1', 0)",
    "INSERT INTO slots (uid, day_id, exercise_id, position, mode, sets, rep_min, rep_max, rest_seconds) VALUES ('s1', 'd1', 'sq', 0, 'range', 3, 8, 12, 90)",
    `INSERT INTO blocks (id, program_id, name, weeks, deload_week, rir_by_week, start_at) VALUES ('b1', 'p1', 'b1', 4, 3, '["3","2","1","5"]', '2026-11-28T10:00:00.000-03:00')`,
    "INSERT INTO goals (id, exercise_id, type, kg, reps, created_at) VALUES ('g1', 'sq', 'strength', 100, 5, '2026-11-28T10:00:00.000-03:00')",
  ];

  // One row per table that breaks a rule of that table, and the error it must raise.
  const INVALID: Record<string, [string, string]> = {
    alternatives: [
      "INSERT INTO alternatives (exercise_id, alternative_id, position) VALUES ('sq', 'sq', 5)",
      'CHECK constraint failed: alternatives_distinct_check',
    ],
    blocks: [
      `INSERT INTO blocks (id, program_id, name, weeks, rir_by_week, start_at) VALUES ('b2', 'p1', 'b2', 0, '[]', 'x')`,
      'CHECK constraint failed: blocks_weeks_check',
    ],
    days: [
      "INSERT INTO days (id, program_id, name, position) VALUES ('d2', 'p1', 'd2', -1)",
      'CHECK constraint failed: days_position_check',
    ],
    exercises: [
      "INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('1x', 'x', 'chest', 'barbell', 1)",
      'CHECK constraint failed: exercises_id_check',
    ],
    goals: [
      "INSERT INTO goals (id, type, created_at) VALUES ('g2', 'weight', 'x')",
      'CHECK constraint failed: goals_type_check',
    ],
    programs: [
      "INSERT INTO programs (id, name, active, created_at) VALUES ('p2', 'p2', 1, 'x')",
      'UNIQUE constraint failed: programs.active',
    ],
    slots: [
      "INSERT INTO slots (uid, day_id, exercise_id, position, mode, sets, rep_min, rep_max, rest_seconds) VALUES ('s2', 'd1', 'sq', 1, 'range', 0, 8, 12, 90)",
      'CHECK constraint failed: slots_sets_check',
    ],
  };

  function recreationBundle(statements: string[]): MigrationBundle {
    const bundle = migrations as MigrationBundle;
    const last = bundle.journal.entries[bundle.journal.entries.length - 1];
    if (!last) throw new Error('The migration journal has no entries');
    return {
      journal: {
        entries: [
          ...bundle.journal.entries,
          { idx: last.idx + 1, when: last.when + 1000, tag: 'probe', breakpoints: true },
        ],
      },
      migrations: {
        ...bundle.migrations,
        [`m${String(last.idx + 1).padStart(4, '0')}`]: statements.join(
          '\n--> statement-breakpoint\n',
        ),
      },
    };
  }

  function count(sqlite: import('sql.js').Database, table: string): number {
    return Number(sqlite.exec(`SELECT count(*) FROM ${table}`)[0]?.values[0]?.[0]);
  }

  // The whole schema, without the probe rule and with the table header quoted as in the
  // initial migration (SQLite rewrites it after a RENAME).
  function schemaOf(sqlite: import('sql.js').Database, table: string): unknown[][] {
    const probe = `,\n\tCONSTRAINT "${table}_probe_check" CHECK(1 = 1)`;
    const rows = sqlite.exec(
      'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name',
    )[0]?.values;
    return (rows ?? []).map(([type, name, owner, sql]) => [
      type,
      name,
      owner,
      typeof sql === 'string'
        ? sql.replace(/^CREATE TABLE "(\w+)"/, 'CREATE TABLE `$1`').replace(probe, '')
        : sql,
    ]);
  }

  it.each(Object.keys(INVALID))(
    'keeps the rows and the rules when %s is recreated',
    async (table) => {
      // The migrator runs inside a transaction, where `PRAGMA foreign_keys = OFF` has no
      // effect. Recreating a parent table with foreign keys on fails or cascades, so this
      // test turns them off around the migration, as the app startup will have to.
      const testDb = await createTestDatabase();
      try {
        const { db, sqlite } = testDb;
        for (const statement of SEED) sqlite.run(statement);
        const before = Object.keys(INVALID).map((name) => count(sqlite, name));
        const schemaBefore = schemaOf(sqlite, table);

        const previous = JSON.parse(JSON.stringify(readLatestSnapshot())) as Snapshot;
        const next = JSON.parse(JSON.stringify(previous)) as Snapshot;
        next.tables[table]!.checkConstraints[`${table}_probe_check`] = {
          name: `${table}_probe_check`,
          value: '1 = 1',
        };
        const statements = await generateSQLiteMigration(
          previous as unknown as SnapshotArg,
          next as unknown as SnapshotArg,
        );
        expect(statements.join('\n')).toContain(`__new_${table}`);

        sqlite.run('PRAGMA foreign_keys = OFF');
        await applyMigrations(db, recreationBundle(statements));
        sqlite.run('PRAGMA foreign_keys = ON');

        expect(count(sqlite, '__drizzle_migrations')).toBe(migrations.journal.entries.length + 1);
        const recreated = sqlite.exec(
          `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
        )[0]?.values[0]?.[0];
        expect(recreated).toContain(`CONSTRAINT "${table}_probe_check" CHECK(1 = 1)`);

        expect(schemaOf(sqlite, table)).toEqual(schemaBefore);
        expect(Object.keys(INVALID).map((name) => count(sqlite, name))).toEqual(before);
        expect(sqlite.exec('PRAGMA foreign_key_check')).toEqual([]);
        expect(sqlite.exec('PRAGMA integrity_check')[0]?.values).toEqual([['ok']]);
        const definitions = sqlite.exec('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL')[0];
        expect(definitions?.values.flat().join('\n')).not.toContain('__new_');

        const [insert, message] = INVALID[table]!;
        expect(() => sqlite.run(insert)).toThrow(message);
      } finally {
        testDb.close();
      }
    },
  );
});
