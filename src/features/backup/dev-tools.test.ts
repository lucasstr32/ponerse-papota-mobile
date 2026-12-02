import { exportBackup } from '@/data/backup/export';
import { backupFingerprint } from '@/data/backup/fingerprint';
import { parseBackup, serializeBackup } from '@/data/backup/format';
import { replaceAll } from '@/data/backup/import';
import { wipeAllData } from '@/data/backup/wipe';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { loadDevSample, probeRollback } from '@/features/backup/dev-tools';

const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;
let counter: number;

function newId(): string {
  counter += 1;
  return `id${String(counter).padStart(6, '0')}`;
}

beforeEach(async () => {
  counter = 0;
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function snapshot() {
  return exportBackup(testDb.db, { now: NOW });
}

describe('loadDevSample', () => {
  it('loads a program, its sessions and a custom exercise with awkward text', () => {
    loadDevSample(testDb.db, { now: NOW, newId });
    const doc = snapshot();
    expect(doc.programs).toHaveLength(1);
    expect(doc.days).toHaveLength(4);
    expect(doc.slots).toHaveLength(28);
    expect(doc.sessions).toHaveLength(6);
    expect(new Set(doc.sessions.map((row) => row.createdAt)).size).toBe(6);
    expect(doc.sessions.filter((row) => row.createdAt.endsWith('+05:30'))).toHaveLength(1);
    expect(doc.adjustments).toHaveLength(1);
    const custom = doc.exercises.filter((row) => !row.isBase);
    expect(custom).toHaveLength(1);
    expect(custom[0]!.name).toBe('Press "raro" \\ ñ 💪');
    expect(custom[0]!.techniqueNote).toContain('\n');
    expect(doc.entries.length).toBeGreaterThan(6);
    expect(doc.setLogs.length).toBeGreaterThan(doc.entries.length);
  });

  it('gives a backup that the parser accepts', () => {
    loadDevSample(testDb.db, { now: NOW, newId });
    const result = parseBackup(serializeBackup(snapshot()));
    if (!result.ok) throw new Error(result.issues.join('\n'));
  });

  it('can be loaded twice, because it erases first', () => {
    loadDevSample(testDb.db, { now: NOW, newId });
    loadDevSample(testDb.db, { now: NOW, newId });
    const doc = snapshot();
    expect(doc.sessions).toHaveLength(6);
    expect(doc.programs).toHaveLength(1);
    expect(doc.exercises.filter((row) => !row.isBase)).toHaveLength(1);
  });

  it('survives an export, a wipe and an import with the same fingerprint and the same rows', () => {
    loadDevSample(testDb.db, { now: NOW, newId });
    const fingerprint = backupFingerprint(snapshot());
    const dump = dumpTables(testDb.sqlite);
    const text = serializeBackup(snapshot());

    wipeAllData(testDb.db);
    expect(backupFingerprint(snapshot())).not.toBe(fingerprint);

    const result = parseBackup(text);
    if (!result.ok) throw new Error(result.issues.join('\n'));
    replaceAll(testDb.db, result.backup);
    expect(backupFingerprint(snapshot())).toBe(fingerprint);
    expect(dumpTables(testDb.sqlite)).toEqual(dump);
  });

  it('loads a long history within the time of a test', () => {
    const started = Date.now();
    loadDevSample(testDb.db, { now: NOW, newId, sessions: 100 });
    expect(snapshot().sessions).toHaveLength(100);
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe('probeRollback', () => {
  it('shows that a failed replace and a failed wipe change nothing', () => {
    loadDevSample(testDb.db, { now: NOW, newId });
    const dump = dumpTables(testDb.sqlite);
    expect(probeRollback(testDb.db, NOW)).toEqual({
      replaceRolledBack: true,
      wipeRolledBack: true,
    });
    expect(dumpTables(testDb.sqlite)).toEqual(dump);
  });
});
