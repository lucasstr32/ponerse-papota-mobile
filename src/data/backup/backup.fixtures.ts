import {
  array,
  boolean,
  constantFrom,
  integer,
  oneof,
  option,
  record,
  string,
  tuple,
  type Arbitrary,
} from 'fast-check';

import { engineInfoArb } from '@/data/arbitraries.fixtures';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  parseBackup,
  type BackupDocument,
  type ValidBackup,
} from '@/data/backup/format';
import {
  ADJUSTMENT_RULES,
  EQUIPMENT,
  GOAL_TYPES,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  SET_TYPES,
  WARMUP_LEVELS,
} from '@/data/enums';
import { CATALOG_VERSION } from '@/data/seed/catalog';
import { formatWithOffset } from '@/data/time';

/** A small, valid backup written by hand: one of each kind of row. */
export function minimalBackup(): BackupDocument {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-01T09:00:00.000-03:00',
    catalogVersion: 1,
    exercises: [
      {
        id: 'own-press',
        name: 'Press propio',
        primaryGroup: 'chest',
        secondaryGroups: [{ group: 'triceps', weight: 0.5 }],
        equipment: 'barbell',
        increment: 2.5,
        unit: 'reps',
        bodyweight: false,
        fromFloor: false,
        unilateral: false,
        isBase: false,
        archived: false,
        techniqueNote: 'Codos a 45 grados',
        videoUrl: null,
      },
    ],
    alternatives: [],
    programs: [
      { id: 'p1', name: 'Programa', active: true, createdAt: '2026-11-01T10:00:00.000-03:00' },
    ],
    blocks: [
      {
        id: 'b1',
        programId: 'p1',
        name: 'Bloque 1',
        weeks: 4,
        deloadWeek: 3,
        rirByWeek: ['3', '2', '1', 'control'],
        startAt: '2026-11-01T10:00:00.000-03:00',
        endAt: null,
        refOneRm: { 'own-press': 80 },
      },
    ],
    days: [{ id: 'd1', programId: 'p1', name: 'Dia 1', position: 0, weekday: 1 }],
    slots: [
      {
        uid: 's1',
        dayId: 'd1',
        exerciseId: 'own-press',
        position: 0,
        mode: 'range',
        sets: 3,
        repMin: 8,
        repMax: 12,
        kg: 60,
        increment: null,
        warmup: 'none',
        restSeconds: 90,
        supersetGroup: null,
        rirTarget: null,
        note: '',
        weeks: '',
        offsetKg: 0,
        resetAt: null,
        autoDeload: true,
      },
    ],
    goals: [
      {
        id: 'g1',
        exerciseId: 'own-press',
        type: 'strength',
        kg: 100,
        reps: 5,
        bodyweightMultiple: null,
        deadline: null,
        achievedAt: null,
        createdAt: '2026-11-01T10:00:00.000-03:00',
      },
    ],
    sessions: [
      {
        id: 'se1',
        createdAt: '2026-11-28T10:00:00.000-03:00',
        date: '2026-11-28T10:00:00.000-03:00',
        programId: 'p1',
        blockId: 'b1',
        blockWeek: 1,
        blockWeekDeload: false,
        dayId: 'd1',
        dayName: 'Dia 1',
        finished: true,
        startAt: '2026-11-28T10:00:00.000-03:00',
        endAt: '2026-11-28T11:00:00.000-03:00',
        note: '',
        srpe: 7,
      },
    ],
    entries: [
      {
        id: 'en1',
        sessionId: 'se1',
        slotUid: 's1',
        exerciseId: 'own-press',
        replacesSlotUid: null,
        exerciseName: 'Press propio',
        mode: 'range',
        restSeconds: 90,
        note: '',
        unit: 'reps',
        increment: 2.5,
        engineInfo: { mode: 'range' },
        position: 0,
      },
    ],
    setLogs: [
      {
        id: 'st1',
        entryId: 'en1',
        position: 0,
        type: 'work',
        targetKg: 60,
        targetReps: '8-12',
        kg: 60,
        reps: 10,
        rir: 2,
        done: true,
        failed: false,
        isPr: false,
        completedAt: '2026-11-28T10:10:00.000-03:00',
        videoUri: null,
      },
    ],
    adjustments: [
      {
        id: 'a1',
        slotUid: 's1',
        sessionId: 'se1',
        date: '2026-11-28T11:00:00.000-03:00',
        rule: 'up',
        offsetBefore: 0,
        offsetAfter: 2.5,
        accepted: true,
      },
    ],
  };
}

// Decimals come from integers (`n / 100`), so there is no `-0` or `NaN`. Text is valid Unicode,
// with no lone surrogates and no NUL. It includes the characters JSON escapes (quote, backslash,
// newline) and surrogate pairs (emoji, with and without a skin tone modifier).
const SPECIAL = ['"', '\\', '\n', 'ñ', 'á', '\u{1F4AA}', '\u{1F44D}\u{1F3FD}'];
const charArb = oneof(
  constantFrom(...SPECIAL),
  string({ unit: 'grapheme', minLength: 1, maxLength: 1 }),
);
export const textArb = string({ unit: charArb, minLength: 1, maxLength: 12 }).filter(
  (s) => !s.includes('\u0000'),
);
const text = textArb;
const maybeText = option(text, { nil: null });
const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const flag = boolean();
const OFFSETS = [-180, -300, 0, 60, 330];

const instantArb: Arbitrary<string> = tuple(
  integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2040, 0, 1) }),
  constantFrom(...OFFSETS),
).map(([ms, offset]) => formatWithOffset(new Date(ms), offset));
const maybeInstant = option(instantArb, { nil: null });

/** An index to point at one of `count` rows; the modulo keeps the reference inside. */
const pick = integer({ min: 0, max: 1000 });
const nth = <T>(rows: readonly T[], index: number): T => rows[index % rows.length]!;

/**
 * A coherent backup: ids are built from the position, every reference points inside the
 * document and at most one program is active. Sessions get distinct instants a day apart.
 */
export const backupArb: Arbitrary<BackupDocument> = record({
  exportedAt: instantArb,
  baseMs: integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2030, 0, 1) }),
  exercises: array(
    record({
      name: text,
      primaryGroup: constantFrom(...MUSCLE_GROUPS),
      secondaryGroups: array(
        record({ group: constantFrom(...MUSCLE_GROUPS), weight: integer({ min: 1, max: 100 }) }),
        { maxLength: 2 },
      ),
      equipment: constantFrom(...EQUIPMENT),
      increment: cents(0, 5000),
      unit: constantFrom(...MEASURE_UNITS),
      bodyweight: flag,
      fromFloor: flag,
      unilateral: flag,
      isBase: flag,
      archived: flag,
      techniqueNote: option(text, { nil: '' }).map((value) => value ?? ''),
      videoUrl: maybeText,
    }),
    { minLength: 1, maxLength: 4 },
  ),
  alternativeOffsets: array(array(integer({ min: 1, max: 3 }), { maxLength: 2 }), {
    maxLength: 4,
  }),
  programs: array(record({ name: text, createdAt: instantArb }), { maxLength: 2 }),
  activeProgram: option(pick, { nil: null }),
  blocks: array(
    record({
      program: pick,
      name: text,
      weeks: integer({ min: 1, max: 12 }),
      deload: option(pick, { nil: null }),
      labels: array(text, { minLength: 12, maxLength: 12 }),
      startAt: instantArb,
      endAt: maybeInstant,
      refOneRm: array(tuple(pick, integer({ min: 1, max: 30000 })), { maxLength: 3 }),
    }),
    { maxLength: 3 },
  ),
  days: array(
    record({
      program: pick,
      name: text,
      weekday: option(integer({ min: 1, max: 7 }), { nil: null }),
    }),
    { maxLength: 3 },
  ),
  slots: array(
    record({
      day: pick,
      exercise: pick,
      mode: constantFrom(...PROGRESSION_MODES),
      sets: integer({ min: 1, max: 20 }),
      repMin: integer({ min: 1, max: 20 }),
      repExtra: integer({ min: 0, max: 20 }),
      kg: option(cents(-20000, 100000), { nil: null }),
      increment: option(cents(0, 5000), { nil: null }),
      warmup: constantFrom(...WARMUP_LEVELS),
      restSeconds: integer({ min: 0, max: 900 }),
      supersetGroup: maybeText,
      rirTarget: maybeText,
      note: text,
      weeks: text,
      offsetKg: cents(-20000, 100000),
      resetAt: maybeInstant,
      autoDeload: flag,
    }),
    { maxLength: 4 },
  ),
  goals: array(
    record({
      exercise: pick,
      noExercise: flag,
      type: constantFrom(...GOAL_TYPES),
      kg: option(cents(1, 100000), { nil: null }),
      reps: option(integer({ min: 1, max: 999 }), { nil: null }),
      bodyweightMultiple: option(integer({ min: 1, max: 500 }), { nil: null }),
      deadline: maybeInstant,
      achievedAt: maybeInstant,
      createdAt: instantArb,
    }),
    { maxLength: 3 },
  ),
  sessions: array(
    record({
      offset: constantFrom(...OFFSETS),
      date: instantArb,
      programId: text,
      blockId: text,
      blockWeek: option(integer({ min: 0, max: 51 }), { nil: null }),
      deload: flag,
      dayId: text,
      dayName: text,
      finished: flag,
      startAt: instantArb,
      endAt: maybeInstant,
      note: text,
      srpe: option(integer({ min: 1, max: 10 }), { nil: null }),
    }),
    { maxLength: 3 },
  ),
  entries: array(
    record({
      session: pick,
      slotUid: maybeText,
      exercise: pick,
      replacesSlotUid: maybeText,
      exerciseName: text,
      mode: constantFrom(...PROGRESSION_MODES),
      restSeconds: integer({ min: 0, max: 900 }),
      note: text,
      unit: constantFrom(...MEASURE_UNITS),
      increment: cents(0, 5000),
      engineInfo: engineInfoArb,
    }),
    { maxLength: 5 },
  ),
  setLogs: array(
    record({
      entry: pick,
      type: constantFrom(...SET_TYPES),
      targetKg: option(cents(-20000, 100000), { nil: null }),
      targetReps: text,
      kg: option(cents(-20000, 100000), { nil: null }),
      reps: option(integer({ min: 0, max: 999 }), { nil: null }),
      rir: option(integer({ min: 0, max: 5 }), { nil: null }),
      done: flag,
      failed: flag,
      isPr: flag,
      completedAt: maybeInstant,
      videoUri: maybeText,
    }),
    { maxLength: 8 },
  ),
  adjustments: array(
    record({
      session: pick,
      slotUid: text,
      date: instantArb,
      rule: constantFrom(...ADJUSTMENT_RULES),
      offsetBefore: cents(-20000, 100000),
      offsetAfter: cents(-20000, 100000),
      accepted: flag,
    }),
    { maxLength: 4 },
  ),
}).map((raw): BackupDocument => {
  const exercises = raw.exercises.map((row, i) => ({
    ...row,
    id: `ex${i}`,
    secondaryGroups: row.secondaryGroups.map((g) => ({ group: g.group, weight: g.weight / 100 })),
  }));
  const exerciseIds = exercises.map((row) => row.id);

  const alternatives = exercises.flatMap((row, i) => {
    const targets = new Set<number>();
    for (const offset of raw.alternativeOffsets[i] ?? []) {
      const target = (i + offset) % exercises.length;
      if (target !== i) targets.add(target);
    }
    return [...targets].map((target, position) => ({
      exerciseId: row.id,
      alternativeId: `ex${target}`,
      position,
    }));
  });

  const programs = raw.programs.map((row, i) => ({
    id: `p${i}`,
    name: row.name,
    active: raw.activeProgram !== null && raw.activeProgram % raw.programs.length === i,
    createdAt: row.createdAt,
  }));

  const blocks =
    programs.length === 0
      ? []
      : raw.blocks.map((row, i) => ({
          id: `b${i}`,
          programId: nth(programs, row.program).id,
          name: row.name,
          weeks: row.weeks,
          deloadWeek: row.deload === null ? null : row.deload % row.weeks,
          rirByWeek: row.labels.slice(0, row.weeks),
          startAt: row.startAt,
          endAt: row.endAt,
          refOneRm: Object.fromEntries(
            row.refOneRm.map(([index, value]) => [nth(exerciseIds, index), value / 100]),
          ),
        }));

  const days =
    programs.length === 0
      ? []
      : raw.days.map((row, i) => ({
          id: `d${i}`,
          programId: nth(programs, row.program).id,
          name: row.name,
          position: i,
          weekday: row.weekday,
        }));

  const slots =
    days.length === 0
      ? []
      : raw.slots.map((row, i) => ({
          uid: `s${i}`,
          dayId: nth(days, row.day).id,
          exerciseId: nth(exerciseIds, row.exercise),
          position: i,
          mode: row.mode,
          sets: row.sets,
          repMin: row.repMin,
          repMax: row.repMin + row.repExtra,
          kg: row.kg,
          increment: row.increment,
          warmup: row.warmup,
          restSeconds: row.restSeconds,
          supersetGroup: row.supersetGroup,
          rirTarget: row.rirTarget,
          note: row.note,
          weeks: row.weeks,
          offsetKg: row.offsetKg,
          resetAt: row.resetAt,
          autoDeload: row.autoDeload,
        }));

  const goals = raw.goals.map((row, i) => {
    const strength = row.type === 'strength';
    const exerciseId = strength || !row.noExercise ? nth(exerciseIds, row.exercise) : null;
    return {
      id: `g${i}`,
      exerciseId,
      type: row.type,
      kg: strength ? (row.kg ?? 1) : row.kg,
      reps: strength ? (row.reps ?? 1) : row.reps,
      bodyweightMultiple: row.bodyweightMultiple === null ? null : row.bodyweightMultiple / 100,
      deadline: row.deadline,
      achievedAt: row.achievedAt,
      createdAt: row.createdAt,
    };
  });

  const sessions = raw.sessions.map((row, i) => ({
    id: `se${i}`,
    // A day apart per index, so no two sessions share an instant.
    createdAt: formatWithOffset(new Date(raw.baseMs + i * 86_400_000), row.offset),
    date: row.date,
    programId: row.programId,
    blockId: row.blockWeek === null ? null : row.blockId,
    blockWeek: row.blockWeek,
    blockWeekDeload: row.blockWeek === null ? null : row.deload,
    dayId: row.dayId,
    dayName: row.dayName,
    finished: row.finished,
    startAt: row.startAt,
    endAt: row.endAt,
    note: row.note,
    srpe: row.srpe,
  }));
  const sessionsOk = sessions.length > 0;

  const entries = sessionsOk
    ? raw.entries.map((row, i) => ({
        id: `en${i}`,
        sessionId: nth(sessions, row.session).id,
        slotUid: row.slotUid,
        exerciseId: nth(exerciseIds, row.exercise),
        replacesSlotUid: row.replacesSlotUid,
        exerciseName: row.exerciseName,
        mode: row.mode,
        restSeconds: row.restSeconds,
        note: row.note,
        unit: row.unit,
        increment: row.increment,
        engineInfo: row.engineInfo,
        position: i,
      }))
    : [];

  const setLogs =
    entries.length === 0
      ? []
      : raw.setLogs.map((row, i) => ({
          id: `st${i}`,
          entryId: nth(entries, row.entry).id,
          position: i,
          type: row.type,
          targetKg: row.targetKg,
          targetReps: row.targetReps,
          kg: row.kg,
          reps: row.reps,
          rir: row.rir,
          done: row.done,
          failed: row.failed,
          isPr: row.isPr,
          completedAt: row.completedAt,
          videoUri: row.videoUri,
        }));

  const adjustments = sessionsOk
    ? raw.adjustments.map((row, i) => ({
        id: `a${i}`,
        slotUid: row.slotUid,
        sessionId: nth(sessions, row.session).id,
        date: row.date,
        rule: row.rule,
        offsetBefore: row.offsetBefore,
        offsetAfter: row.offsetAfter,
        accepted: row.accepted,
      }))
    : [];

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: raw.exportedAt,
    catalogVersion: CATALOG_VERSION,
    exercises,
    alternatives,
    programs,
    blocks,
    days,
    slots,
    goals,
    sessions,
    entries,
    setLogs,
    adjustments,
  };
});

const byKey =
  <T>(keyOf: (row: T) => string) =>
  (a: T, b: T): number => {
    const left = keyOf(a);
    const right = keyOf(b);
    return left < right ? -1 : left > right ? 1 : 0;
  };

/**
 * The document with every table sorted by primary key, as `exportBackup` writes it, and without
 * `exportedAt`. Ids in the fixtures are ASCII, so JS and SQLite agree on the order.
 */
export function sortedLikeExport(doc: BackupDocument): Omit<BackupDocument, 'exportedAt'> {
  const { exportedAt: _exportedAt, ...rest } = doc;
  return {
    ...rest,
    exercises: [...doc.exercises].sort(byKey((r) => r.id)),
    alternatives: [...doc.alternatives].sort(
      byKey((r) => `${r.exerciseId}\u0000${r.alternativeId}`),
    ),
    programs: [...doc.programs].sort(byKey((r) => r.id)),
    blocks: [...doc.blocks].sort(byKey((r) => r.id)),
    days: [...doc.days].sort(byKey((r) => r.id)),
    slots: [...doc.slots].sort(byKey((r) => r.uid)),
    goals: [...doc.goals].sort(byKey((r) => r.id)),
    sessions: [...doc.sessions].sort(byKey((r) => r.id)),
    entries: [...doc.entries].sort(byKey((r) => r.id)),
    setLogs: [...doc.setLogs].sort(byKey((r) => r.id)),
    adjustments: [...doc.adjustments].sort(byKey((r) => r.id)),
  };
}

/** A backup that passed the parser; fails the test if it did not. */
export function validated(doc: BackupDocument): ValidBackup {
  const result = parseBackup(JSON.stringify(doc));
  if (!result.ok) throw new Error(`The backup should be valid: ${result.issues.join('; ')}`);
  return result.backup;
}
