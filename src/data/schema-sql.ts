import { sql, type Name, type SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

// Only relative imports here: drizzle-kit loads this file and does not resolve the `@/` alias.

/**
 * A column written by its bare name, `"col"`. Used in CHECK constraints and partial index
 * filters, where drizzle would otherwise write `"table"."col"` and drizzle-kit would have to
 * rewrite the table name when it recreates the table.
 */
export function ref(column: AnySQLiteColumn): Name {
  return sql.identifier(column.name);
}

/** `column IN ('a', 'b')` with the values written into the SQL and their quotes escaped. */
export function oneOf(column: AnySQLiteColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${ref(column)} IN (${sql.raw(list)})`;
}
