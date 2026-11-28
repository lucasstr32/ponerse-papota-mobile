export type Equipment =
  'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'kettlebell' | 'other';

export type MeasureUnit = 'reps' | 'seconds' | 'meters';

export type ProgressionMode = 'range' | 'linear' | 'wave' | 'free';

export type WarmupLevel = 'none' | 'one' | 'full';

export type SetType = 'warmup' | 'work' | 'control';

export interface ExerciseInfo {
  id: string;
  equipment: Equipment;
  increment: number;
  unit: MeasureUnit;
  bodyweight: boolean;
  fromFloor: boolean;
}

export interface SlotConfig {
  uid: string;
  exerciseId: string;
  mode: ProgressionMode;
  sets: number;
  repMin: number;
  repMax: number;
  kg: number | null;
  increment: number | null;
  warmup: WarmupLevel;
  /** Cuts double and linear progression to two sets in the deload week of the block. */
  autoDeload: boolean;
  weeks: string;
  offsetKg: number;
  resetAt: string | null;
}

export interface SetRecord {
  type: SetType;
  targetKg: number | null;
  targetReps: string;
  kg: number | null;
  reps: number | null;
  rir: number | null;
  done: boolean;
  failed: boolean;
}

export interface EntryRecord {
  slotUid: string | null;
  replacesSlotUid: string | null;
  exerciseId: string;
  sets: SetRecord[];
}

/** Block week a session was started in; `deload` comes from its block (data layer). */
export interface SessionBlockWeek {
  /** Zero-based week of the block. */
  week: number;
  deload: boolean;
}

export interface SessionRecord {
  id: string;
  createdAt: string;
  /** ISO 8601 date and time with local time and zone. */
  date: string;
  dayId: string;
  /** `null` when the session was started outside a block. */
  blockWeek: SessionBlockWeek | null;
  entries: EntryRecord[];
}

/** A strength target: lift `kg` for `reps` reps. */
export interface StrengthGoal {
  exerciseId: string;
  kg: number;
  reps: number;
}

export interface PlannedSet {
  type: SetType;
  targetKg: number | null;
  targetReps: string;
}

export type AdjustmentRule = 'up' | 'hold' | 'down';

/** A load adjustment recorded for one slot in one session. */
export interface AdjustmentLog {
  slotUid: string;
  sessionId: string;
  rule: AdjustmentRule;
  offsetBefore: number;
  offsetAfter: number;
  accepted: boolean;
}

export type AdjustmentReason = 'extraReserve' | 'rirZero' | 'missedReps' | 'missedTwice';

interface ProposalOffsets {
  offsetBefore: number;
  offsetAfter: number;
}

/**
 * A load adjustment on offer. The reason depends on the rule; a hold leaves the offset
 * unchanged (`offsetAfter === offsetBefore`).
 */
export type AdjustmentProposal =
  | ({ rule: 'up'; reason: 'extraReserve' } & ProposalOffsets)
  | ({ rule: 'hold'; reason: 'rirZero' | 'missedReps' } & ProposalOffsets)
  | ({ rule: 'down'; reason: 'missedTwice' } & ProposalOffsets);

/** The block week a session falls in: its reserve target and whether it is a deload. */
export interface BlockWeek {
  rir: string;
  deload: boolean;
}

/** A block: week count, deload week (zero-based) and reserve target of each week. */
export interface BlockConfig {
  weeks: number;
  deloadWeek: number | null;
  rirByWeek: readonly string[];
}

export type LinearOutcome = 'achieved' | 'firstFail' | 'deload';

export type EngineInfo =
  | { mode: 'range' }
  | { mode: 'linear'; fails: number; lastOutcome: LinearOutcome | null }
  | {
      mode: 'wave';
      cycle: number;
      week: number;
      weeksCount: number;
      deload: boolean;
      invalidWeeks: boolean;
    }
  | { mode: 'free' };
