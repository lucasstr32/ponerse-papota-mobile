import { anything, assert, property } from 'fast-check';

import {
  blockInput,
  dayInput,
  normalizeSlot,
  parseInput,
  PlanEditError,
  programInput,
  slotInput,
  validateSlot,
  type SlotInput,
} from '@/data/plan/inputs';
import {
  MAX_BLOCK_WEEKS,
  MAX_LABEL_CHARS,
  MAX_NAME_CHARS,
  MAX_NOTE_CHARS,
  MAX_REPS,
  MAX_SETS,
} from '@/data/validation';
import { DEFAULT_BLOCK, resizeBlock } from '@/domain/plan-edit';

function slot(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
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
    note: '',
    weeks: '4x6@75\n4x5@80',
    autoDeload: true,
    ...over,
  };
}

const ok = (input: unknown) => validateSlot(input).ok;
const issuesOf = (input: unknown) => {
  const result = validateSlot(input);
  return result.ok ? [] : result.issues;
};

describe('the block week limit', () => {
  it('is the one resizeBlock accepts and the block input holds', () => {
    expect(MAX_BLOCK_WEEKS).toBe(12);
    expect(resizeBlock(DEFAULT_BLOCK, MAX_BLOCK_WEEKS).weeks).toBe(MAX_BLOCK_WEEKS);
    expect(() => resizeBlock(DEFAULT_BLOCK, MAX_BLOCK_WEEKS + 1)).toThrow(RangeError);
  });
});

describe('the set and rep limits', () => {
  it('are the numbers of the schema', () => {
    // The CHECK constraints of the schema hold the same numbers.
    expect(MAX_SETS).toBe(20);
    expect(MAX_REPS).toBe(999);
  });
});

describe('names', () => {
  it('trims and holds 1 to MAX_NAME_CHARS', () => {
    expect(programInput.parse({ name: '  Push  ' })).toEqual({ name: 'Push' });
    expect(programInput.safeParse({ name: 'a'.repeat(MAX_NAME_CHARS) }).success).toBe(true);
    expect(programInput.safeParse({ name: 'a'.repeat(MAX_NAME_CHARS + 1) }).success).toBe(false);
    expect(programInput.safeParse({ name: '   ' }).success).toBe(false);
    expect(
      dayInput.safeParse({ name: 'a'.repeat(MAX_NAME_CHARS + 1), weekday: null }).success,
    ).toBe(false);
  });

  it('holds the weekday between 1 and 7 or null', () => {
    expect(dayInput.safeParse({ name: 'Día', weekday: 7 }).success).toBe(true);
    expect(dayInput.safeParse({ name: 'Día', weekday: null }).success).toBe(true);
    expect(dayInput.safeParse({ name: 'Día', weekday: 8 }).success).toBe(false);
    expect(dayInput.safeParse({ name: 'Día', weekday: 0 }).success).toBe(false);
  });

  it('rejects a key it does not know', () => {
    expect(programInput.safeParse({ name: 'x', active: true }).success).toBe(false);
    expect(dayInput.safeParse({ name: 'x', weekday: null, id: 'd' }).success).toBe(false);
  });
});

describe('blockInput', () => {
  const block = { name: 'Bloque 1', weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1–2', 'x'] };

  it('accepts a coherent block and the limits', () => {
    expect(blockInput.safeParse(block).success).toBe(true);
    const twelve = Array.from({ length: MAX_BLOCK_WEEKS }, () => '2');
    expect(
      blockInput.safeParse({ ...block, weeks: 12, deloadWeek: 11, rirByWeek: twelve }).success,
    ).toBe(true);
    expect(
      blockInput.safeParse({ ...block, weeks: 13, deloadWeek: null, rirByWeek: [...twelve, '2'] })
        .success,
    ).toBe(false);
    expect(blockInput.safeParse({ ...block, weeks: 0, rirByWeek: [] }).success).toBe(false);
  });

  it('needs one label per week and a deload inside the block', () => {
    expect(blockInput.safeParse({ ...block, rirByWeek: ['3'] }).success).toBe(false);
    expect(blockInput.safeParse({ ...block, deloadWeek: 4 }).success).toBe(false);
    expect(blockInput.safeParse({ ...block, deloadWeek: null }).success).toBe(true);
    expect(blockInput.safeParse({ ...block, rirByWeek: ['3', '2', '1–2', ''] }).success).toBe(
      false,
    );
    expect(
      blockInput.safeParse({ ...block, rirByWeek: ['3', '2', '1–2', 'a'.repeat(41)] }).success,
    ).toBe(false);
  });

  it('rejects a key it does not know', () => {
    expect(blockInput.safeParse({ ...block, startAt: 'x' }).success).toBe(false);
  });
});

describe('slot limits', () => {
  it('accepts the limits and rejects one past them', () => {
    expect(ok(slot())).toBe(true);
    expect(ok(slot({ sets: 20 }))).toBe(true);
    expect(ok(slot({ sets: 21, mode: 'range', weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', repMin: 1, repMax: 999, weeks: '' }))).toBe(true);
    expect(ok(slot({ mode: 'range', repMax: 1000, weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', repMin: 8, repMax: 6, weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', restSeconds: 900, weeks: '' }))).toBe(true);
    expect(ok(slot({ mode: 'range', restSeconds: 901, weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', kg: 1000, weeks: '' }))).toBe(true);
    expect(ok(slot({ mode: 'range', kg: 1000.01, weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', kg: 52.555, weeks: '' }))).toBe(false);
    expect(ok(slot({ mode: 'range', increment: 50, weeks: '' }))).toBe(true);
    expect(ok(slot({ mode: 'range', increment: 51, weeks: '' }))).toBe(false);
  });

  it('gives a stable code to a weight with more than 2 decimals', () => {
    expect(issuesOf(slot({ mode: 'range', kg: 52.555, weeks: '' }))).toContainEqual({
      path: ['kg'],
      code: 'maxTwoDecimals',
    });
    expect(issuesOf(slot({ mode: 'range', increment: 2.555, weeks: '' }))).toContainEqual({
      path: ['increment'],
      code: 'maxTwoDecimals',
    });
  });

  it('holds the label and note lengths', () => {
    const range = { mode: 'range', weeks: '' };
    expect(ok(slot({ ...range, supersetGroup: 'a'.repeat(MAX_LABEL_CHARS) }))).toBe(true);
    expect(ok(slot({ ...range, supersetGroup: 'a'.repeat(MAX_LABEL_CHARS + 1) }))).toBe(false);
    expect(ok(slot({ ...range, rirTarget: 'a'.repeat(MAX_LABEL_CHARS + 1) }))).toBe(false);
    expect(ok(slot({ ...range, note: 'a'.repeat(MAX_NOTE_CHARS) }))).toBe(true);
    expect(ok(slot({ ...range, note: 'a'.repeat(MAX_NOTE_CHARS + 1) }))).toBe(false);
  });

  it('turns an empty label into null', () => {
    const result = validateSlot(slot({ supersetGroup: '  ', rirTarget: '' }));
    expect(result).toMatchObject({ ok: true, value: { supersetGroup: null, rirTarget: null } });
  });

  it('rejects a key it does not know', () => {
    const result = validateSlot(slot({ offsetKg: 5 }));
    expect(result.ok).toBe(false);
    expect(issuesOf(slot({ uid: 'x' }))).toContainEqual(
      expect.objectContaining({ code: 'unrecognized_keys' }),
    );
    expect(() => parseInput(slotInput, slot({ position: 1 }))).toThrow(PlanEditError);
  });

  it('holds the exercise id and the mode', () => {
    expect(ok(slot({ exerciseId: 'No Valido' }))).toBe(false);
    expect(ok(slot({ mode: 'other' }))).toBe(false);
  });
});

describe('the weeks of a cycle', () => {
  it('reports each problem with its line', () => {
    expect(issuesOf(slot({ weeks: '4x6@75\n4x5@80%' }))).toContainEqual({
      path: ['weeks'],
      code: 'percent',
      line: 2,
    });
    expect(issuesOf(slot({ weeks: '4x6@75\n25x5@80' }))).toContainEqual({
      path: ['weeks'],
      code: 'setsOutOfRange',
      line: 2,
    });
    expect(issuesOf(slot({ weeks: 'basura' }))).toContainEqual({
      path: ['weeks'],
      code: 'noWeeks',
    });
  });

  it('holds 12 weeks and not 13', () => {
    const twelve = Array.from({ length: 12 }, () => '3x8@60').join('\n');
    expect(ok(slot({ weeks: twelve }))).toBe(true);
    expect(ok(slot({ weeks: `${twelve}\n3x8@60` }))).toBe(false);
  });

  it('rejects weeks that would not fit once exported', () => {
    // Written as is it fits; relative to the first kg (0.01) every 1000 becomes 10000000.
    const line = (first: string) => [first, ...Array(27).fill('1x5@1000')].join(' + ');
    const weeks = (last: string) =>
      [line('1x5@0.01'), ...Array(10).fill(line('1x5@1000')), last].join('\n');
    const fits = weeks(line('1x5@1000'));
    const result = validateSlot(slot({ weeks: fits }));
    expect(fits.length).toBeLessThan(4000);
    expect(result).toMatchObject({ ok: false });
    expect(issuesOf(slot({ weeks: fits }))).toContainEqual({
      path: ['weeks'],
      code: 'weeksTooLong',
    });
    expect(ok(slot({ weeks: '1x5@0.01 + 1x5@1000' }))).toBe(true);
    expect(ok(slot({ weeks: 'a'.repeat(4001) }))).toBe(false);
  });

  it('ignores the weeks of a mode that is not a cycle', () => {
    expect(ok(slot({ mode: 'range', weeks: '25x999@80%' }))).toBe(true);
  });
});

describe('normalizeSlot', () => {
  const base = validateSlot(slot()) as { ok: true; value: SlotInput };

  it('rewrites the weeks of a cycle and drops its kg', () => {
    const value = normalizeSlot({
      ...base.value,
      kg: 60,
      weeks: ' 4 x 6 @ 52,5 \nbasura\n4X5@80',
    });
    expect(value.weeks).toBe('4x6@52.5\n4x5@80');
    expect(value.kg).toBeNull();
  });

  it('empties the weeks of any other mode and keeps its kg', () => {
    for (const mode of ['range', 'linear', 'free'] as const) {
      const value = normalizeSlot({ ...base.value, mode, kg: 60, weeks: '4x6@75' });
      expect(value).toMatchObject({ weeks: '', kg: 60 });
    }
  });
});

describe('validateSlot', () => {
  it('never throws, whatever it is given', () => {
    assert(property(anything(), (input) => void validateSlot(input)));
  });

  it('gives the normalized value when it is valid', () => {
    expect(validateSlot(slot({ weeks: '4 x 6 @ 52,5' }))).toMatchObject({
      ok: true,
      value: { weeks: '4x6@52.5' },
    });
  });
});
