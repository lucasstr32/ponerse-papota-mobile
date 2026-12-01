import { getTableName } from 'drizzle-orm';

import { TABLES_PARENT_FIRST } from '@/data/backup/tables';
import { createTestDatabase, DUMP_ORDER, type TestDatabase } from '@/data/test-db.fixtures';

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase();
});

afterEach(() => {
  testDb.close();
});

function actualTables(): string[] {
  const result = testDb.sqlite.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name",
  );
  return (result[0]?.values ?? []).map((row) => String(row[0])).sort();
}

it('lists every table of the database parents first, plus app_meta', () => {
  const listed = [...TABLES_PARENT_FIRST.map((table) => getTableName(table)), 'app_meta'].sort();
  expect(listed).toEqual(actualTables());
});

it('dumps every table of the database', () => {
  expect(Object.keys(DUMP_ORDER).sort()).toEqual(actualTables());
});
