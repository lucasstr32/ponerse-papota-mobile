import { minimalBackup, validated } from '@/data/backup/backup.fixtures';
import { previewImport } from '@/data/backup/import';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import {
  formatLocalDate,
  formatLocalDateTime,
  importErrorText,
  mergeLines,
  mergeResultText,
  previewLines,
} from '@/i18n/backup';

const CODES = [
  'tooLarge',
  'notJson',
  'notABackup',
  'newerVersion',
  'invalid',
  'readFailed',
] as const;

describe('importErrorText', () => {
  it('ends every error by saying the data did not change', () => {
    for (const code of CODES) expect(importErrorText(code)).toMatch(/ Tus datos no cambiaron\.$/);
  });

  it('gives a different text to every code, except the two that share one', () => {
    const texts = CODES.filter((code) => code !== 'invalid').map(importErrorText);
    expect(new Set(texts).size).toBe(texts.length);
    expect(importErrorText('invalid')).toBe(importErrorText('notJson'));
  });

  it('tells a newer version to update the app', () => {
    expect(importErrorText('newerVersion')).toContain('versión más nueva');
  });
});

describe('dates', () => {
  it('shows the date written in the text, without changing the zone', () => {
    expect(formatLocalDate('2026-11-28T23:30:00.000-03:00')).toBe('28/11/2026');
    expect(formatLocalDate('2026-11-29T00:10:00.000+05:30')).toBe('29/11/2026');
    expect(formatLocalDateTime('2026-11-29T00:10:00.000+05:30')).toBe('29/11/2026 00:10');
    expect(formatLocalDateTime('2026-12-01T09:00:00.000-03:00')).toBe('01/12/2026 09:00');
  });
});

describe('previewLines and mergeLines', () => {
  let testDb: TestDatabase;

  beforeEach(async () => {
    testDb = await createTestDatabase({ migrate: false });
    await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  });

  afterEach(() => {
    testDb.close();
  });

  it('lists what the backup holds', () => {
    const preview = previewImport(testDb.db, validated(minimalBackup()));
    expect(previewLines(preview)).toEqual([
      'Copia del 01/12/2026 09:00',
      'Ejercicios: 1 (1 propios)',
      'Programas: 1',
      'Programa activo: Programa',
      'Sesiones: 1',
      'Desde 28/11/2026 hasta 28/11/2026',
      'Objetivos: 1',
      'Ajustes: 1',
    ]);
    expect(mergeLines(preview)).toEqual([
      'Sesiones nuevas: 1',
      'Ya las tenés: 0',
      'Ejercicios nuevos: 1',
    ]);
  });

  it('leaves out the active program and the dates when there are none', () => {
    const doc = minimalBackup();
    doc.sessions = [];
    doc.entries = [];
    doc.setLogs = [];
    doc.adjustments = [];
    doc.programs[0] = { ...doc.programs[0]!, active: false };
    const lines = previewLines(previewImport(testDb.db, validated(doc)));
    expect(lines).toEqual([
      'Copia del 01/12/2026 09:00',
      'Ejercicios: 1 (1 propios)',
      'Programas: 1',
      'Sesiones: 0',
      'Objetivos: 1',
      'Ajustes: 0',
    ]);
  });
});

describe('mergeResultText', () => {
  it('gives the three numbers', () => {
    expect(mergeResultText({ added: 2, skipped: 1, exercisesAdded: 0 })).toBe(
      'Fusión lista. Sesiones nuevas: 2. Ya las tenías: 1. Ejercicios nuevos: 0.',
    );
  });
});
