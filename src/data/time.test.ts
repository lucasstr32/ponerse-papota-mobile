import { assert, date as dateArb, property } from 'fast-check';

import { toLocalIso } from './time';
import { localDateTime } from './validation';

const dates = dateArb({
  min: new Date('1970-01-02T00:00:00Z'),
  max: new Date('2100-01-01T00:00:00Z'),
  noInvalidDate: true,
});

it('parses back to the same instant', () => {
  assert(
    property(dates, (date) => {
      expect(Date.parse(toLocalIso(date))).toBe(date.getTime());
    }),
  );
});

it('starts with the local date given by the Date getters', () => {
  assert(
    property(dates, (date) => {
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      expect(toLocalIso(date).slice(0, 10)).toBe(`${date.getFullYear()}-${month}-${day}`);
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
