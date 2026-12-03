export interface RoutineExerciseInput {
  used: readonly string[]; // exercise ids the slots use, in order
  custom: ReadonlyMap<string, string>; // the routine's own exercises: id → content key
  local: ReadonlyMap<string, string>; // local exercises: id → content key
  catalog: ReadonlySet<string>; // base ids the app ships
  newId: () => string;
}

export interface RoutineExercisePlan {
  ids: ReadonlyMap<string, string>; // file id → local id
  addCustom: { from: string; id: string }[];
  reuseCustom: string[];
  restoreBase: string[];
  unknown: string[];
}

const MAX_ATTEMPTS = 100;

/**
 * Decides, for every exercise the routine uses, whether it is used as it is, added with the same
 * id or a new one, reused, restored from the catalog, or unknown. It writes nothing.
 */
export function planRoutineExercises(input: RoutineExerciseInput): RoutineExercisePlan {
  const ids = new Map<string, string>();
  const taken = new Set<string>();
  const plan: RoutineExercisePlan = {
    ids,
    addCustom: [],
    reuseCustom: [],
    restoreBase: [],
    unknown: [],
  };

  function freshId(): string {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const id = input.newId();
      if (
        !input.local.has(id) &&
        !input.custom.has(id) &&
        !input.catalog.has(id) &&
        !taken.has(id)
      ) {
        return id;
      }
    }
    throw new Error('Could not make a free exercise id');
  }

  for (const id of new Set(input.used)) {
    const content = input.custom.get(id);
    if (content !== undefined) {
      const local = input.local.get(id);
      if (local === undefined && !input.catalog.has(id)) {
        plan.addCustom.push({ from: id, id });
        ids.set(id, id);
        taken.add(id);
      } else if (local === content) {
        plan.reuseCustom.push(id);
        ids.set(id, id);
      } else {
        const fresh = freshId();
        plan.addCustom.push({ from: id, id: fresh });
        ids.set(id, fresh);
        taken.add(fresh);
      }
    } else if (input.local.has(id)) {
      ids.set(id, id);
    } else if (input.catalog.has(id)) {
      plan.restoreBase.push(id);
      ids.set(id, id);
    } else {
      plan.unknown.push(id);
    }
  }
  return plan;
}
