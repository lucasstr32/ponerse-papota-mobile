import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import type { EngineInfo } from '../domain/types';
import {
  ADJUSTMENT_RULES,
  EQUIPMENT,
  GOAL_TYPES,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  SET_TYPES,
  WARMUP_LEVELS,
  type MuscleGroup,
} from './enums';
import { oneOf, ref } from './schema-sql';

// Only relative imports here (and in schema-sql.ts): drizzle-kit does not resolve the `@/` alias.
// Dates are ISO 8601 text with a numeric offset; JSON columns and decimals are validated
// with zod (see rows.ts), and the CHECK constraints are a second line of defense.

/** A boolean stored as 0 or 1, with the default written as a number (not TRUE or FALSE). */
function flag(name: string, initial: 0 | 1) {
  return integer(name, { mode: 'boolean' })
    .notNull()
    .default(sql.raw(String(initial)));
}

export interface SecondaryGroup {
  group: MuscleGroup;
  weight: number;
}

export const exercises = sqliteTable(
  'exercises',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    primaryGroup: text('primary_group', { enum: MUSCLE_GROUPS }).notNull(),
    secondaryGroups: text('secondary_groups', { mode: 'json' })
      .$type<SecondaryGroup[]>()
      .notNull()
      .default([]),
    equipment: text('equipment', { enum: EQUIPMENT }).notNull(),
    increment: real('increment').notNull(),
    unit: text('unit', { enum: MEASURE_UNITS }).notNull().default('reps'),
    bodyweight: flag('bodyweight', 0),
    fromFloor: flag('from_floor', 0),
    unilateral: flag('unilateral', 0),
    isBase: flag('is_base', 0),
    archived: flag('archived', 0),
    techniqueNote: text('technique_note').notNull().default(''),
    videoUrl: text('video_url'),
  },
  (t) => [
    check('exercises_id_check', sql`${ref(t.id)} GLOB '[a-z]*'`),
    check('exercises_primary_group_check', oneOf(t.primaryGroup, MUSCLE_GROUPS)),
    check('exercises_equipment_check', oneOf(t.equipment, EQUIPMENT)),
    check('exercises_unit_check', oneOf(t.unit, MEASURE_UNITS)),
    check('exercises_increment_check', sql`${ref(t.increment)} >= 0`),
  ],
);

export const alternatives = sqliteTable(
  'alternatives',
  {
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    alternativeId: text('alternative_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.exerciseId, t.alternativeId] }),
    uniqueIndex('alternatives_position_unique').on(t.exerciseId, t.position),
    check('alternatives_position_check', sql`${ref(t.position)} >= 0`),
    check('alternatives_distinct_check', sql`${ref(t.exerciseId)} <> ${ref(t.alternativeId)}`),
  ],
);

export const programs = sqliteTable(
  'programs',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    active: flag('active', 0),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('programs_one_active')
      .on(t.active)
      .where(sql`${ref(t.active)} = 1`),
  ],
);

export const blocks = sqliteTable(
  'blocks',
  {
    id: text('id').primaryKey(),
    programId: text('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    weeks: integer('weeks').notNull().default(4),
    deloadWeek: integer('deload_week'),
    rirByWeek: text('rir_by_week', { mode: 'json' }).$type<string[]>().notNull(),
    startAt: text('start_at').notNull(),
    endAt: text('end_at'),
    refOneRm: text('ref_one_rm', { mode: 'json' })
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
  },
  (t) => [
    index('blocks_program_idx').on(t.programId),
    check('blocks_weeks_check', sql`${ref(t.weeks)} BETWEEN 1 AND 52`),
    check(
      'blocks_deload_week_check',
      sql`${ref(t.deloadWeek)} IS NULL OR (${ref(t.deloadWeek)} >= 0 AND ${ref(t.deloadWeek)} < ${ref(t.weeks)})`,
    ),
  ],
);

export const days = sqliteTable(
  'days',
  {
    id: text('id').primaryKey(),
    programId: text('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    weekday: integer('weekday'),
  },
  (t) => [
    index('days_program_position_idx').on(t.programId, t.position),
    check('days_position_check', sql`${ref(t.position)} >= 0`),
    check(
      'days_weekday_check',
      sql`${ref(t.weekday)} IS NULL OR ${ref(t.weekday)} BETWEEN 1 AND 7`,
    ),
  ],
);

export const slots = sqliteTable(
  'slots',
  {
    uid: text('uid').primaryKey(),
    dayId: text('day_id')
      .notNull()
      .references(() => days.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'restrict' }),
    position: integer('position').notNull(),
    mode: text('mode', { enum: PROGRESSION_MODES }).notNull(),
    sets: integer('sets').notNull(),
    repMin: integer('rep_min').notNull(),
    repMax: integer('rep_max').notNull(),
    kg: real('kg'),
    increment: real('increment'),
    warmup: text('warmup', { enum: WARMUP_LEVELS }).notNull().default('none'),
    restSeconds: integer('rest_seconds').notNull(),
    supersetGroup: text('superset_group'),
    rirTarget: text('rir_target'),
    note: text('note').notNull().default(''),
    weeks: text('weeks').notNull().default(''),
    offsetKg: real('offset_kg').notNull().default(0),
    resetAt: text('reset_at'),
    autoDeload: flag('auto_deload', 1),
  },
  (t) => [
    index('slots_day_position_idx').on(t.dayId, t.position),
    index('slots_exercise_idx').on(t.exerciseId),
    check('slots_position_check', sql`${ref(t.position)} >= 0`),
    check('slots_mode_check', oneOf(t.mode, PROGRESSION_MODES)),
    check('slots_warmup_check', oneOf(t.warmup, WARMUP_LEVELS)),
    check('slots_sets_check', sql`${ref(t.sets)} BETWEEN 1 AND 20`),
    check('slots_rep_min_check', sql`${ref(t.repMin)} >= 1`),
    check('slots_rep_max_check', sql`${ref(t.repMax)} BETWEEN ${ref(t.repMin)} AND 999`),
    check('slots_increment_check', sql`${ref(t.increment)} IS NULL OR ${ref(t.increment)} >= 0`),
    check('slots_rest_seconds_check', sql`${ref(t.restSeconds)} BETWEEN 0 AND 900`),
  ],
);

export const goals = sqliteTable(
  'goals',
  {
    id: text('id').primaryKey(),
    exerciseId: text('exercise_id').references(() => exercises.id, { onDelete: 'restrict' }),
    type: text('type', { enum: GOAL_TYPES }).notNull(),
    kg: real('kg'),
    reps: integer('reps'),
    bodyweightMultiple: real('bodyweight_multiple'),
    deadline: text('deadline'),
    achievedAt: text('achieved_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('goals_exercise_idx').on(t.exerciseId),
    check('goals_type_check', oneOf(t.type, GOAL_TYPES)),
    check(
      'goals_strength_check',
      sql`${ref(t.type)} <> 'strength' OR (${ref(t.exerciseId)} IS NOT NULL AND ${ref(t.kg)} IS NOT NULL AND ${ref(t.kg)} > 0 AND ${ref(t.reps)} IS NOT NULL AND ${ref(t.reps)} >= 1)`,
    ),
  ],
);

// The session log. It has no foreign keys to the plan (programs, blocks, days or slots):
// deleting any of them must leave the history as it was, so those ids are plain text.

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    createdAt: text('created_at').notNull().unique(),
    date: text('date').notNull(),
    programId: text('program_id').notNull(),
    blockId: text('block_id'),
    blockWeek: integer('block_week'),
    blockWeekDeload: integer('block_week_deload', { mode: 'boolean' }),
    dayId: text('day_id').notNull(),
    dayName: text('day_name').notNull(),
    finished: flag('finished', 0),
    startAt: text('start_at').notNull(),
    endAt: text('end_at'),
    note: text('note').notNull().default(''),
    srpe: integer('srpe'),
  },
  (t) => [
    check(
      'sessions_block_week_check',
      sql`${ref(t.blockWeek)} IS NULL OR ${ref(t.blockWeek)} >= 0`,
    ),
    check(
      'sessions_block_week_deload_check',
      sql`(${ref(t.blockWeek)} IS NULL) = (${ref(t.blockWeekDeload)} IS NULL)`,
    ),
    check(
      'sessions_block_id_check',
      sql`(${ref(t.blockId)} IS NULL) = (${ref(t.blockWeek)} IS NULL)`,
    ),
    check('sessions_srpe_check', sql`${ref(t.srpe)} IS NULL OR ${ref(t.srpe)} BETWEEN 1 AND 10`),
  ],
);

export const entries = sqliteTable(
  'entries',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    slotUid: text('slot_uid'),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id, { onDelete: 'restrict' }),
    replacesSlotUid: text('replaces_slot_uid'),
    exerciseName: text('exercise_name').notNull(),
    mode: text('mode', { enum: PROGRESSION_MODES }).notNull(),
    restSeconds: integer('rest_seconds').notNull(),
    note: text('note').notNull().default(''),
    unit: text('unit', { enum: MEASURE_UNITS }).notNull(),
    increment: real('increment').notNull(),
    engineInfo: text('engine_info', { mode: 'json' }).$type<EngineInfo>().notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    index('entries_session_position_idx').on(t.sessionId, t.position),
    index('entries_exercise_idx').on(t.exerciseId),
    index('entries_slot_idx').on(t.slotUid),
    check('entries_position_check', sql`${ref(t.position)} >= 0`),
    check('entries_mode_check', oneOf(t.mode, PROGRESSION_MODES)),
    check('entries_unit_check', oneOf(t.unit, MEASURE_UNITS)),
    check('entries_rest_seconds_check', sql`${ref(t.restSeconds)} BETWEEN 0 AND 900`),
    check('entries_increment_check', sql`${ref(t.increment)} >= 0`),
  ],
);

export const setLogs = sqliteTable(
  'set_logs',
  {
    id: text('id').primaryKey(),
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    type: text('type', { enum: SET_TYPES }).notNull(),
    targetKg: real('target_kg'),
    targetReps: text('target_reps').notNull(),
    kg: real('kg'),
    reps: integer('reps'),
    rir: integer('rir'),
    done: flag('done', 0),
    failed: flag('failed', 0),
    isPr: flag('is_pr', 0),
    completedAt: text('completed_at'),
    videoUri: text('video_uri'),
  },
  (t) => [
    index('set_logs_entry_position_idx').on(t.entryId, t.position),
    check('set_logs_position_check', sql`${ref(t.position)} >= 0`),
    check('set_logs_type_check', oneOf(t.type, SET_TYPES)),
    check('set_logs_reps_check', sql`${ref(t.reps)} IS NULL OR ${ref(t.reps)} BETWEEN 0 AND 999`),
    check('set_logs_rir_check', sql`${ref(t.rir)} IS NULL OR ${ref(t.rir)} BETWEEN 0 AND 5`),
  ],
);

export const adjustmentLogs = sqliteTable(
  'adjustment_logs',
  {
    id: text('id').primaryKey(),
    slotUid: text('slot_uid').notNull(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    rule: text('rule', { enum: ADJUSTMENT_RULES }).notNull(),
    offsetBefore: real('offset_before').notNull(),
    offsetAfter: real('offset_after').notNull(),
    accepted: integer('accepted', { mode: 'boolean' }).notNull(),
  },
  (t) => [
    index('adjustment_logs_session_idx').on(t.sessionId),
    index('adjustment_logs_slot_idx').on(t.slotUid),
    check('adjustment_logs_rule_check', oneOf(t.rule, ADJUSTMENT_RULES)),
  ],
);

export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
