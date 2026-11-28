import { sql } from 'drizzle-orm';
import { SQLiteSyncDialect, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { oneOf, ref } from '@/data/schema-sql';

const sample = sqliteTable('sample', { c: text('c') });

describe('ref', () => {
  it('writes the bare column name without parameters', () => {
    const query = new SQLiteSyncDialect().sqlToQuery(sql`${ref(sample.c)}`);
    expect(query.sql).toBe('"c"');
    expect(query.params).toEqual([]);
  });
});

describe('oneOf', () => {
  it('writes the values into the SQL with their quotes escaped', () => {
    const query = new SQLiteSyncDialect().sqlToQuery(oneOf(sample.c, ['a', "it's"]));
    expect(query.params).toEqual([]);
    expect(query.sql).toContain("IN ('a', 'it''s')");
  });
});
