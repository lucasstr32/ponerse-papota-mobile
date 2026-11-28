import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api';

import * as schema from '@/data/schema';
import { readLatestSnapshot } from '@/data/test-db.fixtures';

describe('schema drift', () => {
  it('matches the latest migration snapshot', async () => {
    const previous = readLatestSnapshot() as Parameters<typeof generateSQLiteMigration>[0];
    const current = await generateSQLiteDrizzleJson(schema);
    expect(await generateSQLiteMigration(previous, current)).toEqual([]);
  });
});
