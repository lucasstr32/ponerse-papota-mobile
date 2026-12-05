import { array, assert, constantFrom, oneof, property, string } from 'fast-check';

import {
  blockLines,
  copyName,
  planErrorText,
  planIssueText,
  weekdayName,
  weekdayOptions,
} from './plan';

import { dayInput, PlanEditError, type PlanEditErrorCode } from '@/data/plan/inputs';

describe('copyName', () => {
  it('adds the suffix to a short name', () => {
    expect(copyName('Pierna A')).toBe('Pierna A (copia)');
  });

  it('always fits a name, ends with the suffix, and is accepted as a day name', () => {
    assert(
      property(
        oneof(
          string({ unit: 'grapheme', minLength: 1, maxLength: 120, size: 'max' }),
          array(constantFrom('😀', 'a', 'é'), {
            minLength: 1,
            maxLength: 120,
            size: 'max',
          }).map((units) => units.join('')),
        ).filter((name) => name.trim() !== ''),
        (name) => {
          const input = Array.from(name.trim()).slice(0, 100).join('');
          const copy = copyName(input);
          expect(Array.from(copy)).toHaveLength(Math.min(Array.from(input).length, 92) + 8);
          expect(copy.isWellFormed()).toBe(true);
          expect(copy.endsWith(' (copia)')).toBe(true);
          expect(dayInput.safeParse({ name: copy, weekday: null }).success).toBe(true);
        },
      ),
    );
  });

  it('cuts by characters, not by UTF-16 units', () => {
    const copy = copyName('😀'.repeat(100));
    expect(Array.from(copy)).toHaveLength(100);
    expect(copy.startsWith('😀'.repeat(92))).toBe(true);
  });
});

describe('weekdayOptions', () => {
  it('lists no day and then Monday to Sunday with their full names', () => {
    const options = weekdayOptions();
    expect(options.map((option) => option.value)).toEqual([null, 1, 2, 3, 4, 5, 6, 7]);
    expect(options[0]).toMatchObject({ label: 'Sin día' });
    expect(options[1]).toMatchObject({ label: 'Lun', accessibilityLabel: 'Lunes' });
    expect(options[7]).toMatchObject({ label: 'Dom', accessibilityLabel: 'Domingo' });
  });
});

describe('planIssueText', () => {
  it('names the week whose RIR is empty', () => {
    expect(planIssueText({ path: ['rirByWeek', 1], code: 'too_small' })).toBe(
      'Escribí el RIR de la semana 2.',
    );
  });

  it('gives the limit of a RIR', () => {
    expect(planIssueText({ path: ['rirByWeek', 0], code: 'too_big' })).toBe('Hasta 40 caracteres.');
  });

  it('asks for a name, and gives the generic text to the rest', () => {
    expect(planIssueText({ path: ['name'], code: 'too_small' })).toBe('Escribí un nombre.');
    expect(planIssueText({ path: ['weeks'], code: 'too_big' })).toBe(
      'No se pudo guardar. Probá de nuevo.',
    );
  });
});

describe('planErrorText', () => {
  const expected = {
    notFound: 'Esa rutina ya no existe.',
    invalid: 'No se pudo guardar. Probá de nuevo.',
    tooManyDays: 'La rutina ya tiene el máximo de 30 días.',
    tooManySlots: 'La copia pasaría el máximo de 300 ejercicios de la rutina.',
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
