import { asc, getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';

import type { AppDatabase } from '@/data/db';
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupDocument } from '@/data/backup/format';
import {
  adjustmentLogs,
  alternatives,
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
import { storedCatalogVersion } from '@/data/seed/catalog';
import { toLocalIso } from '@/data/time';

/** The parsed JSON of a cell, or the text as it is when it does not parse. */
function decodeJsonCell(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** A JSON column read raw and decoded by `decodeJsonCell`, so a broken cell does not throw. */
function jsonCell<T>(column: SQLiteColumn): SQL<T> {
  return sql<T>`${column}`.mapWith((raw: unknown) => decodeJsonCell(raw) as T) as SQL<T>;
}

const exerciseColumns = {
  ...getTableColumns(exercises),
  secondaryGroups: jsonCell<(typeof exercises.$inferSelect)['secondaryGroups']>(
    exercises.secondaryGroups,
  ),
};

const blockColumns = {
  ...getTableColumns(blocks),
  rirByWeek: jsonCell<(typeof blocks.$inferSelect)['rirByWeek']>(blocks.rirByWeek),
  refOneRm: jsonCell<(typeof blocks.$inferSelect)['refOneRm']>(blocks.refOneRm),
};

const entryColumns = {
  ...getTableColumns(entries),
  engineInfo: jsonCell<(typeof entries.$inferSelect)['engineInfo']>(entries.engineInfo),
};

/**
 * Reads the whole database as a backup document. Rows come ordered by primary key, so the same
 * data always gives the same text. It does not validate: it writes what is there, so that a
 * database with broken rows can still be saved. A JSON cell that does not parse is written as its
 * raw text instead of failing. Such a file will not pass `parseBackup`.
 */
export function exportBackup<R>(db: AppDatabase<R>, { now }: { now: Date }): BackupDocument {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: toLocalIso(now),
    catalogVersion: storedCatalogVersion(db),
    exercises: db.select(exerciseColumns).from(exercises).orderBy(asc(exercises.id)).all(),
    alternatives: db
      .select()
      .from(alternatives)
      .orderBy(asc(alternatives.exerciseId), asc(alternatives.alternativeId))
      .all(),
    programs: db.select().from(programs).orderBy(asc(programs.id)).all(),
    blocks: db.select(blockColumns).from(blocks).orderBy(asc(blocks.id)).all(),
    days: db.select().from(days).orderBy(asc(days.id)).all(),
    slots: db.select().from(slots).orderBy(asc(slots.uid)).all(),
    goals: db.select().from(goals).orderBy(asc(goals.id)).all(),
    sessions: db.select().from(sessions).orderBy(asc(sessions.id)).all(),
    entries: db.select(entryColumns).from(entries).orderBy(asc(entries.id)).all(),
    setLogs: db.select().from(setLogs).orderBy(asc(setLogs.id)).all(),
    adjustments: db.select().from(adjustmentLogs).orderBy(asc(adjustmentLogs.id)).all(),
  };
}
