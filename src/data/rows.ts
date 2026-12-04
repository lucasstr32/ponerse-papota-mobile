import { z } from 'zod';

import {
  ADJUSTMENT_RULES,
  EQUIPMENT,
  GOAL_TYPES,
  LINEAR_OUTCOMES,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  SET_TYPES,
  WARMUP_LEVELS,
} from '@/data/enums';
import type * as schema from '@/data/schema';
import {
  boundedInt,
  exerciseId,
  increment,
  kg,
  localDateTime,
  loggedReps,
  MAX_BLOCK_WEEKS,
  refOneRm,
  restSeconds,
  reps,
  rir,
  rirLabel,
  sets,
  srpe,
  weeks,
} from '@/data/validation';
import type { EngineInfo } from '@/domain/types';

const id = z.string().min(1);
const position = boundedInt(0, 9999);

export const exerciseRow = z.object({
  id: exerciseId,
  name: z.string().min(1),
  primaryGroup: z.enum(MUSCLE_GROUPS),
  secondaryGroups: z.array(
    z.object({ group: z.enum(MUSCLE_GROUPS), weight: z.number().gt(0).max(1) }),
  ),
  equipment: z.enum(EQUIPMENT),
  increment,
  unit: z.enum(MEASURE_UNITS),
  bodyweight: z.boolean(),
  fromFloor: z.boolean(),
  unilateral: z.boolean(),
  isBase: z.boolean(),
  archived: z.boolean(),
  techniqueNote: z.string(),
  videoUrl: z.string().nullable(),
}) satisfies z.ZodType<typeof schema.exercises.$inferSelect>;

export const alternativeRow = z
  .object({ exerciseId, alternativeId: exerciseId, position })
  .refine((row) => row.exerciseId !== row.alternativeId, {
    message: 'An exercise cannot be its own alternative',
  }) satisfies z.ZodType<typeof schema.alternatives.$inferSelect>;

export const programRow = z.object({
  id,
  name: z.string().min(1),
  active: z.boolean(),
  createdAt: localDateTime,
}) satisfies z.ZodType<typeof schema.programs.$inferSelect>;

export const blockRow = z
  .object({
    id,
    programId: id,
    name: z.string().min(1),
    weeks,
    deloadWeek: boundedInt(0, MAX_BLOCK_WEEKS - 1).nullable(),
    rirByWeek: z.array(rirLabel),
    startAt: localDateTime,
    endAt: localDateTime.nullable(),
    refOneRm,
  })
  .refine((row) => row.rirByWeek.length === row.weeks, {
    message: 'rirByWeek needs one entry per week',
    path: ['rirByWeek'],
  })
  .refine((row) => row.deloadWeek === null || row.deloadWeek < row.weeks, {
    message: 'deloadWeek must be inside the block',
    path: ['deloadWeek'],
  }) satisfies z.ZodType<typeof schema.blocks.$inferSelect>;

export const dayRow = z.object({
  id,
  programId: id,
  name: z.string().min(1),
  position,
  weekday: boundedInt(1, 7).nullable(),
}) satisfies z.ZodType<typeof schema.days.$inferSelect>;

export const slotRow = z
  .object({
    uid: id,
    dayId: id,
    exerciseId,
    position,
    mode: z.enum(PROGRESSION_MODES),
    sets,
    repMin: reps,
    repMax: reps,
    kg: kg.nullable(),
    increment: increment.nullable(),
    warmup: z.enum(WARMUP_LEVELS),
    restSeconds,
    supersetGroup: z.string().nullable(),
    rirTarget: rirLabel.nullable(),
    note: z.string(),
    weeks: z.string(),
    offsetKg: kg,
    resetAt: localDateTime.nullable(),
    autoDeload: z.boolean(),
  })
  .refine((row) => row.repMax >= row.repMin, {
    message: 'repMax cannot be below repMin',
    path: ['repMax'],
  }) satisfies z.ZodType<typeof schema.slots.$inferSelect>;

export const goalRow = z
  .object({
    id,
    exerciseId: exerciseId.nullable(),
    type: z.enum(GOAL_TYPES),
    kg: kg.nullable(),
    reps: reps.nullable(),
    bodyweightMultiple: z.number().positive().nullable(),
    deadline: localDateTime.nullable(),
    achievedAt: localDateTime.nullable(),
    createdAt: localDateTime,
  })
  .refine(
    (row) =>
      row.type !== 'strength' ||
      (row.exerciseId !== null && row.kg !== null && row.kg > 0 && row.reps !== null),
    { message: 'A strength goal needs an exercise, kg and reps' },
  ) satisfies z.ZodType<typeof schema.goals.$inferSelect>;

export const sessionRow = z
  .object({
    id,
    createdAt: localDateTime,
    date: localDateTime,
    programId: id,
    blockId: id.nullable(),
    blockWeek: boundedInt(0, 51).nullable(),
    blockWeekDeload: z.boolean().nullable(),
    dayId: id,
    dayName: z.string().min(1),
    finished: z.boolean(),
    startAt: localDateTime,
    endAt: localDateTime.nullable(),
    note: z.string(),
    srpe: srpe.nullable(),
  })
  .refine((row) => (row.blockWeek === null) === (row.blockWeekDeload === null), {
    message: 'blockWeek and blockWeekDeload are both set or both null',
    path: ['blockWeekDeload'],
  })
  .refine((row) => (row.blockId === null) === (row.blockWeek === null), {
    message: 'blockId and blockWeek are both set or both null',
    path: ['blockId'],
  }) satisfies z.ZodType<typeof schema.sessions.$inferSelect>;

const count = boundedInt(0, 9999);

/** What the progression engine knew when the entry was logged, by mode. */
export const engineInfo = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('range') }),
  z.object({
    mode: z.literal('linear'),
    fails: count,
    lastOutcome: z.enum(LINEAR_OUTCOMES).nullable(),
  }),
  z.object({
    mode: z.literal('wave'),
    cycle: count,
    week: count,
    weeksCount: count,
    deload: z.boolean(),
    invalidWeeks: z.boolean(),
  }),
  z.object({ mode: z.literal('free') }),
]) satisfies z.ZodType<EngineInfo>;

export const entryRow = z.object({
  id,
  sessionId: id,
  slotUid: id.nullable(),
  exerciseId,
  replacesSlotUid: id.nullable(),
  exerciseName: z.string().min(1),
  mode: z.enum(PROGRESSION_MODES),
  restSeconds,
  note: z.string(),
  unit: z.enum(MEASURE_UNITS),
  increment,
  engineInfo,
  position,
}) satisfies z.ZodType<typeof schema.entries.$inferSelect>;

export const setLogRow = z.object({
  id,
  entryId: id,
  position,
  type: z.enum(SET_TYPES),
  targetKg: kg.nullable(),
  targetReps: z.string(),
  kg: kg.nullable(),
  reps: loggedReps.nullable(),
  rir: rir.nullable(),
  done: z.boolean(),
  failed: z.boolean(),
  isPr: z.boolean(),
  completedAt: localDateTime.nullable(),
  videoUri: z.string().nullable(),
}) satisfies z.ZodType<typeof schema.setLogs.$inferSelect>;

export const adjustmentLogRow = z.object({
  id,
  slotUid: id,
  sessionId: id,
  date: localDateTime,
  rule: z.enum(ADJUSTMENT_RULES),
  offsetBefore: kg,
  offsetAfter: kg,
  accepted: z.boolean(),
}) satisfies z.ZodType<typeof schema.adjustmentLogs.$inferSelect>;

export const appMetaRow = z.object({
  key: id,
  value: z.string(),
}) satisfies z.ZodType<typeof schema.appMeta.$inferSelect>;
