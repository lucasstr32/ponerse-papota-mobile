import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, Pressable } from 'react-native';

import { minimalBackup, sortedLikeExport, validated } from '@/data/backup/backup.fixtures';
import { exportBackup } from '@/data/backup/export';
import { parseBackup, serializeBackup } from '@/data/backup/format';
import { previewImport, replaceAll } from '@/data/backup/import';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { BackupScreen } from '@/features/backup/BackupScreen';
import { backupFileName, type OpenResult, type SaveResult } from '@/features/backup/files';
import { strings } from '@/i18n';
import { importErrorText, mergeResultText, previewLines } from '@/i18n/backup';
import { fill } from '@/i18n/target-message';
import * as buttonModule from '@/ui/Button';

// The screen takes the database and the files as props; this keeps Expo out of the test.
jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('expo-file-system', () => ({ Directory: {}, File: {} }));

const text = strings.backup;
const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;
let save: jest.Mock<Promise<SaveResult>, [string, string]>;
let open: jest.Mock<Promise<OpenResult>, []>;
let info: jest.SpyInstance;
let announce: jest.SpyInstance;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  save = jest.fn();
  open = jest.fn();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  announce = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => undefined);
  announce.mockClear();
});

afterEach(() => {
  expect(Alert.alert).not.toHaveBeenCalled();
  testDb.close();
  jest.restoreAllMocks();
});

async function renderScreen() {
  await render(
    <BackupScreen
      database={() => Promise.resolve(testDb.db as never)}
      files={{ saveBackupText: save, openBackupText: open }}
      now={() => NOW}
    />,
  );
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

async function press(name: string) {
  await fireEvent.press(button(name));
}

/** Picks a file with this text and waits for the preview or the message that follows. */
async function importText(content: string) {
  open.mockResolvedValue({ status: 'opened', text: content });
  await press(text.import);
}

function state() {
  return dumpTables(testDb.sqlite);
}

function withoutTime() {
  const { exportedAt: _exportedAt, ...rest } = exportBackup(testDb.db, { now: NOW });
  return rest;
}

/** Another session of the minimal backup whose entry reuses an id of the first one. */
function clashingBackup() {
  const doc = minimalBackup();
  doc.sessions[0] = { ...doc.sessions[0]!, id: 'se2', createdAt: '2026-11-29T10:00:00.000-03:00' };
  doc.entries[0] = { ...doc.entries[0]!, sessionId: 'se2' };
  doc.setLogs[0] = { ...doc.setLogs[0]!, id: 'st2' };
  doc.adjustments[0] = { ...doc.adjustments[0]!, id: 'a2', sessionId: 'se2' };
  return doc;
}

describe('export', () => {
  it('saves a text the parser accepts, with the name of the moment', async () => {
    save.mockResolvedValue({ status: 'saved', name: 'copia (1).gymbackup' });
    await renderScreen();
    await press(text.export);
    expect(await screen.findByText(fill(text.saved, { name: 'copia (1).gymbackup' }))).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(1);
    const [content, name] = save.mock.calls[0]!;
    expect(parseBackup(content).ok).toBe(true);
    expect(name).toBe(backupFileName(NOW));
    expect(name).toBe('gymtracker-2026-12-01-0905.gymbackup');
  });

  it('shows nothing when the folder picker is canceled', async () => {
    save.mockResolvedValue({ status: 'canceled' });
    await renderScreen();
    await press(text.export);
    await act(async () => undefined);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(text.saveFailed)).toBeNull();
    expect(screen.queryByText(/Copia guardada/)).toBeNull();
    expect(button(text.export)).toBeEnabled();
  });

  it('shows the error when saving fails', async () => {
    save.mockResolvedValue({ status: 'failed' });
    await renderScreen();
    await press(text.export);
    expect(await screen.findByText(text.saveFailed)).toBeTruthy();
  });

  it('disables the buttons while saving', async () => {
    let finish: (result: SaveResult) => void = () => undefined;
    save.mockReturnValue(new Promise<SaveResult>((done) => (finish = done)));
    await renderScreen();
    await press(text.export);
    await act(async () => undefined);
    expect(save).toHaveBeenCalledTimes(1);
    expect(button(text.export)).toBeDisabled();
    expect(button(text.import)).toBeDisabled();
    expect(screen.getByText(text.working)).toHaveProp('accessibilityLiveRegion', 'polite');

    await act(async () => finish({ status: 'saved', name: 'a.gymbackup' }));
    expect(button(text.export)).toBeEnabled();
  });

  it('runs one action at a time even if a press beats the update', async () => {
    // A button that fires twice per press and ignores `disabled`: the second call arrives
    // before any re-render, so only the guard in the screen can stop it.
    jest.spyOn(buttonModule, 'Button').mockImplementation(({ label, onPress }) => (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={(event) => {
          onPress?.(event);
          onPress?.(event);
        }}
      />
    ));
    let finish: (result: SaveResult) => void = () => undefined;
    save.mockReturnValue(new Promise<SaveResult>((done) => (finish = done)));
    await renderScreen();
    await press(text.export);
    await waitFor(() => expect(save).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => finish({ status: 'saved', name: 'a.gymbackup' }));
  });
});

describe('unexpected failures', () => {
  it('shows a message and unlocks the screen when an action throws', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const before = state();
    open.mockRejectedValue(new Error('boom'));
    await renderScreen();
    await press(text.import);
    expect(await screen.findByText(text.unexpected)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(button(text.import)).toBeEnabled();
    expect(state()).toEqual(before);
  });
});

describe('import errors', () => {
  it.each([
    ['too large', { status: 'tooLarge' } as const, 'tooLarge'],
    ['unreadable', { status: 'failed' } as const, 'readFailed'],
  ] as const)(
    'shows the message of a file that is %s and changes nothing',
    async (_n, result, code) => {
      const before = state();
      open.mockResolvedValue(result);
      await renderScreen();
      await press(text.import);
      expect(await screen.findByText(importErrorText(code))).toBeTruthy();
      expect(state()).toEqual(before);
    },
  );

  it('shows nothing when the file picker is canceled', async () => {
    const before = state();
    open.mockResolvedValue({ status: 'canceled' });
    await renderScreen();
    await press(text.import);
    await act(async () => undefined);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button(text.import)).toBeEnabled();
    expect(state()).toEqual(before);
  });

  it.each([
    ['not JSON', '{', 'notJson'],
    ['another format', '{"format":"x"}', 'notABackup'],
    ['a newer version', JSON.stringify({ ...minimalBackup(), version: 2 }), 'newerVersion'],
    [
      'a broken reference',
      JSON.stringify({
        ...minimalBackup(),
        entries: [{ ...minimalBackup().entries[0]!, exerciseId: 'ghost' }],
      }),
      'invalid',
    ],
  ] as const)(
    'shows the message of a file that is %s and changes nothing',
    async (_n, content, code) => {
      const before = state();
      await renderScreen();
      await importText(content);
      expect(await screen.findByText(importErrorText(code))).toBeTruthy();
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(state()).toEqual(before);
      expect(screen.queryByText(text.replace.title)).toBeNull();
    },
  );
});

describe('preview', () => {
  it('shows what the copy holds, even with a BOM, and writes nothing', async () => {
    const before = state();
    await renderScreen();
    await importText('﻿' + serializeBackup(minimalBackup()));
    expect(await screen.findByText('Copia del 01/12/2026 09:00')).toBeTruthy();
    expect(screen.getByText('Ejercicios: 1 (1 propios)')).toBeTruthy();
    expect(screen.getByText('Sesiones nuevas: 1')).toBeTruthy();
    expect(button(text.merge.title)).toBeTruthy();
    expect(button(text.replace.title)).toBeTruthy();
    expect(state()).toEqual(before);
    for (const line of previewLines(previewImport(testDb.db, validated(minimalBackup())))) {
      expect(screen.getByText(line)).toBeTruthy();
    }
  });

  it('closes the preview without changes when canceled', async () => {
    const before = state();
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.cancel);
    expect(screen.queryByText('Copia del 01/12/2026 09:00')).toBeNull();
    expect(button(text.import)).toBeEnabled();
    expect(state()).toEqual(before);
  });
});

describe('merge', () => {
  it('adds the sessions, and a second merge adds none', async () => {
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.merge.title);
    expect(
      await screen.findByText(mergeResultText({ added: 1, skipped: 0, exercisesAdded: 1 })),
    ).toBeTruthy();
    expect(withoutTime().sessions).toHaveLength(1);

    await importText(serializeBackup(minimalBackup()));
    expect(await screen.findByText('Sesiones nuevas: 0')).toBeTruthy();
    await press(text.merge.title);
    expect(
      await screen.findByText(mergeResultText({ added: 0, skipped: 1, exercisesAdded: 0 })),
    ).toBeTruthy();
  });

  it('reports a failure and writes nothing when a child id is already taken', async () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = state();
    await renderScreen();
    await importText(serializeBackup(clashingBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.merge.title);
    expect(await screen.findByText(text.importFailed)).toBeTruthy();
    expect(state()).toEqual(before);
  });
});

describe('announcements', () => {
  it('announces the warning when asking to wipe', async () => {
    await renderScreen();
    await press(text.wipe.title);
    expect(announce).toHaveBeenCalledWith(text.wipe.warning);
  });

  it('announces the preview once and moves focus to its title, each time it opens', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation(() => undefined);
    focus.mockClear();
    await renderScreen();
    expect(screen.queryByText(text.preview.title)).toBeNull();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText(text.preview.title);
    expect(screen.getByText(text.preview.title).props.accessibilityRole).toBe('header');
    expect(announce.mock.calls.filter(([said]) => said === text.previewReady)).toHaveLength(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');

    await press(text.cancel);
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText(text.preview.title);
    expect(announce.mock.calls.filter(([said]) => said === text.previewReady)).toHaveLength(2);
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it('does not announce the preview again when asking to replace', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
      .mockImplementation(() => undefined);
    focus.mockClear();
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText(text.preview.title);
    await press(text.replace.title);
    expect(announce.mock.calls.filter(([said]) => said === text.previewReady)).toHaveLength(1);
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('announces the warning when asking to replace', async () => {
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.replace.title);
    expect(announce).toHaveBeenCalledWith(text.replace.warning);
  });
});

describe('replace everything', () => {
  it('asks for a confirmation inside the screen, and canceling changes nothing', async () => {
    const before = state();
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.replace.title);
    expect(screen.getByText(text.replace.warning)).toBeTruthy();
    expect(state()).toEqual(before);

    await press(text.cancel);
    expect(screen.queryByText(text.replace.warning)).toBeNull();
    expect(button(text.replace.title)).toBeTruthy();
    expect(state()).toEqual(before);
  });

  it('leaves the database equal to the copy once confirmed', async () => {
    await renderScreen();
    await importText(serializeBackup(minimalBackup()));
    await screen.findByText('Copia del 01/12/2026 09:00');
    await press(text.replace.title);
    await press(text.replace.confirm);
    expect(await screen.findByText(text.restored)).toBeTruthy();
    expect(withoutTime()).toEqual(sortedLikeExport(minimalBackup()));
  });

  it('reports a failure and writes nothing when the database refuses the copy', async () => {
    const before = state();
    await renderScreen();
    const doc = minimalBackup();
    await importText(serializeBackup(doc));
    await screen.findByText('Copia del 01/12/2026 09:00');
    jest.spyOn(testDb.db, 'transaction').mockImplementation(() => {
      throw new Error('disk full');
    });
    await press(text.replace.title);
    await press(text.replace.confirm);
    expect(await screen.findByText(text.importFailed)).toBeTruthy();
    expect(state()).toEqual(before);
  });
});

describe('wipe all data', () => {
  it('asks first, and the first press deletes nothing', async () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = state();
    await renderScreen();
    await press(text.wipe.title);
    expect(screen.getByText(text.wipe.warning)).toBeTruthy();
    expect(button(text.wipe.confirm)).toBeTruthy();
    expect(state()).toEqual(before);
  });

  it('hides the last message when asking to wipe', async () => {
    save.mockResolvedValue({ status: 'saved', name: 'a.gymbackup' });
    await renderScreen();
    await press(text.export);
    expect(await screen.findByText(/Copia guardada/)).toBeTruthy();
    await press(text.wipe.title);
    expect(screen.queryByText(/Copia guardada/)).toBeNull();
  });

  it('keeps export and import visible but disabled while the panel is open', async () => {
    await renderScreen();
    await press(text.wipe.title);
    expect(button(text.export)).toBeDisabled();
    expect(button(text.import)).toBeDisabled();
    expect(button(text.wipe.title)).toBeDisabled();
  });

  it('closes the panel without changes when canceled', async () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = state();
    await renderScreen();
    await press(text.wipe.title);
    await press(text.cancel);
    expect(screen.queryByText(text.wipe.warning)).toBeNull();
    expect(button(text.export)).toBeEnabled();
    expect(state()).toEqual(before);
  });

  it('leaves the database as a fresh install once confirmed', async () => {
    const fresh = await createTestDatabase({ migrate: false });
    await prepareDatabase(fresh.db, () => applyMigrations(fresh.db));
    const expected = dumpTables(fresh.sqlite);
    fresh.close();

    replaceAll(testDb.db, validated(minimalBackup()));
    expect(state()).not.toEqual(expected);
    await renderScreen();
    await press(text.wipe.title);
    await press(text.wipe.confirm);
    expect(await screen.findByText(text.wipe.done)).toBeTruthy();
    expect(state()).toEqual(expected);
    expect(screen.queryByText(text.wipe.warning)).toBeNull();
  });

  it('reports a failure when the database refuses', async () => {
    replaceAll(testDb.db, validated(minimalBackup()));
    const before = state();
    jest.spyOn(testDb.db, 'transaction').mockImplementation(() => {
      throw new Error('disk full');
    });
    await renderScreen();
    await press(text.wipe.title);
    await press(text.wipe.confirm);
    expect(await screen.findByText(text.wipe.failed)).toBeTruthy();
    expect(state()).toEqual(before);
  });
});

describe('development tools and logs', () => {
  function logs(): Record<string, any>[] {
    return info.mock.calls.filter((call) => call[0] === '[backup]').map((call) => call[1]);
  }

  function lastLog(action: string) {
    return logs()
      .filter((entry) => entry.action === action)
      .at(-1)!;
  }

  it('shows no tools and logs nothing outside development', async () => {
    const flags = globalThis as unknown as { __DEV__: boolean };
    const previous = flags.__DEV__;
    flags.__DEV__ = false;
    try {
      save.mockResolvedValue({ status: 'saved', name: 'a.gymbackup' });
      await renderScreen();
      expect(screen.queryByText(text.dev.title)).toBeNull();
      expect(screen.queryByRole('button', { name: text.dev.loadSample })).toBeNull();
      await press(text.export);
      await screen.findByText(fill(text.saved, { name: 'a.gymbackup' }));
      await press(text.wipe.title);
      await press(text.wipe.confirm);
      await screen.findByText(text.wipe.done);
    } finally {
      flags.__DEV__ = previous;
    }
    expect(info).not.toHaveBeenCalled();
  });

  it('loads the sample data and logs six sessions', async () => {
    await renderScreen();
    await press(text.dev.loadSample);
    expect(await screen.findByText(text.dev.loaded)).toBeTruthy();
    const entry = lastLog('load');
    expect(entry.counts.sessions).toBe(6);
    expect(entry.counts.programs).toBe(1);
    expect(entry.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(typeof entry.ms).toBe('number');
    expect(withoutTime().sessions).toHaveLength(6);
  });

  it('keeps the same fingerprint after export, wipe and import with replace', async () => {
    await renderScreen();
    await press(text.dev.loadSample);
    await screen.findByText(text.dev.loaded);
    const fingerprintA = lastLog('load').fingerprint;
    const afterLoad = state();

    save.mockResolvedValue({ status: 'saved', name: 'a.gymbackup' });
    await press(text.export);
    await screen.findByText(fill(text.saved, { name: 'a.gymbackup' }));
    expect(lastLog('export').fingerprint).toBe(fingerprintA);
    const written = save.mock.calls[0]![0];

    await press(text.wipe.title);
    await press(text.wipe.confirm);
    await screen.findByText(text.wipe.done);
    expect(lastLog('wipe').fingerprint).not.toBe(fingerprintA);
    expect(lastLog('wipe').counts.sessions).toBe(0);

    await importText(written);
    await screen.findByText(/^Copia del /);
    expect(lastLog('parse').fingerprint).toBe(fingerprintA);
    await press(text.replace.title);
    await press(text.replace.confirm);
    await screen.findByText(text.restored);
    expect(lastLog('replace').fingerprint).toBe(fingerprintA);
    expect(state()).toEqual(afterLoad);
  });

  it('logs the result of the rollback probe', async () => {
    await renderScreen();
    await press(text.dev.loadSample);
    await screen.findByText(text.dev.loaded);
    const fingerprintA = lastLog('load').fingerprint;
    await press(text.dev.probe);
    await screen.findByText(text.dev.probed);
    expect(lastLog('probe')).toMatchObject({
      replaceRolledBack: true,
      wipeRolledBack: true,
      fingerprint: fingerprintA,
    });
  });
});

it('never uses a native dialog', async () => {
  save.mockResolvedValue({ status: 'saved', name: 'a.gymbackup' });
  await renderScreen();
  await press(text.export);
  await importText(serializeBackup(minimalBackup()));
  await screen.findByText('Copia del 01/12/2026 09:00');
  await press(text.replace.title);
  await press(text.cancel);
  expect(Alert.alert).not.toHaveBeenCalled();
});
