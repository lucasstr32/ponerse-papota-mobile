import { assert, asyncProperty, integer, property } from 'fast-check';
import { eq } from 'drizzle-orm';

import { backupArb, minimalBackup, validated } from '@/data/backup/backup.fixtures';
import { exportBackup } from '@/data/backup/export';
import { parseBackup, serializeBackup } from '@/data/backup/format';
import { replaceAll } from '@/data/backup/import';
import { insertLog } from '@/data/backup/roundtrip.fixtures';
import { wipeAllData } from '@/data/backup/wipe';
import { exercises } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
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

/** The starter program, two sessions with different offsets, an adjustment and edited exercises. */
function populate(): void {
  let next = 0;
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `id${next++}` });
  const doc = minimalBackup();
  testDb.db.insert(exercises).values(doc.exercises).run();
  testDb.db.update(exercises).set({ archived: true }).where(eq(exercises.id, 'curl')).run();
  testDb.db.update(exercises).set({ increment: 1.25 }).where(eq(exercises.id, 'bp')).run();
  const second = {
    ...doc.sessions[0]!,
    id: 'se2',
    createdAt: '2026-11-29T18:30:00.000+05:30',
    date: '2026-11-29T18:30:00.000+05:30',
  };
  insertLog(testDb.db, {
    ...doc,
    programs: [],
    blocks: [],
    days: [],
    slots: [],
    goals: [],
    sessions: [doc.sessions[0]!, second],
  });
}

describe('round-trip of a full backup', () => {
  it('leaves every table identical after export, wipe and import', () => {
    populate();
    const before = dumpTables(testDb.sqlite);
    expect(before['sessions']).toHaveLength(2);
    const text = serializeBackup(exportBackup(testDb.db, { now: NOW }));

    wipeAllData(testDb.db);
    expect(dumpTables(testDb.sqlite)).not.toEqual(before);

    const result = parseBackup(text);
    if (!result.ok) throw new Error(result.issues.join('\n'));
    replaceAll(testDb.db, result.backup);
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('holds for any valid backup', async () => {
    await assert(
      asyncProperty(backupArb, async (doc) => {
        replaceAll(testDb.db, validated(doc));
        const before = dumpTables(testDb.sqlite);
        const text = serializeBackup(exportBackup(testDb.db, { now: NOW }));
        wipeAllData(testDb.db);
        replaceAll(testDb.db, validated(JSON.parse(text)));
        expect(dumpTables(testDb.sqlite)).toEqual(before);
      }),
      { numRuns: 25 },
    );
  });
});

describe('an invalid file changes nothing', () => {
  /** What the caller does: restore only if the file passes. */
  function restoreIfValid(text: string): boolean {
    const result = parseBackup(text);
    if (!result.ok) return false;
    replaceAll(testDb.db, result.backup);
    return true;
  }

  function mutate(change: (doc: Record<string, unknown[] & Record<string, unknown>>) => void) {
    return (text: string): string => {
      const doc = JSON.parse(text) as Record<string, unknown[] & Record<string, unknown>>;
      change(doc);
      return JSON.stringify(doc);
    };
  }

  const MUTATIONS: [string, (text: string) => string][] = [
    [
      'a changed type',
      mutate((doc) => ((doc['sessions']![0] as Record<string, unknown>)['finished'] = 'yes')),
    ],
    [
      'a broken reference',
      mutate((doc) => ((doc['entries']![0] as Record<string, unknown>)['sessionId'] = 'ghost')),
    ],
    ['a repeated id', mutate((doc) => doc['exercises']!.push(doc['exercises']![0]))],
    ['a newer version', mutate((doc) => ((doc as Record<string, unknown>)['version'] = 2))],
    [
      'another format',
      mutate((doc) => ((doc as Record<string, unknown>)['format'] = 'gymtracker-routine')),
    ],
  ];

  it.each(MUTATIONS)('rejects %s and leaves the data as it was', (_name, change) => {
    populate();
    const before = dumpTables(testDb.sqlite);
    const text = serializeBackup(exportBackup(testDb.db, { now: NOW }));
    expect(parseBackup(text).ok).toBe(true);

    expect(restoreIfValid(change(text))).toBe(false);
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('rejects a file cut at any point and leaves the data as it was', () => {
    populate();
    const before = dumpTables(testDb.sqlite);
    const text = serializeBackup(exportBackup(testDb.db, { now: NOW }));
    assert(
      property(integer({ min: 0, max: text.length - 1 }), (cut) => {
        expect(restoreIfValid(text.slice(0, cut))).toBe(false);
      }),
      { numRuns: 100 },
    );
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});
