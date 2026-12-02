import { eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import type { ProgressionMode } from '@/data/enums';
import type { ValidRoutine } from '@/data/routine/format';
import { exercises, programs } from '@/data/schema';
import { CATALOG_RELEASES } from '@/data/seed/catalog';
import { planRoutineExercises, type RoutineExercisePlan } from '@/domain/routine-exercises';
import { waveReference } from '@/domain/routine-weights';

/** The fields of an exercise that make its content, without id, origin or archived flag. */
interface ExerciseContent {
  name: string;
  primaryGroup: string;
  secondaryGroups: readonly { group: string; weight: number }[];
  equipment: string;
  increment: number;
  unit: string;
  bodyweight: boolean;
  fromFloor: boolean;
  unilateral: boolean;
  techniqueNote: string;
  videoUrl: string | null;
}

/** Two exercises with the same key are the same exercise, whatever their id. */
export function exerciseContentKey(row: ExerciseContent): string {
  return JSON.stringify([
    row.name,
    row.primaryGroup,
    row.secondaryGroups.map((g) => [g.group, g.weight]),
    row.equipment,
    row.increment,
    row.unit,
    row.bodyweight,
    row.fromFloor,
    row.unilateral,
    row.techniqueNote,
    row.videoUrl,
  ]);
}

export interface StartWeight {
  /** Index of the slot in the file. */
  slot: number;
  day: string;
  exercise: string;
  mode: ProgressionMode;
  /** A cycle cannot start without a weight; the others can wait for the first session. */
  required: boolean;
  suggestedKg: number | null;
}

export interface RoutinePreview {
  programName: string;
  days: number;
  slots: number;
  weights: boolean;
  activeProgramName: string | null;
  exercises: {
    newCustom: string[];
    reusedCustom: string[];
    renamedCustom: string[];
    restoredBase: string[];
    /** Ids that are neither on the phone nor in the catalog. */
    unknown: string[];
  };
  startWeights: StartWeight[];
}

const CATALOG_NAMES: ReadonlyMap<string, string> = new Map(
  CATALOG_RELEASES.flatMap((release) =>
    release.exercises.map((row) => [row.id, row.name] as const),
  ),
);

/** What an import would do with the exercises of the routine on this database. */
export function planExercises<R>(
  db: AppDatabase<R>,
  routine: ValidRoutine,
  newId: () => string,
): { plan: RoutineExercisePlan; names: Map<string, string>; localNames: Map<string, string> } {
  const localRows = db.select().from(exercises).all();
  const localNames = new Map(localRows.map((row) => [row.id, row.name]));
  const plan = planRoutineExercises({
    used: routine.slots.map((slot) => slot.exerciseId),
    custom: new Map(routine.customExercises.map((row) => [row.id, exerciseContentKey(row)])),
    local: new Map(localRows.map((row) => [row.id, exerciseContentKey(row)])),
    catalog: new Set(CATALOG_NAMES.keys()),
    newId,
  });
  const fileNames = new Map(routine.customExercises.map((row) => [row.id, row.name]));
  const names = new Map<string, string>();
  for (const id of plan.ids.keys()) {
    names.set(id, fileNames.get(id) ?? localNames.get(id) ?? CATALOG_NAMES.get(id) ?? id);
  }
  return { plan, names, localNames };
}

/** What the routine holds and what importing it would add, without writing anything. */
export function previewRoutineImport<R>(db: AppDatabase<R>, routine: ValidRoutine): RoutinePreview {
  let counter = 0;
  const { plan, names } = planExercises(db, routine, () => `preview-${counter++}`);
  const nameOf = (id: string) => names.get(id) ?? id;
  const active = db.select().from(programs).where(eq(programs.active, true)).get();
  const dayNames = new Map(routine.days.map((day) => [day.ref, day.name]));

  const startWeights: StartWeight[] = [];
  routine.slots.forEach((slot, index) => {
    const reference = slot.mode === 'wave' ? waveReference(slot.weeks) : null;
    const optional = slot.mode === 'range' || slot.mode === 'linear';
    if (!optional && reference === null) return;
    startWeights.push({
      slot: index,
      day: dayNames.get(slot.day) ?? slot.day,
      exercise: nameOf(slot.exerciseId),
      mode: slot.mode,
      required: !optional,
      suggestedKg: optional ? slot.kg : routine.weights ? reference : null,
    });
  });

  return {
    programName: routine.program.name,
    days: routine.days.length,
    slots: routine.slots.length,
    weights: routine.weights,
    activeProgramName: active?.name ?? null,
    exercises: {
      newCustom: plan.addCustom.filter((a) => a.id === a.from).map((a) => nameOf(a.from)),
      reusedCustom: plan.reuseCustom.map(nameOf),
      renamedCustom: plan.addCustom.filter((a) => a.id !== a.from).map((a) => nameOf(a.from)),
      restoredBase: plan.restoreBase.map(nameOf),
      unknown: plan.unknown,
    },
    startWeights,
  };
}
