import { createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';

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
