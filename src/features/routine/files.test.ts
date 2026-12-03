import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {
  MAX_ROUTINE_FILE_BYTES,
  ROUTINE_MIME,
  pickRoutineFile,
  readRoutineFile,
  routineFileName,
  shareRoutineText,
} from '@/features/routine/files';

jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-file-system', () => {
  const calls: string[] = [];
  const state = {
    exists: true,
    size: 100 as number | null,
    text: 'contents' as string | Error,
  };
  class FakeDirectory {
    constructor(...parts: unknown[]) {
      calls.push(`dir:${parts.map((p) => (typeof p === 'string' ? p : 'cache')).join('/')}`);
    }
    get exists() {
      return state.exists;
    }
    delete() {
      calls.push('dir.delete');
    }
    create() {
      calls.push('dir.create');
    }
  }
  class FakeFile {
    static pickFileAsync = jest.fn();
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : 'dir')).join('/');
      calls.push(`file:${this.uri}`);
    }
    get size() {
      return state.size;
    }
    create() {
      calls.push('file.create');
    }
    write = jest.fn((content: string) => {
      calls.push(`file.write:${content}`);
      return Promise.resolve();
    });
    text = jest.fn(() => {
      calls.push('file.text');
      return state.text instanceof Error ? Promise.reject(state.text) : Promise.resolve(state.text);
    });
  }
  return {
    Directory: FakeDirectory,
    File: FakeFile,
    Paths: { cache: { __cache: true } },
    __calls: calls,
    __state: state,
  };
});

const fs = jest.requireMock('expo-file-system') as {
  __calls: string[];
  __state: { exists: boolean; size: number | null; text: string | Error };
};
const share = Sharing.shareAsync as unknown as jest.Mock;
const pickFile = File.pickFileAsync as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  fs.__calls.length = 0;
  fs.__state.exists = true;
  fs.__state.size = 100;
  fs.__state.text = 'contents';
  share.mockResolvedValue(undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('routineFileName', () => {
  it('drops accents and symbols and ends in .gymroutine', () => {
    expect(routineFileName('Torso / Pierna — 4 días')).toBe('torso-pierna-4-dias.gymroutine');
  });

  it('falls back to a generic name', () => {
    expect(routineFileName('!!!')).toBe('rutina.gymroutine');
    expect(routineFileName('')).toBe('rutina.gymroutine');
  });

  it('cuts a long name to 40 characters without a trailing dash', () => {
    const name = routineFileName(`${'a'.repeat(39)} bbbbbb`);
    expect(name).toBe(`${'a'.repeat(39)}.gymroutine`);
    expect(routineFileName('x'.repeat(100))).toBe(`${'x'.repeat(40)}.gymroutine`);
  });
});

describe('shareRoutineText', () => {
  it('writes the text to a fresh cache folder and opens the share sheet', async () => {
    const result = await shareRoutineText('{"a":1}', 'torso.gymroutine', 'Compartir rutina');
    expect(result).toEqual({ status: 'shared', name: 'torso.gymroutine' });
    expect(fs.__calls).toEqual([
      'dir:cache/routines',
      'dir.delete',
      'dir.create',
      'file:dir/torso.gymroutine',
      'file.create',
      'file.write:{"a":1}',
    ]);
    expect(ROUTINE_MIME).toBe('application/octet-stream');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith('dir/torso.gymroutine', {
      mimeType: 'application/octet-stream',
      dialogTitle: 'Compartir rutina',
    });
  });

  it('does not try to delete a folder that is not there', async () => {
    fs.__state.exists = false;
    await shareRoutineText('x', 'a.gymroutine', 'Compartir');
    expect(fs.__calls).not.toContain('dir.delete');
    expect(fs.__calls).toContain('dir.create');
  });

  it('reports a failure when the share sheet cannot open', async () => {
    share.mockRejectedValue(new Error('no activity'));
    expect(await shareRoutineText('x', 'a.gymroutine', 'Compartir')).toEqual({ status: 'failed' });
  });
});

describe('readRoutineFile', () => {
  it('reads a file of exactly the limit', async () => {
    fs.__state.size = MAX_ROUTINE_FILE_BYTES;
    expect(await readRoutineFile('content://x')).toEqual({ status: 'opened', text: 'contents' });
  });

  it('does not read a file over the limit', async () => {
    fs.__state.size = MAX_ROUTINE_FILE_BYTES + 1;
    expect(await readRoutineFile('content://x')).toEqual({ status: 'tooLarge' });
    expect(fs.__calls).not.toContain('file.text');
  });

  it('fails when the size is not a finite number, without reading', async () => {
    fs.__state.size = null;
    expect(await readRoutineFile('content://x')).toEqual({ status: 'failed' });
    expect(fs.__calls).not.toContain('file.text');
    fs.__state.size = Number.NaN;
    expect(await readRoutineFile('content://x')).toEqual({ status: 'failed' });
  });

  it('measures the text when the size is unknown (0)', async () => {
    fs.__state.size = 0;
    fs.__state.text = 'x'.repeat(MAX_ROUTINE_FILE_BYTES + 1);
    expect(await readRoutineFile('content://x')).toEqual({ status: 'tooLarge' });
    fs.__state.text = 'contents';
    expect(await readRoutineFile('content://x')).toEqual({ status: 'opened', text: 'contents' });
  });

  it('reports a failure when the file cannot be read', async () => {
    fs.__state.text = new Error('permission denied');
    expect(await readRoutineFile('content://x')).toEqual({ status: 'failed' });
  });

  it.each(['file:///x', 'https://x'])('fails for %p without building a File', async (uri) => {
    expect(await readRoutineFile(uri)).toEqual({ status: 'failed' });
    expect(fs.__calls).toEqual([]);
  });
});

describe('pickRoutineFile', () => {
  it('reads the file that was picked', async () => {
    pickFile.mockResolvedValue({ canceled: false, result: new File('content://y') });
    expect(await pickRoutineFile()).toEqual({ status: 'opened', text: 'contents' });
  });

  it('reports a canceled pick', async () => {
    pickFile.mockResolvedValue({ canceled: true });
    expect(await pickRoutineFile()).toEqual({ status: 'canceled' });
  });

  it('does not read a picked file over the limit', async () => {
    fs.__state.size = MAX_ROUTINE_FILE_BYTES + 1;
    pickFile.mockResolvedValue({ canceled: false, result: new File('content://y') });
    expect(await pickRoutineFile()).toEqual({ status: 'tooLarge' });
  });

  it('reports a failure when the picker throws', async () => {
    pickFile.mockRejectedValue(new Error('boom'));
    expect(await pickRoutineFile()).toEqual({ status: 'failed' });
  });
});
