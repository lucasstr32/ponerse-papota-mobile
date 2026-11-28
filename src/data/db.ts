import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from '@/data/schema';

const DATABASE_NAME = 'gym-tracker.db';

/** A synchronous Drizzle database over the app schema; `R` is the driver's run result. */
export type AppDatabase<R = unknown> = BaseSQLiteDatabase<'sync', R, typeof schema>;

export function openDatabase() {
  const sqlite = openDatabaseSync(DATABASE_NAME);
  sqlite.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return drizzle(sqlite, { schema });
}
