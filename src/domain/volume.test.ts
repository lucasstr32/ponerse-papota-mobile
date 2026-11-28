import { array, assert, constantFrom, integer, property } from 'fast-check';

import { makeEntry, makeSession, makeSet } from './builders.fixtures';
import type { MeasureUnit, SetRecord } from './types';
import {
  type ExerciseMuscles,
  entryTonnage,
  isEffectiveSet,
  muscleVolume,
  sessionTonnage,
} from './volume';

describe('isEffectiveSet', () => {
  it('counts work and control sets with reps', () => {
    expect(isEffectiveSet(makeSet({ reps: 8 }))).toBe(true);
    expect(isEffectiveSet(makeSet({ type: 'control', reps: 3 }))).toBe(true);
  });

  it('counts a reserve of 4 or no reserve, but not 5', () => {
    expect(isEffectiveSet(makeSet({ reps: 8, rir: 4 }))).toBe(true);
    expect(isEffectiveSet(makeSet({ reps: 8, rir: null }))).toBe(true);
    expect(isEffectiveSet(makeSet({ reps: 8, rir: 0 }))).toBe(true);
    expect(isEffectiveSet(makeSet({ reps: 8, rir: 5 }))).toBe(false);
  });

  it('does not count zero or missing reps, nor warm-ups', () => {
    expect(isEffectiveSet(makeSet({ reps: 0 }))).toBe(false);
    expect(isEffectiveSet(makeSet({ reps: null }))).toBe(false);
    expect(isEffectiveSet(makeSet({ type: 'warmup', reps: 10 }))).toBe(false);
  });

  it('counts a failed set that has reps', () => {
    expect(isEffectiveSet(makeSet({ reps: 4, failed: true }))).toBe(true);
  });
});

describe('muscleVolume', () => {
  const bench: ExerciseMuscles = {
    primary: 'chest',
    secondary: [{ group: 'triceps', weight: 0.5 }],
  };
  const muscles = new Map([['bench', bench]]);
  const benchEntry = (sets: SetRecord[], extra = {}) =>
    makeEntry({ exerciseId: 'bench', sets, ...extra });

  it('adds 1 to the primary group and the weight to each secondary one', () => {
    const session = makeSession({
      entries: [benchEntry([makeSet({ reps: 8 }), makeSet({ reps: 8 }), makeSet({ reps: 7 })])],
    });
    expect(muscleVolume([session], muscles)).toEqual(
      new Map([
        ['chest', 3],
        ['triceps', 1.5],
      ]),
    );
  });

  it('rounds the shares of the secondary groups to 2 decimals', () => {
    const row: ExerciseMuscles = {
      primary: 'back',
      secondary: [
        { group: 'biceps', weight: 0.3 },
        { group: 'forearms', weight: 0.1 },
        { group: 'grip', weight: 0.333 },
      ],
    };
    const rowMuscles = new Map([['row', row]]);
    const rowEntry = (count: number) =>
      makeEntry({
        exerciseId: 'row',
        sets: Array.from({ length: count }, () => makeSet({ reps: 8 })),
      });
    const one = makeSession({ entries: [rowEntry(3)] });
    expect(muscleVolume([one], rowMuscles).get('biceps')).toBe(0.9);
    const many = [1, 2, 3].map((n) => makeSession({ id: `s${n}`, entries: [rowEntry(1)] }));
    expect(muscleVolume(many, rowMuscles).get('forearms')).toBe(0.3);
    expect(muscleVolume(many, rowMuscles).get('grip')).toBe(1);
  });

  it('skips sets that are not effective', () => {
    const session = makeSession({
      entries: [
        benchEntry([
          makeSet({ type: 'warmup', reps: 10 }),
          makeSet({ reps: 8, rir: 5 }),
          makeSet({ reps: 0 }),
          makeSet({ reps: 8, rir: 2 }),
        ]),
      ],
    });
    expect(muscleVolume([session], muscles).get('chest')).toBe(1);
  });

  it('counts replacement and added entries, across sessions', () => {
    const a = makeSession({
      id: 'a',
      entries: [
        benchEntry([makeSet({ reps: 8 })], { slotUid: null, replacesSlotUid: 'slot9' }),
        benchEntry([makeSet({ reps: 8 })], { slotUid: null }),
      ],
    });
    const b = makeSession({ id: 'b', entries: [benchEntry([makeSet({ reps: 8 })])] });
    expect(muscleVolume([a, b], muscles).get('chest')).toBe(3);
  });

  it('ignores exercises without muscle data', () => {
    const session = makeSession({
      entries: [makeEntry({ exerciseId: 'unknown', sets: [makeSet({ reps: 8 })] })],
    });
    expect(muscleVolume([session], muscles).size).toBe(0);
    expect(muscleVolume([], muscles).size).toBe(0);
  });

  it('adds up to the effective sets times one plus the secondary weights', () => {
    assert(
      property(
        array(integer({ min: 0, max: 12 }), { maxLength: 10 }),
        array(constantFrom(0.25, 0.5, 1), { maxLength: 3 }),
        (reps, weights) => {
          const exercise: ExerciseMuscles = {
            primary: 'p',
            secondary: weights.map((weight, i) => ({ group: `g${i}`, weight })),
          };
          const sets = reps.map((r) => makeSet({ reps: r }));
          const session = makeSession({ entries: [makeEntry({ exerciseId: 'x', sets })] });
          const volume = muscleVolume([session], new Map([['x', exercise]]));
          const total = [...volume.values()].reduce((sum, v) => sum + v, 0);
          const effective = sets.filter(isEffectiveSet).length;
          expect(total).toBeCloseTo(effective * (1 + weights.reduce((s, w) => s + w, 0)), 9);
        },
      ),
    );
  });
});

describe('tonnage', () => {
  const entryOf = (sets: SetRecord[]) => makeEntry({ exerciseId: 'ex', sets });

  it('adds kg times reps of the work sets', () => {
    const sets = [10, 10, 10].map((r) => makeSet({ kg: 40, reps: r }));
    expect(entryTonnage(entryOf(sets), 'reps')).toBe(1200);
  });

  it('counts an empty weight as zero and a negative ballast as zero', () => {
    expect(entryTonnage(entryOf([makeSet({ kg: null, reps: 10 })]), 'reps')).toBe(0);
    expect(entryTonnage(entryOf([makeSet({ kg: -10, reps: 10 })]), 'reps')).toBe(0);
  });

  it('counts one-sided work once (contract: the data layer stores reps per side)', () => {
    expect(entryTonnage(entryOf([makeSet({ kg: 20, reps: 8 })]), 'reps')).toBe(160);
  });

  it('skips warm-ups and sets without reps, and keeps control sets', () => {
    const sets = [
      makeSet({ type: 'warmup', kg: 20, reps: 10 }),
      makeSet({ kg: 40, reps: 0 }),
      makeSet({ kg: 40, reps: null }),
      makeSet({ type: 'control', kg: 50, reps: 3 }),
    ];
    expect(entryTonnage(entryOf(sets), 'reps')).toBe(150);
  });

  it('is zero for seconds and meters', () => {
    const entry = entryOf([makeSet({ kg: 20, reps: 30 })]);
    expect(entryTonnage(entry, 'seconds')).toBe(0);
    expect(entryTonnage(entry, 'meters')).toBe(0);
  });

  it('rounds to 2 decimals', () => {
    expect(entryTonnage(entryOf([makeSet({ kg: 1.25, reps: 3 })]), 'reps')).toBe(3.75);
  });

  it('adds the entries of a session, taking reps for an exercise without a unit', () => {
    const session = makeSession({
      entries: [
        makeEntry({ exerciseId: 'a', sets: [makeSet({ kg: 10, reps: 10 })] }),
        makeEntry({ exerciseId: 'plank', sets: [makeSet({ kg: 10, reps: 30 })] }),
        makeEntry({ exerciseId: 'unknown', sets: [makeSet({ kg: 5, reps: 10 })] }),
      ],
    });
    const units = new Map<string, MeasureUnit>([
      ['a', 'reps'],
      ['plank', 'seconds'],
    ]);
    expect(sessionTonnage(session, units)).toBe(150);
  });

  it('is never negative, is additive over entries and ignores warm-ups', () => {
    const setArb = integer({ min: -8, max: 40 }).chain((kg4) =>
      integer({ min: 0, max: 15 }).map((reps) => makeSet({ kg: kg4 / 4, reps })),
    );
    assert(
      property(array(setArb, { maxLength: 6 }), array(setArb, { maxLength: 6 }), (a, b) => {
        const first = makeEntry({ exerciseId: 'ex', sets: a });
        const second = makeEntry({ exerciseId: 'ex', sets: b });
        const units = new Map<string, MeasureUnit>([['ex', 'reps']]);
        const both = sessionTonnage(makeSession({ entries: [first, second] }), units);
        expect(entryTonnage(first, 'reps')).toBeGreaterThanOrEqual(0);
        expect(both).toBe(entryTonnage(first, 'reps') + entryTonnage(second, 'reps'));
        const warm = makeEntry({
          exerciseId: 'ex',
          sets: [...a, makeSet({ type: 'warmup', kg: 100, reps: 10 })],
        });
        expect(entryTonnage(warm, 'reps')).toBe(entryTonnage(first, 'reps'));
      }),
    );
  });
});
