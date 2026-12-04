import { blockLines, weekdayName } from './plan';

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
