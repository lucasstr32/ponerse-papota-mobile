import type { RoutineError } from '@/data/routine/format';
import type { RoutinePreview, StartWeight } from '@/data/routine/import';
import { kg } from '@/data/validation';
import { num } from '@/domain/num';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';

const text = strings.routine;

export type RoutineErrorCode = RoutineError | 'unknownExercise' | 'readFailed' | 'failed';

const ERRORS = {
  tooLarge: text.errors.tooLarge,
  notJson: text.errors.notJson,
  invalid: text.errors.invalid,
  notARoutine: text.errors.notARoutine,
  isBackup: text.errors.isBackup,
  newerVersion: text.errors.newerVersion,
  unknownExercise: text.errors.unknownExercise,
  readFailed: text.errors.readFailed,
  failed: text.errors.failed,
} satisfies Record<RoutineErrorCode, string>;

/** The message for a file that could not be imported; always says the data did not change. */
export function routineErrorText(code: RoutineErrorCode): string {
  return ERRORS[code];
}

/** What a routine file holds and what importing it adds, one line per fact. */
export function routineSummaryLines(preview: RoutinePreview): string[] {
  const summary = text.import.summary;
  const { exercises } = preview;
  const lines = [
    fill(summary.name, { name: preview.programName }),
    fill(summary.days, { days: preview.days }),
    fill(summary.slots, { slots: preview.slots }),
  ];
  const added = exercises.newCustom.length + exercises.renamedCustom.length;
  if (added > 0) lines.push(fill(summary.newCustom, { count: added }));
  if (exercises.reusedCustom.length > 0) {
    lines.push(fill(summary.reusedCustom, { count: exercises.reusedCustom.length }));
  }
  if (exercises.restoredBase.length > 0) {
    lines.push(fill(summary.restoredBase, { count: exercises.restoredBase.length }));
  }
  lines.push(preview.weights ? summary.withWeights : summary.withoutWeights);
  return lines;
}

/** The label of the field for the starting weight of a slot. */
export function startWeightLabel(item: StartWeight): string {
  return fill(text.import.fieldLabel, { exercise: item.exercise, day: item.day });
}

/** An empty text is no weight; a comma or a point is a decimal; anything else is not valid. */
export function parseStartKg(input: string): { ok: true; kg: number | null } | { ok: false } {
  if (input.trim() === '') return { ok: true, kg: null };
  const value = num(input);
  if (value === null || !kg.safeParse(value).success) return { ok: false };
  return { ok: true, kg: value };
}
