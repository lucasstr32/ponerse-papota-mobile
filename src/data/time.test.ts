import { assert, date as dateArb, integer, property } from 'fast-check';

import { formatWithOffset, toLocalIso } from '@/data/time';
import { localDateTime } from '@/data/validation';

const dates = dateArb({
  min: new Date('1970-01-02T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
});

describe('formatWithOffset', () => {
  it.each([
    ['2026-11-28T02:30:00.000Z', -180, '2026-11-27T23:30:00.000-03:00'],
    ['2026-03-01T05:00:00.000Z', -570, '2026-02-28T19:30:00.000-09:30'],
    ['2026-11-28T20:00:00.000Z', 330, '2026-11-29T01:30:00.000+05:30'],
    ['2026-12-31T12:00:00.000Z', 765, '2027-01-01T00:45:00.000+12:45'],
    ['2028-02-29T23:30:00.000Z', 60, '2028-03-01T00:30:00.000+01:00'],
    ['2026-11-28T10:00:00.000Z', 0, '2026-11-28T10:00:00.000+00:00'],
  ])('formats %s at %i minutes as %s', (instant, offset, expected) => {
    expect(formatWithOffset(new Date(instant), offset)).toBe(expected);
  });

  it('parses back to the same instant and passes the validator', () => {
    assert(
      property(dates, integer({ min: -720, max: 840 }), (date, offset) => {
        const iso = formatWithOffset(date, offset);
        expect(Date.parse(iso)).toBe(date.getTime());
        expect(localDateTime.safeParse(iso).success).toBe(true);
      }),
    );
  });
});

describe('toLocalIso', () => {
  it('uses the offset of the runtime time zone', () => {
    assert(
      property(dates, (date) => {
        expect(toLocalIso(date)).toBe(formatWithOffset(date, -date.getTimezoneOffset()));
      }),
    );
  });

  it('parses back to the same instant', () => {
    assert(
      property(dates, (date) => {
        expect(Date.parse(toLocalIso(date))).toBe(date.getTime());
      }),
    );
  });

  it('never ends in Z and always passes the validator', () => {
    assert(
      property(dates, (date) => {
        const iso = toLocalIso(date);
        expect(iso.endsWith('Z')).toBe(false);
        expect(iso).toMatch(/[+-]\d{2}:\d{2}$/);
        expect(localDateTime.safeParse(iso).success).toBe(true);
      }),
    );
  });
});
