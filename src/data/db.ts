import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { openDatabaseSync } from 'expo-sqlite';

import { databaseDiagnostics } from '@/data/diagnostics';
import migrations from '@/data/migrations/migrations';
import * as schema from '@/data/schema';
import { prepareDatabase } from '@/data/startup';

const DATABASE_NAME = 'gym-tracker.db';

/** A synchronous Drizzle database over the app schema; `R` is the driver's run result. */
export type AppDatabase<R = unknown> = BaseSQLiteDatabase<'sync', R, typeof schema>;

export function openDatabase() {
  const sqlite = openDatabaseSync(DATABASE_NAME);
  sqlite.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return drizzle(sqlite, { schema });
}

let starting: Promise<ReturnType<typeof openDatabase>> | null = null;

/**
 * Opens the database, migrates it and seeds the catalog, once per run of the app: every call
 * gets the same promise. If it fails, the next call tries again.
 */
export function startDatabase(): Promise<ReturnType<typeof openDatabase>> {
  if (starting === null) {
    starting = (async () => {
      const db = openDatabase();
      await prepareDatabase(db, () => migrate(db, migrations));
      if (__DEV__) {
        try {
          console.info('[database]', databaseDiagnostics(db));
        } catch (error) {
          console.warn('[database] diagnostics failed', error);
        }
      }
      return db;
    })();
    starting.catch(() => {
      starting = null;
    });
  }
  return starting;
}
