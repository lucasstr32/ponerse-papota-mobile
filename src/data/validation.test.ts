import { assert, date, integer, property, stringMatching, uniqueArray } from 'fast-check';

import { ENUMS_MATCH_DOMAIN } from '@/data/enums';
import { toLocalIso } from '@/data/time';
import {
  exerciseId,
  increment,
  kg,
  localDateTime,
  loggedReps,
  refOneRm,
  rir,
  srpe,
} from '@/data/validation';

const idArb = stringMatching(/^[a-z][a-z0-9-]{0,39}$/);

describe('localDateTime', () => {
  it('accepts a numeric offset', () => {
    expect(localDateTime.safeParse('2026-11-28T18:30:00.000-03:00').success).toBe(true);
    expect(localDateTime.safeParse('2026-11-28T18:30:00.000+05:30').success).toBe(true);
  });

  it('requires exactly 3 decimals', () => {
    expect(localDateTime.safeParse('2026-11-28T18:30:00+05:30').success).toBe(false);
    expect(localDateTime.safeParse('2026-11-28T18:30:00.5+05:30').success).toBe(false);
    expect(localDateTime.safeParse('2026-11-28T18:30:00.1234+05:30').success).toBe(false);
  });

  it('accepts whatever toLocalIso produces', () => {
    assert(
      property(
        date({
          min: new Date('1970-01-01T00:00:00Z'),
          max: new Date('2100-01-01T00:00:00Z'),
          noInvalidDate: true,
        }),
        (d) => localDateTime.safeParse(toLocalIso(d)).success,
      ),
    );
  });

  it('rejects Z, an invalid date and a missing offset', () => {
    expect(localDateTime.safeParse('2026-11-28T18:30:00.000Z').success).toBe(false);
    expect(localDateTime.safeParse('2026-13-01T10:00:00.000-03:00').success).toBe(false);
    expect(localDateTime.safeParse('2026-02-30T10:00:00.000-03:00').success).toBe(false);
    expect(localDateTime.safeParse('2026-11-28T18:30:00.000').success).toBe(false);
  });
});

describe('exerciseId', () => {
  it('accepts ids that start with a letter', () => {
    assert(property(idArb, (id) => exerciseId.safeParse(id).success));
  });

  it('rejects numeric and malformed ids', () => {
    for (const id of ['123', '1e3', '0', '', 'Squat', 'a_b', '-a', 'a'.repeat(41)]) {
      expect(exerciseId.safeParse(id).success).toBe(false);
    }
  });
});

describe('kg and increment', () => {
  it('accept values with up to 2 decimals', () => {
    assert(
      property(integer({ min: -20000, max: 100000 }), (cents) => {
        expect(kg.safeParse(cents / 100).success).toBe(true);
      }),
    );
    assert(
      property(integer({ min: 0, max: 5000 }), (cents) => {
        expect(increment.safeParse(cents / 100).success).toBe(true);
      }),
    );
  });

  it('reject 3 decimals and out-of-range values', () => {
    expect(kg.safeParse(82.505).success).toBe(false);
    expect(increment.safeParse(2.125).success).toBe(false);
    expect(kg.safeParse(1000.01).success).toBe(false);
    expect(kg.safeParse(-200.01).success).toBe(false);
    expect(increment.safeParse(-1).success).toBe(false);
    expect(increment.safeParse(50.5).success).toBe(false);
  });

  it('report more than 2 decimals with their message and a stable code', () => {
    for (const result of [kg.safeParse(1.234), increment.safeParse(1.234)]) {
      expect(result.success).toBe(false);
      if (result.success) continue;
      expect(result.error.issues[0]).toMatchObject({
        message: 'At most 2 decimals',
        params: { code: 'maxTwoDecimals' },
      });
    }
  });
});

describe('refOneRm', () => {
  it('keeps the order of its keys through JSON', () => {
    assert(
      property(uniqueArray(idArb, { minLength: 1, maxLength: 15 }), (ids) => {
        const value = Object.fromEntries(ids.map((id, index) => [id, 50 + index]));
        const parsed = refOneRm.parse(JSON.parse(JSON.stringify(value)));
        expect(Object.keys(parsed)).toEqual(ids);
      }),
    );
  });

  it('rejects numeric ids and non-positive values', () => {
    expect(refOneRm.safeParse({ '123': 80 }).success).toBe(false);
    expect(refOneRm.safeParse({ sq: 0 }).success).toBe(false);
    expect(refOneRm.safeParse({ sq: Infinity }).success).toBe(false);
  });
});

describe('logged set and session validators', () => {
  it('accepts an RIR from 0 to 5 and rejects the rest', () => {
    expect(rir.safeParse(0).success).toBe(true);
    expect(rir.safeParse(5).success).toBe(true);
    for (const value of [-1, 6, 2.5]) expect(rir.safeParse(value).success).toBe(false);
  });

  it('accepts logged reps from 0 to 999 and rejects the rest', () => {
    expect(loggedReps.safeParse(0).success).toBe(true);
    expect(loggedReps.safeParse(999).success).toBe(true);
    for (const value of [-1, 1000]) expect(loggedReps.safeParse(value).success).toBe(false);
  });

  it('accepts a session effort from 1 to 10 and rejects the rest', () => {
    expect(srpe.safeParse(1).success).toBe(true);
    expect(srpe.safeParse(10).success).toBe(true);
    for (const value of [0, 11]) expect(srpe.safeParse(value).success).toBe(false);
  });
});

it('keeps the runtime enums equal to the domain types', () => {
  expect(ENUMS_MATCH_DOMAIN).toEqual([true, true, true, true, true, true, true]);
});
