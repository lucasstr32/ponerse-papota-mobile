import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { Equipment, MuscleGroup } from '@/data/enums';
import type { AppDatabase } from '@/data/db';
import { alternatives, appMeta, exercises } from '@/data/schema';

type ExerciseValues = typeof exercises.$inferSelect;

/** One release of the base catalog: only what it adds to the previous ones. */
export interface CatalogRelease {
  version: number;
  exercises: readonly ExerciseValues[];
  alternatives: readonly { exerciseId: string; alternativeId: string; position: number }[];
}

type Flag = 'bodyweight' | 'fromFloor' | 'seconds' | 'meters' | 'unilateral';

// id, name, primary group, equipment, increment in kg, flags.
type Row = readonly [string, string, MuscleGroup, Equipment, number, ...Flag[]];

const CHEST: MuscleGroup = 'chest';
const BACK: MuscleGroup = 'back';
const SHOULDERS: MuscleGroup = 'shoulders';
const BICEPS: MuscleGroup = 'biceps';
const TRICEPS: MuscleGroup = 'triceps';
const QUADS: MuscleGroup = 'quads';
const POSTERIOR: MuscleGroup = 'posterior';
const GLUTES: MuscleGroup = 'glutes';
const CALVES: MuscleGroup = 'calves';
const CORE: MuscleGroup = 'core';
const POWER: MuscleGroup = 'power';
const FULL_BODY: MuscleGroup = 'fullBody';

const ROWS: readonly Row[] = [
  ['bp', 'Press banca', CHEST, 'barbell', 2.5],
  ['pbp', 'Press banca con pausa', CHEST, 'barbell', 2.5],
  ['cgbp', 'Press banca agarre cerrado', CHEST, 'barbell', 2.5],
  ['ibp', 'Press inclinado con barra', CHEST, 'barbell', 2.5],
  ['idb', 'Press inclinado con mancuernas', CHEST, 'dumbbell', 2],
  ['fdb', 'Press plano con mancuernas', CHEST, 'dumbbell', 2],
  ['mpress', 'Press de pecho en máquina', CHEST, 'machine', 5],
  ['cfly', 'Aperturas en polea', CHEST, 'cable', 2.5],
  ['dfly', 'Aperturas con mancuernas', CHEST, 'dumbbell', 1],
  ['dips', 'Fondos en paralelas', CHEST, 'bodyweight', 2.5, 'bodyweight'],
  ['pushup', 'Flexiones de brazos', CHEST, 'bodyweight', 2.5, 'bodyweight'],
  ['pull', 'Dominadas', BACK, 'bodyweight', 2.5, 'bodyweight'],
  ['chin', 'Dominadas supinas', BACK, 'bodyweight', 2.5, 'bodyweight'],
  ['lat', 'Jalón al pecho agarre prono', BACK, 'cable', 5],
  ['latn', 'Jalón al pecho agarre neutro', BACK, 'cable', 5],
  ['row', 'Remo con barra', BACK, 'barbell', 2.5],
  ['pendlay', 'Remo Pendlay', BACK, 'barbell', 2.5, 'fromFloor'],
  ['dbrow', 'Remo con mancuerna', BACK, 'dumbbell', 2],
  ['mrow', 'Remo en máquina con apoyo de pecho', BACK, 'machine', 5],
  ['trow', 'Remo en T', BACK, 'barbell', 2.5],
  ['crow', 'Remo en polea baja', BACK, 'cable', 5],
  ['cpull', 'Pullover en polea', BACK, 'cable', 2.5],
  ['shrug', 'Encogimientos', BACK, 'dumbbell', 2],
  ['ohp', 'Press militar con barra', SHOULDERS, 'barbell', 2.5],
  ['dbohp', 'Press militar con mancuernas, sentado', SHOULDERS, 'dumbbell', 2],
  ['mohp', 'Press de hombro en máquina', SHOULDERS, 'machine', 5],
  ['latraise', 'Elevaciones laterales', SHOULDERS, 'dumbbell', 1],
  ['clat', 'Elevaciones laterales en polea', SHOULDERS, 'cable', 1.25],
  ['rdelt', 'Pájaros con mancuernas', SHOULDERS, 'dumbbell', 1],
  ['mrfly', 'Reverse fly en máquina', SHOULDERS, 'machine', 2.5],
  ['face', 'Face pull', SHOULDERS, 'cable', 2.5],
  ['curlz', 'Curl con barra Z', BICEPS, 'barbell', 2.5],
  ['curl', 'Curl de bíceps con mancuernas', BICEPS, 'dumbbell', 1],
  ['hammer', 'Curl martillo', BICEPS, 'dumbbell', 1],
  ['preacher', 'Curl en banco Scott', BICEPS, 'machine', 2.5],
  ['ccurl', 'Curl en polea', BICEPS, 'cable', 2.5],
  ['tri', 'Extensión de tríceps en polea (cuerda)', TRICEPS, 'cable', 2.5],
  ['skull', 'Press francés con barra Z', TRICEPS, 'barbell', 2.5],
  ['ohtri', 'Extensión de tríceps sobre la cabeza', TRICEPS, 'cable', 2.5],
  ['sq', 'Sentadilla trasera', QUADS, 'barbell', 5],
  ['fsq', 'Sentadilla frontal', QUADS, 'barbell', 2.5],
  ['goblet', 'Sentadilla goblet', QUADS, 'dumbbell', 2],
  ['legpress', 'Prensa de piernas', QUADS, 'machine', 5],
  ['hack', 'Hack squat', QUADS, 'machine', 5],
  ['smith', 'Sentadilla en Smith', QUADS, 'machine', 5],
  ['bulg', 'Sentadilla búlgara', QUADS, 'dumbbell', 2],
  ['lunge', 'Zancadas caminando', QUADS, 'dumbbell', 2],
  ['stepup', 'Step-up al cajón', QUADS, 'dumbbell', 2],
  ['legext', 'Extensión de cuádriceps', QUADS, 'machine', 5],
  ['dl', 'Peso muerto convencional', POSTERIOR, 'barbell', 5, 'fromFloor'],
  ['sumo', 'Peso muerto sumo', POSTERIOR, 'barbell', 5, 'fromFloor'],
  ['rdl', 'Peso muerto rumano', POSTERIOR, 'barbell', 5],
  ['gm', 'Buenos días con barra', POSTERIOR, 'barbell', 2.5],
  ['curlsit', 'Curl femoral sentado', POSTERIOR, 'machine', 5],
  ['curllie', 'Curl femoral tumbado', POSTERIOR, 'machine', 5],
  ['nordic', 'Curl nórdico', POSTERIOR, 'bodyweight', 2.5, 'bodyweight'],
  ['hyper', 'Hiperextensiones 45°', POSTERIOR, 'other', 5, 'bodyweight'],
  ['hipt', 'Hip thrust con barra', GLUTES, 'barbell', 5],
  ['bridge', 'Puente de glúteos', GLUTES, 'barbell', 5],
  ['ckick', 'Patada de glúteo en polea', GLUTES, 'cable', 2.5],
  ['abd', 'Abductores en máquina', GLUTES, 'machine', 5],
  ['pthru', 'Pull-through en polea', GLUTES, 'cable', 5],
  ['calfst', 'Gemelos de pie', CALVES, 'machine', 5],
  ['calfsit', 'Gemelos sentado', CALVES, 'machine', 5],
  ['calfp', 'Gemelos en prensa', CALVES, 'machine', 5],
  ['wheel', 'Rueda abdominal', CORE, 'bodyweight', 2.5, 'bodyweight'],
  ['plank', 'Plancha', CORE, 'bodyweight', 2.5, 'bodyweight', 'seconds'],
  ['legr', 'Elevación de piernas colgado', CORE, 'bodyweight', 2.5, 'bodyweight'],
  ['ccrunch', 'Crunch en polea alta', CORE, 'cable', 5],
  ['pallof', 'Pallof press', CORE, 'cable', 2.5],
  ['deadbug', 'Dead bug', CORE, 'bodyweight', 2.5, 'bodyweight'],
  ['box', 'Saltos al cajón', POWER, 'bodyweight', 0, 'bodyweight'],
  ['broad', 'Salto horizontal', POWER, 'bodyweight', 0, 'bodyweight'],
  ['vjump', 'Saltos verticales', POWER, 'bodyweight', 0, 'bodyweight'],
  ['pushx', 'Flexiones explosivas', POWER, 'bodyweight', 0, 'bodyweight'],
  ['kbs', 'Kettlebell swing', POWER, 'kettlebell', 4],
  ['mball', 'Lanzamiento de balón medicinal', POWER, 'other', 1, 'bodyweight'],
  ['farm', 'Paseo del granjero', FULL_BODY, 'dumbbell', 2, 'meters'],
  // Added over the first list of 78.
  ['cmj', 'Salto con contramovimiento', POWER, 'bodyweight', 0, 'bodyweight'],
  ['dbrdl', 'Peso muerto rumano con mancuernas', POSTERIOR, 'dumbbell', 2],
  ['curlst', 'Curl femoral de pie unilateral', POSTERIOR, 'machine', 2.5, 'unilateral'],
  ['dbcalf', 'Gemelos unilateral con mancuerna', CALVES, 'dumbbell', 2, 'unilateral'],
  ['pulln', 'Dominadas con agarre neutro', BACK, 'bodyweight', 2.5, 'bodyweight'],
  ['sissy', 'Sissy squat asistida', QUADS, 'bodyweight', 2.5, 'bodyweight'],
  ['kneer', 'Elevación de rodillas en paralelas', CORE, 'bodyweight', 2.5, 'bodyweight'],
  ['negpull', 'Dominadas negativas', BACK, 'bodyweight', 2.5, 'bodyweight'],
  ['mincl', 'Press inclinado en máquina', CHEST, 'machine', 5],
  ['mlat', 'Elevaciones laterales en máquina', SHOULDERS, 'machine', 2.5],
  ['hold', 'Agarre estático en barra', FULL_BODY, 'barbell', 2.5, 'seconds'],
  [
    'hang',
    'Suspensión en barra de dominadas',
    FULL_BODY,
    'bodyweight',
    2.5,
    'bodyweight',
    'seconds',
  ],
];

const TECHNIQUE_NOTES: Readonly<Record<string, string>> = { negpull: '5 s de bajada' };

function toExercise([id, name, primaryGroup, equipment, increment, ...flags]: Row): ExerciseValues {
  return {
    id,
    name,
    primaryGroup,
    secondaryGroups: [],
    equipment,
    increment,
    unit: flags.includes('seconds') ? 'seconds' : flags.includes('meters') ? 'meters' : 'reps',
    bodyweight: flags.includes('bodyweight'),
    fromFloor: flags.includes('fromFloor'),
    unilateral: flags.includes('unilateral'),
    isBase: true,
    archived: false,
    techniqueNote: TECHNIQUE_NOTES[id] ?? '',
    videoUrl: null,
  };
}

// An exercise and its two alternatives, in order.
const ALTERNATIVES: readonly (readonly [string, string, string])[] = [
  ['box', 'vjump', 'cmj'],
  ['rdl', 'gm', 'dbrdl'],
  ['legpress', 'hack', 'smith'],
  ['curlsit', 'nordic', 'curlst'],
  ['calfst', 'calfp', 'dbcalf'],
  ['wheel', 'plank', 'deadbug'],
  ['pushx', 'bp', 'mball'],
  ['pendlay', 'trow', 'mrow'],
  ['dbohp', 'ohp', 'mohp'],
  ['latn', 'pulln', 'cpull'],
  ['tri', 'skull', 'dips'],
  ['face', 'rdelt', 'mrfly'],
  ['broad', 'box', 'kbs'],
  ['bulg', 'lunge', 'stepup'],
  ['legext', 'goblet', 'sissy'],
  ['hyper', 'hipt', 'pthru'],
  ['legr', 'ccrunch', 'kneer'],
  ['pbp', 'cgbp', 'fdb'],
  ['pull', 'lat', 'negpull'],
  ['idb', 'ibp', 'mincl'],
  ['latraise', 'clat', 'mlat'],
  ['curl', 'hammer', 'preacher'],
  ['farm', 'hold', 'hang'],
];

/** The base catalog, release by release. A release only adds rows; it never edits one. */
export const CATALOG_RELEASES: readonly CatalogRelease[] = [
  {
    version: 1,
    exercises: ROWS.map(toExercise),
    alternatives: ALTERNATIVES.flatMap(([exerciseId, first, second]) => [
      { exerciseId, alternativeId: first, position: 0 },
      { exerciseId, alternativeId: second, position: 1 },
    ]),
  },
];

/** The version of the newest release: what `app_meta` holds once the catalog is seeded. */
export const CATALOG_VERSION = CATALOG_RELEASES.reduce(
  (latest, release) => Math.max(latest, release.version),
  0,
);

export const CATALOG_VERSION_KEY = 'catalog_version';
const storedVersion = z.string().regex(/^\d+$/);

/**
 * The catalog version kept in `app_meta`. It is 0 when the row is missing or when its value is
 * not a number. That is on purpose, to rescue data: exporting must not fail because `app_meta`
 * is broken. `seedCatalog`, in contrast, throws on the same value.
 */
export function storedCatalogVersion<R>(db: AppDatabase<R>): number {
  const row = db.select().from(appMeta).where(eq(appMeta.key, CATALOG_VERSION_KEY)).get();
  return row !== undefined && storedVersion.safeParse(row.value).success ? Number(row.value) : 0;
}

/**
 * Adds the catalog releases newer than the version kept in `app_meta`, and moves that version
 * up. Everything happens in one transaction, so a failure leaves nothing behind. A release is
 * applied once: what the user deleted does not come back and what they edited is not touched.
 * The version never goes down, and a version that is not a number throws. One statement per
 * row keeps every statement under the variable limit of older SQLite versions.
 */
export function seedCatalog<R>(
  db: AppDatabase<R>,
  releases: readonly CatalogRelease[] = CATALOG_RELEASES,
): void {
  db.transaction((tx) => {
    const row = tx.select().from(appMeta).where(eq(appMeta.key, CATALOG_VERSION_KEY)).get();
    const current = row === undefined ? 0 : Number(storedVersion.parse(row.value));
    const pending = releases
      .filter((release) => release.version > current)
      .sort((a, b) => a.version - b.version);
    const latest = pending[pending.length - 1];
    if (latest === undefined) return;
    for (const release of pending) {
      for (const exercise of release.exercises) {
        tx.insert(exercises).values(exercise).onConflictDoNothing().run();
      }
      for (const pair of release.alternatives) {
        tx.insert(alternatives).values(pair).onConflictDoNothing().run();
      }
    }
    const value = String(latest.version);
    tx.insert(appMeta)
      .values({ key: CATALOG_VERSION_KEY, value })
      .onConflictDoUpdate({ target: appMeta.key, set: { value } })
      .run();
  });
}
