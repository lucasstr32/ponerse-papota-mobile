import { databaseDiagnostics } from '@/data/diagnostics';
import migrations from '@/data/migrations/migrations';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
});

afterEach(() => {
  testDb.close();
});

function count(table: string): number {
  return Number(testDb.sqlite.exec(`SELECT count(*) FROM ${table}`)[0]?.values[0]?.[0]);
}

describe('databaseDiagnostics', () => {
  it('reports a healthy database', () => {
    const report = databaseDiagnostics(testDb.db);
    expect(report.sqliteVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect({ ...report, sqliteVersion: '' }).toEqual({
      sqliteVersion: '',
      foreignKeys: true,
      migrations: migrations.journal.entries.length,
      exercises: 90,
      alternatives: 46,
      instantOrder: true,
      catalogCheck: true,
      logCheck: true,
    });
  });

  it('changes nothing and can run again', () => {
    const tables = ['exercises', 'alternatives', 'set_logs', 'app_meta'];
    const before = tables.map(count);
    const first = databaseDiagnostics(testDb.db);
    expect(tables.map(count)).toEqual(before);
    expect(databaseDiagnostics(testDb.db)).toEqual(first);
    // No savepoint is left open: a transaction can still start.
    testDb.sqlite.run('BEGIN');
    testDb.sqlite.run('ROLLBACK');
  });

  it('reports foreign keys off when they are off', () => {
    testDb.sqlite.run('PRAGMA foreign_keys = OFF');
    expect(databaseDiagnostics(testDb.db).foreignKeys).toBe(false);
  });

  it('reports a check that does not fire', () => {
    testDb.sqlite.run('DROP TABLE set_logs');
    testDb.sqlite.run(
      'CREATE TABLE set_logs (id text PRIMARY KEY, entry_id text, position integer, type text, target_reps text, rir integer)',
    );
    expect(databaseDiagnostics(testDb.db).logCheck).toBe(false);
  });
});
