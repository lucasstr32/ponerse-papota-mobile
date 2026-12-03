import type { RoutinePreview, StartWeight } from '@/data/routine/import';
import {
  parseStartKg,
  routineErrorText,
  routineSummaryLines,
  startWeightLabel,
  type RoutineErrorCode,
} from '@/i18n/routine';

const CODES = [
  'tooLarge',
  'notJson',
  'notARoutine',
  'isBackup',
  'newerVersion',
  'invalid',
  'unknownExercise',
  'readFailed',
  'failed',
] as const satisfies readonly RoutineErrorCode[];

function preview(over: Partial<RoutinePreview> = {}): RoutinePreview {
  return {
    programName: 'Torso / Pierna',
    days: 4,
    slots: 29,
    weights: false,
    activeProgramName: null,
    exercises: {
      newCustom: [],
      reusedCustom: [],
      renamedCustom: [],
      restoredBase: [],
      unknown: [],
    },
    slotExercises: [],
    startWeights: [],
    ...over,
  };
}

describe('routineErrorText', () => {
  it('ends every error by saying the data did not change', () => {
    for (const code of CODES) expect(routineErrorText(code)).toMatch(/ Tus datos no cambiaron\.$/);
  });

  it('gives a different text to every code, except the two that share one', () => {
    const texts = CODES.filter((code) => code !== 'invalid').map(routineErrorText);
    expect(new Set(texts).size).toBe(texts.length);
    expect(routineErrorText('invalid')).toBe(routineErrorText('notJson'));
  });

  it('says what is wrong in each case', () => {
    expect(routineErrorText('tooLarge')).toContain('1 MB');
    expect(routineErrorText('isBackup')).toContain('copia de seguridad');
    expect(routineErrorText('isBackup')).toContain('Copias de seguridad');
    expect(routineErrorText('notARoutine')).toContain('no es una rutina de Gym Tracker');
    expect(routineErrorText('newerVersion')).toContain('versión más nueva');
    expect(routineErrorText('unknownExercise')).toContain('Actualizala');
  });
});

describe('routineSummaryLines', () => {
  it('lists the facts of a routine without weights', () => {
    expect(routineSummaryLines(preview())).toEqual([
      'Rutina: Torso / Pierna',
      'Días: 4',
      'Ejercicios: 29',
      'No trae pesos: cargá los tuyos.',
    ]);
  });

  it('lists the exercises that are added, reused or restored, and the weights', () => {
    const lines = routineSummaryLines(
      preview({
        weights: true,
        exercises: {
          newCustom: ['Prensa'],
          reusedCustom: ['Remo'],
          renamedCustom: ['Curl'],
          restoredBase: ['Sentadilla', 'Peso muerto'],
          unknown: [],
        },
      }),
    );
    expect(lines).toEqual([
      'Rutina: Torso / Pierna',
      'Días: 4',
      'Ejercicios: 29',
      'Ejercicios propios nuevos: 2',
      'Ejercicios propios que ya tenés: 1',
      'Ejercicios del catálogo que se recuperan: 2',
      'Trae los pesos del autor: podés cambiarlos.',
    ]);
  });
});

describe('startWeightLabel', () => {
  it('names the exercise and the day', () => {
    const item: StartWeight = {
      slot: 0,
      day: 'Pierna A',
      exercise: 'Sentadilla',
      mode: 'wave',
      required: true,
      suggestedKg: null,
    };
    expect(startWeightLabel(item)).toBe('Peso de partida de Sentadilla, Pierna A, en kg');
  });
});

describe('parseStartKg', () => {
  it('accepts a comma or a point', () => {
    expect(parseStartKg('62,5')).toEqual({ ok: true, kg: 62.5 });
    expect(parseStartKg(' 62.5 ')).toEqual({ ok: true, kg: 62.5 });
    expect(parseStartKg('80')).toEqual({ ok: true, kg: 80 });
  });

  it('takes an empty text as no weight', () => {
    expect(parseStartKg('')).toEqual({ ok: true, kg: null });
    expect(parseStartKg('   ')).toEqual({ ok: true, kg: null });
  });

  it.each(['abc', '1000,5', '1,234', '--5', '5 kg', '-201'])('refuses %p', (text) => {
    expect(parseStartKg(text)).toEqual({ ok: false });
  });
});
