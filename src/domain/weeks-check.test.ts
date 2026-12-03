import { array, assert, constantFrom, integer, property, string, tuple } from 'fast-check';

import { checkWeeks, type WeeksLimits } from './weeks-check';
import { formatWeeks, parseWeeks, type WaveWeek } from './weeks';

const LIMITS: WeeksLimits = { maxWeeks: 12, maxSets: 20, maxReps: 999, minKg: 0.01, maxKg: 1000 };

const check = (text: string) => checkWeeks(text, LIMITS);

const SEED_WEEKS = [
  '4x6@75\n4x5@80\n5x3@87.5\n1xmáx@87.5 + 2x5@65',
  '3x8@65\n3x8@70\n3x8@75\n2x8@60',
  '4x6@60\n4x5@65\n5x3@70\n1xmáx@67.5 + 2x5@52.5',
  '4x5@90\n4x4@97.5\n5x3@102.5\n1xmáx@97.5 + 2x3@75',
  '3x8@52.5\n3x8@55\n3x8@57.5\n2x8@50',
];

describe('checkWeeks', () => {
  it('only warns about a line that is not a week', () => {
    expect(check('3 x 8-10 @ 52,5\n1xMAX@60\nbasura')).toEqual({
      errors: [],
      warnings: [{ notice: 'ignoredLine', line: 3 }],
    });
  });

  it('accepts the weeks of the starter block', () => {
    for (const text of SEED_WEEKS) expect(check(text)).toEqual({ errors: [], warnings: [] });
  });

  it('ignores blank lines without a notice', () => {
    expect(check('3x8@60\n\n   \n3x8@62.5')).toEqual({ errors: [], warnings: [] });
  });

  it('reports a text with no valid week', () => {
    expect(check('')).toEqual({ errors: [{ problem: 'noWeeks', line: null }], warnings: [] });
    expect(check('basura').errors).toEqual([{ problem: 'noWeeks', line: null }]);
  });

  it('reports more weeks than the limit', () => {
    const twelve = Array.from({ length: 12 }, () => '3x8@60').join('\n');
    expect(check(twelve).errors).toEqual([]);
    expect(check(`${twelve}\n3x8@60`).errors).toEqual([{ problem: 'tooManyWeeks', line: null }]);
  });

  it('reports sets out of range with their line', () => {
    expect(check('3x8@60\n21x8@60').errors).toEqual([{ problem: 'setsOutOfRange', line: 2 }]);
    expect(check('20x8@60').errors).toEqual([]);
    expect(check('3x8@60\n0x8@60').errors).toContainEqual({ problem: 'setsOutOfRange', line: 2 });
    expect(check('3x8@60\n1000x8@60').errors).toContainEqual({
      problem: 'setsOutOfRange',
      line: 2,
    });
  });

  it('reports reps out of range or upside down', () => {
    expect(check('3x0@60').errors).toEqual([{ problem: 'repsOutOfRange', line: 1 }]);
    expect(check('3x1000@60').errors).toEqual([{ problem: 'repsOutOfRange', line: 1 }]);
    expect(check('3x999@60').errors).toEqual([]);
    expect(check('3x10-8@60').errors).toEqual([{ problem: 'repsOutOfRange', line: 1 }]);
    expect(check('3x8-10@60\n3xmáx@60').errors).toEqual([]);
  });

  it('reports kg out of range', () => {
    expect(check('3x8@1000.01').errors).toEqual([{ problem: 'kgOutOfRange', line: 1 }]);
    expect(check('3x8@1000').errors).toEqual([]);
    expect(check('3x8@0.01').errors).toEqual([]);
    expect(check('3x8@0').errors).toEqual([]);
    expect(check('3x8@0.001').errors).toEqual([{ problem: 'kgOutOfRange', line: 1 }]);
  });

  it('reports kg with more than 2 decimals', () => {
    expect(check('3x8@52.555').errors).toEqual([{ problem: 'kgDecimals', line: 1 }]);
    expect(check('3x8@52,25').errors).toEqual([]);
    expect(check('3x8@52.500').errors).toEqual([]);
  });

  it('reports a percentage', () => {
    expect(check('3x8@75%').errors).toEqual([{ problem: 'percent', line: 1 }]);
  });

  it('warns about leftover text with its line', () => {
    expect(check('3x8@60 más peso\n3x8@62.5')).toEqual({
      errors: [],
      warnings: [{ notice: 'leftoverText', line: 1 }],
    });
    expect(check('3x8@60 + 2x5@50').warnings).toEqual([]);
  });

  it('counts lines with CRLF', () => {
    expect(check('3x8@60\r\nbasura').warnings).toEqual([{ notice: 'ignoredLine', line: 2 }]);
  });

  it('never throws on any text', () => {
    assert(property(string({ maxLength: 200 }), (text) => void check(text)));
  });
});

const cents = (min: number, max: number) => integer({ min, max }).map((n) => n / 100);
const validWeeksArb = array(
  array(
    tuple(
      integer({ min: 1, max: 20 }),
      constantFrom('5', '8–10', 'máx'),
      cents(0, 100000).filter((kg) => kg === 0 || kg >= 0.01),
    ).map(([sets, reps, kg]) => ({ sets, reps, kg, pct: false })),
    { minLength: 1, maxLength: 3 },
  ),
  { minLength: 1, maxLength: 12 },
).map((weeks: WaveWeek[]) => formatWeeks(weeks));

describe('checkWeeks properties', () => {
  it('no errors means a non-empty parse with every segment inside the limits', () => {
    assert(
      property(string({ maxLength: 120 }), (text) => {
        if (check(text).errors.length > 0) return;
        const weeks = parseWeeks(text);
        expect(weeks.length).toBeGreaterThan(0);
        expect(weeks.length).toBeLessThanOrEqual(LIMITS.maxWeeks);
        for (const s of weeks.flat()) {
          expect(s.pct).toBe(false);
          expect(s.sets).toBeGreaterThanOrEqual(1);
          expect(s.sets).toBeLessThanOrEqual(LIMITS.maxSets);
          expect(s.kg === 0 || (s.kg >= LIMITS.minKg && s.kg <= LIMITS.maxKg)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('accepts what it generates and what formatWeeks writes back', () => {
    assert(
      property(validWeeksArb, (text) => {
        expect(check(text)).toEqual({ errors: [], warnings: [] });
        expect(check(formatWeeks(parseWeeks(text))).warnings).toEqual([]);
      }),
    );
  });

  it('a junk line added to a valid text is one notice on that line and changes nothing else', () => {
    assert(
      property(validWeeksArb, constantFrom('basura', '3x', '@@', '12'), (text, junk) => {
        const lines = text.split('\n').length;
        const result = check(`${text}\n${junk}`);
        expect(result.errors).toEqual([]);
        expect(result.warnings).toEqual([{ notice: 'ignoredLine', line: lines + 1 }]);
        expect(parseWeeks(`${text}\n${junk}`)).toEqual(parseWeeks(text));
      }),
    );
  });
});
