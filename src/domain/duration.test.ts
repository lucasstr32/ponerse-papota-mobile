import { array, assert, integer, property, tuple } from 'fast-check';

import { makeExercise, makeSlot } from './builders.fixtures';
import {
  DEFAULT_SECONDS_PER_SET,
  DEFAULT_SECONDS_PER_WARMUP,
  type DurationItem,
  estimateDuration,
} from './duration';
import { planEntry } from './progression/plan-entry';
import type { PlannedSet, SlotConfig } from './types';

const work = (count: number): PlannedSet[] =>
  Array.from({ length: count }, () => ({ type: 'work', targetKg: 40, targetReps: '10' }));
const warmups = (count: number): PlannedSet[] =>
  Array.from({ length: count }, () => ({ type: 'warmup', targetKg: 20, targetReps: '5' }));

describe('estimateDuration', () => {
  it('is zero without items', () => {
    expect(estimateDuration([])).toBe(0);
  });

  it('is 40 seconds for one set, as its rest is not counted', () => {
    expect(estimateDuration([{ sets: work(1), restSeconds: 90 }])).toBe(40);
  });

  it('adds the set time and the rest of every set but the last one', () => {
    expect(estimateDuration([{ sets: work(3), restSeconds: 90 }])).toBe(3 * 40 + 2 * 90);
  });

  it('counts a warm-up as 60 seconds with no extra rest', () => {
    const items = [{ sets: [...warmups(2), ...work(2)], restSeconds: 100 }];
    expect(estimateDuration(items)).toBe(2 * 60 + 2 * 40 + 100);
  });

  it('lets the options override the defaults', () => {
    const items = [{ sets: [...warmups(1), ...work(2)], restSeconds: 10 }];
    expect(estimateDuration(items, { secondsPerSet: 30, secondsPerWarmup: 20 })).toBe(
      20 + 2 * 30 + 10,
    );
    expect(estimateDuration(items, { secondsPerSet: 30 })).toBe(60 + 2 * 30 + 10);
    expect(estimateDuration(items, { secondsPerWarmup: 20 })).toBe(20 + 2 * 40 + 10);
  });

  it('gives a superset slot with no rest only its set time', () => {
    const items = [
      { sets: work(3), restSeconds: 0 },
      { sets: work(3), restSeconds: 75 },
    ];
    expect(estimateDuration(items)).toBe(6 * 40 + 2 * 75);
  });

  it('takes off the rest of the last work set even if a later item has no sets', () => {
    const items = [
      { sets: work(2), restSeconds: 60 },
      { sets: [], restSeconds: 500 },
    ];
    expect(estimateDuration(items)).toBe(2 * 40 + 60);
  });

  it('does not take off any rest for a day of only warm-ups', () => {
    expect(estimateDuration([{ sets: warmups(2), restSeconds: 90 }])).toBe(120);
  });

  it('adds up to the closed form', () => {
    const itemArb = tuple(
      integer({ min: 0, max: 5 }),
      integer({ min: 0, max: 4 }),
      integer({ min: 0, max: 240 }),
    );
    assert(
      property(
        array(itemArb, { maxLength: 6 }),
        integer({ min: 0, max: 90 }),
        integer({ min: 0, max: 90 }),
        (raw, sps, spw) => {
          const items: DurationItem[] = raw.map(([w, a, rest]) => ({
            sets: [...warmups(a), ...work(w)],
            restSeconds: rest,
          }));
          const workCount = raw.reduce((s, [w]) => s + w, 0);
          const warmCount = raw.reduce((s, [, a]) => s + a, 0);
          const rests = raw.reduce((s, [w, , rest]) => s + w * rest, 0);
          const lastWork = [...raw].reverse().find(([w]) => w > 0);
          const expected =
            sps * workCount + spw * warmCount + rests - (lastWork === undefined ? 0 : lastWork[2]);
          const options = { secondsPerSet: sps, secondsPerWarmup: spw };
          expect(estimateDuration(items, options)).toBe(expected);
          expect(estimateDuration(items, options)).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });

  it('grows by the warm-up time with one more warm-up', () => {
    assert(
      property(integer({ min: 1, max: 6 }), integer({ min: 0, max: 200 }), (w, rest) => {
        const base = [{ sets: work(w), restSeconds: rest }];
        const more = [{ sets: [...warmups(1), ...work(w)], restSeconds: rest }];
        expect(estimateDuration(more) - estimateDuration(base)).toBe(DEFAULT_SECONDS_PER_WARMUP);
      }),
    );
  });

  it('exposes the defaults', () => {
    expect(DEFAULT_SECONDS_PER_SET).toBe(40);
    expect(DEFAULT_SECONDS_PER_WARMUP).toBe(60);
  });

  it('estimates the first week of the Lower A day at 3145 seconds, about 52 minutes', () => {
    const barbell = makeExercise();
    const slots: { slot: SlotConfig; rest: number }[] = [
      {
        slot: makeSlot({ uid: 'jump', sets: 3, repMin: 3, repMax: 3, kg: null }),
        rest: 60,
      },
      {
        slot: makeSlot({
          uid: 'squat',
          mode: 'wave',
          weeks: '4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65',
          increment: 5,
          warmup: 'full',
        }),
        rest: 180,
      },
      {
        slot: makeSlot({
          uid: 'rdl',
          mode: 'wave',
          weeks: '3x8@65\n3x8@70\n3x8@75\n2x8@60',
          increment: 5,
          warmup: 'one',
        }),
        rest: 120,
      },
      { slot: makeSlot({ uid: 'press', sets: 3, repMin: 10, repMax: 12 }), rest: 120 },
      { slot: makeSlot({ uid: 'curl', sets: 3, repMin: 10, repMax: 12 }), rest: 0 },
      { slot: makeSlot({ uid: 'calf', sets: 3, repMin: 10, repMax: 15 }), rest: 75 },
      { slot: makeSlot({ uid: 'wheel', sets: 3, repMin: 8, repMax: 12 }), rest: 60 },
    ];
    const items: DurationItem[] = slots.map(({ slot, rest }) => ({
      sets: planEntry({
        slot,
        exercise: barbell,
        sessions: [],
        deload: false,
        adjustments: [],
      }).sets,
      restSeconds: rest,
    }));
    const seconds = estimateDuration(items);
    expect(seconds).toBe(3145);
    expect(seconds / 60).toBeGreaterThanOrEqual(50);
    expect(seconds / 60).toBeLessThanOrEqual(65);
  });
});
