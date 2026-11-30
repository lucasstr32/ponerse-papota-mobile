import { sql } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { seedCatalog } from '@/data/seed/catalog';

/**
 * Brings the database to the shape of the app: migrates with foreign keys off, checks that
 * the migrations left no violation, turns the keys back on and seeds the catalog.
 *
 * `runMigrations` has to apply the migrations; it is passed in so this stays free of Expo.
 * The keys go off first because a migration that recreates a table would cascade or fail
 * with them on. The PRAGMA has no effect inside the transaction the migrator opens, so it
 * must run before it. That also means the check runs after the migration is committed: on a
 * violation the database stays migrated, but the error stops the app before it seeds or
 * uses it. The keys are always turned back on, whatever happens.
 */
export async function prepareDatabase<R>(
  db: AppDatabase<R>,
  runMigrations: () => Promise<void>,
): Promise<void> {
  db.run(sql`PRAGMA foreign_keys = OFF`);
  try {
    await runMigrations();
    const violations = db.all(sql`PRAGMA foreign_key_check`);
    if (violations.length > 0) {
      throw new Error(`The migrations left ${violations.length} foreign key violation(s)`);
    }
  } finally {
    db.run(sql`PRAGMA foreign_keys = ON`);
  }
  seedCatalog(db);
}
