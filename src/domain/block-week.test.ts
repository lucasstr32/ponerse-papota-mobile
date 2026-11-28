import { array, assert, boolean, integer, property, tuple } from 'fast-check';

import { daySession } from './builders.fixtures';
import { blockWeekFor, blockWeekOf } from './block-week';
import { nextDay } from './next-day';
import type { BlockConfig, SessionRecord } from './types';

const at = (day: number): string => new Date(Date.UTC(2026, 0, day)).toISOString();
const done = (id: string, day: number, dayId: string, week: number): SessionRecord =>
  daySession(id, at(day), dayId, { week, deload: false });

const DAYS = ['mon', 'tue', 'thu', 'fri'];
const input = (sessions: SessionRecord[], dayId: string, day: number, weeksCount = 4) => ({
  dayIds: DAYS,
  weeksCount,
  sessions,
  dayId,
  date: at(day),
});

describe('blockWeekOf', () => {
  const block: BlockConfig = { weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1–2', 'control'] };

  it('gives the reserve target and the deload flag of a week', () => {
    expect(blockWeekOf(block, 3)).toEqual({ rir: 'control', deload: true });
    expect(blockWeekOf(block, 0)).toEqual({ rir: '3', deload: false });
  });

  it('gives an empty reserve outside the block', () => {
    expect(blockWeekOf(block, 7)).toEqual({ rir: '', deload: false });
    expect(blockWeekOf({ ...block, deloadWeek: null }, 3).deload).toBe(false);
  });
});

describe('blockWeekFor', () => {
  it('starts on the first week without sessions', () => {
    expect(blockWeekFor(input([], 'mon', 1))).toEqual({
      week: 0,
      blockComplete: false,
      repeatWeek: null,
    });
  });

  it('stays on the week until every day is done', () => {
    const sessions = [done('a', 1, 'mon', 0), done('b', 2, 'tue', 0), done('c', 4, 'thu', 0)];
    expect(blockWeekFor(input(sessions, 'fri', 5)).week).toBe(0);
  });

  it('moves on after the last day of the week', () => {
    const sessions = [
      done('a', 1, 'mon', 0),
      done('b', 2, 'tue', 0),
      done('c', 4, 'thu', 0),
      done('d', 5, 'fri', 0),
    ];
    expect(blockWeekFor(input(sessions, 'mon', 8)).week).toBe(1);
  });

  it('moves on when the day that starts was already done', () => {
    const sessions = [done('a', 1, 'mon', 0), done('b', 2, 'tue', 0)];
    expect(blockWeekFor(input(sessions, 'mon', 3)).week).toBe(1);
  });

  it('moves on after a skipped day when the next week starts', () => {
    const sessions = [done('a', 1, 'mon', 0), done('b', 2, 'tue', 0), done('c', 5, 'fri', 0)];
    expect(blockWeekFor(input(sessions, 'mon', 8)).week).toBe(1);
    expect(blockWeekFor(input(sessions, 'thu', 6)).week).toBe(0);
  });

  it('completes the block after the last week and stays on it', () => {
    const sessions = DAYS.map((d, i) => done(`s${i}`, i + 1, d, 3));
    expect(blockWeekFor(input(sessions, 'mon', 5))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: null,
    });
  });

  it('keeps the block complete while training goes on in the last week', () => {
    const week3 = DAYS.map((d, i) => done(`s${i}`, i + 1, d, 3));
    const complete = { week: 3, blockComplete: true, repeatWeek: null };
    expect(blockWeekFor(input(week3, 'mon', 8))).toEqual(complete);
    const more = [...week3, done('x', 8, 'mon', 3)];
    expect(blockWeekFor(input(more, 'tue', 9))).toEqual(complete);
    const evenMore = [...more, done('y', 9, 'tue', 3)];
    expect(blockWeekFor(input(evenMore, 'thu', 10))).toEqual(complete);
  });

  it('keeps the block complete after the last week ends on a day done again', () => {
    const sessions = [done('a', 1, 'mon', 3), done('b', 2, 'tue', 3)];
    expect(blockWeekFor(input(sessions, 'mon', 8)).blockComplete).toBe(true);
    const more = [...sessions, done('c', 8, 'mon', 3)];
    expect(blockWeekFor(input(more, 'thu', 9))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: null,
    });
  });

  it('keeps the block complete after accepting to repeat the last week', () => {
    const week3 = DAYS.map((d, i) => done(`s${i}`, i + 1, d, 3));
    expect(blockWeekFor(input(week3, 'mon', 40))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: 3,
    });
    const repeated = [...week3, done('r1', 40, 'mon', 3)];
    expect(blockWeekFor(input(repeated, 'tue', 41))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: null,
    });
  });

  it('does not complete the block on the last week before its end', () => {
    const sessions = [done('a', 1, 'mon', 3)];
    expect(blockWeekFor(input(sessions, 'tue', 2))).toEqual({
      week: 3,
      blockComplete: false,
      repeatWeek: null,
    });
  });

  it('offers to repeat the week after more than 14 days when the week would move on', () => {
    const sessions = [done('a', 1, 'mon', 0), done('b', 2, 'tue', 0)];
    expect(blockWeekFor(input(sessions, 'mon', 17))).toEqual({
      week: 1,
      blockComplete: false,
      repeatWeek: 0,
    });
    expect(blockWeekFor(input(sessions, 'mon', 16)).repeatWeek).toBeNull();
  });

  it('offers no repeat when the week would not move on', () => {
    const sessions = [done('a', 1, 'mon', 0)];
    expect(blockWeekFor(input(sessions, 'tue', 21))).toEqual({
      week: 0,
      blockComplete: false,
      repeatWeek: null,
    });
  });

  it('keeps a saved week past the end of the block on the last week', () => {
    const sessions = [done('a', 1, 'mon', 5)];
    expect(blockWeekFor(input(sessions, 'tue', 2))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: null,
    });
    expect(blockWeekFor(input(sessions, 'mon', 20))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: 3,
    });
  });

  it('keeps the block complete after a week saved past the end while the last week goes on', () => {
    const past = [done('a', 1, 'mon', 5)];
    const complete = { week: 3, blockComplete: true, repeatWeek: null };
    expect(blockWeekFor(input(past, 'tue', 2))).toEqual(complete);
    const more = [...past, done('b', 2, 'tue', 3)];
    expect(blockWeekFor(input(more, 'thu', 3))).toEqual(complete);
    const evenMore = [...more, done('c', 3, 'thu', 3)];
    expect(blockWeekFor(input(evenMore, 'fri', 4))).toEqual(complete);
  });

  it('keeps the block complete after accepting to repeat a week saved past the end', () => {
    const past = [done('a', 1, 'mon', 5)];
    expect(blockWeekFor(input(past, 'mon', 20))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: 3,
    });
    const repeated = [...past, done('r1', 20, 'mon', 3)];
    expect(blockWeekFor(input(repeated, 'tue', 21))).toEqual({
      week: 3,
      blockComplete: true,
      repeatWeek: null,
    });
  });

  it('offers a repeat that is kept as the last week of a complete block', () => {
    const sessions = DAYS.map((d, i) => done(`s${i}`, i + 1, d, 3));
    expect(blockWeekFor(input(sessions, 'mon', 40)).repeatWeek).toBe(3);
  });

  it('starts the run over when a day is repeated after accepting a repeat', () => {
    const week0 = DAYS.map((d, i) => done(`s${i}`, i + 1, d, 0));
    const repeated = [...week0, done('r1', 40, 'mon', 0)];
    expect(blockWeekFor(input(repeated, 'tue', 41)).week).toBe(0);
    expect(blockWeekFor(input(repeated, 'tue', 41))).toEqual({
      week: 0,
      blockComplete: false,
      repeatWeek: null,
    });
    expect(blockWeekFor(input(repeated, 'mon', 41)).week).toBe(1);
    expect(blockWeekFor(input([...repeated, done('r2', 41, 'tue', 0)], 'mon', 42)).week).toBe(1);
  });

  it('ignores sessions outside the block and days outside the program', () => {
    const sessions = [
      done('a', 1, 'mon', 0),
      daySession('b', at(2), 'tue', null),
      done('c', 3, 'gone', 5),
    ];
    expect(blockWeekFor(input(sessions, 'tue', 4)).week).toBe(0);
    expect(blockWeekFor(input([daySession('b', at(2), 'tue', null)], 'tue', 4)).week).toBe(0);
  });

  it('orders by date and breaks ties with the creation time', () => {
    const early = daySession('x', at(1), 'mon', { week: 0, deload: false });
    const late = daySession('y', at(2), 'mon', { week: 1, deload: false });
    expect(blockWeekFor(input([late, early], 'tue', 3)).week).toBe(1);
    const sameDay = { ...late, id: 'a', date: early.date, createdAt: at(5) };
    expect(blockWeekFor(input([sameDay, early], 'tue', 3)).week).toBe(1);
  });

  it('counts the days in the program only once the week is the last one of the sessions', () => {
    const sessions = [done('a', 1, 'mon', 0), done('b', 2, 'tue', 1)];
    expect(blockWeekFor(input(sessions, 'thu', 3)).week).toBe(1);
  });

  it('follows the day cycle one session at a time', () => {
    assert(
      property(
        integer({ min: 1, max: 5 }),
        integer({ min: 1, max: 5 }),
        integer({ min: 0, max: 4 }),
        (weeksCount, count, extra) => {
          const dayIds = DAYS.slice(0, count > 4 ? 4 : count);
          const length = dayIds.length;
          const saved: SessionRecord[] = [];
          for (let k = 0; k <= weeksCount * length + extra; k += 1) {
            const dayId = nextDay(dayIds, saved) ?? 'none';
            const result = blockWeekFor({
              dayIds,
              weeksCount,
              sessions: saved,
              dayId,
              date: at(k + 1),
            });
            expect(result.week).toBe(Math.min(Math.floor(k / length), weeksCount - 1));
            expect(result.blockComplete).toBe(k >= weeksCount * length);
            expect(result.repeatWeek).toBeNull();
            expect(result.week).toBeGreaterThanOrEqual(0);
            expect(result.week).toBeLessThanOrEqual(weeksCount - 1);
            saved.push(done(`s${k}`, k + 1, dayId, result.week));
          }
        },
      ),
    );
  });

  it('keeps the block complete once it is, while the suggested weeks are saved', () => {
    assert(
      property(
        integer({ min: 1, max: 4 }),
        array(
          tuple(
            integer({ min: 0, max: 6 }),
            integer({ min: 0, max: 3 }),
            integer({ min: 1, max: 3 }),
          ),
          {
            maxLength: 6,
          },
        ),
        array(tuple(integer({ min: 0, max: 3 }), integer({ min: 1, max: 20 }), boolean()), {
          minLength: 1,
          maxLength: 10,
        }),
        (weeksCount, prefix, steps) => {
          let day = 0;
          const saved: SessionRecord[] = prefix.map(([week, d, gap], i) => {
            day += gap;
            return done(`p${i}`, day, DAYS[d] ?? 'x', week);
          });
          const flags: boolean[] = [];
          steps.forEach(([d, gap, accept], i) => {
            day += gap;
            const dayId = DAYS[d] ?? 'x';
            const result = blockWeekFor(input(saved, dayId, day, weeksCount));
            expect(result.week).toBeGreaterThanOrEqual(0);
            expect(result.week).toBeLessThanOrEqual(weeksCount - 1);
            flags.push(result.blockComplete);
            const week = accept ? (result.repeatWeek ?? result.week) : result.week;
            saved.push(done(`s${i}`, day, dayId, week));
          });
          const first = flags.indexOf(true);
          if (first >= 0) expect(flags.slice(first)).not.toContain(false);
        },
      ),
    );
  });

  it('does not depend on the order of the sessions', () => {
    assert(
      property(
        array(
          tuple(
            integer({ min: 0, max: 4 }),
            integer({ min: 0, max: 3 }),
            integer({ min: 1, max: 4 }),
            integer({ min: 1, max: 3 }),
          ),
          { maxLength: 8 },
        ),
        integer({ min: 0, max: 3 }),
        (picks, next) => {
          const sessions = picks.map(([week, day, date, created], i) => ({
            ...done(`s${i}`, date, DAYS[day] ?? 'x', week),
            createdAt: at(created),
          }));
          const dayId = DAYS[next] ?? 'x';
          expect(blockWeekFor(input([...sessions].reverse(), dayId, 30))).toEqual(
            blockWeekFor(input(sessions, dayId, 30)),
          );
        },
      ),
    );
  });
});
