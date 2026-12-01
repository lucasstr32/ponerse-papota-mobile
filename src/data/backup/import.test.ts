import { assert, asyncProperty } from 'fast-check';

import {
  backupArb,
  minimalBackup,
  sortedLikeExport,
  validated,
} from '@/data/backup/backup.fixtures';
import { exportBackup } from '@/data/backup/export';
import type { BackupDocument, ValidBackup } from '@/data/backup/format';
import { mergeSessions, previewImport, replaceAll } from '@/data/backup/import';
import type { CatalogRelease } from '@/data/seed/catalog';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';

const NOW = new Date('2026-12-01T12:00:00.000Z');

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function exported() {
  const { exportedAt: _exportedAt, ...rest } = exportBackup(testDb.db, { now: NOW });
  return rest;
}

describe('replaceAll', () => {
  it('leaves the database equal to any valid backup', async () => {
    await assert(
      asyncProperty(backupArb, async (doc) => {
        const backup = validated(doc);
        replaceAll(testDb.db, backup);
        expect(exported()).toEqual(sortedLikeExport(doc));
      }),
      { numRuns: 25 },
    );
  });

  it('seeds the catalog when the backup is older than it', () => {
    const doc = { ...minimalBackup(), catalogVersion: 0 };
    replaceAll(testDb.db, validated(doc));
    const result = exported();
    expect(result.catalogVersion).toBe(1);
    expect(result.exercises).toHaveLength(91);
    expect(result.alternatives).toHaveLength(46);
    expect(result.exercises.some((row) => row.id === 'own-press')).toBe(true);
  });

  it('adds only the releases newer than the backup', () => {
    const release: CatalogRelease = {
      version: 2,
      exercises: [{ ...minimalBackup().exercises[0]!, id: 'new-base', isBase: true }],
      alternatives: [],
    };
    const doc = minimalBackup();
    replaceAll(testDb.db, validated(doc), [release]);
    const result = exported();
    expect(result.catalogVersion).toBe(2);
    expect(result.exercises.map((row) => row.id).sort()).toEqual(['new-base', 'own-press']);
  });

  it('replaces the active program of the database without a clash', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const other = minimalBackup();
    other.programs[0] = { ...other.programs[0]!, id: 'p-other' };
    other.blocks[0] = { ...other.blocks[0]!, programId: 'p-other' };
    other.days[0] = { ...other.days[0]!, programId: 'p-other' };
    replaceAll(testDb.db, validated(other));
    expect(exported().programs.map((row) => row.id)).toEqual(['p-other']);
  });

  it('is atomic: a row the database refuses leaves everything as it was', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = dumpTables(testDb.sqlite);

    const brokenReference = minimalBackup();
    brokenReference.entries[0] = { ...brokenReference.entries[0]!, exerciseId: 'ghost' };
    expect(() => replaceAll(testDb.db, brokenReference as unknown as ValidBackup)).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);

    const brokenLastRow = minimalBackup();
    brokenLastRow.adjustments[0] = { ...brokenLastRow.adjustments[0]!, rule: 'sideways' as 'up' };
    expect(() => replaceAll(testDb.db, brokenLastRow as unknown as ValidBackup)).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('is atomic when a release is corrupt', () => {
    const before = dumpTables(testDb.sqlite);
    const corrupt: CatalogRelease = {
      version: 5,
      exercises: [],
      alternatives: [{ exerciseId: 'ghost', alternativeId: 'ghost2', position: 0 }],
    };
    expect(() => replaceAll(testDb.db, validated(minimalBackup()), [corrupt])).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});

/** The backup with its own entry, set and adjustment ids, so it does not clash with another one. */
function withOwnLogIds(doc: BackupDocument): BackupDocument {
  return {
    ...doc,
    entries: doc.entries.map((row) => ({ ...row, id: `x-${row.id}` })),
    setLogs: doc.setLogs.map((row) => ({ ...row, id: `x-${row.id}`, entryId: `x-${row.entryId}` })),
    adjustments: doc.adjustments.map((row) => ({ ...row, id: `x-${row.id}` })),
  };
}

/** Another session of the minimal backup: new ids and a new instant. */
function secondSession(): BackupDocument {
  const doc = minimalBackup();
  doc.sessions[0] = {
    ...doc.sessions[0]!,
    id: 'se2',
    createdAt: '2026-11-29T10:00:00.000-03:00',
  };
  doc.entries[0] = { ...doc.entries[0]!, id: 'en2', sessionId: 'se2' };
  doc.setLogs[0] = { ...doc.setLogs[0]!, id: 'st2', entryId: 'en2' };
  doc.adjustments[0] = { ...doc.adjustments[0]!, id: 'a2', sessionId: 'se2' };
  return doc;
}

describe('mergeSessions', () => {
  it('adds all the sessions to a database without any, with the exercises they use', () => {
    const result = mergeSessions(testDb.db, validated(minimalBackup()));
    expect(result).toEqual({ added: 1, skipped: 0, exercisesAdded: 1 });
    const after = exported();
    expect(after.sessions).toHaveLength(1);
    expect(after.entries).toHaveLength(1);
    expect(after.setLogs).toHaveLength(1);
    expect(after.adjustments).toHaveLength(1);
    expect(after.exercises).toHaveLength(91);
  });

  it('adds nothing the second time and changes nothing', () => {
    const backup = validated(minimalBackup());
    mergeSessions(testDb.db, backup);
    const before = dumpTables(testDb.sqlite);
    expect(mergeSessions(testDb.db, backup)).toEqual({ added: 0, skipped: 1, exercisesAdded: 0 });
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('keeps the local session when the id is the same and the content differs', () => {
    mergeSessions(testDb.db, validated(minimalBackup()));
    const other = minimalBackup();
    other.sessions[0] = {
      ...other.sessions[0]!,
      note: 'from the file',
      createdAt: '2026-12-31T10:00:00.000-03:00',
    };
    const result = mergeSessions(testDb.db, validated(other));
    expect(result.added).toBe(0);
    expect(exported().sessions[0]!.note).toBe('');
  });

  it('skips a session that has the same instant under another offset', () => {
    mergeSessions(testDb.db, validated(minimalBackup()));
    const other = secondSession();
    other.sessions[0] = { ...other.sessions[0]!, createdAt: '2026-11-28T13:00:00.000+00:00' };
    const before = dumpTables(testDb.sqlite);
    expect(mergeSessions(testDb.db, validated(other))).toEqual({
      added: 0,
      skipped: 1,
      exercisesAdded: 0,
    });
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('adds an exercise that only the file has and keeps a local one with the same id', () => {
    const local = minimalBackup();
    local.exercises[0] = { ...local.exercises[0]!, name: 'Nombre local' };
    local.sessions = [];
    local.entries = [];
    local.setLogs = [];
    local.adjustments = [];
    replaceAll(testDb.db, validated(local));

    const incoming = secondSession();
    incoming.exercises.push({
      ...incoming.exercises[0]!,
      id: 'only-in-file',
      name: 'Solo archivo',
    });
    incoming.entries[0] = { ...incoming.entries[0]!, exerciseId: 'only-in-file' };
    expect(mergeSessions(testDb.db, validated(incoming))).toEqual({
      added: 1,
      skipped: 0,
      exercisesAdded: 1,
    });
    const names = new Map(exported().exercises.map((row) => [row.id, row.name]));
    expect(names.get('own-press')).toBe('Nombre local');
    expect(names.get('only-in-file')).toBe('Solo archivo');
  });

  it('does not touch the plan, the goals or app_meta', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const incoming = secondSession();
    incoming.programs[0] = { ...incoming.programs[0]!, name: 'Otro nombre', active: false };
    incoming.goals[0] = { ...incoming.goals[0]!, kg: 150 };
    incoming.slots[0] = { ...incoming.slots[0]!, sets: 5 };
    const before = dumpTables(testDb.sqlite);
    expect(mergeSessions(testDb.db, validated(incoming)).added).toBe(1);
    const after = dumpTables(testDb.sqlite);
    for (const table of [
      'programs',
      'blocks',
      'days',
      'slots',
      'goals',
      'alternatives',
      'app_meta',
      'exercises',
    ]) {
      expect(after[table]).toEqual(before[table]);
    }
    expect(after['sessions']).toHaveLength(2);
  });

  it('is atomic: a row the database refuses leaves everything as it was', () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = dumpTables(testDb.sqlite);
    const incoming = secondSession();
    incoming.exercises.push({ ...incoming.exercises[0]!, id: 'only-in-file' });
    incoming.entries[0] = { ...incoming.entries[0]!, exerciseId: 'only-in-file' };
    incoming.setLogs[0] = { ...incoming.setLogs[0]!, rir: 6 };
    expect(() => mergeSessions(testDb.db, incoming as unknown as ValidBackup)).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it.each([
    [
      'entry',
      (doc: BackupDocument) => {
        doc.entries[0] = { ...doc.entries[0]!, id: 'en1' };
        doc.setLogs[0] = { ...doc.setLogs[0]!, entryId: 'en1' };
      },
    ],
    [
      'set',
      (doc: BackupDocument) => {
        doc.setLogs[0] = { ...doc.setLogs[0]!, id: 'st1' };
      },
    ],
    [
      'adjustment',
      (doc: BackupDocument) => {
        doc.adjustments[0] = { ...doc.adjustments[0]!, id: 'a1' };
      },
    ],
  ])('writes nothing when a %s id of another session already exists', (_name, clash) => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = dumpTables(testDb.sqlite);
    const incoming = secondSession();
    clash(incoming);
    expect(() => mergeSessions(testDb.db, validated(incoming))).toThrow();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('gives the numbers the preview announced, and previewing writes nothing', async () => {
    await assert(
      asyncProperty(backupArb, backupArb, async (localDoc, incomingDoc) => {
        replaceAll(testDb.db, validated(localDoc));
        const incoming = validated(withOwnLogIds(incomingDoc));
        const before = dumpTables(testDb.sqlite);
        const preview = previewImport(testDb.db, incoming);
        expect(dumpTables(testDb.sqlite)).toEqual(before);
        const result = mergeSessions(testDb.db, incoming);
        expect(preview.merge).toEqual({
          sessionsToAdd: result.added,
          sessionsSkipped: result.skipped,
          exercisesToAdd: result.exercisesAdded,
        });
        expect(result.added + result.skipped).toBe(incoming.sessions.length);
      }),
      { numRuns: 25 },
    );
  });
});

describe('previewImport', () => {
  it('summarizes the backup', () => {
    const doc = minimalBackup();
    doc.sessions.push({
      ...doc.sessions[0]!,
      id: 'se0',
      createdAt: '2026-10-01T10:00:00.000-03:00',
      date: '2026-10-01T10:00:00.000-03:00',
    });
    const preview = previewImport(testDb.db, validated(doc));
    expect(preview.summary).toEqual({
      exportedAt: '2026-12-01T09:00:00.000-03:00',
      exercises: { total: 1, custom: 1 },
      programs: { total: 1, activeName: 'Programa' },
      sessions: {
        total: 2,
        first: '2026-10-01T10:00:00.000-03:00',
        last: '2026-11-28T10:00:00.000-03:00',
      },
      goals: 1,
      adjustments: 1,
    });
    expect(preview.merge).toEqual({ sessionsToAdd: 2, sessionsSkipped: 0, exercisesToAdd: 1 });
  });

  it('has no dates and no active program for an empty backup', () => {
    const doc = minimalBackup();
    doc.sessions = [];
    doc.entries = [];
    doc.setLogs = [];
    doc.adjustments = [];
    doc.programs[0] = { ...doc.programs[0]!, active: false };
    const { summary } = previewImport(testDb.db, validated(doc));
    expect(summary.sessions).toEqual({ total: 0, first: null, last: null });
    expect(summary.programs.activeName).toBeNull();
  });
});
