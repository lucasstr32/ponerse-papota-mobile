import { blockLines, planErrorText, weekdayName } from './plan';

import { PlanEditError, type PlanEditErrorCode } from '@/data/plan/inputs';

describe('planErrorText', () => {
  const expected = {
    notFound: 'Esa rutina ya no existe.',
    invalid: 'No se pudo guardar. Probá de nuevo.',
    tooManyDays: 'No se pudo guardar. Probá de nuevo.',
    tooManySlots: 'No se pudo guardar. Probá de nuevo.',
    exerciseUnavailable: 'No se pudo guardar. Probá de nuevo.',
  } satisfies Record<PlanEditErrorCode, string>;

  it.each(Object.entries(expected))('tells about %s', (code, text) => {
    expect(planErrorText(new PlanEditError(code as PlanEditErrorCode))).toBe(text);
  });

  it('asks for a name when it is empty', () => {
    const error = new PlanEditError('invalid', [{ path: ['name'], code: 'too_small' }]);
    expect(planErrorText(error)).toBe('Escribí un nombre.');
  });

  it('gives the limit when the name is too long', () => {
    const error = new PlanEditError('invalid', [{ path: ['name'], code: 'too_big' }]);
    expect(planErrorText(error)).toBe('Hasta 100 caracteres.');
  });

  it('gives the generic text to anything else', () => {
    expect(planErrorText(new Error('boom'))).toBe('No se pudo guardar. Probá de nuevo.');
  });
});

describe('weekdayName', () => {
  it('names Monday to Sunday for 1 to 7', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(weekdayName)).toEqual([
      'Lunes',
      'Martes',
      'Miércoles',
      'Jueves',
      'Viernes',
      'Sábado',
      'Domingo',
    ]);
  });

  it('says there is no day for null', () => {
    expect(weekdayName(null)).toBe('Sin día');
  });
});

describe('blockLines', () => {
  const block = { weeks: 4, deloadWeek: 3, rirByWeek: ['3', '2', '1–2', 'control'] };

  it('counts the deload week from 1', () => {
    expect(blockLines(block).deload).toBe('Descarga en la semana 4');
  });

  it('says there is no deload week', () => {
    expect(blockLines({ ...block, deloadWeek: null }).deload).toBe('Sin semana de descarga');
  });

  it('lists the weeks and the RIR of each one', () => {
    expect(blockLines(block).weeks).toBe('Semanas: 4');
    expect(blockLines(block).rir).toBe('RIR por semana: 3 · 2 · 1–2 · control');
  });
});
