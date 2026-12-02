import {
  array,
  boolean,
  constant,
  constantFrom,
  integer,
  oneof,
  option,
  record,
  tuple,
  type Arbitrary,
} from 'fast-check';

import { textArb } from '@/data/backup/backup.fixtures';
import {
  EQUIPMENT,
  MEASURE_UNITS,
  MUSCLE_GROUPS,
  PROGRESSION_MODES,
  WARMUP_LEVELS,
} from '@/data/enums';
import {
  parseRoutine,
  ROUTINE_FORMAT,
  ROUTINE_VERSION,
  type RoutineDocument,
  type ValidRoutine,
} from '@/data/routine/format';
import { relativeWeeks } from '@/domain/routine-weights';
import { formatWeeks, type WaveWeek } from '@/domain/weeks';

/** A small, valid routine written by hand, with its weights: two days and three slots. */
export function minimalRoutine(): RoutineDocument {
  return {
    format: ROUTINE_FORMAT,
    version: ROUTINE_VERSION,
    weights: true,
    program: { name: 'Programa' },
    blocks: [{ name: 'Bloque 1', weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1', 'control'] }],
    days: [
      { ref: 'd1', name: 'Pierna', weekday: 1 },
      { ref: 'd2', name: 'Torso', weekday: null },
    ],
    slots: [
      {
        day: 'd1',
        exerciseId: 'sq',
        mode: 'wave',
        sets: 4,
        repMin: 6,
        repMax: 6,
        kg: null,
        increment: 5,
        warmup: 'full',
        restSeconds: 180,
        supersetGroup: null,
        rirTarget: null,
        note: 'Principal',
        weeks: '4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65',
        autoDeload: true,
      },
      {
        day: 'd2',
        exerciseId: 'bp',
        mode: 'range',
        sets: 3,
        repMin: 8,
        repMax: 12,
        kg: 60,
        increment: null,
        warmup: 'none',
        restSeconds: 90,
        supersetGroup: null,
        rirTarget: '2',
        note: '',
        weeks: '',
        autoDeload: true,
      },
      {
        day: 'd2',
        exerciseId: 'own-press',
        mode: 'range',
        sets: 3,
        repMin: 10,
        repMax: 12,
        kg: 40,
        increment: null,
        warmup: 'none',
        restSeconds: 75,
        supersetGroup: 'A',
        rirTarget: null,
        note: '',
        weeks: '',
        autoDeload: false,
      },
    ],
    customExercises: [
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
        techniqueNote: 'Codos a 45 grados',
        videoUrl: null,
      },
    ],
  };
}

/** Parses a routine that must be valid; fails the test with the issues if it is not. */
export function validatedRoutine(doc: unknown): ValidRoutine {
  const result = parseRoutine(JSON.stringify(doc));
  if (!result.ok) throw new Error(`${result.error}: ${result.issues.join('; ')}`);
  return result.routine;
}

const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);

/** A segment in kg (in eighths, zero included) or as a percentage of the reference max. */
const segmentArb = tuple(
  integer({ min: 1, max: 9 }),
  constantFrom('5', '8–10', 'máx'),
  oneof(
    { weight: 1, arbitrary: constant(0) },
    { weight: 9, arbitrary: integer({ min: 1, max: 4000 }) },
  ),
  boolean(),
).map(([sets, reps, eighths, pct]) =>
  pct
    ? { sets, reps, kg: (eighths % 120) + 1, pct: true }
    : { sets, reps, kg: eighths / 8, pct: false },
);
const weekArb = array(segmentArb, { minLength: 1, maxLength: 2 });
const cleanWeeksArb = array(weekArb, { minLength: 1, maxLength: 4 }).map((rows: WaveWeek[]) =>
  formatWeeks(rows),
);

/** Weeks as text, with a line that is not a week now and then, as a person could write it. */
export const waveWeeksArb: Arbitrary<string> = tuple(
  cleanWeeksArb,
  option(constantFrom('basura', '3x', '@@', '12'), { nil: null }),
  integer({ min: 0, max: 4 }),
).map(([text, junk, at]) => {
  if (junk === null) return text;
  const lines = text.split('\n');
  lines.splice(at, 0, junk);
  return lines.join('\n');
});

const BASE_IDS = ['bp', 'sq', 'dl'];

/**
 * A coherent routine: day references are `d1…dn`, every slot points at a day, the weeks of a
 * routine without weights are relative and its kg are null.
 */
export const routineArb: Arbitrary<RoutineDocument> = record({
  weights: boolean(),
  name: textArb,
  block: option(
    record({
      name: textArb,
      weeks: integer({ min: 1, max: 12 }),
      deload: option(integer({ min: 0, max: 11 }), { nil: null }),
      labels: array(textArb, { minLength: 12, maxLength: 12 }),
    }),
    { nil: null },
  ),
  days: array(
    record({ name: textArb, weekday: option(integer({ min: 1, max: 7 }), { nil: null }) }),
    { minLength: 1, maxLength: 3 },
  ),
  custom: array(
    record({
      name: textArb,
      primaryGroup: constantFrom(...MUSCLE_GROUPS),
      secondaryGroups: array(
        record({ group: constantFrom(...MUSCLE_GROUPS), weight: integer({ min: 1, max: 100 }) }),
        { maxLength: 2 },
      ),
      equipment: constantFrom(...EQUIPMENT),
      increment: cents(0, 5000),
      unit: constantFrom(...MEASURE_UNITS),
      bodyweight: boolean(),
      fromFloor: boolean(),
      unilateral: boolean(),
      techniqueNote: textArb,
      videoUrl: option(textArb, { nil: null }),
    }),
    { maxLength: 2 },
  ),
  slots: array(
    record({
      day: integer({ min: 0, max: 100 }),
      exercise: integer({ min: 0, max: 100 }),
      mode: constantFrom(...PROGRESSION_MODES),
      sets: integer({ min: 1, max: 20 }),
      repMin: integer({ min: 1, max: 20 }),
      repExtra: integer({ min: 0, max: 20 }),
      kg: option(cents(-20000, 100000), { nil: null }),
      increment: option(cents(0, 5000), { nil: null }),
      warmup: constantFrom(...WARMUP_LEVELS),
      restSeconds: integer({ min: 0, max: 900 }),
      supersetGroup: option(textArb, { nil: null }),
      rirTarget: option(textArb, { nil: null }),
      note: textArb,
      weeks: waveWeeksArb,
      autoDeload: boolean(),
    }),
    { maxLength: 4 },
  ),
}).map((raw): RoutineDocument => {
  const customExercises = raw.custom.map((row, i) => ({
    ...row,
    id: `own${i}`,
    secondaryGroups: row.secondaryGroups.map((g) => ({ group: g.group, weight: g.weight / 100 })),
  }));
  const exerciseIds = [...BASE_IDS, ...customExercises.map((row) => row.id)];
  const days = raw.days.map((row, i) => ({ ref: `d${i + 1}`, ...row }));
  return {
    format: ROUTINE_FORMAT,
    version: ROUTINE_VERSION,
    weights: raw.weights,
    program: { name: raw.name },
    blocks:
      raw.block === null
        ? []
        : [
            {
              name: raw.block.name,
              weeks: raw.block.weeks,
              deloadWeek: raw.block.deload === null ? null : raw.block.deload % raw.block.weeks,
              rirByWeek: raw.block.labels.slice(0, raw.block.weeks),
            },
          ],
    days,
    slots: raw.slots.map((row) => ({
      day: days[row.day % days.length]!.ref,
      exerciseId: exerciseIds[row.exercise % exerciseIds.length]!,
      mode: row.mode,
      sets: row.sets,
      repMin: row.repMin,
      repMax: row.repMin + row.repExtra,
      kg: raw.weights ? row.kg : null,
      increment: row.increment,
      warmup: row.warmup,
      restSeconds: row.restSeconds,
      supersetGroup: row.supersetGroup,
      rirTarget: row.rirTarget,
      note: row.note,
      weeks: raw.weights ? row.weeks : relativeWeeks(row.weeks),
      autoDeload: row.autoDeload,
    })),
    customExercises,
  };
});
