import { assert, integer, property, tuple, uniqueArray } from 'fast-check';

import { planSessionMerge, type SessionKey } from './session-merge';

const key = (id: string, createdAt: string): SessionKey => ({ id, createdAt });

describe('planSessionMerge', () => {
  it('skips a session with the same id', () => {
    const plan = planSessionMerge(
      [key('a', '2026-11-28T10:00:00.000-03:00')],
      [key('a', '2026-11-29T10:00:00.000-03:00')],
    );
    expect(plan).toEqual({ add: [], skipped: [{ id: 'a', reason: 'sameId' }] });
  });

  it('skips a session with the same instant under another offset', () => {
    const plan = planSessionMerge(
      [key('a', '2026-11-28T10:00:00.000-03:00')],
      [key('b', '2026-11-28T13:00:00.000+00:00')],
    );
    expect(plan).toEqual({ add: [], skipped: [{ id: 'b', reason: 'sameInstant' }] });
  });

  it('reports sameId when both the id and the instant match', () => {
    const plan = planSessionMerge(
      [key('a', '2026-11-28T10:00:00.000-03:00')],
      [key('a', '2026-11-28T13:00:00.000+00:00')],
    );
    expect(plan.skipped).toEqual([{ id: 'a', reason: 'sameId' }]);
  });

  it('adds a different session', () => {
    const plan = planSessionMerge(
      [key('a', '2026-11-28T10:00:00.000-03:00')],
      [key('b', '2026-11-28T10:00:00.001-03:00')],
    );
    expect(plan).toEqual({ add: ['b'], skipped: [] });
  });

  it('adds everything when there is nothing local', () => {
    const plan = planSessionMerge(
      [],
      [key('a', '2026-11-28T10:00:00.000-03:00'), key('b', '2026-11-29T10:00:00.000-03:00')],
    );
    expect(plan).toEqual({ add: ['a', 'b'], skipped: [] });
  });

  it('skips a duplicate inside the incoming list and keeps the first', () => {
    const plan = planSessionMerge(
      [],
      [
        key('a', '2026-11-28T10:00:00.000-03:00'),
        key('b', '2026-11-28T13:00:00.000+00:00'),
        key('a', '2026-11-30T10:00:00.000-03:00'),
      ],
    );
    expect(plan).toEqual({
      add: ['a'],
      skipped: [
        { id: 'b', reason: 'sameInstant' },
        { id: 'a', reason: 'sameId' },
      ],
    });
  });

  it('keeps the order of the input in add', () => {
    const plan = planSessionMerge(
      [],
      [
        key('c', '2026-11-30T10:00:00.000-03:00'),
        key('a', '2026-11-28T10:00:00.000-03:00'),
        key('b', '2026-11-29T10:00:00.000-03:00'),
      ],
    );
    expect(plan.add).toEqual(['c', 'a', 'b']);
  });
});

describe('planSessionMerge properties', () => {
  const BASE = Date.parse('2026-01-01T00:00:00.000Z');
  const OFFSETS = ['-03:00', '+00:00', '+05:30'];

  // Instants come from a small range of hours so that collisions are frequent.
  const keyArb = tuple(
    integer({ min: 0, max: 5 }),
    integer({ min: 0, max: 7 }),
    integer({ min: 0, max: 2 }),
  ).map(([id, hour, offset]) => {
    const text = OFFSETS[offset]!;
    const sign = text.startsWith('-') ? -1 : 1;
    const [h, m] = text.slice(1).split(':').map(Number) as [number, number];
    const shifted = new Date(BASE + hour * 3_600_000 + sign * (h * 60 + m) * 60_000);
    const iso = shifted.toISOString().slice(0, 23) + text;
    return key(`s${id}`, iso);
  });
  // A local history has unique ids and instants; the incoming one has unique ids only.
  // Both collide with each other, because the ranges are small.
  const localArb = uniqueArray(keyArb, {
    maxLength: 8,
    comparator: (a, b) => a.id === b.id || Date.parse(a.createdAt) === Date.parse(b.createdAt),
  });
  const incomingArb = uniqueArray(keyArb, { maxLength: 8, selector: (s) => s.id });

  const acceptedOf = (incoming: readonly SessionKey[], add: readonly string[]) =>
    incoming.filter((s) => add.includes(s.id));

  it('splits incoming into add and skipped, with no overlap', () => {
    assert(
      property(localArb, incomingArb, (local, incoming) => {
        const plan = planSessionMerge(local, incoming);
        const skippedIds = plan.skipped.map((entry) => entry.id);
        expect([...plan.add, ...skippedIds].sort()).toEqual(incoming.map((s) => s.id).sort());
      }),
    );
  });

  it('never adds a session that shares an id or an instant with a local or an added one', () => {
    assert(
      property(localArb, incomingArb, (local, incoming) => {
        const plan = planSessionMerge(local, incoming);
        const all = [...local, ...acceptedOf(incoming, plan.add)];
        expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
        expect(new Set(all.map((s) => Date.parse(s.createdAt))).size).toBe(all.length);
      }),
    );
  });

  it('is idempotent', () => {
    assert(
      property(localArb, incomingArb, (local, incoming) => {
        const plan = planSessionMerge(local, incoming);
        const merged = [...local, ...acceptedOf(incoming, plan.add)];
        expect(planSessionMerge(merged, incoming).add).toEqual([]);
      }),
    );
  });
});
