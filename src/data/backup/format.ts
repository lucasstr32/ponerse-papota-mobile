import { z } from 'zod';

import {
  adjustmentLogRow,
  alternativeRow,
  blockRow,
  dayRow,
  entryRow,
  exerciseRow,
  goalRow,
  programRow,
  sessionRow,
  setLogRow,
  slotRow,
} from '@/data/rows';
import { localDateTime } from '@/data/validation';

export const BACKUP_FORMAT = 'gymtracker-backup';
export const BACKUP_VERSION = 1;
/**
 * The longest backup text parseBackup looks at, in UTF-16 characters of the string. The byte limit
 * of the file is applied by the file layer, from the file size, before reading it.
 */
export const MAX_BACKUP_CHARS = 20 * 1024 * 1024;

/** The most issues `parseBackup` reports, so a very broken file does not flood the caller. */
const MAX_ISSUES = 20;

/** One array per table, each row with the schema of its table. */
const backupShape = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: localDateTime,
  catalogVersion: z.number().int().min(0),
  exercises: z.array(exerciseRow),
  alternatives: z.array(alternativeRow),
  programs: z.array(programRow),
  blocks: z.array(blockRow),
  days: z.array(dayRow),
  slots: z.array(slotRow),
  goals: z.array(goalRow),
  sessions: z.array(sessionRow),
  entries: z.array(entryRow),
  setLogs: z.array(setLogRow),
  adjustments: z.array(adjustmentLogRow),
});

/** A backup as written, validated or not. */
export type BackupDocument = z.infer<typeof backupShape>;

type Path = (string | number)[];
type Report = (message: string, path: Path) => void;

function checkUnique<T>(
  rows: readonly T[],
  table: string,
  keyOf: (row: T) => string,
  report: Report,
  message = 'Duplicated key',
): void {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const key = keyOf(row);
    if (seen.has(key)) report(message, [table, index]);
    seen.add(key);
  });
}

function checkReference<T>(
  rows: readonly T[],
  table: string,
  field: string,
  valueOf: (row: T) => string | null,
  targets: ReadonlySet<string>,
  report: Report,
): void {
  rows.forEach((row, index) => {
    const value = valueOf(row);
    if (value !== null && !targets.has(value)) {
      report(`Points to a row that is not in the backup`, [table, index, field]);
    }
  });
}

function checkIntegrity(doc: BackupDocument, report: Report): void {
  // I1: primary keys.
  checkUnique(doc.exercises, 'exercises', (row) => row.id, report);
  checkUnique(
    doc.alternatives,
    'alternatives',
    (row) => JSON.stringify([row.exerciseId, row.alternativeId]),
    report,
  );
  checkUnique(doc.programs, 'programs', (row) => row.id, report);
  checkUnique(doc.blocks, 'blocks', (row) => row.id, report);
  checkUnique(doc.days, 'days', (row) => row.id, report);
  checkUnique(doc.slots, 'slots', (row) => row.uid, report);
  checkUnique(doc.goals, 'goals', (row) => row.id, report);
  checkUnique(doc.sessions, 'sessions', (row) => row.id, report);
  checkUnique(doc.entries, 'entries', (row) => row.id, report);
  checkUnique(doc.setLogs, 'setLogs', (row) => row.id, report);
  checkUnique(doc.adjustments, 'adjustments', (row) => row.id, report);

  const exerciseIds = new Set(doc.exercises.map((row) => row.id));
  const programIds = new Set(doc.programs.map((row) => row.id));
  const dayIds = new Set(doc.days.map((row) => row.id));
  const sessionIds = new Set(doc.sessions.map((row) => row.id));
  const entryIds = new Set(doc.entries.map((row) => row.id));

  // I2: alternatives.
  checkUnique(
    doc.alternatives,
    'alternatives',
    (row) => JSON.stringify([row.exerciseId, row.position]),
    report,
    'Duplicated position for the exercise',
  );
  checkReference(
    doc.alternatives,
    'alternatives',
    'exerciseId',
    (r) => r.exerciseId,
    exerciseIds,
    report,
  );
  checkReference(
    doc.alternatives,
    'alternatives',
    'alternativeId',
    (r) => r.alternativeId,
    exerciseIds,
    report,
  );

  // I3: the plan.
  checkReference(doc.blocks, 'blocks', 'programId', (r) => r.programId, programIds, report);
  checkReference(doc.days, 'days', 'programId', (r) => r.programId, programIds, report);
  checkReference(doc.slots, 'slots', 'dayId', (r) => r.dayId, dayIds, report);
  checkReference(doc.slots, 'slots', 'exerciseId', (r) => r.exerciseId, exerciseIds, report);
  checkReference(doc.goals, 'goals', 'exerciseId', (r) => r.exerciseId, exerciseIds, report);

  // I4: the log.
  checkReference(doc.entries, 'entries', 'sessionId', (r) => r.sessionId, sessionIds, report);
  checkReference(doc.entries, 'entries', 'exerciseId', (r) => r.exerciseId, exerciseIds, report);
  checkReference(doc.setLogs, 'setLogs', 'entryId', (r) => r.entryId, entryIds, report);
  checkReference(
    doc.adjustments,
    'adjustments',
    'sessionId',
    (r) => r.sessionId,
    sessionIds,
    report,
  );

  // I5: at most one active program.
  let active = 0;
  doc.programs.forEach((program, index) => {
    if (!program.active) return;
    active += 1;
    if (active > 1) report('More than one active program', ['programs', index, 'active']);
  });

  // I6: a session instant is unique, whatever the offset of its text.
  checkUnique(
    doc.sessions,
    'sessions',
    (row) => String(Date.parse(row.createdAt)),
    report,
    'Another session has the same instant',
  );
}

/** A backup that passed the schema and the integrity rules: the only kind that can be restored. */
export const backupDocument = backupShape
  .superRefine((doc, ctx) => {
    checkIntegrity(doc, (message, path) => ctx.addIssue({ code: 'custom', message, path }));
  })
  .brand<'ValidBackup'>();

export type ValidBackup = z.infer<typeof backupDocument>;

export type BackupError = 'tooLarge' | 'notJson' | 'notABackup' | 'newerVersion' | 'invalid';

export type BackupParseResult =
  { ok: true; backup: ValidBackup } | { ok: false; error: BackupError; issues: string[] };

function fail(error: BackupError, issues: string[] = []): BackupParseResult {
  return { ok: false, error, issues };
}

/**
 * Reads the text of a backup file. It checks, in this order, the size, the JSON, the header
 * (a foreign `format` is `notABackup`, a newer `version` is `newerVersion`), and the whole
 * schema and integrity. A UTF-8 byte order mark at the very start is ignored. It never throws
 * and never touches the database.
 */
export function parseBackup(text: string): BackupParseResult {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.length > MAX_BACKUP_CHARS) return fail('tooLarge');

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return fail('notJson');
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('notABackup');
  }
  const header = value as { format?: unknown; version?: unknown };
  if (header.format !== BACKUP_FORMAT) return fail('notABackup');
  if (
    typeof header.version === 'number' &&
    Number.isInteger(header.version) &&
    header.version > BACKUP_VERSION
  ) {
    return fail('newerVersion');
  }

  let result: ReturnType<typeof backupDocument.safeParse>;
  try {
    result = backupDocument.safeParse(value);
  } catch {
    return fail('invalid');
  }
  if (result.success) return { ok: true, backup: result.data };
  return fail(
    'invalid',
    result.error.issues
      .slice(0, MAX_ISSUES)
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  );
}

export function serializeBackup(doc: BackupDocument): string {
  return JSON.stringify(doc);
}
