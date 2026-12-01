import { Directory, File } from 'expo-file-system';

export const BACKUP_MIME = 'application/octet-stream';
/** The largest backup file, in bytes. A bigger one is not read. */
export const MAX_BACKUP_FILE_BYTES = 20 * 1024 * 1024;

export type SaveResult =
  { status: 'saved'; name: string } | { status: 'canceled' } | { status: 'failed' };

export type OpenResult =
  | { status: 'opened'; text: string }
  | { status: 'canceled' }
  | { status: 'tooLarge' }
  | { status: 'failed' };

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** `gymtracker-2026-12-01-0905.gymbackup`, in the local time of the device. */
export function backupFileName(now: Date): string {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `gymtracker-${date}-${pad(now.getHours())}${pad(now.getMinutes())}.gymbackup`;
}

function warn(error: unknown): void {
  if (__DEV__) console.warn('[backup]', error);
}

/** Asks for a folder and writes the text there as a new file. Canceling writes nothing. */
export async function saveBackupText(text: string, name: string): Promise<SaveResult> {
  let directory: Directory;
  try {
    directory = await Directory.pickDirectoryAsync();
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'ERR_PICKER_CANCELLED') {
      return { status: 'canceled' };
    }
    warn(error);
    return { status: 'failed' };
  }

  let file: File | undefined;
  try {
    file = directory.createFile(name, BACKUP_MIME);
    await file.write(text);
    return { status: 'saved', name: file.name };
  } catch (error) {
    try {
      file?.delete();
    } catch {
      // The partial file stays if it cannot be removed; the failure is what matters.
    }
    warn(error);
    return { status: 'failed' };
  }
}

/** Asks for a file and reads it as text. A file over the limit is not read. */
export async function openBackupText(): Promise<OpenResult> {
  try {
    const picked = await File.pickFileAsync();
    if (picked.canceled) return { status: 'canceled' };
    const file = picked.result;
    if (file.size > MAX_BACKUP_FILE_BYTES) return { status: 'tooLarge' };
    return { status: 'opened', text: await file.text() };
  } catch (error) {
    warn(error);
    return { status: 'failed' };
  }
}
