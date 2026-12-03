import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { OpenResult } from '@/features/backup/files';
import { isContentUri } from '@/features/routine/intent';

export const ROUTINE_MIME = 'application/octet-stream';
/** The largest routine file, in bytes. A bigger one is not read. */
export const MAX_ROUTINE_FILE_BYTES = 1024 * 1024;

const MAX_NAME_CHARS = 40;

export type ShareResult = { status: 'shared'; name: string } | { status: 'failed' };

function warn(error: unknown): void {
  if (__DEV__) console.warn('[routine]', error);
}

/** `torso-pierna-4-dias.gymroutine`: no accents, lowercase, dashes, at most 40 characters. */
export function routineFileName(programName: string): string {
  const base = programName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_NAME_CHARS)
    .replace(/-+$/g, '');
  return `${base === '' ? 'rutina' : base}.gymroutine`;
}

/**
 * Writes the text to a file in the cache, the only one kept there, and opens the share sheet. The
 * sheet does not say whether the user canceled: `shared` only means that it opened.
 */
export async function shareRoutineText(
  text: string,
  name: string,
  dialogTitle: string,
): Promise<ShareResult> {
  try {
    const directory = new Directory(Paths.cache, 'routines');
    if (directory.exists) directory.delete();
    directory.create();
    const file = new File(directory, name);
    file.create();
    await file.write(text);
    await Sharing.shareAsync(file.uri, { mimeType: ROUTINE_MIME, dialogTitle });
    return { status: 'shared', name };
  } catch (error) {
    warn(error);
    return { status: 'failed' };
  }
}

/**
 * A `size` that is not a finite number is a failure. A `size` of 0 counts as unknown, so the text
 * is measured after reading: UTF-16 units never outnumber the UTF-8 bytes, so a valid file is
 * never rejected.
 */
async function readFile(file: File): Promise<OpenResult> {
  const size: unknown = file.size;
  if (typeof size !== 'number' || !Number.isFinite(size)) return { status: 'failed' };
  if (size > MAX_ROUTINE_FILE_BYTES) return { status: 'tooLarge' };
  const text = await file.text();
  if (text.length > MAX_ROUTINE_FILE_BYTES) return { status: 'tooLarge' };
  return { status: 'opened', text };
}

/**
 * Reads the file behind a `content:` URI; any other address fails without reading. A file over the
 * limit is not read.
 */
export async function readRoutineFile(uri: string): Promise<OpenResult> {
  if (!isContentUri(uri)) return { status: 'failed' };
  try {
    return await readFile(new File(uri));
  } catch (error) {
    warn(error);
    return { status: 'failed' };
  }
}

/** Asks for a file and reads it as text. A file over the limit is not read. */
export async function pickRoutineFile(): Promise<OpenResult> {
  try {
    const picked = await File.pickFileAsync();
    if (picked.canceled) return { status: 'canceled' };
    return await readFile(picked.result);
  } catch (error) {
    warn(error);
    return { status: 'failed' };
  }
}
