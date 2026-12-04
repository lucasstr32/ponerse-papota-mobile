import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { StrictMode } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';

import { minimalBackup } from '@/data/backup/backup.fixtures';
import { serializeBackup } from '@/data/backup/format';
import { importRoutine, previewRoutineImport, RoutineImportError } from '@/data/routine/import';
import { minimalRoutine, validatedRoutine } from '@/data/routine/routine.fixtures';
import type { RoutineDocument } from '@/data/routine/format';
import { programs, slots } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { MAX_KG } from '@/data/validation';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { relativeWeeks } from '@/domain/routine-weights';
import type { OpenResult } from '@/features/backup/files';
import { ImportRoutineScreen } from '@/features/routine/ImportRoutineScreen';
import { strings } from '@/i18n';
import { startWeightLabel } from '@/i18n/routine';
import { fill } from '@/i18n/target-message';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('expo-file-system', () => ({ Directory: {}, File: {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
}));
jest.mock('@/data/routine/import', () => {
  const actual =
    jest.requireActual<typeof import('@/data/routine/import')>('@/data/routine/import');
  return { ...actual, importRoutine: jest.fn(actual.importRoutine) };
});

const text = strings.routine;
const t = text.import;
const NOW = new Date(2026, 11, 1, 9, 5);
const actualImport =
  jest.requireActual<typeof import('@/data/routine/import')>('@/data/routine/import').importRoutine;
const importMock = importRoutine as unknown as jest.Mock;
const params = useLocalSearchParams as unknown as jest.Mock;

let testDb: TestDatabase;
let read: jest.Mock<Promise<OpenResult>, [string]>;
let pick: jest.Mock<Promise<OpenResult>, []>;
let announce: jest.SpyInstance;
let focus: jest.SpyInstance;
let info: jest.SpyInstance;
let counter: number;

beforeEach(async () => {
  counter = 0;
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  read = jest.fn();
  pick = jest.fn();
  params.mockReturnValue({ uri: 'content://x/a.gymroutine' });
  importMock.mockReset();
  importMock.mockImplementation(actualImport);
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  announce = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => undefined);
  announce.mockClear();
  focus = jest
    .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
    .mockImplementation(() => undefined);
  focus.mockClear();
  (router.replace as jest.Mock).mockClear();
});

afterEach(() => {
  expect(Alert.alert).not.toHaveBeenCalled();
  testDb.close();
  jest.restoreAllMocks();
});

async function renderScreen() {
  await render(
    <ImportRoutineScreen
      database={() => Promise.resolve(testDb.db as never)}
      files={{ readRoutineFile: read, pickRoutineFile: pick }}
      now={() => NOW}
      newId={() => `n${String(++counter).padStart(6, '0')}`}
    />,
  );
}

/** The routine as an author shares it with weights: the wave has kg, the others 60 and 40. */
function withWeights(edit: (doc: RoutineDocument) => void = () => undefined): string {
  const doc = minimalRoutine();
  edit(doc);
  return JSON.stringify(doc);
}

/** The same routine without weights: no kg and relative weeks. */
function withoutWeights(edit: (doc: RoutineDocument) => void = () => undefined): string {
  const doc = minimalRoutine();
  doc.weights = false;
  for (const slot of doc.slots) {
    slot.kg = null;
    if (slot.mode === 'wave') slot.weeks = relativeWeeks(slot.weeks);
  }
  edit(doc);
  return JSON.stringify(doc);
}

function opens(content: string) {
  read.mockResolvedValue({ status: 'opened', text: content });
}

function labels() {
  const preview = previewRoutineImport(testDb.db, validatedRoutine(JSON.parse(withoutWeights())));
  return preview.startWeights.map(startWeightLabel);
}

/** The label of the weight field of a slot, by its index in the file without weights. */
function labelOf(slot: number): string {
  const item = previewRoutineImport(
    testDb.db,
    validatedRoutine(JSON.parse(withoutWeights())),
  ).startWeights.find((w) => w.slot === slot);
  if (item === undefined) throw new Error(`Slot ${slot} asks for no weight`);
  return startWeightLabel(item);
}

function field(index: number) {
  return screen.getByLabelText(labels()[index]!);
}

async function type(index: number, value: string) {
  await fireEvent.changeText(field(index), value);
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

async function press(name: string) {
  await fireEvent.press(button(name));
}

async function review(content: string) {
  opens(content);
  await renderScreen();
  await screen.findByText(t.weightsTitle);
}

function state() {
  return dumpTables(testDb.sqlite);
}

function seedStarter() {
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `seed${++counter}` });
}

function activeNames() {
  return testDb.db
    .select()
    .from(programs)
    .all()
    .filter((p) => p.active)
    .map((p) => p.name);
}

describe('the review', () => {
  it('shows the summary and a field for each slot that asks for a weight', async () => {
    await review(withoutWeights());
    for (const line of [
      'Rutina: Programa',
      'Días: 2',
      'Ejercicios: 3',
      'Ejercicios propios nuevos: 1',
      text.import.summary.withoutWeights,
    ]) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(labels()).toHaveLength(3);
    for (let i = 0; i < 3; i++) expect(field(i)).toBeTruthy();
    expect(screen.getByText(t.weightsHint)).toBeTruthy();
    expect(screen.getByText(t.waveHint)).toBeTruthy();
    expect(button(t.firstSession)).toBeTruthy();
  });

  it('brings the weights of the author when the file has them', async () => {
    await review(withWeights());
    expect(screen.getByText(t.summary.withWeights)).toBeTruthy();
    expect(field(0).props.value).toBe('75');
    expect(field(1).props.value).toBe('60');
    expect(field(2).props.value).toBe('40');
  });

  it('announces it and moves focus to its title', async () => {
    await review(withoutWeights());
    expect(announce).toHaveBeenCalledWith(fill(t.ready, { name: 'Programa' }));
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    expect(screen.getByRole('header', { name: t.title })).toBeTruthy();
  });

  it('leaves the optional fields empty with the button for the first session', async () => {
    await review(withWeights());
    await press(t.firstSession);
    expect(field(0).props.value).toBe('75');
    expect(field(1).props.value).toBe('');
    expect(field(2).props.value).toBe('');
    await press(t.importButton);
    await screen.findByText(fill(t.doneActive, { name: 'Programa' }));
    const rows = testDb.db.select().from(slots).all();
    expect(rows.filter((row) => row.mode === 'range').every((row) => row.kg === null)).toBe(true);
  });

  it('logs what was read in development', async () => {
    await review(withoutWeights());
    await type(0, '80');
    await press(t.importButton);
    await screen.findByText(fill(t.doneActive, { name: 'Programa' }));
    expect(info).toHaveBeenCalledWith('[routine]', expect.objectContaining({ action: 'import' }));
  });
});

describe('importing', () => {
  it('asks for the weight of a cycle, shows it as an alert and writes nothing', async () => {
    await review(withoutWeights());
    const before = state();
    await press(t.importButton);
    expect(
      await screen.findByText(fill(t.required, { exercise: 'Sentadilla trasera', day: 'Pierna' })),
    ).toBeTruthy();
    expect(screen.getByText(t.fieldsSummary)).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(importMock).not.toHaveBeenCalled();
    expect(state()).toEqual(before);
  });

  it('shows a weight that is not valid in its field and writes nothing', async () => {
    await review(withoutWeights());
    const before = state();
    await type(0, '80');
    await type(1, 'abc');
    await press(t.importButton);
    expect(
      await screen.findByText(fill(t.invalidKg, { exercise: 'Press banca', day: 'Torso' })),
    ).toBeTruthy();
    expect(screen.getByText(t.fieldsSummary)).toBeTruthy();
    expect(importMock).not.toHaveBeenCalled();
    expect(state()).toEqual(before);
  });

  it('activates the routine when there is no other, with the weights typed', async () => {
    await review(withoutWeights());
    await type(0, '80');
    await type(1, '62,5');
    await press(t.importButton);
    expect(await screen.findByText(fill(t.doneActive, { name: 'Programa' }))).toBeTruthy();
    expect(activeNames()).toEqual(['Programa']);
    const rows = testDb.db.select().from(slots).all();
    expect(rows.find((row) => row.exerciseId === 'bp')!.kg).toBe(62.5);
    expect(rows.find((row) => row.exerciseId === 'own-press')!.kg).toBeNull();
  });

  it('asks what to do when there is an active routine, and keeps it if told so', async () => {
    seedStarter();
    await review(withoutWeights());
    expect(screen.getByText(fill(t.hasActive, { name: 'Torso / Pierna — 4 días' }))).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.importButton })).toBeNull();
    await type(0, '80');
    await press(t.keep);
    expect(await screen.findByText(fill(t.doneInactive, { name: 'Programa' }))).toBeTruthy();
    expect(activeNames()).toEqual(['Torso / Pierna — 4 días']);
    expect(testDb.db.select().from(programs).all()).toHaveLength(2);
  });

  it('switches to the new routine when told so', async () => {
    seedStarter();
    await review(withoutWeights());
    await type(0, '80');
    await press(t.activate);
    expect(await screen.findByText(fill(t.doneActive, { name: 'Programa' }))).toBeTruthy();
    expect(activeNames()).toEqual(['Programa']);
  });

  it('imports once when the button is pressed twice', async () => {
    await review(withoutWeights());
    await type(0, '80');
    const target = button(t.importButton);
    await fireEvent.press(target);
    await fireEvent.press(target);
    await screen.findByText(fill(t.doneActive, { name: 'Programa' }));
    expect(importMock).toHaveBeenCalledTimes(1);
    expect(testDb.db.select().from(programs).all()).toHaveLength(1);
  });

  it('goes home when done, and also when canceling without writing', async () => {
    await review(withoutWeights());
    const before = state();
    await press(t.cancel);
    expect(router.replace).toHaveBeenCalledWith('/');
    expect(state()).toEqual(before);
  });

  it('goes home from the final message', async () => {
    await review(withoutWeights());
    await type(0, '80');
    await press(t.importButton);
    await screen.findByText(fill(t.doneActive, { name: 'Programa' }));
    await press(t.goHome);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('blames the field when the weight makes the weeks too long', async () => {
    const long = `1x1@100${' + 1x1@100'.repeat(390)}`;
    await review(
      withoutWeights((doc) => {
        doc.slots[0]!.weeks = long;
      }),
    );
    const before = state();
    await type(0, '1000');
    await press(t.importButton);
    expect(await screen.findAllByText(t.weeksTooLongField)).toBeTruthy();
    const ready = fill(t.ready, { name: 'Programa' });
    expect(announce.mock.calls.filter(([said]) => said === ready)).toHaveLength(1);
    const onTitle = focus.mock.calls.filter(
      ([target]) => target.props.accessibilityRole === 'header',
    );
    expect(onTitle).toHaveLength(1);
    expect(state()).toEqual(before);
    expect(screen.queryByText(fill(t.doneActive, { name: 'Programa' }))).toBeNull();
  });

  it('blames the field when the weight makes a number of the weeks too heavy', async () => {
    await review(
      withoutWeights((doc) => {
        doc.slots[0]!.weeks = '1x1@100 + 1x1@1000';
      }),
    );
    const before = state();
    await type(0, '100,25');
    await press(t.importButton);
    expect(await screen.findAllByText(fill(t.weeksOutOfRangeField, { max: MAX_KG }))).toBeTruthy();
    const ready = fill(t.ready, { name: 'Programa' });
    expect(announce.mock.calls.filter(([said]) => said === ready)).toHaveLength(1);
    const onTitle = focus.mock.calls.filter(
      ([target]) => target.props.accessibilityRole === 'header',
    );
    expect(onTitle).toHaveLength(1);
    expect(state()).toEqual(before);
    expect(screen.queryByText(fill(t.doneActive, { name: 'Programa' }))).toBeNull();
  });

  it.each([
    ['invalidStartWeight', 1, fill(t.invalidKg, { exercise: 'Press banca', day: 'Torso' })],
    ['missingStartWeight', 1, fill(t.required, { exercise: 'Press banca', day: 'Torso' })],
    ['weeksOutOfRange', 0, fill(t.weeksOutOfRangeField, { max: MAX_KG })],
    ['weeksTooLong', 0, t.weeksTooLongField],
  ] as const)('shows %s in the field of its slot', async (code, slot, message) => {
    await review(withoutWeights());
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new RoutineImportError(code, slot);
    });
    await press(t.importButton);
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  });

  it('does not blame the weight for weeks that are too long in a slot that is not a cycle', async () => {
    // Short as written, but relative to its first weight (1) the text passes the limit.
    const long = `1x1@1${' + 1x1@5'.repeat(450)}`;
    await review(
      withWeights((doc) => {
        doc.slots[1]!.weeks = long;
      }),
    );
    await type(0, '80');
    await press(t.importButton);
    expect(
      await screen.findByText(fill(text.errors.weeksTooLongImport, { exercise: 'Press banca' })),
    ).toBeTruthy();
    expect(screen.queryByText(t.weeksTooLongField)).toBeNull();
    expect(screen.queryByText(fill(t.weeksOutOfRangeField, { max: MAX_KG }))).toBeNull();
  });

  it('does not blame the weight for weeks out of range in a slot that is not a cycle', async () => {
    const doc = JSON.parse(withoutWeights()) as RoutineDocument;
    expect(doc.slots[1]!.mode).not.toBe('wave');
    await review(withoutWeights());
    expect(screen.getByLabelText(labelOf(1))).toBeTruthy();
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new RoutineImportError('weeksOutOfRange', 1);
    });
    await press(t.importButton);
    expect(
      await screen.findByText(
        fill(text.errors.weeksOutOfRangeImport, { exercise: 'Press banca', max: MAX_KG }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(fill(t.weeksOutOfRangeField, { max: MAX_KG }))).toBeNull();
  });

  it('names the exercise by its name when a slot without a field has weeks too long', async () => {
    await review(
      withoutWeights((doc) => {
        doc.slots[1]!.mode = 'free';
        doc.slots[1]!.kg = null;
      }),
    );
    expect(screen.queryByLabelText(labelOf(1))).toBeNull();
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new RoutineImportError('weeksTooLong', 1);
    });
    await press(t.importButton);
    expect(
      await screen.findByText(fill(text.errors.weeksTooLongImport, { exercise: 'Press banca' })),
    ).toBeTruthy();
    expect(screen.queryByText(fill(text.errors.weeksTooLongImport, { exercise: 'bp' }))).toBeNull();
  });

  it('names the exercise by its name when a slot without a field has weeks out of range', async () => {
    await review(
      withoutWeights((doc) => {
        doc.slots[1]!.mode = 'free';
        doc.slots[1]!.kg = null;
      }),
    );
    expect(screen.queryByLabelText(labelOf(1))).toBeNull();
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new RoutineImportError('weeksOutOfRange', 1);
    });
    await press(t.importButton);
    expect(
      await screen.findByText(
        fill(text.errors.weeksOutOfRangeImport, { exercise: 'Press banca', max: MAX_KG }),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(fill(text.errors.weeksOutOfRangeImport, { exercise: 'bp', max: MAX_KG })),
    ).toBeNull();
  });

  it.each(['weeksTooLong', 'weeksOutOfRange'] as const)(
    'shows a general failure when the %s error names no slot',
    async (code) => {
      await review(withoutWeights());
      await type(0, '80');
      importMock.mockImplementation(() => {
        throw new RoutineImportError(code, null);
      });
      await press(t.importButton);
      expect(await screen.findByText(text.errors.failed)).toBeTruthy();
      expect(screen.getByText(t.weightsTitle)).toBeTruthy();
    },
  );

  it('reports an unexpected failure and writes nothing', async () => {
    await review(withoutWeights());
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new Error('boom');
    });
    const before = state();
    await press(t.importButton);
    expect(await screen.findByText(text.errors.failed)).toBeTruthy();
    expect(state()).toEqual(before);
    // The review stays, with the weights typed, so the import can be tried again.
    expect(screen.getByText(t.weightsTitle)).toBeTruthy();
    expect(field(0).props.value).toBe('80');
    const status = screen.getByTestId('import-status');
    expect(status).toHaveTextContent(text.errors.failed);
    expect(status.props.accessibilityRole).toBe('alert');
    expect(button(t.importButton)).toBeEnabled();
    const ready = fill(t.ready, { name: 'Programa' });
    expect(announce.mock.calls.filter(([said]) => said === ready)).toHaveLength(1);

    importMock.mockImplementation(actualImport);
    await press(t.importButton);
    expect(await screen.findByText(fill(t.doneActive, { name: 'Programa' }))).toBeTruthy();
    expect(testDb.db.select().from(programs).all()).toHaveLength(1);
  });
});

describe('a file that arrives while the screen is open', () => {
  const URI = 'content://x/a.gymroutine';

  function element() {
    return (
      <ImportRoutineScreen
        database={() => Promise.resolve(testDb.db as never)}
        files={{ readRoutineFile: read, pickRoutineFile: pick }}
        now={() => NOW}
        newId={() => `n${String(++counter).padStart(6, '0')}`}
      />
    );
  }

  function readyCalls(name: string) {
    return announce.mock.calls.filter(([said]) => said === fill(t.ready, { name })).length;
  }

  it('reads the same file again when it is opened again after the import', async () => {
    params.mockReturnValue({ uri: URI, at: '1' });
    await review(withoutWeights());
    await type(0, '80');
    await press(t.importButton);
    await screen.findByText(fill(t.doneActive, { name: 'Programa' }));
    expect(read).toHaveBeenCalledTimes(1);

    params.mockReturnValue({ uri: URI, at: '2' });
    await screen.rerender(element());
    await screen.findByText(t.weightsTitle);
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(fill(t.doneActive, { name: 'Programa' }))).toBeNull();
    expect(readyCalls('Programa')).toBe(2);
  });

  it('reads a file that arrives during a read when the first one ends', async () => {
    let finish: (result: OpenResult) => void = () => undefined;
    read.mockReturnValueOnce(new Promise<OpenResult>((resolve) => (finish = resolve)));
    params.mockReturnValue({ uri: URI, at: '1' });
    await renderScreen();
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));

    params.mockReturnValue({ uri: URI, at: '2' });
    read.mockResolvedValue({
      status: 'opened',
      text: withoutWeights((doc) => (doc.program.name = 'Otra')),
    });
    await screen.rerender(element());
    expect(read).toHaveBeenCalledTimes(1);

    await act(async () => finish({ status: 'opened', text: withoutWeights() }));
    expect(await screen.findByText('Rutina: Otra')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(readyCalls('Programa')).toBe(1);
    expect(readyCalls('Otra')).toBe(1);
  });
});

describe('the status line', () => {
  function status() {
    return screen.getByTestId('import-status');
  }

  it('is always there, empty, and a polite live region', async () => {
    params.mockReturnValue({});
    await renderScreen();
    expect(status()).toHaveTextContent('');
    expect(status().props.accessibilityLiveRegion).toBe('polite');
    expect(status().props.accessibilityRole).toBeUndefined();
  });

  it('shows the error of a picked file as an alert, without announcing it a second time', async () => {
    params.mockReturnValue({});
    await renderScreen();
    pick.mockResolvedValue({ status: 'opened', text: '{' });
    await press(t.pick);
    await screen.findByText(text.errors.notJson);
    expect(status()).toHaveTextContent(text.errors.notJson);
    expect(status().props.accessibilityRole).toBe('alert');
    expect(announce).not.toHaveBeenCalled();
  });

  it('shows the error of a file that comes by intent', async () => {
    read.mockResolvedValue({ status: 'tooLarge' });
    await renderScreen();
    await screen.findByText(text.errors.tooLarge);
    expect(status()).toHaveTextContent(text.errors.tooLarge);
  });

  it('shows the final message, and only there', async () => {
    await review(withoutWeights());
    await type(0, '80');
    await press(t.importButton);
    const done = fill(t.doneActive, { name: 'Programa' });
    await screen.findByText(done);
    expect(status()).toHaveTextContent(done);
    expect(status().props.accessibilityRole).toBeUndefined();
    expect(screen.getAllByText(done)).toHaveLength(1);
  });

  it('shows the summary of the weights and moves focus to the first one with an error', async () => {
    await review(withoutWeights());
    await type(1, 'abc');
    focus.mockClear();
    await press(t.importButton);
    await screen.findByText(t.fieldsSummary);
    expect(status()).toHaveTextContent(t.fieldsSummary);
    expect(status().props.accessibilityRole).toBe('alert');
    expect(focus).toHaveBeenCalledTimes(1);
    const [target, event] = focus.mock.calls.at(-1)!;
    expect(event).toBe('focus');
    expect(target.props.accessibilityLabel).toBe(labels()[0]);
  });
});

describe('files that cannot be imported', () => {
  async function refused(result: OpenResult | string, expected: string) {
    const before = state();
    if (typeof result === 'string') opens(result);
    else read.mockResolvedValue(result);
    await renderScreen();
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText(t.weightsTitle)).toBeNull();
    expect(state()).toEqual(before);
  }

  it('says the file is too large', async () => {
    await refused({ status: 'tooLarge' }, text.errors.tooLarge);
  });

  it('says it could not be read', async () => {
    await refused({ status: 'failed' }, text.errors.readFailed);
  });

  it('says a backup is not a routine', async () => {
    await refused(serializeBackup(minimalBackup()), text.errors.isBackup);
  });

  it('asks to update the app for a newer version', async () => {
    await refused(
      withWeights((doc) => ((doc as { version: number }).version = 2)),
      text.errors.newerVersion,
    );
  });

  it('says a broken file is not valid', async () => {
    await refused('{', text.errors.notJson);
  });

  it('says it is not a routine of the app', async () => {
    await refused('{"format":"other","version":1}', text.errors.notARoutine);
  });

  it('asks to update the app for an exercise it does not know', async () => {
    await refused(
      withWeights((doc) => {
        doc.slots[1]!.exerciseId = 'zz-unknown';
      }),
      text.errors.unknownExercise,
    );
  });

  it.each([
    'file:///data/user/0/x/y.gymroutine',
    'FILE:///sdcard/a.gymroutine',
    'https://x.y/a.gymroutine',
    '/data/x.gymroutine',
    '',
  ])('refuses %p without reading it', async (uri) => {
    params.mockReturnValue({ uri });
    opens(withWeights());
    const before = state();
    await renderScreen();
    expect(await screen.findByText(text.errors.readFailed)).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    expect(state()).toEqual(before);
    expect(button(t.goHome)).toBeTruthy();
  });

  it('reads a content URI written in capitals', async () => {
    params.mockReturnValue({ uri: 'CONTENT://x/a.gymroutine' });
    opens(withWeights());
    await renderScreen();
    expect(await screen.findByText(t.weightsTitle)).toBeTruthy();
    expect(read).toHaveBeenCalledWith('CONTENT://x/a.gymroutine');
  });
});

describe('without a file from another app', () => {
  beforeEach(() => params.mockReturnValue({}));

  it('offers to pick one and reads nothing until then', async () => {
    await renderScreen();
    expect(read).not.toHaveBeenCalled();
    pick.mockResolvedValue({ status: 'opened', text: withoutWeights() });
    await press(t.pick);
    expect(await screen.findByText(t.weightsTitle)).toBeTruthy();
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when the pick is canceled', async () => {
    await renderScreen();
    pick.mockResolvedValue({ status: 'canceled' });
    await press(t.pick);
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(button(t.pick)).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the error of a file that is not a routine and lets pick another', async () => {
    await renderScreen();
    pick.mockResolvedValue({ status: 'opened', text: '{' });
    await press(t.pick);
    expect(await screen.findByText(text.errors.notJson)).toBeTruthy();
    expect(button(t.pick)).toBeEnabled();
  });

  it('ignores a uri that is not a text', async () => {
    params.mockReturnValue({ uri: ['a', 'b'] });
    await renderScreen();
    expect(read).not.toHaveBeenCalled();
    expect(button(t.pick)).toBeTruthy();
  });
});

it('reads the file only once, also when the effects run twice', async () => {
  opens(withoutWeights());
  await render(
    <StrictMode>
      <ImportRoutineScreen
        database={() => Promise.resolve(testDb.db as never)}
        files={{ readRoutineFile: read, pickRoutineFile: pick }}
        now={() => NOW}
        newId={() => `n${String(++counter).padStart(6, '0')}`}
      />
    </StrictMode>,
  );
  await screen.findByText(t.weightsTitle);
  await act(async () => undefined);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith('content://x/a.gymroutine');
});

describe('errors that come by intent or at the end', () => {
  it('goes home from a file that is too large', async () => {
    read.mockResolvedValue({ status: 'tooLarge' });
    await renderScreen();
    await screen.findByText(text.errors.tooLarge);
    await press(t.goHome);
    expect(router.replace).toHaveBeenCalledWith('/');
  });

  it('keeps the review and says so when an exercise turns out unknown while importing', async () => {
    await review(withoutWeights());
    await type(0, '80');
    importMock.mockImplementation(() => {
      throw new RoutineImportError('unknownExercise', null);
    });
    const before = state();
    await press(t.importButton);
    await waitFor(() =>
      expect(screen.getByTestId('import-status')).toHaveTextContent(text.errors.unknownExercise),
    );
    expect(screen.getByText(t.weightsTitle)).toBeTruthy();
    expect(button(t.importButton)).toBeEnabled();
    expect(state()).toEqual(before);
  });
});
