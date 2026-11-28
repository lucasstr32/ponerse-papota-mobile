import {
  bundleUpTo,
  createTestDatabase,
  type MigrationBundle,
  type TestDatabase,
} from '@/data/test-db.fixtures';

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase();
});

afterEach(() => {
  testDb.close();
});

it('turns foreign keys on', () => {
  const result = testDb.sqlite.exec('PRAGMA foreign_keys');
  expect(result[0]?.values[0]?.[0]).toBe(1);
});

it('runs queries', () => {
  const result = testDb.sqlite.exec('select 1');
  expect(result[0]?.values[0]?.[0]).toBe(1);
});

describe('bundleUpTo', () => {
  const e0 = { idx: 0, when: 1, tag: '0000_first', breakpoints: true };
  const e1 = { idx: 1, when: 2, tag: '0001_second', breakpoints: true };
  const fake: MigrationBundle = {
    journal: { entries: [e0, e1] },
    migrations: { m0000: 'SELECT 1;' },
  };

  it('throws when the bundle lacks a migration of the cut', () => {
    expect(() => bundleUpTo(2, fake)).toThrow('no migration m0001');
  });

  it('cuts the journal and keeps the migrations of the cut', () => {
    expect(bundleUpTo(1, fake)).toEqual({
      journal: { entries: [e0] },
      migrations: { m0000: 'SELECT 1;' },
    });
  });
});
