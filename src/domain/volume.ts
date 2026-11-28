import { snapKg } from './math';
import type { EntryRecord, MeasureUnit, SessionRecord, SetRecord } from './types';

/** Reserve above this leaves a set too easy to count as stimulus. */
const MAX_EFFECTIVE_RIR = 4;

/** An effective set: work or control, with reps, and a reserve of 4 or less (or none logged). */
export function isEffectiveSet(set: SetRecord): boolean {
  return (
    set.type !== 'warmup' &&
    set.reps !== null &&
    set.reps > 0 &&
    (set.rir === null || set.rir <= MAX_EFFECTIVE_RIR)
  );
}

export interface MuscleShare {
  group: string;
  weight: number;
}

export interface ExerciseMuscles {
  primary: string;
  secondary: readonly MuscleShare[];
}

/**
 * Effective sets per muscle group: each adds 1 to the primary group and the share weight to
 * each secondary one. Counts every entry, replacements and added ones included; exercises
 * missing from `muscles` add nothing. Totals are rounded to 2 decimals.
 */
export function muscleVolume(
  sessions: readonly SessionRecord[],
  muscles: ReadonlyMap<string, ExerciseMuscles>,
): Map<string, number> {
  const volume = new Map<string, number>();
  const add = (group: string, amount: number): void => {
    volume.set(group, (volume.get(group) ?? 0) + amount);
  };
  for (const session of sessions) {
    for (const entry of session.entries) {
      const info = muscles.get(entry.exerciseId);
      if (info === undefined) continue;
      const effective = entry.sets.filter(isEffectiveSet).length;
      if (effective === 0) continue;
      add(info.primary, effective);
      for (const share of info.secondary) add(share.group, effective * share.weight);
    }
  }
  return new Map([...volume].map(([group, total]): [string, number] => [group, snapKg(total)]));
}

/**
 * Tonnage of an entry: kg times reps over its work and control sets with reps. A negative or
 * empty load counts as zero (bodyweight loads are ballast) and one-sided work counts once.
 * Seconds and meters give 0.
 */
export function entryTonnage(entry: EntryRecord, unit: MeasureUnit): number {
  if (unit !== 'reps') return 0;
  let total = 0;
  for (const set of entry.sets) {
    if (set.type === 'warmup' || set.reps === null || set.reps <= 0) continue;
    total += Math.max(0, set.kg ?? 0) * set.reps;
  }
  return snapKg(total);
}

/** Tonnage of a session; an exercise missing from `units` counts as reps. */
export function sessionTonnage(
  session: SessionRecord,
  units: ReadonlyMap<string, MeasureUnit>,
): number {
  const total = session.entries.reduce(
    (sum, entry) => sum + entryTonnage(entry, units.get(entry.exerciseId) ?? 'reps'),
    0,
  );
  return snapKg(total);
}
