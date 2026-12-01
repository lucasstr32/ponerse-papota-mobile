import { eq } from 'drizzle-orm';

import { CATALOG_VERSION_KEY } from '@/data/backup/export';
import type { ValidBackup } from '@/data/backup/format';
import { TABLES_CHILD_FIRST } from '@/data/backup/tables';
import type { AppDatabase } from '@/data/db';
import {
  adjustmentLogs,
  alternatives,
  appMeta,
  blocks,
  days,
  entries,
  exercises,
  goals,
  programs,
  sessions,
  setLogs,
  slots,
} from '@/data/schema';
import { CATALOG_RELEASES, seedCatalog, type CatalogRelease } from '@/data/seed/catalog';

/**
 * Replaces everything with the backup: the catalog, the plan, the goals and the log. The catalog
 * version of the file is kept and the releases newer than it are seeded after, so an older
 * backup comes back up to date. It all happens in one transaction: if anything fails the
 * database stays as it was. One statement per row keeps each under the variable limit of
 * older SQLite versions.
 */
export function replaceAll<R>(
  db: AppDatabase<R>,
  backup: ValidBackup,
  releases: readonly CatalogRelease[] = CATALOG_RELEASES,
): void {
  db.transaction((tx) => {
    for (const table of TABLES_CHILD_FIRST) tx.delete(table).run();
    tx.delete(appMeta).where(eq(appMeta.key, CATALOG_VERSION_KEY)).run();

    for (const row of backup.exercises) tx.insert(exercises).values(row).run();
    for (const row of backup.alternatives) tx.insert(alternatives).values(row).run();
    for (const row of backup.programs) tx.insert(programs).values(row).run();
    for (const row of backup.blocks) tx.insert(blocks).values(row).run();
    for (const row of backup.days) tx.insert(days).values(row).run();
    for (const row of backup.slots) tx.insert(slots).values(row).run();
    for (const row of backup.goals) tx.insert(goals).values(row).run();
    for (const row of backup.sessions) tx.insert(sessions).values(row).run();
    for (const row of backup.entries) tx.insert(entries).values(row).run();
    for (const row of backup.setLogs) tx.insert(setLogs).values(row).run();
    for (const row of backup.adjustments) tx.insert(adjustmentLogs).values(row).run();

    const value = String(backup.catalogVersion);
    tx.insert(appMeta)
      .values({ key: CATALOG_VERSION_KEY, value })
      .onConflictDoUpdate({ target: appMeta.key, set: { value } })
      .run();
    seedCatalog(tx, releases);
  });
}
