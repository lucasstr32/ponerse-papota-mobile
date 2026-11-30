import { assert, double, integer, property } from 'fast-check';

import { newId } from '@/data/ids';

const ID_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
const MAX_NOW = 36 ** 9 - 1;
const unit = double({ min: 0, max: 1, maxExcluded: true, noNaN: true });

describe('newId', () => {
  it('is the letter, the zero-padded time and ten random digits', () => {
    expect(newId(0, () => 0)).toBe('i000000000' + '0'.repeat(10));
  });

  it('writes known values by hand', () => {
    // 36 is "10" in base 36; half of 36^10 is 18 followed by nine zeros, and 18 is "i".
    expect(newId(36, () => 0.5)).toBe('i000000010' + 'i000000000');
    expect(newId(35, () => 0)).toBe('i00000000z' + '0'.repeat(10));
  });

  it('is 20 characters, matches the id pattern and is never numeric', () => {
    assert(
      property(integer({ min: 0, max: MAX_NOW }), unit, (now, random) => {
        const id = newId(now, () => random);
        expect(id).toHaveLength(20);
        expect(id).toMatch(ID_PATTERN);
        expect(Number.isNaN(Number(id))).toBe(true);
      }),
    );
  });

  it('keeps time order when the time gains a digit', () => {
    expect(newId(35, () => 0) < newId(36, () => 0)).toBe(true);
  });

  it('sorts by time', () => {
    assert(
      property(
        integer({ min: 0, max: MAX_NOW - 1 }),
        integer({ min: 1, max: MAX_NOW }),
        unit,
        unit,
        (a, extra, ra, rb) => {
          const now1 = a;
          const now2 = Math.min(MAX_NOW, a + extra);
          if (now1 >= now2) return;
          expect(newId(now1, () => ra) < newId(now2, () => rb)).toBe(true);
        },
      ),
    );
  });

  it('gives different ids over 10 000 real calls, all ASCII', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 10_000; i++) ids.add(newId());
    expect(ids.size).toBe(10_000);
    for (const id of ids) {
      expect(id).toMatch(ID_PATTERN);
      expect(/^[\x20-\x7e]+$/.test(id)).toBe(true);
    }
  });
});
