import type { AppDatabase } from '@/data/db';
import type { WarmupLevel } from '@/data/enums';
import { blockValues, slotValues } from '@/data/mappers';
import { blocks, days, goals, programs, slots } from '@/data/schema';
import { toLocalIso } from '@/data/time';

export interface StarterProgramOptions {
  /** The moment the program is created; also the start of its block. */
  now: Date;
  /** Makes the id of every row. */
  newId: () => string;
}

// exercise, mode, sets, min reps, max reps, weeks (wave only), increment (wave only),
// warm-up, rest in seconds, superset group, note.
type SlotSpec = readonly [
  exerciseId: string,
  mode: 'range' | 'wave',
  sets: number,
  repMin: number,
  repMax: number,
  weeks: readonly string[],
  increment: number | null,
  warmup: WarmupLevel,
  restSeconds: number,
  supersetGroup: string | null,
  note: string,
];

interface DaySpec {
  name: string;
  weekday: number;
  slots: readonly SlotSpec[];
}

const NONE: readonly string[] = [];

const DAYS: readonly DaySpec[] = [
  {
    name: 'Pierna A',
    weekday: 1,
    slots: [
      [
        'box',
        'range',
        3,
        3,
        3,
        NONE,
        null,
        'none',
        60,
        null,
        'Explosivos, aterrizaje suave. Bajá caminando del cajón',
      ],
      [
        'sq',
        'wave',
        4,
        6,
        6,
        ['4x6@75', '4x5@80', '5x3@87.5', '1xmáx@87.5 + 2x5@65'],
        5,
        'full',
        180,
        null,
        'Ejercicio principal del día',
      ],
      [
        'rdl',
        'wave',
        3,
        8,
        8,
        ['3x8@65', '3x8@70', '3x8@75', '2x8@60'],
        5,
        'one',
        120,
        null,
        'RIR 2–3. Bajada controlada de 2–3 s',
      ],
      [
        'legpress',
        'range',
        3,
        10,
        12,
        NONE,
        null,
        'one',
        120,
        null,
        'Rango completo, sin despegar la pelvis',
      ],
      ['curlsit', 'range', 3, 10, 12, NONE, null, 'none', 0, 'A', 'Pausa de 1 s en la contracción'],
      [
        'calfst',
        'range',
        3,
        10,
        15,
        NONE,
        null,
        'none',
        75,
        'A',
        'Pausa de 2 s abajo en estiramiento',
      ],
      [
        'wheel',
        'range',
        3,
        8,
        12,
        NONE,
        null,
        'none',
        60,
        null,
        'Core antiextensión: protege la espalda en sentadilla y peso muerto',
      ],
    ],
  },
  {
    name: 'Torso A',
    weekday: 2,
    slots: [
      [
        'pushx',
        'range',
        3,
        5,
        5,
        NONE,
        null,
        'none',
        60,
        null,
        'Despegá las manos del suelo. Potencia de empuje',
      ],
      [
        'bp',
        'wave',
        4,
        6,
        6,
        ['4x6@60', '4x5@65', '5x3@70', '1xmáx@67.5 + 2x5@52.5'],
        2.5,
        'full',
        180,
        null,
        'Ejercicio principal del día',
      ],
      [
        'pendlay',
        'range',
        4,
        6,
        8,
        NONE,
        null,
        'one',
        120,
        null,
        'Barra al abdomen, torso casi paralelo al suelo',
      ],
      [
        'dbohp',
        'range',
        3,
        8,
        10,
        NONE,
        null,
        'one',
        120,
        null,
        'Peso por mancuerna. Respaldo a ~80–85°',
      ],
      [
        'latn',
        'range',
        3,
        8,
        12,
        NONE,
        null,
        'none',
        90,
        null,
        'Llevá los codos hacia las costillas',
      ],
      ['tri', 'range', 3, 10, 15, NONE, null, 'none', 0, 'B', 'Codos fijos'],
      [
        'face',
        'range',
        3,
        12,
        15,
        NONE,
        null,
        'none',
        75,
        'B',
        'Salud del hombro, necesario con tanto press',
      ],
    ],
  },
  {
    name: 'Pierna B',
    weekday: 4,
    slots: [
      [
        'broad',
        'range',
        3,
        3,
        3,
        NONE,
        null,
        'none',
        60,
        null,
        'Extensión completa de cadera. Potencia de bisagra',
      ],
      [
        'dl',
        'wave',
        4,
        5,
        5,
        ['4x5@90', '4x4@97.5', '5x3@102.5', '1xmáx@97.5 + 2x3@75'],
        5,
        'full',
        210,
        null,
        'Ejercicio principal. Cada rep desde parado, sin rebotar',
      ],
      [
        'bulg',
        'range',
        3,
        8,
        8,
        NONE,
        null,
        'one',
        90,
        null,
        'Peso por mancuerna. Reps por pierna. Glúteo y cuádriceps, corrige desequilibrios',
      ],
      [
        'legext',
        'range',
        3,
        12,
        15,
        NONE,
        null,
        'none',
        90,
        null,
        'Volumen de cuádriceps sin carga en la espalda',
      ],
      [
        'hyper',
        'range',
        3,
        10,
        12,
        NONE,
        null,
        'none',
        90,
        null,
        'Sumá un disco al pecho cuando 12 reps se hagan fáciles',
      ],
      ['legr', 'range', 3, 8, 12, NONE, null, 'none', 0, 'C', 'Sin balanceo'],
      ['calfsit', 'range', 3, 12, 15, NONE, null, 'none', 75, 'C', 'Trabaja el sóleo'],
    ],
  },
  {
    name: 'Torso B',
    weekday: 5,
    slots: [
      [
        'pbp',
        'wave',
        3,
        8,
        8,
        ['3x8@52.5', '3x8@55', '3x8@57.5', '2x8@50'],
        2.5,
        'one',
        150,
        null,
        'Pausa de 1 s en el pecho. RIR 2. Mejora la salida desde el pecho, donde se suele fallar',
      ],
      [
        'pull',
        'range',
        4,
        6,
        10,
        NONE,
        null,
        'none',
        120,
        null,
        'El peso es lastre. Si hacés 10 limpias, sumá peso con cinturón',
      ],
      [
        'idb',
        'range',
        3,
        8,
        12,
        NONE,
        null,
        'one',
        90,
        null,
        'Peso por mancuerna. Banco a 30°. Pecho superior y hombro anterior',
      ],
      [
        'dbrow',
        'range',
        3,
        10,
        12,
        NONE,
        null,
        'none',
        90,
        null,
        'Peso por mancuerna. Estiramiento completo abajo',
      ],
      [
        'latraise',
        'range',
        3,
        12,
        20,
        NONE,
        null,
        'none',
        0,
        'D',
        'Peso por mancuerna. Controladas, sin impulso',
      ],
      ['curl', 'range', 3, 10, 12, NONE, null, 'none', 75, 'D', 'Peso por mancuerna. Bajada lenta'],
      [
        'farm',
        'range',
        3,
        30,
        40,
        NONE,
        null,
        'none',
        90,
        null,
        'Peso por mano. Agarre para el peso muerto, core y trapecio',
      ],
    ],
  },
];

// Exercise, kg and reps of each strength goal.
const GOALS = [
  ['bp', 84, 3],
  ['sq', 105, 3],
  ['dl', 126, 3],
] as const;

// Reference one-rep max by exercise; the order of the keys is part of the data.
const REF_ONE_RM = { sq: 99, bp: 80, dl: 113 };

/**
 * Seeds "Torso / Pierna — 4 días": one active program with its first block, four days, 28
 * slots and three strength goals. It needs the base catalog and no other active program;
 * otherwise it throws and writes nothing. The app does not call it at startup.
 */
export function seedStarterProgram<R>(
  db: AppDatabase<R>,
  { now, newId }: StarterProgramOptions,
): { programId: string } {
  const at = toLocalIso(now);
  const programId = newId();
  db.transaction((tx) => {
    tx.insert(programs)
      .values({ id: programId, name: 'Torso / Pierna — 4 días', active: true, createdAt: at })
      .run();
    tx.insert(blocks)
      .values(
        blockValues(
          { weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1–2', 'control'] },
          {
            id: newId(),
            programId,
            name: 'Bloque 1',
            startAt: at,
            endAt: null,
            refOneRm: { ...REF_ONE_RM },
          },
        ),
      )
      .run();
    DAYS.forEach((day, dayPosition) => {
      const dayId = newId();
      tx.insert(days)
        .values({
          id: dayId,
          programId,
          name: day.name,
          position: dayPosition,
          weekday: day.weekday,
        })
        .run();
      day.slots.forEach((spec, position) => {
        const [exerciseId, mode, sets, repMin, repMax, weeks, increment, warmup, restSeconds] =
          spec;
        const [, , , , , , , , , supersetGroup, note] = spec;
        tx.insert(slots)
          .values(
            slotValues(
              {
                uid: newId(),
                exerciseId,
                mode,
                sets,
                repMin,
                repMax,
                kg: null,
                increment,
                warmup,
                autoDeload: true,
                weeks: weeks.join('\n'),
                offsetKg: 0,
                resetAt: null,
              },
              { dayId, position, restSeconds, supersetGroup, rirTarget: null, note },
            ),
          )
          .run();
      });
    });
    for (const [exerciseId, kg, reps] of GOALS) {
      tx.insert(goals)
        .values({
          id: newId(),
          exerciseId,
          type: 'strength',
          kg,
          reps,
          bodyweightMultiple: null,
          deadline: null,
          achievedAt: null,
          createdAt: at,
        })
        .run();
    }
  });
  return { programId };
}
