import { exportBackup } from '@/data/backup/export';
import { serializeBackup } from '@/data/backup/format';
import { openDatabase, type AppDatabase } from '@/data/db';
import { backupFileName, saveBackupText, type SaveResult } from '@/features/backup/files';

interface RescueDeps {
  open?: () => AppDatabase<unknown>;
  now?: () => Date;
  save?: (text: string, name: string) => Promise<SaveResult>;
}

/**
 * Saves a copy of a database that failed its startup checks. The connection of the failed start
 * is lost, so it opens a new one. It reads what is there, even broken rows, and does not write.
 */
export async function exportRescueBackup({
  open = openDatabase,
  now = () => new Date(),
  save = saveBackupText,
}: RescueDeps = {}): Promise<SaveResult> {
  let text: string;
  let name: string;
  try {
    const date = now();
    text = serializeBackup(exportBackup(open(), { now: date }));
    name = backupFileName(date);
  } catch (error) {
    if (__DEV__) console.warn('[backup]', error);
    return { status: 'failed' };
  }
  return save(text, name);
}
