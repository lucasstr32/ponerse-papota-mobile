import type { BlockConfig, ExerciseInfo, SlotConfig, StrengthGoal } from '@/domain/types';
import { blockRow, exerciseRow, goalRow, slotRow } from '@/data/rows';
import type { blocks, exercises, goals, slots } from '@/data/schema';

type ExerciseRow = typeof exercises.$inferSelect;
type SlotRow = typeof slots.$inferSelect;
type BlockRow = typeof blocks.$inferSelect;
type GoalRow = typeof goals.$inferSelect;

/** Every `to…` mapper validates the row first, so an invalid row throws. */
export function toExerciseInfo(row: ExerciseRow): ExerciseInfo {
  const { id, equipment, increment, unit, bodyweight, fromFloor } = exerciseRow.parse(row);
  return { id, equipment, increment, unit, bodyweight, fromFloor };
}

export function toSlotConfig(row: SlotRow): SlotConfig {
  const parsed = slotRow.parse(row);
  return {
    uid: parsed.uid,
    exerciseId: parsed.exerciseId,
    mode: parsed.mode,
    sets: parsed.sets,
    repMin: parsed.repMin,
    repMax: parsed.repMax,
    kg: parsed.kg,
    increment: parsed.increment,
    warmup: parsed.warmup,
    autoDeload: parsed.autoDeload,
    weeks: parsed.weeks,
    offsetKg: parsed.offsetKg,
    resetAt: parsed.resetAt,
  };
}

export function toBlockConfig(row: BlockRow): BlockConfig {
  const { weeks, deloadWeek, rirByWeek } = blockRow.parse(row);
  return { weeks, deloadWeek, rirByWeek };
}

/** Only a strength goal has a lift to reach; any other kind throws. */
export function toStrengthGoal(row: GoalRow): StrengthGoal {
  const parsed = goalRow.parse(row);
  if (
    parsed.type !== 'strength' ||
    parsed.exerciseId === null ||
    parsed.kg === null ||
    parsed.reps === null
  ) {
    throw new Error('Not a strength goal');
  }
  return { exerciseId: parsed.exerciseId, kg: parsed.kg, reps: parsed.reps };
}

/** What a slot row has beyond the domain `SlotConfig`. */
export interface SlotPlacement {
  dayId: string;
  position: number;
  restSeconds: number;
  supersetGroup: string | null;
  rirTarget: string | null;
  note: string;
}

export function slotValues(config: SlotConfig, placement: SlotPlacement): SlotRow {
  return { ...config, ...placement };
}

/** What a block row has beyond the domain `BlockConfig`. */
export interface BlockDetails {
  id: string;
  programId: string;
  name: string;
  startAt: string;
  endAt: string | null;
  refOneRm: Record<string, number>;
}

export function blockValues(config: BlockConfig, details: BlockDetails): BlockRow {
  return {
    ...details,
    weeks: config.weeks,
    deloadWeek: config.deloadWeek,
    rirByWeek: [...config.rirByWeek],
  };
}
