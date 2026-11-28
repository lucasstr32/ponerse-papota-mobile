import { assert, array, integer, property, tuple, uniqueArray } from 'fast-check';

import { daySession, makeSession } from './builders.fixtures';
import { nextDay } from './next-day';

const DAYS = ['legsA', 'upperA', 'legsB', 'upperB'];
const at = (day: number): string => new Date(Date.UTC(2026, 0, day)).toISOString();

describe('nextDay', () => {
  it('suggests the day after the last one done, then wraps around', () => {
    const sessions = [daySession('s1', at(1), 'legsA'), daySession('s2', at(2), 'upperA')];
    expect(nextDay(DAYS, sessions)).toBe('legsB');
    expect(nextDay(DAYS, [...sessions, daySession('s3', at(3), 'legsB')])).toBe('upperB');
    expect(
      nextDay(DAYS, [
        ...sessions,
        daySession('s3', at(3), 'legsB'),
        daySession('s4', at(4), 'upperB'),
      ]),
    ).toBe('legsA');
  });

  it('suggests the first day without sessions', () => {
    expect(nextDay(DAYS, [])).toBe('legsA');
  });

  it('gives null for an empty program', () => {
    expect(nextDay([], [daySession('s1', at(1), 'legsA')])).toBeNull();
    expect(nextDay([], [])).toBeNull();
  });

  it('ignores days that are not in the program', () => {
    const sessions = [daySession('s1', at(1), 'upperA'), daySession('s2', at(2), 'oldDay')];
    expect(nextDay(DAYS, sessions)).toBe('legsB');
    expect(nextDay(DAYS, [daySession('s3', at(3), 'oldDay')])).toBe('legsA');
  });

  it('goes by date, not by creation time', () => {
    const edited = makeSession({
      id: 'late',
      date: at(1),
      createdAt: at(9),
      dayId: 'legsA',
    });
    const recent = daySession('recent', at(2), 'upperA');
    expect(nextDay(DAYS, [edited, recent])).toBe('legsB');
  });

  it('breaks a date tie by creation time, then by id', () => {
    const a = makeSession({ id: 'a', date: at(1), createdAt: at(2), dayId: 'legsA' });
    const b = makeSession({ id: 'b', date: at(1), createdAt: at(3), dayId: 'upperA' });
    expect(nextDay(DAYS, [b, a])).toBe('legsB');
    expect(nextDay(DAYS, [a, b])).toBe('legsB');
    const c = makeSession({ id: 'c', date: at(1), createdAt: at(2), dayId: 'legsB' });
    expect(nextDay(DAYS, [c, a])).toBe('upperB');
    expect(nextDay(DAYS, [a, c])).toBe('upperB');
  });

  it('always suggests a day of the program', () => {
    assert(
      property(
        uniqueArray(integer({ min: 0, max: 5 }), { minLength: 1, maxLength: 6 }),
        array(tuple(integer({ min: 1, max: 20 }), integer({ min: 0, max: 7 })), { maxLength: 10 }),
        (dayNumbers, picks) => {
          const dayIds = dayNumbers.map((n) => `d${n}`);
          const sessions = picks.map(([d, k], i) => daySession(`s${i}`, at(d), `d${k}`));
          expect(dayIds).toContain(nextDay(dayIds, sessions));
        },
      ),
    );
  });

  it('does not depend on the order of the sessions', () => {
    assert(
      property(
        array(tuple(integer({ min: 1, max: 5 }), integer({ min: 0, max: 3 })), { maxLength: 10 }),
        (picks) => {
          const sessions = picks.map(([d, k], i) => daySession(`s${i}`, at(d), DAYS[k] ?? 'x'));
          expect(nextDay(DAYS, [...sessions].reverse())).toBe(nextDay(DAYS, sessions));
        },
      ),
    );
  });

  it('follows the day after the one with the latest date', () => {
    assert(
      property(
        uniqueArray(integer({ min: 1, max: 60 }), { minLength: 1, maxLength: 8 }),
        array(integer({ min: 0, max: 3 }), { minLength: 8, maxLength: 8 }),
        (dates, ks) => {
          const sessions = dates.map((d, i) => daySession(`s${i}`, at(d), DAYS[ks[i] ?? 0] ?? 'x'));
          const last = Math.max(...dates);
          const lastIndex = dates.indexOf(last);
          const lastDay = DAYS.indexOf(DAYS[ks[lastIndex] ?? 0] ?? 'x');
          expect(nextDay(DAYS, sessions)).toBe(DAYS[(lastDay + 1) % DAYS.length]);
        },
      ),
    );
  });
});
