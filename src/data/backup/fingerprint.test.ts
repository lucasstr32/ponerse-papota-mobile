import { assert, property } from 'fast-check';

import { backupArb, minimalBackup } from '@/data/backup/backup.fixtures';
import { backupCounts, backupFingerprint } from '@/data/backup/fingerprint';

describe('backupFingerprint', () => {
  it('is 16 hex characters', () => {
    expect(backupFingerprint(minimalBackup())).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is deterministic', () => {
    expect(backupFingerprint(minimalBackup())).toBe(backupFingerprint(minimalBackup()));
  });

  it('ignores the export time', () => {
    const other = { ...minimalBackup(), exportedAt: '2027-01-01T00:00:00.000-03:00' };
    expect(backupFingerprint(other)).toBe(backupFingerprint(minimalBackup()));
  });

  it('changes when a field of a row changes', () => {
    assert(
      property(backupArb, (doc) => {
        const changed = {
          ...doc,
          exercises: doc.exercises.map((row, index) =>
            index === 0 ? { ...row, name: `${row.name}x` } : row,
          ),
        };
        expect(backupFingerprint(changed)).not.toBe(backupFingerprint(doc));
      }),
      { numRuns: 50 },
    );
  });
});

describe('backupCounts', () => {
  it('counts the rows of each table and the catalog version', () => {
    expect(backupCounts(minimalBackup())).toEqual({
      catalogVersion: 1,
      exercises: 1,
      alternatives: 0,
      programs: 1,
      blocks: 1,
      days: 1,
      slots: 1,
      goals: 1,
      sessions: 1,
      entries: 1,
      setLogs: 1,
      adjustments: 1,
    });
  });
});
