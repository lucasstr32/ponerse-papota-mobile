import { asc, eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupDocument } from '@/data/backup/format';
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
import { toLocalIso } from '@/data/time';

export const CATALOG_VERSION_KEY = 'catalog_version';

/** The catalog version kept in `app_meta`, or 0 when it is missing or is not a number. */
export function storedCatalogVersion<R>(db: AppDatabase<R>): number {
  const row = db.select().from(appMeta).where(eq(appMeta.key, CATALOG_VERSION_KEY)).get();
  return row !== undefined && /^\d+$/.test(row.value) ? Number(row.value) : 0;
}

/**
 * Reads the whole database as a backup document. Rows come ordered by primary key, so the same
 * data always gives the same text. It does not validate: it writes what is there, so that a
 * database with broken rows can still be saved. Such a file will not pass `parseBackup`.
 */
export function exportBackup<R>(db: AppDatabase<R>, { now }: { now: Date }): BackupDocument {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: toLocalIso(now),
    catalogVersion: storedCatalogVersion(db),
    exercises: db.select().from(exercises).orderBy(asc(exercises.id)).all(),
    alternatives: db
      .select()
      .from(alternatives)
      .orderBy(asc(alternatives.exerciseId), asc(alternatives.alternativeId))
      .all(),
    programs: db.select().from(programs).orderBy(asc(programs.id)).all(),
    blocks: db.select().from(blocks).orderBy(asc(blocks.id)).all(),
    days: db.select().from(days).orderBy(asc(days.id)).all(),
    slots: db.select().from(slots).orderBy(asc(slots.uid)).all(),
    goals: db.select().from(goals).orderBy(asc(goals.id)).all(),
    sessions: db.select().from(sessions).orderBy(asc(sessions.id)).all(),
    entries: db.select().from(entries).orderBy(asc(entries.id)).all(),
    setLogs: db.select().from(setLogs).orderBy(asc(setLogs.id)).all(),
    adjustments: db.select().from(adjustmentLogs).orderBy(asc(adjustmentLogs.id)).all(),
  };
}
