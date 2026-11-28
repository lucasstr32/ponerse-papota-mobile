import type {
  AdjustmentRule as DomainAdjustmentRule,
  Equipment as DomainEquipment,
  LinearOutcome as DomainLinearOutcome,
  MeasureUnit as DomainMeasureUnit,
  ProgressionMode as DomainProgressionMode,
  SetType as DomainSetType,
  WarmupLevel as DomainWarmupLevel,
} from '../domain/types';

export const EQUIPMENT = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'bodyweight',
  'kettlebell',
  'other',
] as const;
export const MEASURE_UNITS = ['reps', 'seconds', 'meters'] as const;
export const PROGRESSION_MODES = ['range', 'linear', 'wave', 'free'] as const;
export const WARMUP_LEVELS = ['none', 'one', 'full'] as const;
export const ADJUSTMENT_RULES = ['up', 'hold', 'down'] as const;
export const SET_TYPES = ['warmup', 'work', 'control'] as const;
export const LINEAR_OUTCOMES = ['achieved', 'firstFail', 'deload'] as const;
export const MUSCLE_GROUPS = [
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'quads',
  'posterior',
  'glutes',
  'calves',
  'core',
  'power',
  'fullBody',
] as const;
export const GOAL_TYPES = ['strength', 'reps', 'frequency', 'bodyweight'] as const;

export type Equipment = (typeof EQUIPMENT)[number];
export type MeasureUnit = (typeof MEASURE_UNITS)[number];
export type ProgressionMode = (typeof PROGRESSION_MODES)[number];
export type WarmupLevel = (typeof WARMUP_LEVELS)[number];
export type AdjustmentRule = (typeof ADJUSTMENT_RULES)[number];
export type SetType = (typeof SET_TYPES)[number];
export type LinearOutcome = (typeof LINEAR_OUTCOMES)[number];
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];
export type GoalType = (typeof GOAL_TYPES)[number];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Compile-time check: the runtime arrays match the domain types exactly. */
export const ENUMS_MATCH_DOMAIN: [
  Same<Equipment, DomainEquipment>,
  Same<MeasureUnit, DomainMeasureUnit>,
  Same<ProgressionMode, DomainProgressionMode>,
  Same<WarmupLevel, DomainWarmupLevel>,
  Same<AdjustmentRule, DomainAdjustmentRule>,
  Same<SetType, DomainSetType>,
  Same<LinearOutcome, DomainLinearOutcome>,
] = [true, true, true, true, true, true, true];
