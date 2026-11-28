import { assert, array, integer, property, tuple } from 'fast-check';

import {
  makeEntry,
  makeSession,
  makeSet,
  makeSlot,
  sessionOfSets,
  sessionWith,
} from './builders.fixtures';
import type { SetRecord } from './types';
import {
  compareByDate,
  exerciseSets,
  hasWork,
  loggedReps,
  slotHistory,
  slotTimeline,
  workSets,
} from './history';

describe('workSets and hasWork', () => {
  it('keeps work and control sets and drops warm-ups', () => {
    const entry = makeEntry({
      sets: [
        makeSet({ type: 'warmup', reps: 5 }),
        makeSet({ type: 'work', reps: 10 }),
        makeSet({ type: 'control', reps: 3 }),
      ],
    });
    expect(workSets(entry).map((s) => s.type)).toEqual(['work', 'control']);
    expect(hasWork(entry)).toBe(true);
  });

  it('has no work with only warm-ups or sets without reps', () => {
    expect(hasWork(makeEntry({ sets: [makeSet({ type: 'warmup', reps: 5 })] }))).toBe(false);
    expect(hasWork(makeEntry({ sets: [makeSet({ reps: null })] }))).toBe(false);
    expect(hasWork(makeEntry())).toBe(false);
  });

  it('counts zero reps as loaded', () => {
    expect(hasWork(makeEntry({ sets: [makeSet({ reps: 0 })] }))).toBe(true);
  });
});

describe('loggedReps', () => {
  it('lists the reps of work sets and skips empty ones and warm-ups', () => {
    const entry = makeEntry({
      sets: [
        makeSet({ type: 'warmup', reps: 5 }),
        makeSet({ reps: 10 }),
        makeSet({ reps: null }),
        makeSet({ type: 'control', reps: 0 }),
      ],
    });
    expect(loggedReps(entry)).toEqual([10, 0]);
  });
});

describe('slotHistory', () => {
  const slot = makeSlot();

  it('orders by createdAt even when the input is shuffled', () => {
    const sessions = [
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42.5, [10]),
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 40, [11]),
    ];
    const history = slotHistory(sessions, slot);
    expect(history.map((e) => e.sets[0]?.kg)).toEqual([40, 40, 42.5]);
  });

  it('excludes the current session and later ones', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10]),
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42, [10]),
    ];
    const history = slotHistory(sessions, slot, {
      id: 'b',
      createdAt: '2026-01-02T10:00:00.000Z',
    });
    expect(history).toHaveLength(1);
    expect(history[0]?.sets[0]?.kg).toBe(40);
  });

  it('excludes sessions at or before resetAt', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10]),
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42, [10]),
    ];
    const history = slotHistory(sessions, makeSlot({ resetAt: '2026-01-02T10:00:00.000Z' }));
    expect(history.map((e) => e.sets[0]?.kg)).toEqual([42]);
  });

  it('ignores other slots, replaced entries and entries without work', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10], { slotUid: 'other' }),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10], { replacesSlotUid: 'slot1' }),
      makeSession({
        id: 'c',
        createdAt: '2026-01-03T10:00:00.000Z',
        entries: [makeEntry({ sets: [makeSet({ type: 'warmup', kg: 20, reps: 5 })] })],
      }),
      sessionWith('d', '2026-01-04T10:00:00.000Z', 43, [null]),
    ];
    expect(slotHistory(sessions, slot)).toEqual([]);
  });

  it('takes the first entry with work when a session repeats the slot', () => {
    const session = makeSession({
      id: 'a',
      createdAt: '2026-01-01T10:00:00.000Z',
      entries: [
        makeEntry({ sets: [makeSet({ reps: null })] }),
        makeEntry({ sets: [makeSet({ kg: 40, reps: 10 })] }),
        makeEntry({ sets: [makeSet({ kg: 99, reps: 10 })] }),
      ],
    });
    const history = slotHistory([session], slot);
    expect(history).toHaveLength(1);
    expect(history[0]?.sets[0]?.kg).toBe(40);
  });
});

describe('slotTimeline', () => {
  const slot = makeSlot();

  it('returns the session id and date next to each entry, oldest first', () => {
    const sessions = [
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42.5, [10]),
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [11]),
    ];
    const timeline = slotTimeline(sessions, slot);
    expect(timeline.map((i) => i.sessionId)).toEqual(['a', 'b', 'c']);
    expect(timeline.map((i) => i.createdAt)).toEqual([
      '2026-01-01T10:00:00.000Z',
      '2026-01-02T10:00:00.000Z',
      '2026-01-03T10:00:00.000Z',
    ]);
    expect(timeline.map((i) => i.entry.sets[0]?.kg)).toEqual([40, 41, 42.5]);
  });

  it('excludes the current session and later ones', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10]),
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42, [10]),
    ];
    const timeline = slotTimeline(sessions, slot, {
      id: 'b',
      createdAt: '2026-01-02T10:00:00.000Z',
    });
    expect(timeline.map((i) => i.sessionId)).toEqual(['a']);
  });

  it('excludes sessions at or before resetAt', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10]),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10]),
      sessionWith('c', '2026-01-03T10:00:00.000Z', 42, [10]),
    ];
    const reset = makeSlot({ resetAt: '2026-01-02T10:00:00.000Z' });
    expect(slotTimeline(sessions, reset).map((i) => i.sessionId)).toEqual(['c']);
  });

  it('ignores other slots, replaced entries and entries without work', () => {
    const sessions = [
      sessionWith('a', '2026-01-01T10:00:00.000Z', 40, [10], { slotUid: 'other' }),
      sessionWith('b', '2026-01-02T10:00:00.000Z', 41, [10], { replacesSlotUid: 'slot1' }),
      sessionWith('c', '2026-01-03T10:00:00.000Z', 43, [null]),
    ];
    expect(slotTimeline(sessions, slot)).toEqual([]);
  });

  it('keeps the same entries as slotHistory over any set of sessions', () => {
    assert(
      property(
        array(integer({ min: 0, max: 20 }), { maxLength: 10 }),
        integer({ min: 0, max: 20 }),
        (days, resetDay) => {
          const sessions = days.map((d, i) =>
            sessionWith(
              `s${i}`,
              new Date(Date.UTC(2026, 0, 1 + d)).toISOString(),
              40 + i,
              d % 3 === 0 ? [null] : [10],
              { slotUid: d % 5 === 0 ? 'other' : 'slot1' },
            ),
          );
          const reset = makeSlot({
            resetAt: new Date(Date.UTC(2026, 0, 1 + resetDay)).toISOString(),
          });
          const current = sessions[0];
          for (const s of [slot, reset]) {
            expect(slotHistory(sessions, s, current)).toEqual(
              slotTimeline(sessions, s, current).map((i) => i.entry),
            );
          }
        },
      ),
    );
  });
});

describe('slotTimeline deload flag', () => {
  it('is set only for sessions started in a deload week', () => {
    const slot = makeSlot();
    const at = (day: number) => `2026-01-0${day}T10:00:00.000Z`;
    const sessions = [
      { ...sessionWith('a', at(1), 40, [10]), blockWeek: { week: 3, deload: true } },
      { ...sessionWith('b', at(2), 40, [10]), blockWeek: { week: 1, deload: false } },
      sessionWith('c', at(3), 40, [10]),
    ];
    expect(slotTimeline(sessions, slot).map((item) => item.deload)).toEqual([true, false, false]);
  });
});

describe('exerciseSets', () => {
  const squat = (reps: number, extra: Partial<SetRecord> = {}): SetRecord =>
    makeSet({ kg: 100, reps, ...extra });

  it('keeps only the sets of the exercise, including entries that replace a slot', () => {
    const session = makeSession({
      id: 's1',
      createdAt: '2026-01-01T10:00:00.000Z',
      entries: [
        makeEntry({ exerciseId: 'squat', sets: [squat(5)] }),
        makeEntry({ exerciseId: 'bench', sets: [squat(6)] }),
        makeEntry({
          slotUid: null,
          replacesSlotUid: 'slot2',
          exerciseId: 'squat',
          sets: [squat(7)],
        }),
      ],
    });
    expect(exerciseSets([session], 'squat').map((e) => e.set.reps)).toEqual([5, 7]);
  });

  it('drops warm-ups and sets without reps or with zero reps, and keeps control sets', () => {
    const session = sessionOfSets('s1', '2026-01-01T10:00:00.000Z', 'squat', [
      squat(5, { type: 'warmup' }),
      squat(0),
      makeSet({ kg: 100, reps: null }),
      squat(3, { type: 'control' }),
      squat(4),
    ]);
    expect(exerciseSets([session], 'squat').map((e) => e.set.reps)).toEqual([3, 4]);
  });

  it('skips the excluded session', () => {
    const a = sessionOfSets('a', '2026-01-01T10:00:00.000Z', 'squat', [squat(5)]);
    const b = sessionOfSets('b', '2026-01-02T10:00:00.000Z', 'squat', [squat(6)]);
    expect(exerciseSets([a, b], 'squat', 'a').map((e) => e.sessionId)).toEqual(['b']);
    expect(exerciseSets([a, b], 'squat', null)).toHaveLength(2);
  });

  it('orders by creation time, then by entries and sets', () => {
    const late = sessionOfSets('late', '2026-01-03T10:00:00.000Z', 'squat', [squat(1)]);
    const early = makeSession({
      id: 'early',
      createdAt: '2026-01-01T10:00:00.000Z',
      entries: [
        makeEntry({ exerciseId: 'squat', sets: [squat(2), squat(3)] }),
        makeEntry({ exerciseId: 'squat', sets: [squat(4)] }),
      ],
    });
    expect(exerciseSets([late, early], 'squat').map((e) => e.set.reps)).toEqual([2, 3, 4, 1]);
  });

  it('breaks a creation time tie by session id, whatever the input order', () => {
    const at = '2026-01-01T10:00:00.000Z';
    const a = sessionOfSets('a', at, 'squat', [squat(1)]);
    const b = sessionOfSets('b', at, 'squat', [squat(2)]);
    const c = sessionOfSets('c', at, 'squat', [squat(3)]);
    for (const input of [
      [a, b, c],
      [c, b, a],
      [b, c, a],
    ]) {
      expect(exerciseSets(input, 'squat').map((e) => e.sessionId)).toEqual(['a', 'b', 'c']);
    }
  });

  it('carries the session id and creation time', () => {
    const s = sessionOfSets('s1', '2026-01-01T10:00:00.000Z', 'squat', [squat(5)]);
    const [first] = exerciseSets([s], 'squat');
    expect(first?.sessionId).toBe('s1');
    expect(first?.createdAt).toBe('2026-01-01T10:00:00.000Z');
    expect(first?.set.reps).toBe(5);
  });

  it('does not depend on the order of the input sessions', () => {
    assert(
      property(array(integer({ min: 1, max: 12 }), { maxLength: 8 }), (reps) => {
        const sessions = reps.map((r, i) =>
          sessionOfSets(`s${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), 'squat', [
            squat(r),
          ]),
        );
        expect(exerciseSets([...sessions].reverse(), 'squat')).toEqual(
          exerciseSets(sessions, 'squat'),
        );
      }),
    );
  });
});

describe('compareByDate', () => {
  const at = (day: number): string => new Date(Date.UTC(2026, 0, day)).toISOString();
  const session = (id: string, date: string, createdAt: string) =>
    makeSession({ id, date, createdAt });

  it('orders by date before creation time', () => {
    const older = session('a', at(1), at(9));
    const newer = session('b', at(2), at(3));
    expect(compareByDate(older, newer)).toBeLessThan(0);
    expect(compareByDate(newer, older)).toBeGreaterThan(0);
  });

  it('breaks a date tie by creation time', () => {
    const first = session('b', at(1), at(2));
    const second = session('a', at(1), at(3));
    expect(compareByDate(first, second)).toBeLessThan(0);
    expect(compareByDate(second, first)).toBeGreaterThan(0);
  });

  it('breaks a tie of both by id', () => {
    const a = session('a', at(1), at(2));
    const b = session('b', at(1), at(2));
    expect(compareByDate(a, b)).toBeLessThan(0);
    expect(compareByDate(b, a)).toBeGreaterThan(0);
  });

  it('gives zero for the same session', () => {
    const a = session('a', at(1), at(2));
    expect(compareByDate(a, a)).toBe(0);
  });

  it('sorts to the same order whatever the input order', () => {
    assert(
      property(
        array(tuple(integer({ min: 1, max: 4 }), integer({ min: 1, max: 4 })), { maxLength: 8 }),
        (pairs) => {
          const sessions = pairs.map(([d, c], i) => session(`s${i}`, at(d), at(c)));
          const forward = [...sessions].sort(compareByDate).map((s) => s.id);
          const backward = [...sessions]
            .reverse()
            .sort(compareByDate)
            .map((s) => s.id);
          expect(backward).toEqual(forward);
        },
      ),
    );
  });
});
