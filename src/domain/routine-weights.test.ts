import { array, assert, constantFrom, integer, property, tuple } from 'fast-check';

import { absoluteWeeks, RELATIVE_BASE, relativeWeeks, waveReference } from './routine-weights';
import { formatWeeks, parseWeeks, type WaveWeek } from './weeks';

const SQUAT = '4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65';

describe('waveReference', () => {
  it('is the first segment with kg above zero', () => {
    expect(waveReference(SQUAT)).toBe(75);
  });

  it('skips percentages and zero', () => {
    expect(waveReference('3x5@60%\n2x5@0 + 4x6@50')).toBe(50);
  });

  it('is null without a usable segment', () => {
    expect(waveReference('')).toBeNull();
    expect(waveReference('basura')).toBeNull();
    expect(waveReference('3x5@60%')).toBeNull();
    expect(waveReference('3x5@0')).toBeNull();
  });
});

describe('relativeWeeks', () => {
  it('writes the weeks as a share of the first weight', () => {
    expect(relativeWeeks(SQUAT)).toBe('4x6@100\n4x5@106.67\n5x3@116.67\n1xmáx@116.67 + 2x5@86.67');
  });

  it('leaves percentages alone', () => {
    expect(relativeWeeks('4x6@75\n3x5@80%')).toBe('4x6@100\n3x5@80%');
  });

  it('keeps a zero that comes before the reference', () => {
    expect(relativeWeeks('2x5@0 + 4x6@50\n4x6@75')).toBe('2x5@0 + 4x6@100\n4x6@150');
  });

  it('only normalizes the text when there is no reference', () => {
    expect(relativeWeeks('')).toBe('');
    expect(relativeWeeks('basura\n3 x 5 @ 60%')).toBe('3x5@60%');
  });

  it('drops lines that are not weeks, so stray numbers do not travel', () => {
    expect(relativeWeeks('mi 1RM es 93.75\n4x6@75')).toBe('4x6@100');
  });
});

describe('absoluteWeeks', () => {
  const relative = relativeWeeks(SQUAT);

  it('gives back the original weights with the same starting weight', () => {
    expect(absoluteWeeks(relative, 75)).toBe(SQUAT);
  });

  it('scales the rest and rounds to 2.5', () => {
    expect(absoluteWeeks(relative, 80)).toBe('4x6@80\n4x5@85\n5x3@92.5\n1xmáx@92.5 + 2x5@70');
  });

  it('keeps the starting weight as it is, without rounding', () => {
    expect(absoluteWeeks('4x6@100\n4x5@110', 61.3)).toBe('4x6@61.3\n4x5@67.5');
  });

  it('leaves percentages and weeks without a reference alone', () => {
    expect(absoluteWeeks('4x6@100\n3x5@80%', 60)).toBe('4x6@60\n3x5@80%');
    expect(absoluteWeeks('3x5@60%', 60)).toBe('3x5@60%');
    expect(absoluteWeeks('', 60)).toBe('');
    expect(absoluteWeeks('basura', 60)).toBe('');
  });

  it('rejects a starting weight that is not above zero or not finite', () => {
    expect(() => absoluteWeeks(relative, 0)).toThrow(RangeError);
    expect(() => absoluteWeeks(relative, -5)).toThrow(RangeError);
    expect(() => absoluteWeeks(relative, Number.NaN)).toThrow(RangeError);
    expect(() => absoluteWeeks(relative, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

it('uses 100 as the base', () => {
  expect(RELATIVE_BASE).toBe(100);
});

// Weeks as structure: the first segment is never a percentage, so there is always a reference.
interface Seg {
  sets: number;
  reps: string;
  pct: boolean;
  kg: number;
}

function render(weeks: readonly Seg[][], scale = 1): string {
  return formatWeeks(
    weeks.map((week): WaveWeek => week.map((s) => ({ ...s, kg: s.pct ? s.kg : s.kg * scale }))),
  );
}

function weeksArb(kgOf: () => ReturnType<typeof integer>) {
  const seg = tuple(
    integer({ min: 1, max: 9 }),
    constantFrom('6', '8–10', 'máx'),
    kgOf(),
    integer({ min: 0, max: 4 }),
  ).map(([sets, reps, kg, pct]): Seg => ({ sets, reps, kg, pct: pct === 0 }));
  const week = tuple(seg, array(seg, { maxLength: 2 })).map(([head, rest]) => [
    { ...head, pct: false },
    ...rest,
  ]);
  return array(week, { minLength: 1, maxLength: 5 });
}

// Multiples of 2.5 between 2.5 and 500, built from integers.
const gridArb = weeksArb(() => integer({ min: 1, max: 200 })).map((weeks) =>
  weeks.map((week) => week.map((s) => ({ ...s, kg: s.pct ? s.kg : s.kg * 2.5 }))),
);
const wholeArb = weeksArb(() => integer({ min: 1, max: 100 }));

describe('properties', () => {
  it('relative then absolute with the reference gives the normalized text back', () => {
    assert(
      property(gridArb, (weeks) => {
        const text = render(weeks);
        const reference = waveReference(text)!;
        expect(absoluteWeeks(relativeWeeks(text), reference)).toBe(formatWeeks(parseWeeks(text)));
      }),
    );
  });

  it('does not depend on the absolute weights', () => {
    assert(
      property(wholeArb, integer({ min: 1, max: 5 }), (weeks, c) => {
        expect(relativeWeeks(render(weeks, c))).toBe(relativeWeeks(render(weeks)));
      }),
    );
  });

  it('keeps weeks, segments, sets, reps and percentages', () => {
    assert(
      property(gridArb, (weeks) => {
        const text = render(weeks);
        const shape = (t: string) =>
          parseWeeks(t).map((week) => week.map((s) => [s.sets, s.reps, s.pct]));
        expect(shape(relativeWeeks(text))).toEqual(shape(text));
        expect(shape(absoluteWeeks(relativeWeeks(text), 60))).toEqual(shape(text));
      }),
    );
  });

  it('leaves a reference of 100, or none', () => {
    assert(
      property(gridArb, (weeks) => {
        const reference = waveReference(relativeWeeks(render(weeks)));
        expect(reference === null || reference === 100).toBe(true);
      }),
    );
  });
});
