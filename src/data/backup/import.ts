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
import { planSessionMerge } from '@/domain/session-merge';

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

export interface ImportPreview {
  summary: {
    exportedAt: string;
    exercises: { total: number; custom: number };
    programs: { total: number; activeName: string | null };
    sessions: { total: number; first: string | null; last: string | null };
    goals: number;
    adjustments: number;
  };
  /** What "merge sessions" would do with this backup on this database. */
  merge: { sessionsToAdd: number; sessionsSkipped: number; exercisesToAdd: number };
}

/** What a merge would write: the ids of the sessions and the exercises they need. */
interface MergePlan {
  sessionIds: Set<string>;
  skipped: number;
  missingExerciseIds: Set<string>;
}

function planMerge<R>(db: AppDatabase<R>, backup: ValidBackup): MergePlan {
  const local = db.select({ id: sessions.id, createdAt: sessions.createdAt }).from(sessions).all();
  const plan = planSessionMerge(local, backup.sessions);
  const sessionIds = new Set(plan.add);
  const used = new Set(
    backup.entries.filter((entry) => sessionIds.has(entry.sessionId)).map((e) => e.exerciseId),
  );
  const have = new Set(
    db
      .select({ id: exercises.id })
      .from(exercises)
      .all()
      .map((row) => row.id),
  );
  const missingExerciseIds = new Set([...used].filter((id) => !have.has(id)));
  return { sessionIds, skipped: plan.skipped.length, missingExerciseIds };
}

function instantOf(text: string): number {
  return Date.parse(text);
}

/**
 * What the backup holds and what a merge would do, without writing anything. The numbers of
 * `merge` are the ones `mergeSessions` returns on the same database.
 */
export function previewImport<R>(db: AppDatabase<R>, backup: ValidBackup): ImportPreview {
  const plan = planMerge(db, backup);
  const dates = [...backup.sessions].sort((a, b) => instantOf(a.date) - instantOf(b.date));
  return {
    summary: {
      exportedAt: backup.exportedAt,
      exercises: {
        total: backup.exercises.length,
        custom: backup.exercises.filter((row) => !row.isBase).length,
      },
      programs: {
        total: backup.programs.length,
        activeName: backup.programs.find((row) => row.active)?.name ?? null,
      },
      sessions: {
        total: backup.sessions.length,
        first: dates[0]?.date ?? null,
        last: dates[dates.length - 1]?.date ?? null,
      },
      goals: backup.goals.length,
      adjustments: backup.adjustments.length,
    },
    merge: {
      sessionsToAdd: plan.sessionIds.size,
      sessionsSkipped: plan.skipped,
      exercisesToAdd: plan.missingExerciseIds.size,
    },
  };
}

/**
 * Adds the sessions of the backup that the database does not have, with their entries, sets and
 * adjustments, plus the exercises they use that are missing. What is local wins: a session with
 * the same id or the same instant is skipped, and an exercise that exists is kept as it is. The
 * plan, the goals, the catalog version and the existing sessions are not touched. One
 * transaction: if anything fails nothing is written. `isPr` and `achievedAt` are not recomputed.
 */
export function mergeSessions<R>(
  db: AppDatabase<R>,
  backup: ValidBackup,
): { added: number; skipped: number; exercisesAdded: number } {
  return db.transaction((tx) => {
    const plan = planMerge(tx, backup);
    for (const row of backup.exercises) {
      if (plan.missingExerciseIds.has(row.id)) tx.insert(exercises).values(row).run();
    }
    const addedEntries = new Set<string>();
    for (const row of backup.sessions) {
      if (plan.sessionIds.has(row.id)) tx.insert(sessions).values(row).run();
    }
    for (const row of backup.entries) {
      if (!plan.sessionIds.has(row.sessionId)) continue;
      addedEntries.add(row.id);
      tx.insert(entries).values(row).run();
    }
    for (const row of backup.setLogs) {
      if (addedEntries.has(row.entryId)) tx.insert(setLogs).values(row).run();
    }
    for (const row of backup.adjustments) {
      if (plan.sessionIds.has(row.sessionId)) tx.insert(adjustmentLogs).values(row).run();
    }
    return {
      added: plan.sessionIds.size,
      skipped: plan.skipped,
      exercisesAdded: plan.missingExerciseIds.size,
    };
  });
}
