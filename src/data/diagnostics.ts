import { sql, type SQL } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';

export interface DatabaseDiagnostics {
  sqliteVersion: string;
  foreignKeys: boolean;
  migrations: number;
  exercises: number;
  alternatives: number;
  /** Instants with different offsets compare by the moment they name. */
  instantOrder: boolean;
  /** A CHECK of the catalog fires with its own name. */
  catalogCheck: boolean;
  /** A CHECK of the log fires with its own name. */
  logCheck: boolean;
}

function value<T>(db: AppDatabase<unknown>, query: SQL): T {
  return db.get<{ v: T }>(query).v;
}

/** The message of an error and of its causes, in one text: Drizzle and Expo wrap the original. */
function messagesOf(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null && depth < 5; depth++) {
    messages.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return messages.join('\n');
}

/** Runs an insert that must break `constraint`, and undoes it whatever happens. */
function breaks(db: AppDatabase<unknown>, insert: SQL, constraint: string): boolean {
  db.run(sql`SAVEPOINT diagnostics`);
  try {
    db.run(insert);
    return false;
  } catch (error) {
    // The driver wraps the message, so the name of the constraint is looked up inside it.
    return messagesOf(error).includes(constraint);
  } finally {
    db.run(sql`ROLLBACK TO diagnostics`);
    db.run(sql`RELEASE diagnostics`);
  }
}

/**
 * Checks, on the SQLite the app really runs on, what the data layer depends on: the foreign
 * keys, the migrations, the seed, the order of instants and the CHECK constraints. It only
 * reads, but for two invalid inserts that a savepoint always rolls back. It is meant to run
 * in development, not in the release.
 */
export function databaseDiagnostics<R>(db: AppDatabase<R>): DatabaseDiagnostics {
  const target = db as AppDatabase<unknown>;
  return {
    sqliteVersion: value<string>(target, sql`SELECT sqlite_version() AS v`),
    foreignKeys:
      value<number>(target, sql`SELECT foreign_keys AS v FROM pragma_foreign_keys`) === 1,
    migrations: value<number>(target, sql`SELECT count(*) AS v FROM __drizzle_migrations`),
    exercises: value<number>(target, sql`SELECT count(*) AS v FROM exercises`),
    alternatives: value<number>(target, sql`SELECT count(*) AS v FROM alternatives`),
    instantOrder:
      value<number>(
        target,
        sql`SELECT julianday('2026-11-28T10:00:00.000-03:00') > julianday('2026-11-28T12:30:00.000+00:00') AS v`,
      ) === 1,
    catalogCheck: breaks(
      target,
      sql`INSERT INTO exercises (id, name, primary_group, equipment, increment) VALUES ('1bad', 'x', 'chest', 'barbell', 1)`,
      'exercises_id_check',
    ),
    logCheck: breaks(
      target,
      sql`INSERT INTO set_logs (id, entry_id, position, type, target_reps, rir) VALUES ('d', 'e', 0, 'work', '1', 6)`,
      'set_logs_rir_check',
    ),
  };
}
