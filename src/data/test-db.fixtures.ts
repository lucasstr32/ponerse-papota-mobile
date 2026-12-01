import { drizzle } from 'drizzle-orm/sql-js';
import { migrate as migrateWithBundle } from 'drizzle-orm/expo-sqlite/migrator';
import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import initSqlJs from 'sql.js';

import migrations from '@/data/migrations/migrations';
import * as schema from '@/data/schema';

// The project has no Node types, so Node modules are reached through a typed `require`.
interface NodeRequire {
  (id: 'node:fs'): {
    readdirSync: (dir: string) => string[];
    readFileSync: (file: string, encoding: 'utf8') => string;
  };
  resolve: (id: string) => string;
}
const nodeRequire = require as unknown as NodeRequire;

/** The `.sql` files in the migrations folder on disk, in name order. */
export function readMigrationFiles(): { file: string; sql: string }[] {
  const { readdirSync, readFileSync } = nodeRequire('node:fs');
  const folder = nodeRequire.resolve('./migrations/migrations').replace(/[\\/][^\\/]*$/, '');
  return readdirSync(folder)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(`${folder}/${file}`, 'utf8') }));
}

/** The snapshot drizzle-kit wrote for the newest migration in the journal. */
export function readLatestSnapshot(): Record<string, unknown> {
  const { readFileSync } = nodeRequire('node:fs');
  const folder = nodeRequire.resolve('./migrations/migrations').replace(/[\\/][^\\/]*$/, '');
  const journal = JSON.parse(readFileSync(`${folder}/meta/_journal.json`, 'utf8')) as {
    entries: { idx: number }[];
  };
  const latest = journal.entries[journal.entries.length - 1];
  if (!latest) throw new Error('The migration journal has no entries');
  const name = `${String(latest.idx).padStart(4, '0')}_snapshot.json`;
  return JSON.parse(readFileSync(`${folder}/meta/${name}`, 'utf8')) as Record<string, unknown>;
}

/** The shape of the bundle the app ships: the journal and one SQL string per migration. */
export interface MigrationBundle {
  journal: {
    entries: { idx: number; when: number; tag: string; breakpoints: boolean }[];
  };
  migrations: Record<string, string>;
}

/** The bundle cut to its first `count` migrations, as a database at an older version has it. */
export function bundleUpTo(count: number, bundle: MigrationBundle = migrations): MigrationBundle {
  if (!Number.isInteger(count) || count < 1 || count > bundle.journal.entries.length) {
    throw new Error(`Cannot cut the bundle at ${count} of ${bundle.journal.entries.length}`);
  }
  const entries = bundle.journal.entries.slice(0, count);
  return {
    journal: { entries },
    migrations: Object.fromEntries(
      entries.map(({ idx }) => {
        const key = `m${String(idx).padStart(4, '0')}`;
        const sql = bundle.migrations[key];
        if (sql === undefined) throw new Error(`The bundle has no migration ${key}`);
        return [key, sql];
      }),
    ),
  };
}

/** The bundle plus one more migration made of `statements`, as a later release would add. */
export function withExtraMigration(
  statements: string[],
  bundle: MigrationBundle = migrations,
): MigrationBundle {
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

export interface TestDatabase {
  db: ReturnType<typeof drizzle<typeof schema>>;
  sqlite: import('sql.js').Database;
  close: () => void;
}

interface TestDatabaseOptions {
  /** Applies the migration bundle the app ships. On by default. */
  migrate?: boolean;
}

/**
 * Applies the same migration bundle the app runs. The Expo migrator is typed for the Expo
 * driver but only uses the dialect and session, which the sql.js driver shares: this is the
 * single cast that makes the two fit.
 */
export async function applyMigrations(
  db: TestDatabase['db'],
  bundle: MigrationBundle = migrations,
): Promise<void> {
  await migrateWithBundle(db as unknown as ExpoSQLiteDatabase<typeof schema>, bundle);
}

/** Primary key of each table, in the order the dump sorts by. */
export const DUMP_ORDER: Record<string, string> = {
  adjustment_logs: 'id',
  alternatives: 'exercise_id, alternative_id',
  app_meta: 'key',
  blocks: 'id',
  days: 'id',
  entries: 'id',
  exercises: 'id',
  goals: 'id',
  programs: 'id',
  sessions: 'id',
  set_logs: 'id',
  slots: 'uid',
};

/** Every row of the 12 tables as the database stores it, sorted by primary key, not by rowid. */
export function dumpTables(sqlite: import('sql.js').Database): Record<string, unknown[][]> {
  return Object.fromEntries(
    Object.entries(DUMP_ORDER).map(([table, order]) => [
      table,
      sqlite.exec(`SELECT * FROM ${table} ORDER BY ${order}`)[0]?.values ?? [],
    ]),
  );
}

/** An in-memory SQLite database with foreign keys on, for data layer tests. */
export async function createTestDatabase({
  migrate = true,
}: TestDatabaseOptions = {}): Promise<TestDatabase> {
  const SQL = await initSqlJs({
    locateFile: () => nodeRequire.resolve('sql.js/dist/sql-wasm.wasm'),
  });
  const sqlite = new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON;');
  const db = drizzle(sqlite, { schema });
  if (migrate) await applyMigrations(db);
  return { db, sqlite, close: () => sqlite.close() };
}
