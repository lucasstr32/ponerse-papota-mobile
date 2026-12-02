import type { BackupError } from '@/data/backup/format';
import type { ImportPreview } from '@/data/backup/import';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';

const text = strings.backup;

export type ImportErrorCode = BackupError | 'tooLarge' | 'readFailed';

const ERRORS = {
  tooLarge: text.errors.tooLarge,
  notJson: text.errors.notJson,
  notABackup: text.errors.notABackup,
  newerVersion: text.errors.newerVersion,
  invalid: text.errors.invalid,
  readFailed: text.errors.readFailed,
} satisfies Record<ImportErrorCode, string>;

/** The message for a file that could not be imported; always says the data did not change. */
export function importErrorText(error: ImportErrorCode): string {
  return ERRORS[error];
}

const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/** `DD/MM/AAAA` as written in the text, with no change of zone. */
export function formatLocalDate(iso: string): string {
  const match = DATE_TIME.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

/** `DD/MM/AAAA HH:mm` as written in the text, with no change of zone. */
export function formatLocalDateTime(iso: string): string {
  const match = DATE_TIME.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]} ${match[4]}:${match[5]}` : iso;
}

/** What the backup holds, one line per fact. */
export function previewLines({ summary }: ImportPreview): string[] {
  const lines = [
    fill(text.preview.date, { date: formatLocalDateTime(summary.exportedAt) }),
    fill(text.preview.exercises, {
      total: summary.exercises.total,
      custom: summary.exercises.custom,
    }),
    fill(text.preview.programs, { total: summary.programs.total }),
  ];
  if (summary.programs.activeName !== null) {
    lines.push(fill(text.preview.activeProgram, { name: summary.programs.activeName }));
  }
  lines.push(fill(text.preview.sessions, { total: summary.sessions.total }));
  if (summary.sessions.first !== null && summary.sessions.last !== null) {
    lines.push(
      fill(text.preview.range, {
        first: formatLocalDate(summary.sessions.first),
        last: formatLocalDate(summary.sessions.last),
      }),
    );
  }
  lines.push(
    fill(text.preview.goals, { goals: summary.goals }),
    fill(text.preview.adjustments, { adjustments: summary.adjustments }),
  );
  return lines;
}

/** What "merge sessions" would do, before doing it. */
export function mergeLines({ merge }: ImportPreview): string[] {
  return [
    fill(text.merge.add, { add: merge.sessionsToAdd }),
    fill(text.merge.skipped, { skipped: merge.sessionsSkipped }),
    fill(text.merge.exercises, { exercises: merge.exercisesToAdd }),
  ];
}

/** What a merge did. */
export function mergeResultText(result: {
  added: number;
  skipped: number;
  exercisesAdded: number;
}): string {
  return fill(text.merged, {
    added: result.added,
    skipped: result.skipped,
    exercises: result.exercisesAdded,
  });
}
