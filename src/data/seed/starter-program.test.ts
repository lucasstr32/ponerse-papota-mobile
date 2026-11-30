import { asc, eq } from 'drizzle-orm';

import { blockWeekOf } from '@/domain/block-week';
import { estimateDuration, type DurationItem } from '@/domain/duration';
import { nextDay } from '@/domain/next-day';
import { planEntry } from '@/domain/progression/plan-entry';
import { parseWeeks } from '@/domain/weeks';
import { daySession } from '@/domain/builders.fixtures';
import { toBlockConfig, toExerciseInfo, toSlotConfig, toStrengthGoal } from '@/data/mappers';
import { blockRow, dayRow, goalRow, programRow, slotRow } from '@/data/rows';
import { blocks, days, exercises, goals, programs, slots } from '@/data/schema';
import { seedCatalog } from '@/data/seed/catalog';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { newId } from '@/data/ids';
import { toLocalIso } from '@/data/time';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const AT = '2026-11-30T09:00:00.000-03:00';

// The oracle is the table of the starter routine. Wave rows write the weeks as
// "w1 / w2 / w3 / w4; increment"; the reps column is "min–max".
type Row = [
  exercise: string,
  mode: 'range' | 'wave',
  sets: number,
  reps: string,
  config: string,
  warmup: 'none' | 'one' | 'full',
  rest: number,
  superset: string,
  note: string,
];

const LOWER_A: Row[] = [
  [
    'box',
    'range',
    3,
    '3–3',
    '',
    'none',
    60,
    '',
    'Explosivos, aterrizaje suave. Bajá caminando del cajón',
  ],
  [
    'sq',
    'wave',
    4,
    '6–6',
    '4x6@75 / 4x5@80 / 5x3@87.5 / 1xmáx@87.5 + 2x5@65; 5',
    'full',
    180,
    '',
    'Ejercicio principal del día',
  ],
  [
    'rdl',
    'wave',
    3,
    '8–8',
    '3x8@65 / 3x8@70 / 3x8@75 / 2x8@60; 5',
    'one',
    120,
    '',
    'RIR 2–3. Bajada controlada de 2–3 s',
  ],
  ['legpress', 'range', 3, '10–12', '', 'one', 120, '', 'Rango completo, sin despegar la pelvis'],
  ['curlsit', 'range', 3, '10–12', '', 'none', 0, 'A', 'Pausa de 1 s en la contracción'],
  ['calfst', 'range', 3, '10–15', '', 'none', 75, 'A', 'Pausa de 2 s abajo en estiramiento'],
  [
    'wheel',
    'range',
    3,
    '8–12',
    '',
    'none',
    60,
    '',
    'Core antiextensión: protege la espalda en sentadilla y peso muerto',
  ],
];
const UPPER_A: Row[] = [
  [
    'pushx',
    'range',
    3,
    '5–5',
    '',
    'none',
    60,
    '',
    'Despegá las manos del suelo. Potencia de empuje',
  ],
  [
    'bp',
    'wave',
    4,
    '6–6',
    '4x6@60 / 4x5@65 / 5x3@70 / 1xmáx@67.5 + 2x5@52.5; 2,5',
    'full',
    180,
    '',
    'Ejercicio principal del día',
  ],
  [
    'pendlay',
    'range',
    4,
    '6–8',
    '',
    'one',
    120,
    '',
    'Barra al abdomen, torso casi paralelo al suelo',
  ],
  ['dbohp', 'range', 3, '8–10', '', 'one', 120, '', 'Peso por mancuerna. Respaldo a ~80–85°'],
  ['latn', 'range', 3, '8–12', '', 'none', 90, '', 'Llevá los codos hacia las costillas'],
  ['tri', 'range', 3, '10–15', '', 'none', 0, 'B', 'Codos fijos'],
  ['face', 'range', 3, '12–15', '', 'none', 75, 'B', 'Salud del hombro, necesario con tanto press'],
];
const LOWER_B: Row[] = [
  [
    'broad',
    'range',
    3,
    '3–3',
    '',
    'none',
    60,
    '',
    'Extensión completa de cadera. Potencia de bisagra',
  ],
  [
    'dl',
    'wave',
    4,
    '5–5',
    '4x5@90 / 4x4@97.5 / 5x3@102.5 / 1xmáx@97.5 + 2x3@75; 5',
    'full',
    210,
    '',
    'Ejercicio principal. Cada rep desde parado, sin rebotar',
  ],
  [
    'bulg',
    'range',
    3,
    '8–8',
    '',
    'one',
    90,
    '',
    'Peso por mancuerna. Reps por pierna. Glúteo y cuádriceps, corrige desequilibrios',
  ],
  [
    'legext',
    'range',
    3,
    '12–15',
    '',
    'none',
    90,
    '',
    'Volumen de cuádriceps sin carga en la espalda',
  ],
  [
    'hyper',
    'range',
    3,
    '10–12',
    '',
    'none',
    90,
    '',
    'Sumá un disco al pecho cuando 12 reps se hagan fáciles',
  ],
  ['legr', 'range', 3, '8–12', '', 'none', 0, 'C', 'Sin balanceo'],
  ['calfsit', 'range', 3, '12–15', '', 'none', 75, 'C', 'Trabaja el sóleo'],
];
const UPPER_B: Row[] = [
  [
    'pbp',
    'wave',
    3,
    '8–8',
    '3x8@52.5 / 3x8@55 / 3x8@57.5 / 2x8@50; 2,5',
    'one',
    150,
    '',
    'Pausa de 1 s en el pecho. RIR 2. Mejora la salida desde el pecho, donde se suele fallar',
  ],
  [
    'pull',
    'range',
    4,
    '6–10',
    '',
    'none',
    120,
    '',
    'El peso es lastre. Si hacés 10 limpias, sumá peso con cinturón',
  ],
  [
    'idb',
    'range',
    3,
    '8–12',
    '',
    'one',
    90,
    '',
    'Peso por mancuerna. Banco a 30°. Pecho superior y hombro anterior',
  ],
  [
    'dbrow',
    'range',
    3,
    '10–12',
    '',
    'none',
    90,
    '',
    'Peso por mancuerna. Estiramiento completo abajo',
  ],
  [
    'latraise',
    'range',
    3,
    '12–20',
    '',
    'none',
    0,
    'D',
    'Peso por mancuerna. Controladas, sin impulso',
  ],
  ['curl', 'range', 3, '10–12', '', 'none', 75, 'D', 'Peso por mancuerna. Bajada lenta'],
  [
    'farm',
    'range',
    3,
    '30–40',
    '',
    'none',
    90,
    '',
    'Peso por mano. Agarre para el peso muerto, core y trapecio',
  ],
];

const PLAN: [string, number, Row[]][] = [
  ['Pierna A', 1, LOWER_A],
  ['Torso A', 2, UPPER_A],
  ['Pierna B', 4, LOWER_B],
  ['Torso B', 5, UPPER_B],
];

function expectedSlot(row: Row) {
  const [exerciseId, mode, sets, reps, config, warmup, restSeconds, superset, note] = row;
  const [repMin, repMax] = reps.split('–').map(Number);
  const [weeks, increment] = config === '' ? ['', null] : config.split('; ');
  return {
    exerciseId,
    mode,
    sets,
    repMin,
    repMax,
    kg: null,
    increment: increment === null ? null : Number(increment?.replace(',', '.')),
    warmup,
    restSeconds,
    supersetGroup: superset === '' ? null : superset,
    rirTarget: null,
    note,
    weeks: weeks?.split(' / ').join('\n'),
    offsetKg: 0,
    resetAt: null,
    autoDeload: true,
  };
}

describe('seedStarterProgram', () => {
  let testDb: TestDatabase;
  let counter: number;
  const fakeId = () => `id${String(++counter).padStart(3, '0')}`;

  beforeEach(async () => {
    testDb = await createTestDatabase();
    counter = 0;
    seedCatalog(testDb.db);
  });

  afterEach(() => {
    testDb.close();
  });

  function seed() {
    return seedStarterProgram(testDb.db, { now: new Date(NOW), newId: fakeId });
  }

  function dayRows() {
    return testDb.db.select().from(days).orderBy(asc(days.position)).all();
  }

  function slotsOf(dayId: string) {
    return testDb.db
      .select()
      .from(slots)
      .where(eq(slots.dayId, dayId))
      .orderBy(asc(slots.position))
      .all();
  }

  it('creates one active program with the name of the routine', () => {
    const { programId } = seed();
    const rows = testDb.db.select().from(programs).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: programId,
      name: 'Torso / Pierna — 4 días',
      active: true,
    });
    const createdAt = rows[0]?.createdAt ?? '';
    expect(createdAt).toBe(toLocalIso(NOW));
    expect(Date.parse(createdAt)).toBe(NOW.getTime());
  });

  it('creates the four days with their weekday, in order', () => {
    const { programId } = seed();
    expect(
      dayRows().map(({ programId: p, name, position, weekday }) => [p, name, position, weekday]),
    ).toEqual(PLAN.map(([name, weekday], position) => [programId, name, position, weekday]));
  });

  it('creates the 28 slots, row by row', () => {
    seed();
    const rows = dayRows();
    PLAN.forEach(([name, , expected], index) => {
      const day = rows[index];
      expect(day?.name).toBe(name);
      const actual = slotsOf(day!.id).map(
        ({ uid: _uid, dayId: _dayId, position: _position, ...rest }) => rest,
      );
      expect(actual).toEqual(expected.map(expectedSlot));
      expect(slotsOf(day!.id).map((s) => s.position)).toEqual(expected.map((_, i) => i));
    });
    expect(testDb.db.select().from(slots).all()).toHaveLength(28);
  });

  it('creates the first block of four weeks with the deload in week three', () => {
    const { programId } = seed();
    const rows = testDb.db.select().from(blocks).all();
    expect(rows).toHaveLength(1);
    const block = rows[0]!;
    expect(block).toMatchObject({
      programId,
      name: 'Bloque 1',
      weeks: 4,
      deloadWeek: 3,
      rirByWeek: ['3', '2', '1–2', 'control'],
      endAt: null,
      refOneRm: { sq: 99, bp: 80, dl: 113 },
    });
    expect(Object.keys(block.refOneRm)).toEqual(['sq', 'bp', 'dl']);
    expect(block.startAt).toBe(testDb.db.select().from(programs).get()?.createdAt);
  });

  it('creates the three strength goals', () => {
    seed();
    const rows = testDb.db.select().from(goals).all();
    expect(
      rows.map(({ exerciseId, type, kg, reps, bodyweightMultiple, deadline, achievedAt }) => ({
        exerciseId,
        type,
        kg,
        reps,
        bodyweightMultiple,
        deadline,
        achievedAt,
      })),
    ).toEqual([
      {
        exerciseId: 'bp',
        type: 'strength',
        kg: 84,
        reps: 3,
        bodyweightMultiple: null,
        deadline: null,
        achievedAt: null,
      },
      {
        exerciseId: 'sq',
        type: 'strength',
        kg: 105,
        reps: 3,
        bodyweightMultiple: null,
        deadline: null,
        achievedAt: null,
      },
      {
        exerciseId: 'dl',
        type: 'strength',
        kg: 126,
        reps: 3,
        bodyweightMultiple: null,
        deadline: null,
        achievedAt: null,
      },
    ]);
  });

  it('passes the row schemas and the domain mappers', () => {
    seed();
    const { db } = testDb;
    for (const row of db.select().from(programs).all()) expect(programRow.parse(row)).toEqual(row);
    for (const row of db.select().from(days).all()) expect(dayRow.parse(row)).toEqual(row);
    for (const row of db.select().from(slots).all()) {
      expect(slotRow.parse(row)).toEqual(row);
      const config = toSlotConfig(row);
      if (config.mode === 'wave') expect(parseWeeks(config.weeks)).toHaveLength(4);
    }
    const waves = db.select().from(slots).where(eq(slots.mode, 'wave')).all();
    expect(waves.map((s) => s.exerciseId).sort()).toEqual(['bp', 'dl', 'pbp', 'rdl', 'sq']);
    for (const row of db.select().from(goals).all()) {
      expect(goalRow.parse(row)).toEqual(row);
      expect(toStrengthGoal(row).reps).toBe(3);
    }
    const block = db.select().from(blocks).get()!;
    expect(blockRow.parse(block)).toEqual(block);
    expect(blockWeekOf(toBlockConfig(block), 3)).toEqual({ rir: 'control', deload: true });
  });

  it('estimates the Lower A day at 3145 seconds, between 50 and 65 minutes', () => {
    seed();
    const { db } = testDb;
    const infos = new Map(
      db
        .select()
        .from(exercises)
        .all()
        .map((e) => [e.id, toExerciseInfo(e)]),
    );
    const lowerA = dayRows()[0]!;
    const items: DurationItem[] = slotsOf(lowerA.id).map((row) => ({
      sets: planEntry({
        slot: toSlotConfig(row),
        exercise: infos.get(row.exerciseId)!,
        sessions: [],
        deload: false,
        adjustments: [],
      }).sets,
      restSeconds: row.restSeconds,
    }));
    const seconds = estimateDuration(items);
    expect(seconds).toBe(3145);
    expect(seconds / 60).toBeGreaterThanOrEqual(50);
    expect(seconds / 60).toBeLessThanOrEqual(65);
  });

  it('suggests the next day in a circle from the seeded day ids', () => {
    seed();
    const rows = dayRows();
    const idOf = (name: string) => rows.find((d) => d.name === name)!.id;
    const lowerA = idOf('Pierna A');
    const upperA = idOf('Torso A');
    const lowerB = idOf('Pierna B');
    const upperB = idOf('Torso B');
    // The routine goes Lower A, Upper A, Lower B, Upper B, in the order of the positions.
    const ids = rows.map((d) => d.id);
    expect(ids).toEqual([lowerA, upperA, lowerB, upperB]);
    const first = daySession('s1', '2026-12-01T10:00:00.000-03:00', upperA);
    const second = daySession('s2', '2026-12-04T10:00:00.000-03:00', upperB);
    expect(nextDay(ids, [first])).toBe(lowerB);
    expect(nextDay(ids, [first, second])).toBe(lowerA);
  });

  it('makes unique ids with the real generator', () => {
    seedStarterProgram(testDb.db, { now: new Date(NOW), newId });
    const ids = [
      ...testDb.db
        .select()
        .from(programs)
        .all()
        .map((r) => r.id),
      ...testDb.db
        .select()
        .from(blocks)
        .all()
        .map((r) => r.id),
      ...testDb.db
        .select()
        .from(days)
        .all()
        .map((r) => r.id),
      ...testDb.db
        .select()
        .from(slots)
        .all()
        .map((r) => r.uid),
      ...testDb.db
        .select()
        .from(goals)
        .all()
        .map((r) => r.id),
    ];
    expect(ids).toHaveLength(1 + 1 + 4 + 28 + 3);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]{0,39}$/);
  });

  it('writes nothing when the catalog is missing', async () => {
    const empty = await createTestDatabase();
    try {
      expect(() => seedStarterProgram(empty.db, { now: new Date(NOW), newId: fakeId })).toThrow(
        'FOREIGN KEY constraint failed',
      );
      expect(empty.db.select().from(programs).all()).toEqual([]);
      expect(empty.db.select().from(days).all()).toEqual([]);
      expect(empty.db.select().from(goals).all()).toEqual([]);
    } finally {
      empty.close();
    }
  });

  it('writes nothing when another program is active', () => {
    testDb.db
      .insert(programs)
      .values({ id: 'other', name: 'Other', active: true, createdAt: AT })
      .run();
    expect(() => seed()).toThrow('UNIQUE constraint failed: programs.active');
    expect(testDb.db.select().from(programs).all()).toHaveLength(1);
    expect(testDb.db.select().from(blocks).all()).toEqual([]);
    expect(testDb.db.select().from(slots).all()).toEqual([]);
  });
});
