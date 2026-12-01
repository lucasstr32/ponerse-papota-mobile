import type { AppDatabase } from '@/data/db';
import { TABLES_CHILD_FIRST } from '@/data/backup/tables';
import { appMeta } from '@/data/schema';
import { CATALOG_RELEASES, seedCatalog, type CatalogRelease } from '@/data/seed/catalog';

/**
 * Leaves the database as a fresh install: every table and all of `app_meta` emptied, then the
 * base catalog seeded again. One transaction: if the seeding fails nothing is deleted.
 */
export function wipeAllData<R>(
  db: AppDatabase<R>,
  releases: readonly CatalogRelease[] = CATALOG_RELEASES,
): void {
  db.transaction((tx) => {
    for (const table of TABLES_CHILD_FIRST) tx.delete(table).run();
    tx.delete(appMeta).run();
    seedCatalog(tx, releases);
  });
}
