import { CATALOG_RELEASES, CATALOG_VERSION } from '@/data/seed/catalog';
import { alternativeRow, exerciseRow } from '@/data/rows';

// The oracle is written in the vocabulary of the catalog document and translated to the
// codes of the schema by these maps, so a typo in the data and in the oracle cannot match.
const GROUPS = {
  Pecho: 'chest',
  Espalda: 'back',
  Hombros: 'shoulders',
  Bíceps: 'biceps',
  Tríceps: 'triceps',
  Cuádriceps: 'quads',
  'Cadena posterior': 'posterior',
  Glúteos: 'glutes',
  Gemelos: 'calves',
  Core: 'core',
  Potencia: 'power',
  'Cuerpo completo': 'fullBody',
} as const;

const EQUIPMENT_NAMES = {
  Barra: 'barbell',
  Mancuerna: 'dumbbell',
  Máquina: 'machine',
  Polea: 'cable',
  'Peso corporal': 'bodyweight',
  Kettlebell: 'kettlebell',
  Otro: 'other',
} as const;

type Row = [string, string, keyof typeof GROUPS, keyof typeof EQUIPMENT_NAMES, number, string];

// id, name, group, equipment, increment, marks (PC, suelo, s, m, unilateral).
const ORACLE: Row[] = [
  ['bp', 'Press banca', 'Pecho', 'Barra', 2.5, ''],
  ['pbp', 'Press banca con pausa', 'Pecho', 'Barra', 2.5, ''],
  ['cgbp', 'Press banca agarre cerrado', 'Pecho', 'Barra', 2.5, ''],
  ['ibp', 'Press inclinado con barra', 'Pecho', 'Barra', 2.5, ''],
  ['idb', 'Press inclinado con mancuernas', 'Pecho', 'Mancuerna', 2, ''],
  ['fdb', 'Press plano con mancuernas', 'Pecho', 'Mancuerna', 2, ''],
  ['mpress', 'Press de pecho en máquina', 'Pecho', 'Máquina', 5, ''],
  ['cfly', 'Aperturas en polea', 'Pecho', 'Polea', 2.5, ''],
  ['dfly', 'Aperturas con mancuernas', 'Pecho', 'Mancuerna', 1, ''],
  ['dips', 'Fondos en paralelas', 'Pecho', 'Peso corporal', 2.5, 'PC'],
  ['pushup', 'Flexiones de brazos', 'Pecho', 'Peso corporal', 2.5, 'PC'],
  ['pull', 'Dominadas', 'Espalda', 'Peso corporal', 2.5, 'PC'],
  ['chin', 'Dominadas supinas', 'Espalda', 'Peso corporal', 2.5, 'PC'],
  ['lat', 'Jalón al pecho agarre prono', 'Espalda', 'Polea', 5, ''],
  ['latn', 'Jalón al pecho agarre neutro', 'Espalda', 'Polea', 5, ''],
  ['row', 'Remo con barra', 'Espalda', 'Barra', 2.5, ''],
  ['pendlay', 'Remo Pendlay', 'Espalda', 'Barra', 2.5, 'suelo'],
  ['dbrow', 'Remo con mancuerna', 'Espalda', 'Mancuerna', 2, ''],
  ['mrow', 'Remo en máquina con apoyo de pecho', 'Espalda', 'Máquina', 5, ''],
  ['trow', 'Remo en T', 'Espalda', 'Barra', 2.5, ''],
  ['crow', 'Remo en polea baja', 'Espalda', 'Polea', 5, ''],
  ['cpull', 'Pullover en polea', 'Espalda', 'Polea', 2.5, ''],
  ['shrug', 'Encogimientos', 'Espalda', 'Mancuerna', 2, ''],
  ['ohp', 'Press militar con barra', 'Hombros', 'Barra', 2.5, ''],
  ['dbohp', 'Press militar con mancuernas, sentado', 'Hombros', 'Mancuerna', 2, ''],
  ['mohp', 'Press de hombro en máquina', 'Hombros', 'Máquina', 5, ''],
  ['latraise', 'Elevaciones laterales', 'Hombros', 'Mancuerna', 1, ''],
  ['clat', 'Elevaciones laterales en polea', 'Hombros', 'Polea', 1.25, ''],
  ['rdelt', 'Pájaros con mancuernas', 'Hombros', 'Mancuerna', 1, ''],
  ['mrfly', 'Reverse fly en máquina', 'Hombros', 'Máquina', 2.5, ''],
  ['face', 'Face pull', 'Hombros', 'Polea', 2.5, ''],
  ['curlz', 'Curl con barra Z', 'Bíceps', 'Barra', 2.5, ''],
  ['curl', 'Curl de bíceps con mancuernas', 'Bíceps', 'Mancuerna', 1, ''],
  ['hammer', 'Curl martillo', 'Bíceps', 'Mancuerna', 1, ''],
  ['preacher', 'Curl en banco Scott', 'Bíceps', 'Máquina', 2.5, ''],
  ['ccurl', 'Curl en polea', 'Bíceps', 'Polea', 2.5, ''],
  ['tri', 'Extensión de tríceps en polea (cuerda)', 'Tríceps', 'Polea', 2.5, ''],
  ['skull', 'Press francés con barra Z', 'Tríceps', 'Barra', 2.5, ''],
  ['ohtri', 'Extensión de tríceps sobre la cabeza', 'Tríceps', 'Polea', 2.5, ''],
  ['sq', 'Sentadilla trasera', 'Cuádriceps', 'Barra', 5, ''],
  ['fsq', 'Sentadilla frontal', 'Cuádriceps', 'Barra', 2.5, ''],
  ['goblet', 'Sentadilla goblet', 'Cuádriceps', 'Mancuerna', 2, ''],
  ['legpress', 'Prensa de piernas', 'Cuádriceps', 'Máquina', 5, ''],
  ['hack', 'Hack squat', 'Cuádriceps', 'Máquina', 5, ''],
  ['smith', 'Sentadilla en Smith', 'Cuádriceps', 'Máquina', 5, ''],
  ['bulg', 'Sentadilla búlgara', 'Cuádriceps', 'Mancuerna', 2, ''],
  ['lunge', 'Zancadas caminando', 'Cuádriceps', 'Mancuerna', 2, ''],
  ['stepup', 'Step-up al cajón', 'Cuádriceps', 'Mancuerna', 2, ''],
  ['legext', 'Extensión de cuádriceps', 'Cuádriceps', 'Máquina', 5, ''],
  ['dl', 'Peso muerto convencional', 'Cadena posterior', 'Barra', 5, 'suelo'],
  ['sumo', 'Peso muerto sumo', 'Cadena posterior', 'Barra', 5, 'suelo'],
  ['rdl', 'Peso muerto rumano', 'Cadena posterior', 'Barra', 5, ''],
  ['gm', 'Buenos días con barra', 'Cadena posterior', 'Barra', 2.5, ''],
  ['curlsit', 'Curl femoral sentado', 'Cadena posterior', 'Máquina', 5, ''],
  ['curllie', 'Curl femoral tumbado', 'Cadena posterior', 'Máquina', 5, ''],
  ['nordic', 'Curl nórdico', 'Cadena posterior', 'Peso corporal', 2.5, 'PC'],
  ['hyper', 'Hiperextensiones 45°', 'Cadena posterior', 'Otro', 5, 'PC'],
  ['hipt', 'Hip thrust con barra', 'Glúteos', 'Barra', 5, ''],
  ['bridge', 'Puente de glúteos', 'Glúteos', 'Barra', 5, ''],
  ['ckick', 'Patada de glúteo en polea', 'Glúteos', 'Polea', 2.5, ''],
  ['abd', 'Abductores en máquina', 'Glúteos', 'Máquina', 5, ''],
  ['pthru', 'Pull-through en polea', 'Glúteos', 'Polea', 5, ''],
  ['calfst', 'Gemelos de pie', 'Gemelos', 'Máquina', 5, ''],
  ['calfsit', 'Gemelos sentado', 'Gemelos', 'Máquina', 5, ''],
  ['calfp', 'Gemelos en prensa', 'Gemelos', 'Máquina', 5, ''],
  ['wheel', 'Rueda abdominal', 'Core', 'Peso corporal', 2.5, 'PC'],
  ['plank', 'Plancha', 'Core', 'Peso corporal', 2.5, 'PC, s'],
  ['legr', 'Elevación de piernas colgado', 'Core', 'Peso corporal', 2.5, 'PC'],
  ['ccrunch', 'Crunch en polea alta', 'Core', 'Polea', 5, ''],
  ['pallof', 'Pallof press', 'Core', 'Polea', 2.5, ''],
  ['deadbug', 'Dead bug', 'Core', 'Peso corporal', 2.5, 'PC'],
  ['box', 'Saltos al cajón', 'Potencia', 'Peso corporal', 0, 'PC'],
  ['broad', 'Salto horizontal', 'Potencia', 'Peso corporal', 0, 'PC'],
  ['vjump', 'Saltos verticales', 'Potencia', 'Peso corporal', 0, 'PC'],
  ['pushx', 'Flexiones explosivas', 'Potencia', 'Peso corporal', 0, 'PC'],
  ['kbs', 'Kettlebell swing', 'Potencia', 'Kettlebell', 4, ''],
  ['mball', 'Lanzamiento de balón medicinal', 'Potencia', 'Otro', 1, 'PC'],
  ['farm', 'Paseo del granjero', 'Cuerpo completo', 'Mancuerna', 2, 'm'],
  // The 12 added over the first 78.
  ['cmj', 'Salto con contramovimiento', 'Potencia', 'Peso corporal', 0, 'PC'],
  ['dbrdl', 'Peso muerto rumano con mancuernas', 'Cadena posterior', 'Mancuerna', 2, ''],
  ['curlst', 'Curl femoral de pie unilateral', 'Cadena posterior', 'Máquina', 2.5, 'unilateral'],
  ['dbcalf', 'Gemelos unilateral con mancuerna', 'Gemelos', 'Mancuerna', 2, 'unilateral'],
  ['pulln', 'Dominadas con agarre neutro', 'Espalda', 'Peso corporal', 2.5, 'PC'],
  ['sissy', 'Sissy squat asistida', 'Cuádriceps', 'Peso corporal', 2.5, 'PC'],
  ['kneer', 'Elevación de rodillas en paralelas', 'Core', 'Peso corporal', 2.5, 'PC'],
  ['negpull', 'Dominadas negativas', 'Espalda', 'Peso corporal', 2.5, 'PC'],
  ['mincl', 'Press inclinado en máquina', 'Pecho', 'Máquina', 5, ''],
  ['mlat', 'Elevaciones laterales en máquina', 'Hombros', 'Máquina', 2.5, ''],
  ['hold', 'Agarre estático en barra', 'Cuerpo completo', 'Barra', 2.5, 's'],
  ['hang', 'Suspensión en barra de dominadas', 'Cuerpo completo', 'Peso corporal', 2.5, 'PC, s'],
];

// Each exercise and its alternatives, first and second.
const ALTERNATIVES: [string, string, string][] = [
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

function expectedExercises() {
  return ORACLE.map(([id, name, group, equipment, increment, marks]) => {
    const flags = marks.split(', ');
    return {
      id,
      name,
      primaryGroup: GROUPS[group],
      secondaryGroups: [],
      equipment: EQUIPMENT_NAMES[equipment],
      increment,
      unit: flags.includes('s') ? 'seconds' : flags.includes('m') ? 'meters' : 'reps',
      bodyweight: flags.includes('PC'),
      fromFloor: flags.includes('suelo'),
      unilateral: flags.includes('unilateral'),
      isBase: true,
      archived: false,
      techniqueNote: id === 'negpull' ? '5 s de bajada' : '',
      videoUrl: null,
    };
  });
}

const first = CATALOG_RELEASES[0]!;

describe('the base catalog data', () => {
  it('has one release with version 1', () => {
    expect(CATALOG_RELEASES.map((release) => release.version)).toEqual([1]);
    expect(CATALOG_VERSION).toBe(1);
  });

  it('matches the oracle row by row', () => {
    expect(first.exercises).toEqual(expectedExercises());
  });

  it('has 90 exercises with unique ids, all base and not archived', () => {
    expect(first.exercises).toHaveLength(90);
    expect(new Set(first.exercises.map((e) => e.id)).size).toBe(90);
    expect(first.exercises.every((e) => e.isBase && !e.archived)).toBe(true);
  });

  it('counts the exercises by group', () => {
    const counts: Record<string, number> = {};
    for (const e of first.exercises) counts[e.primaryGroup] = (counts[e.primaryGroup] ?? 0) + 1;
    expect(counts).toEqual({
      chest: 12,
      back: 14,
      shoulders: 9,
      biceps: 5,
      triceps: 3,
      quads: 11,
      posterior: 10,
      glutes: 5,
      calves: 4,
      core: 7,
      power: 7,
      fullBody: 3,
    });
  });

  it('counts the exercises by mark', () => {
    const ids = (pick: (e: (typeof first.exercises)[number]) => boolean) =>
      first.exercises.filter(pick).map((e) => e.id);
    expect(ids((e) => e.bodyweight)).toHaveLength(21);
    expect(ids((e) => e.fromFloor)).toEqual(['pendlay', 'dl', 'sumo']);
    expect(ids((e) => e.unit === 'seconds')).toEqual(['plank', 'hold', 'hang']);
    expect(ids((e) => e.unit === 'meters')).toEqual(['farm']);
    expect(ids((e) => e.unilateral)).toEqual(['curlst', 'dbcalf']);
  });

  it('gives every exercise a valid row and a valid id that is not a number', () => {
    for (const e of first.exercises) {
      expect(exerciseRow.parse(e)).toEqual(e);
      expect(e.id).toMatch(/^[a-z][a-z0-9-]{0,39}$/);
      expect(Number.isNaN(Number(e.id))).toBe(true);
    }
  });
});

describe('the alternatives data', () => {
  it('matches the 46 pairs, in order', () => {
    expect(first.alternatives).toHaveLength(46);
    expect(first.alternatives).toEqual(
      ALTERNATIVES.flatMap(([exerciseId, a, b]) => [
        { exerciseId, alternativeId: a, position: 0 },
        { exerciseId, alternativeId: b, position: 1 },
      ]),
    );
  });

  it('points only at catalog exercises, never at itself', () => {
    const ids = new Set(first.exercises.map((e) => e.id));
    for (const pair of first.alternatives) {
      expect(ids.has(pair.exerciseId)).toBe(true);
      expect(ids.has(pair.alternativeId)).toBe(true);
      expect(pair.exerciseId).not.toBe(pair.alternativeId);
      expect(alternativeRow.parse(pair)).toEqual(pair);
    }
  });

  it('has no repeated pair and no repeated position', () => {
    const pairs = first.alternatives.map((p) => `${p.exerciseId}>${p.alternativeId}`);
    const positions = first.alternatives.map((p) => `${p.exerciseId}@${p.position}`);
    expect(new Set(pairs).size).toBe(46);
    expect(new Set(positions).size).toBe(46);
  });
});
