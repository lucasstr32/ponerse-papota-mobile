import { SQLiteSyncDialect, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { oneOf } from '@/data/schema-sql';

const sample = sqliteTable('sample', { c: text('c') });

describe('oneOf', () => {
  it('writes the values into the SQL with their quotes escaped', () => {
    const query = new SQLiteSyncDialect().sqlToQuery(oneOf(sample.c, ['a', "it's"]));
    expect(query.params).toEqual([]);
    expect(query.sql).toContain("IN ('a', 'it''s')");
  });
});
