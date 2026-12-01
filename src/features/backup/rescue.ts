import { exportBackup } from '@/data/backup/export';
import { serializeBackup } from '@/data/backup/format';
import { openDatabase, type AppDatabase } from '@/data/db';
import { backupFileName, saveBackupText, type SaveResult } from '@/features/backup/files';

interface RescueConnection {
  db: AppDatabase<unknown>;
  close: () => void;
}

interface RescueDeps {
  open?: () => RescueConnection;
  now?: () => Date;
  save?: (text: string, name: string) => Promise<SaveResult>;
}

function openRescueConnection(): RescueConnection {
  const db = openDatabase();
  return { db, close: () => db.$client.closeSync() };
}

/**
 * Saves a copy of a database that failed its startup checks. It opens the database again (on
 * Android the native connection of the failed start is reused) and releases it before asking for
 * a folder. It reads what is there, even broken rows, and does not write.
 */
export async function exportRescueBackup({
  open = openRescueConnection,
  now = () => new Date(),
  save = saveBackupText,
}: RescueDeps = {}): Promise<SaveResult> {
  let text: string;
  let name: string;
  let connection: RescueConnection | undefined;
  try {
    const date = now();
    connection = open();
    text = serializeBackup(exportBackup(connection.db, { now: date }));
    name = backupFileName(date);
  } catch (error) {
    if (__DEV__) console.warn('[backup]', error);
    return { status: 'failed' };
  } finally {
    try {
      connection?.close();
    } catch (error) {
      if (__DEV__) console.warn('[backup] could not close', error);
    }
  }
  return save(text, name);
}
