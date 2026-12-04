import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { exportRoutine, RoutineExportError } from '@/data/routine/export';
import { parseRoutine } from '@/data/routine/format';
import { insertSession } from '@/data/plan/plan.fixtures';
import { createProgram } from '@/data/plan/programs';
import { readProgramPlan } from '@/data/plan/read';
import { blocks, programs } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import type { ShareResult } from '@/features/routine/files';
import { RoutinesScreen } from '@/features/routine/RoutinesScreen';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('expo-file-system', () => ({ Directory: {}, File: {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn() },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/data/routine/export', () => {
  const actual =
    jest.requireActual<typeof import('@/data/routine/export')>('@/data/routine/export');
  return { ...actual, exportRoutine: jest.fn(actual.exportRoutine) };
});

const text = strings.routine;
const NOW = new Date(2026, 11, 1, 9, 5);
const actualExport =
  jest.requireActual<typeof import('@/data/routine/export')>('@/data/routine/export').exportRoutine;
const exportMock = exportRoutine as unknown as jest.Mock;

let testDb: TestDatabase;
let share: jest.Mock<Promise<ShareResult>, [string, string, string]>;
let info: jest.SpyInstance;
let counter: number;

beforeEach(async () => {
  counter = 0;
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  share = jest.fn();
  share.mockImplementation((_text, name) => Promise.resolve({ status: 'shared', name }));
  exportMock.mockReset();
  exportMock.mockImplementation(actualExport);
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  (router.push as jest.Mock).mockClear();
});

afterEach(() => {
  expect(Alert.alert).not.toHaveBeenCalled();
  testDb.close();
  jest.restoreAllMocks();
});

async function renderScreen() {
  await render(
    <RoutinesScreen
      database={() => Promise.resolve(testDb.db as never)}
      files={{ shareRoutineText: share }}
      now={() => NOW}
      newId={() => `id${String(++counter).padStart(6, '0')}`}
    />,
  );
}

function seed() {
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `seed${++counter}` });
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

async function press(name: string) {
  await fireEvent.press(button(name));
}

const NAME = 'Torso / Pierna — 4 días';

/** The scroll view around an element, as the renderer has it. */
function scrollViewOf(element: TestInstance): TestInstance | null {
  for (let node = element.parent; node; node = node.parent) {
    if (node.type === 'RCTScrollView') return node;
  }
  return null;
}

describe('the list', () => {
  it('says there are no routines', async () => {
    await renderScreen();
    expect(await screen.findByText(text.empty)).toBeTruthy();
    expect(screen.getByRole('header', { name: text.title })).toBeTruthy();
  });

  it('says so when the list cannot load', async () => {
    await render(
      <RoutinesScreen
        database={() => Promise.reject(new Error('no database'))}
        files={{ shareRoutineText: share }}
      />,
    );
    expect(await screen.findByRole('alert', { name: text.listFailed })).toBeTruthy();
    expect(screen.queryByText(text.shareFailed)).toBeNull();
  });

  it('reads the list once when the screen renders again with another provider', async () => {
    const provider = jest.fn(() => Promise.resolve(testDb.db as never));
    const element = () => (
      <RoutinesScreen database={() => provider()} files={{ shareRoutineText: share }} />
    );
    await render(element());
    await screen.findByText(text.empty);
    await screen.rerender(element());
    await screen.rerender(element());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText(text.empty)).toBeTruthy();
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('reads the weights hint with the switch, not twice', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    const toggle = screen.getByLabelText(text.includeWeights);
    expect(toggle.props.accessibilityHint).toBe(text.includeWeightsHint);
    expect(screen.getByText(text.includeWeightsHint).props.importantForAccessibility).toBe('no');
  });

  it('lists a program and marks the active one', async () => {
    seed();
    await renderScreen();
    expect(await screen.findByText(fill(text.active, { name: NAME }))).toBeTruthy();
    expect(button(fill(text.share, { name: NAME }))).toBeEnabled();
  });

  it('shows the active program after loading the development sample', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    await press(text.dev.loadSample);
    expect(await screen.findByText(text.dev.loaded)).toBeTruthy();
    expect(await screen.findByText(fill(text.active, { name: NAME }))).toBeTruthy();
  });

  it('opens the import screen', async () => {
    await renderScreen();
    await press(text.importFromFile);
    expect(router.push).toHaveBeenCalledWith('/import');
  });
});

describe('sharing', () => {
  async function shareFirst() {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    await screen.findByText(fill(text.shared, { name: 'torso-pierna-4-dias.gymroutine' }));
  }

  it('shares a file that parses, without weights, with the switch off', async () => {
    await shareFirst();
    expect(share).toHaveBeenCalledTimes(1);
    const [content, name, title] = share.mock.calls[0]!;
    expect(name).toBe('torso-pierna-4-dias.gymroutine');
    expect(title).toBe(text.shareTitle);
    const parsed = parseRoutine(content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.routine.weights).toBe(false);
    expect(parsed.routine.slots.every((slot) => slot.kg === null)).toBe(true);
  });

  it('shares with weights when the switch is on', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await fireEvent(screen.getByLabelText(text.includeWeights), 'valueChange', true);
    await press(fill(text.share, { name: NAME }));
    await screen.findByText(fill(text.shared, { name: 'torso-pierna-4-dias.gymroutine' }));
    const parsed = parseRoutine(share.mock.calls[0]![0]);
    expect(parsed.ok && parsed.routine.weights).toBe(true);
  });

  it('explains the switch', async () => {
    await renderScreen();
    expect(await screen.findByText(text.includeWeightsHint)).toBeTruthy();
    expect(screen.getByLabelText(text.includeWeights)).toBeTruthy();
  });

  it('does not share what does not parse back', async () => {
    seed();
    exportMock.mockImplementation((...args: Parameters<typeof actualExport>) => {
      const doc = actualExport(...args);
      doc.slots[0] = { ...doc.slots[0]!, sets: 0 };
      return doc;
    });
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    expect(await screen.findByText(text.shareFailed)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(share).not.toHaveBeenCalled();
  });

  it('says so when the weeks are too long to share', async () => {
    seed();
    exportMock.mockImplementation(() => {
      throw new RoutineExportError('weeksTooLong');
    });
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    expect(await screen.findByText(text.weeksTooLongShare)).toBeTruthy();
    expect(share).not.toHaveBeenCalled();
  });

  it('reports an unexpected export error as a failure', async () => {
    seed();
    exportMock.mockImplementation(() => {
      throw new RoutineExportError('notFound');
    });
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    expect(await screen.findByText(text.shareFailed)).toBeTruthy();
  });

  it('reports a failure when the share sheet cannot be prepared', async () => {
    seed();
    share.mockResolvedValue({ status: 'failed' });
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    expect(await screen.findByText(text.shareFailed)).toBeTruthy();
  });

  it('disables the button of a program without days, says why and does not export', async () => {
    testDb.db
      .insert(programs)
      .values({
        id: 'empty',
        name: 'Vacía',
        active: false,
        createdAt: '2026-12-01T09:00:00.000-03:00',
      })
      .run();
    await renderScreen();
    await screen.findByText('Vacía');
    expect(button(fill(text.share, { name: 'Vacía' }))).toBeDisabled();
    expect(screen.getByText(text.noDays)).toBeTruthy();
    await press(fill(text.share, { name: 'Vacía' }));
    expect(exportMock).not.toHaveBeenCalled();
  });

  it('shares once when the button is pressed twice', async () => {
    seed();
    let finish: (result: ShareResult) => void = () => undefined;
    share.mockReturnValue(new Promise<ShareResult>((resolve) => (finish = resolve)));
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    const target = button(fill(text.share, { name: NAME }));
    await fireEvent.press(target);
    await fireEvent.press(target);
    await act(async () => {
      finish({ status: 'shared', name: 'x.gymroutine' });
    });
    expect(share).toHaveBeenCalledTimes(1);
  });
});

describe('development tools and logs', () => {
  it('logs what was shared', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.share, { name: NAME }));
    await screen.findByText(fill(text.shared, { name: 'torso-pierna-4-dias.gymroutine' }));
    expect(info).toHaveBeenCalledWith(
      '[routine]',
      expect.objectContaining({ action: 'share', weights: false, days: 4 }),
    );
  });

  it('shows no tools and logs nothing outside development', async () => {
    const flags = globalThis as unknown as { __DEV__: boolean };
    const previous = flags.__DEV__;
    flags.__DEV__ = false;
    try {
      seed();
      await renderScreen();
      await screen.findByText(fill(text.active, { name: NAME }));
      expect(screen.queryByText(text.dev.title)).toBeNull();
      expect(screen.queryByRole('button', { name: text.dev.loadSample })).toBeNull();
      await press(fill(text.share, { name: NAME }));
      await screen.findByText(fill(text.shared, { name: 'torso-pierna-4-dias.gymroutine' }));
    } finally {
      flags.__DEV__ = previous;
    }
    expect(info).not.toHaveBeenCalled();
  });
});

describe('creating and opening', () => {
  const nameField = () => screen.getByLabelText(text.nameLabel);

  function rows() {
    return testDb.db.select().from(programs).all();
  }

  async function startCreating() {
    await press(text.create);
  }

  it('lets the first tap reach Create while the keyboard is open', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    await startCreating();
    expect(scrollViewOf(button(text.createConfirm))?.props.keyboardShouldPersistTaps).toBe(
      'handled',
    );
  });

  it('creates the first routine as the active one, with the default block, and opens it', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    await startCreating();
    await fireEvent.changeText(nameField(), 'Fuerza');
    await press(text.createConfirm);
    await screen.findByText(fill(text.active, { name: 'Fuerza' }));
    const [program] = rows();
    expect(program).toMatchObject({ name: 'Fuerza', active: true });
    const [block] = testDb.db.select().from(blocks).all();
    expect(block).toMatchObject({ programId: program!.id, name: 'Bloque 1', weeks: 4 });
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/program/[programId]',
      params: { programId: program!.id },
    });
  });

  it('creates a routine that does not take the place of the active one', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await startCreating();
    await fireEvent.changeText(nameField(), 'Otra');
    await press(text.createConfirm);
    await screen.findByText('Otra');
    expect(
      rows()
        .filter((program) => program.active)
        .map((program) => program.name),
    ).toEqual([NAME]);
    expect(rows().find((program) => program.name === 'Otra')?.active).toBe(false);
  });

  it.each(['', '   '])('refuses the name "%s" and writes nothing', async (value) => {
    await renderScreen();
    await screen.findByText(text.empty);
    await startCreating();
    await fireEvent.changeText(nameField(), value);
    await press(text.createConfirm);
    expect(await screen.findByText(strings.plan.errors.nameEmpty)).toBeTruthy();
    expect(rows()).toHaveLength(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('limits the length of the name', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    await startCreating();
    expect(nameField().props.maxLength).toBe(100);
    await fireEvent.changeText(nameField(), 'a'.repeat(101));
    await press(text.createConfirm);
    expect(
      await screen.findByText(fill(strings.plan.errors.nameTooLong, { max: 100 })),
    ).toBeTruthy();
    expect(rows()).toHaveLength(0);
  });

  it('writes nothing when the form is canceled', async () => {
    await renderScreen();
    await screen.findByText(text.empty);
    await startCreating();
    await fireEvent.changeText(nameField(), 'Fuerza');
    await press(text.cancel);
    expect(screen.queryByLabelText(text.nameLabel)).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens a routine and tells how many days it has', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    expect(screen.getByText(fill(text.days, { count: 4 }))).toBeTruthy();
    await press(fill(text.open, { name: NAME }));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/program/[programId]',
      params: { programId: rows()[0]!.id },
    });
  });

  it('does not say there are no routines when the list fails', async () => {
    await render(
      <RoutinesScreen
        database={() => Promise.reject(new Error('no database'))}
        files={{ shareRoutineText: share }}
      />,
    );
    expect(await screen.findByRole('alert', { name: text.listFailed })).toBeTruthy();
    expect(screen.queryByText(text.empty)).toBeNull();
  });
});

describe('renaming and choosing the active routine', () => {
  const nameField = () => screen.getByLabelText(text.nameLabel);

  function rows() {
    return testDb.db.select().from(programs).all();
  }

  /** A second routine, not active. */
  function addSecond() {
    return createProgram(
      testDb.db,
      { name: 'Segunda', blockName: 'Bloque 1' },
      { activate: false, now: NOW, newId: () => `second${++counter}` },
    ).programId;
  }

  it('renames a routine in the database and in the list', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.options, { name: NAME }));
    await press(fill(text.rename, { name: NAME }));
    expect(nameField().props.value).toBe(NAME);
    await fireEvent.changeText(nameField(), 'Mi rutina');
    await press(text.save);
    await screen.findByText(fill(text.active, { name: 'Mi rutina' }));
    expect(rows()[0]!.name).toBe('Mi rutina');
    expect(screen.getByText(text.renamed)).toBeTruthy();
  });

  it('refuses an empty name and leaves the routine as it was', async () => {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.options, { name: NAME }));
    await press(fill(text.rename, { name: NAME }));
    await fireEvent.changeText(nameField(), '  ');
    await press(text.save);
    expect(await screen.findByText(strings.plan.errors.nameEmpty)).toBeTruthy();
    expect(rows()[0]!.name).toBe(NAME);
  });

  it('opens the options of one routine at a time, with their state', async () => {
    seed();
    addSecond();
    await renderScreen();
    await screen.findByText('Segunda');
    const first = button(fill(text.options, { name: NAME }));
    expect(first.props.accessibilityState?.expanded ?? first.props['aria-expanded']).toBe(false);
    await press(fill(text.options, { name: NAME }));
    expect(button(fill(text.options, { name: NAME })).props.accessibilityState.expanded).toBe(true);
    await press(fill(text.options, { name: 'Segunda' }));
    expect(screen.queryByRole('button', { name: fill(text.rename, { name: NAME }) })).toBeNull();
    expect(
      screen.getByRole('button', { name: fill(text.rename, { name: 'Segunda' }) }),
    ).toBeTruthy();
  });

  it('makes the chosen routine the only active one', async () => {
    seed();
    const secondId = addSecond();
    await renderScreen();
    await screen.findByText('Segunda');
    await press(fill(text.options, { name: 'Segunda' }));
    expect(screen.queryByRole('button', { name: fill(text.useActive, { name: NAME }) })).toBeNull();
    await press(fill(text.useActive, { name: 'Segunda' }));
    await screen.findByText(fill(text.active, { name: 'Segunda' }));
    expect(
      rows()
        .filter((program) => program.active)
        .map((program) => program.id),
    ).toEqual([secondId]);
    expect(screen.getByText(fill(text.nowActive, { name: 'Segunda' }))).toBeTruthy();
    expect(screen.queryByText(fill(text.active, { name: NAME }))).toBeNull();
  });

  it('hints how to choose one when there are routines but none is active', async () => {
    addSecond();
    await renderScreen();
    expect(await screen.findByText(text.noActive)).toBeTruthy();
  });
});

describe('deleting', () => {
  const rowCount = (table: string) =>
    (testDb.sqlite.exec(`SELECT COUNT(*) FROM ${table}`)[0]?.values[0]?.[0] ?? 0) as number;

  async function askToDelete() {
    seed();
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.options, { name: NAME }));
    await press(fill(text.delete, { name: NAME }));
  }

  it('shows the confirmation in the screen and deletes nothing by itself', async () => {
    await askToDelete();
    expect(screen.getByText(fill(text.deleteMessage, { name: NAME }))).toBeTruthy();
    expect(button(fill(text.deleteConfirm, { name: NAME }))).toBeTruthy();
    expect(rowCount('programs')).toBe(1);
  });

  it('closes the confirmation when a routine is being created', async () => {
    await askToDelete();
    await press(text.create);
    expect(screen.queryByText(fill(text.deleteMessage, { name: NAME }))).toBeNull();
    expect(screen.getByLabelText(text.nameLabel)).toBeTruthy();
  });

  it('keeps everything when it is canceled', async () => {
    await askToDelete();
    const before = dumpTables(testDb.sqlite);
    await press(text.cancel);
    expect(dumpTables(testDb.sqlite)).toEqual(before);
    expect(screen.queryByText(fill(text.deleteMessage, { name: NAME }))).toBeNull();
    expect(screen.getByText(fill(text.active, { name: NAME }))).toBeTruthy();
  });

  it('deletes the program with its blocks, days and slots once confirmed', async () => {
    await askToDelete();
    await press(fill(text.deleteConfirm, { name: NAME }));
    expect(await screen.findByText(fill(text.deleted, { name: NAME }))).toBeTruthy();
    for (const table of ['programs', 'blocks', 'days', 'slots']) expect(rowCount(table)).toBe(0);
    expect(screen.queryByText(fill(text.active, { name: NAME }))).toBeNull();
  });

  it('leaves no active routine when the active one is deleted, and says so', async () => {
    seed();
    createProgram(
      testDb.db,
      { name: 'Segunda', blockName: 'Bloque 1' },
      { activate: false, now: NOW, newId: () => `second${++counter}` },
    );
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.options, { name: NAME }));
    await press(fill(text.delete, { name: NAME }));
    await press(fill(text.deleteConfirm, { name: NAME }));
    expect(await screen.findByText(text.noActive)).toBeTruthy();
    expect(
      testDb.db
        .select()
        .from(programs)
        .all()
        .filter((p) => p.active),
    ).toHaveLength(0);
  });

  it('does not touch the sessions already logged', async () => {
    seed();
    const program = testDb.db.select().from(programs).get()!;
    const day = readProgramPlan(testDb.db, program.id)!.days[0]!;
    const slot = day.slots[0]!;
    insertSession(testDb.db, {
      id: 'logged',
      createdAt: '2026-11-30T09:00:00.000-03:00',
      programId: program.id,
      dayId: day.id,
      dayName: day.name,
      finished: true,
      entries: [{ slotUid: slot.uid, exerciseId: slot.exerciseId, kg: 100, reps: 6 }],
      adjustments: [slot.uid],
    });
    const logged = () => {
      const dump = dumpTables(testDb.sqlite);
      return [dump.sessions, dump.entries, dump.set_logs, dump.adjustment_logs];
    };
    const before = logged();
    for (const rows of before) expect(rows).not.toHaveLength(0);
    await renderScreen();
    await screen.findByText(fill(text.active, { name: NAME }));
    await press(fill(text.options, { name: NAME }));
    await press(fill(text.delete, { name: NAME }));
    await press(fill(text.deleteConfirm, { name: NAME }));
    await screen.findByText(fill(text.deleted, { name: NAME }));
    expect(logged()).toEqual(before);
  });
});
