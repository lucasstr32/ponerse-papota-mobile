import { array, assert, integer, property, string } from 'fast-check';

import { DEFAULT_BLOCK, moveItem, resetsProgression, resizeBlock } from './plan-edit';
import type { ProgressionFields } from './plan-edit';
import type { BlockConfig } from './types';

const base: ProgressionFields = {
  exerciseId: 'sq',
  mode: 'wave',
  kg: null,
  weeks: '4x6@75\n4x5@80',
};

describe('resetsProgression', () => {
  it('restarts when the exercise, mode, kg or weeks change', () => {
    expect(resetsProgression(base, { ...base, exerciseId: 'bp' })).toBe(true);
    expect(resetsProgression(base, { ...base, mode: 'free' })).toBe(true);
    expect(resetsProgression(base, { ...base, kg: 60 })).toBe(true);
    expect(resetsProgression({ ...base, kg: 60 }, { ...base, kg: 62.5 })).toBe(true);
    expect(resetsProgression(base, { ...base, weeks: '4x6@75\n4x5@82.5' })).toBe(true);
    expect(resetsProgression(base, { ...base, weeks: '4x6@75' })).toBe(true);
  });

  it('does not restart when nothing of those changes', () => {
    expect(resetsProgression(base, { ...base })).toBe(false);
    // Sets, reps, rest and note are not part of the fields: the caller cannot even pass them.
    expect(resetsProgression({ ...base, kg: 60 }, { ...base, kg: 60 })).toBe(false);
  });

  it('ignores spaces, the decimal comma and lines that are not weeks', () => {
    const before = { ...base, weeks: '4x6@52.5\n4x5@80' };
    expect(
      resetsProgression(before, { ...before, weeks: ' 4 x 6 @ 52,5 \n\n4X5@80\nbasura' }),
    ).toBe(false);
  });
});

describe('moveItem', () => {
  it('moves an element and does not touch the input', () => {
    const items = ['a', 'b', 'c', 'd'];
    expect(moveItem(items, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(items, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(items).toEqual(['a', 'b', 'c', 'd']);
  });

  it('throws out of bounds', () => {
    expect(() => moveItem(['a'], 0, 1)).toThrow(RangeError);
    expect(() => moveItem(['a', 'b'], -1, 0)).toThrow(RangeError);
    expect(() => moveItem([], 0, 0)).toThrow(RangeError);
    expect(() => moveItem(['a', 'b'], 0.5, 1)).toThrow(RangeError);
  });

  it('is a permutation that leaves the element at the target', () => {
    assert(
      property(
        array(integer(), { minLength: 1, maxLength: 12 }),
        integer({ min: 0, max: 11 }),
        integer({ min: 0, max: 11 }),
        (items, a, b) => {
          const from = a % items.length;
          const to = b % items.length;
          const moved = moveItem(items, from, to);
          expect(moved[to]).toBe(items[from]);
          expect([...moved].sort((x, y) => x - y)).toEqual([...items].sort((x, y) => x - y));
        },
      ),
    );
  });
});

describe('resizeBlock', () => {
  it('has a default block of 4 weeks with the deload in the 4th', () => {
    expect(DEFAULT_BLOCK).toEqual({
      weeks: 4,
      deloadWeek: 3,
      rirByWeek: ['3', '2', '1–2', 'control'],
    });
  });

  it('keeps the labels, fills the new weeks and drops a deload that falls outside', () => {
    expect(resizeBlock(DEFAULT_BLOCK, 6)).toEqual({
      weeks: 6,
      deloadWeek: 3,
      rirByWeek: ['3', '2', '1–2', 'control', '2', '2'],
    });
    expect(resizeBlock(DEFAULT_BLOCK, 3, '1')).toEqual({
      weeks: 3,
      deloadWeek: null,
      rirByWeek: ['3', '2', '1–2'],
    });
    expect(resizeBlock(DEFAULT_BLOCK, 5, '1').rirByWeek[4]).toBe('1');
  });

  it('accepts 1 and 12 weeks and rejects the rest', () => {
    expect(resizeBlock(DEFAULT_BLOCK, 1).rirByWeek).toEqual(['3']);
    expect(resizeBlock(DEFAULT_BLOCK, 12).rirByWeek).toHaveLength(12);
    expect(() => resizeBlock(DEFAULT_BLOCK, 0)).toThrow(RangeError);
    expect(() => resizeBlock(DEFAULT_BLOCK, 13)).toThrow(RangeError);
    expect(() => resizeBlock(DEFAULT_BLOCK, 2.5)).toThrow(RangeError);
  });

  const blockArb = integer({ min: 1, max: 12 }).chain((weeks) =>
    array(string({ minLength: 1, maxLength: 4 }), { minLength: weeks, maxLength: weeks }).chain(
      (rirByWeek) =>
        integer({ min: -1, max: weeks - 1 }).map((deload): BlockConfig => ({
          weeks,
          deloadWeek: deload < 0 ? null : deload,
          rirByWeek,
        })),
    ),
  );

  it('always keeps one label per week and a deload inside the block', () => {
    assert(
      property(blockArb, integer({ min: 1, max: 12 }), (block, weeks) => {
        const out = resizeBlock(block, weeks);
        expect(out.weeks).toBe(weeks);
        expect(out.rirByWeek).toHaveLength(weeks);
        expect(out.deloadWeek === null || out.deloadWeek < weeks).toBe(true);
      }),
    );
  });

  it('keeps the prefix when it shrinks and grows back', () => {
    assert(
      property(blockArb, integer({ min: 1, max: 12 }), (block, smaller) => {
        const small = Math.min(smaller, block.weeks);
        const back = resizeBlock(resizeBlock(block, small), block.weeks);
        expect(back.rirByWeek.slice(0, small)).toEqual(block.rirByWeek.slice(0, small));
      }),
    );
  });
});
