import { array, assert, property, string, uniqueArray } from 'fast-check';

import { planRoutineExercises, type RoutineExerciseInput } from './routine-exercises';

function input(over: Partial<RoutineExerciseInput> = {}): RoutineExerciseInput {
  let n = 0;
  return {
    used: [],
    custom: new Map(),
    local: new Map(),
    catalog: new Set(),
    newId: () => `new${n++}`,
    ...over,
  };
}

describe('planRoutineExercises', () => {
  it('adds an own exercise the app does not have, with the same id', () => {
    const plan = planRoutineExercises(input({ used: ['mine'], custom: new Map([['mine', 'A']]) }));
    expect(plan.addCustom).toEqual([{ from: 'mine', id: 'mine' }]);
    expect(plan.ids.get('mine')).toBe('mine');
    expect(plan.reuseCustom).toEqual([]);
  });

  it('reuses an own exercise with the same id and the same content', () => {
    const plan = planRoutineExercises(
      input({
        used: ['mine'],
        custom: new Map([['mine', 'A']]),
        local: new Map([['mine', 'A']]),
      }),
    );
    expect(plan.reuseCustom).toEqual(['mine']);
    expect(plan.addCustom).toEqual([]);
    expect(plan.ids.get('mine')).toBe('mine');
  });

  it('gives a new id to an own exercise with the same id and other content', () => {
    const plan = planRoutineExercises(
      input({
        used: ['mine'],
        custom: new Map([['mine', 'A']]),
        local: new Map([['mine', 'B']]),
      }),
    );
    expect(plan.addCustom).toEqual([{ from: 'mine', id: 'new0' }]);
    expect(plan.ids.get('mine')).toBe('new0');
    expect(plan.reuseCustom).toEqual([]);
  });

  it('gives a new id to an own exercise that takes the id of a base one that was deleted', () => {
    const plan = planRoutineExercises(
      input({ used: ['bp'], custom: new Map([['bp', 'A']]), catalog: new Set(['bp']) }),
    );
    expect(plan.addCustom).toEqual([{ from: 'bp', id: 'new0' }]);
  });

  it('uses a base exercise that is present', () => {
    const plan = planRoutineExercises(
      input({ used: ['bp'], local: new Map([['bp', 'X']]), catalog: new Set(['bp']) }),
    );
    expect(plan.ids.get('bp')).toBe('bp');
    expect(plan.restoreBase).toEqual([]);
    expect(plan.unknown).toEqual([]);
  });

  it('restores a base exercise that is missing but in the catalog', () => {
    const plan = planRoutineExercises(input({ used: ['bp'], catalog: new Set(['bp']) }));
    expect(plan.restoreBase).toEqual(['bp']);
    expect(plan.ids.get('bp')).toBe('bp');
  });

  it('reports an id that is nowhere', () => {
    const plan = planRoutineExercises(input({ used: ['zz-unknown'] }));
    expect(plan.unknown).toEqual(['zz-unknown']);
    expect(plan.ids.has('zz-unknown')).toBe(false);
  });

  it('visits each id once, in order', () => {
    const plan = planRoutineExercises(
      input({
        used: ['b', 'a', 'b'],
        local: new Map([
          ['a', 'X'],
          ['b', 'X'],
        ]),
      }),
    );
    expect([...plan.ids.keys()]).toEqual(['b', 'a']);
  });

  it('asks for another id while the one it gets is taken', () => {
    const ids = ['clash-local', 'clash-file', 'ok'];
    const plan = planRoutineExercises(
      input({
        used: ['mine', 'other'],
        custom: new Map([
          ['mine', 'A'],
          ['other', 'A'],
          ['clash-file', 'A'],
        ]),
        local: new Map([
          ['mine', 'B'],
          ['clash-local', 'B'],
        ]),
        newId: () => ids.shift() ?? 'late',
      }),
    );
    expect(plan.ids.get('mine')).toBe('ok');
    expect(plan.ids.get('other')).toBe('other');
  });

  it('does not hand out the same new id twice', () => {
    const ids = ['x', 'x', 'y'];
    const plan = planRoutineExercises(
      input({
        used: ['a', 'b'],
        custom: new Map([
          ['a', 'A'],
          ['b', 'A'],
        ]),
        local: new Map([
          ['a', 'B'],
          ['b', 'B'],
        ]),
        newId: () => ids.shift() ?? 'late',
      }),
    );
    expect(plan.ids.get('a')).toBe('x');
    expect(plan.ids.get('b')).toBe('y');
  });

  it('throws after 100 attempts', () => {
    expect(() =>
      planRoutineExercises(
        input({
          used: ['mine'],
          custom: new Map([['mine', 'A']]),
          local: new Map([['mine', 'B']]),
          newId: () => 'mine',
        }),
      ),
    ).toThrow();
  });
});

const idArb = string({ minLength: 1, maxLength: 3 });
const planArb = array(idArb, { maxLength: 8 }).chain((used) =>
  uniqueArray(idArb, { maxLength: 6 }).chain((customIds) =>
    uniqueArray(idArb, { maxLength: 6 }).chain((localIds) =>
      uniqueArray(idArb, { maxLength: 6 }).map((catalogIds) => ({
        used,
        custom: new Map(customIds.map((id, i) => [id, `k${i % 2}`] as const)),
        local: new Map(localIds.map((id, i) => [id, `k${i % 2}`] as const)),
        catalog: new Set(catalogIds),
      })),
    ),
  ),
);

describe('properties', () => {
  function run(raw: Omit<RoutineExerciseInput, 'newId'>) {
    let n = 0;
    return planRoutineExercises({ ...raw, newId: () => `~${n++}` });
  }

  it('maps or reports every id used', () => {
    assert(
      property(planArb, (raw) => {
        const plan = run(raw);
        for (const id of raw.used) {
          expect(plan.ids.has(id) !== plan.unknown.includes(id)).toBe(true);
        }
      }),
    );
  });

  it('adds unique ids that do not clash with local ones', () => {
    assert(
      property(planArb, (raw) => {
        const added = run(raw).addCustom.map((a) => a.id);
        expect(new Set(added).size).toBe(added.length);
        for (const id of added) expect(raw.local.has(id)).toBe(false);
      }),
    );
  });

  it('reuses only with equal content', () => {
    assert(
      property(planArb, (raw) => {
        for (const id of run(raw).reuseCustom) {
          expect(raw.local.get(id)).toBe(raw.custom.get(id));
        }
      }),
    );
  });

  it('never reports an id that is local or in the catalog', () => {
    assert(
      property(planArb, (raw) => {
        for (const id of run(raw).unknown) {
          expect(raw.local.has(id) || raw.catalog.has(id)).toBe(false);
        }
      }),
    );
  });
});
