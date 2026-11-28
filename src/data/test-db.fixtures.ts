import { drizzle } from 'drizzle-orm/sql-js';
import initSqlJs from 'sql.js';

export interface TestDatabase {
  db: ReturnType<typeof drizzle>;
  sqlite: import('sql.js').Database;
  close: () => void;
}

interface TestDatabaseOptions {
  /** Applies the migrations. Nothing to apply until the first migration exists. */
  migrate?: boolean;
}

/** An in-memory SQLite database with foreign keys on, for data layer tests. */
export async function createTestDatabase({
  migrate = true,
}: TestDatabaseOptions = {}): Promise<TestDatabase> {
  const SQL = await initSqlJs({
    // The project has no Node types, so `require.resolve` needs a local signature.
    locateFile: () =>
      (require as unknown as { resolve: (id: string) => string }).resolve(
        'sql.js/dist/sql-wasm.wasm',
      ),
  });
  const sqlite = new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON;');
  const db = drizzle(sqlite);
  void migrate;
  return { db, sqlite, close: () => sqlite.close() };
}
