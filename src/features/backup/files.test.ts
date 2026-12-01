import { Directory, File } from 'expo-file-system';

import {
  BACKUP_MIME,
  MAX_BACKUP_FILE_BYTES,
  backupFileName,
  openBackupText,
  saveBackupText,
} from '@/features/backup/files';

jest.mock('expo-file-system', () => ({
  Directory: { pickDirectoryAsync: jest.fn() },
  File: { pickFileAsync: jest.fn() },
}));

const pickDirectory = Directory.pickDirectoryAsync as unknown as jest.Mock;
const pickFile = File.pickFileAsync as unknown as jest.Mock;

interface FakeFile {
  name: string;
  size: number;
  write: jest.Mock;
  delete: jest.Mock;
  text: jest.Mock;
}

function fakeFile(overrides: Partial<FakeFile> = {}): FakeFile {
  return {
    name: 'gymtracker.gymbackup',
    size: 100,
    write: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn(),
    text: jest.fn().mockResolvedValue('contents'),
    ...overrides,
  };
}

function fakeDirectory(file: FakeFile) {
  return { createFile: jest.fn().mockReturnValue(file) };
}

function cancelledError() {
  return Object.assign(new Error('cancelled'), { code: 'ERR_PICKER_CANCELLED' });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('backupFileName', () => {
  it('uses the local date and time', () => {
    expect(backupFileName(new Date(2026, 0, 2, 3, 4))).toBe('gymtracker-2026-01-02-0304.gymbackup');
    expect(backupFileName(new Date(2026, 11, 31, 23, 59))).toBe(
      'gymtracker-2026-12-31-2359.gymbackup',
    );
  });
});

describe('saveBackupText', () => {
  it('writes the exact text with the exact name and type, and gives the name of the provider', async () => {
    const file = fakeFile({ name: 'gymtracker-2026-12-01-0905 (1).gymbackup' });
    const directory = fakeDirectory(file);
    pickDirectory.mockResolvedValue(directory);

    const result = await saveBackupText('{"a":1}', 'gymtracker-2026-12-01-0905.gymbackup');

    expect(directory.createFile).toHaveBeenCalledWith(
      'gymtracker-2026-12-01-0905.gymbackup',
      BACKUP_MIME,
    );
    expect(BACKUP_MIME).toBe('application/octet-stream');
    expect(file.write).toHaveBeenCalledWith('{"a":1}');
    expect(result).toEqual({
      status: 'saved',
      name: 'gymtracker-2026-12-01-0905 (1).gymbackup',
    });
  });

  it('is canceled when the folder picker is canceled', async () => {
    pickDirectory.mockRejectedValue(cancelledError());
    expect(await saveBackupText('x', 'a.gymbackup')).toEqual({ status: 'canceled' });
    expect(pickDirectory).toHaveBeenCalledTimes(1);
  });

  it('fails on any other error of the folder picker', async () => {
    pickDirectory.mockRejectedValue(new Error('boom'));
    expect(await saveBackupText('x', 'a.gymbackup')).toEqual({ status: 'failed' });
  });

  it('deletes the file and fails when the write fails', async () => {
    const file = fakeFile({ write: jest.fn().mockRejectedValue(new Error('disk full')) });
    pickDirectory.mockResolvedValue(fakeDirectory(file));
    expect(await saveBackupText('x', 'a.gymbackup')).toEqual({ status: 'failed' });
    expect(file.delete).toHaveBeenCalledTimes(1);
  });

  it('still fails when the delete also fails', async () => {
    const file = fakeFile({
      write: jest.fn().mockRejectedValue(new Error('disk full')),
      delete: jest.fn(() => {
        throw new Error('cannot delete');
      }),
    });
    pickDirectory.mockResolvedValue(fakeDirectory(file));
    expect(await saveBackupText('x', 'a.gymbackup')).toEqual({ status: 'failed' });
  });

  it('fails when the file cannot be created', async () => {
    pickDirectory.mockResolvedValue({
      createFile: jest.fn(() => {
        throw new Error('no access');
      }),
    });
    expect(await saveBackupText('x', 'a.gymbackup')).toEqual({ status: 'failed' });
  });
});

describe('openBackupText', () => {
  it('is canceled when the picker is canceled', async () => {
    pickFile.mockResolvedValue({ result: null, canceled: true });
    expect(await openBackupText()).toEqual({ status: 'canceled' });
  });

  it('asks for any type of file', async () => {
    pickFile.mockResolvedValue({ result: null, canceled: true });
    await openBackupText();
    expect(pickFile).toHaveBeenCalledWith();
  });

  it('does not read a file over the limit', async () => {
    const file = fakeFile({ size: MAX_BACKUP_FILE_BYTES + 1 });
    pickFile.mockResolvedValue({ result: file, canceled: false });
    expect(await openBackupText()).toEqual({ status: 'tooLarge' });
    expect(file.text).not.toHaveBeenCalled();
  });

  it('reads a file of exactly the limit', async () => {
    const file = fakeFile({ size: MAX_BACKUP_FILE_BYTES });
    pickFile.mockResolvedValue({ result: file, canceled: false });
    expect(await openBackupText()).toEqual({ status: 'opened', text: 'contents' });
  });

  it('reads a file of unknown size', async () => {
    const file = fakeFile({ size: 0 });
    pickFile.mockResolvedValue({ result: file, canceled: false });
    expect(await openBackupText()).toEqual({ status: 'opened', text: 'contents' });
  });

  it('fails when the file cannot be read', async () => {
    const file = fakeFile({ text: jest.fn().mockRejectedValue(new Error('unreadable')) });
    pickFile.mockResolvedValue({ result: file, canceled: false });
    expect(await openBackupText()).toEqual({ status: 'failed' });
  });
});
