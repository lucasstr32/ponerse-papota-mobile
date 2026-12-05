import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { addDay, duplicateDay } from '@/data/plan/days';
import { PlanEditError } from '@/data/plan/inputs';
import { insertSession } from '@/data/plan/plan.fixtures';
import { saveBlock } from '@/data/plan/programs';
import { readProgramPlan } from '@/data/plan/read';
import { blocks, days, programs } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import {
  applyMigrations,
  createTestDatabase,
  dumpTables,
  type TestDatabase,
} from '@/data/test-db.fixtures';
import { ProgramScreen } from '@/features/plan/ProgramScreen';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';
import * as theme from '@/ui/theme';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('@/data/plan/days', () => {
  const actual = jest.requireActual<typeof import('@/data/plan/days')>('@/data/plan/days');
  return {
    ...actual,
    addDay: jest.fn(actual.addDay),
    duplicateDay: jest.fn(actual.duplicateDay),
  };
});
jest.mock('@/data/plan/programs', () => {
  const actual = jest.requireActual<typeof import('@/data/plan/programs')>('@/data/plan/programs');
  return { ...actual, saveBlock: jest.fn(actual.saveBlock) };
});
const actualPrograms =
  jest.requireActual<typeof import('@/data/plan/programs')>('@/data/plan/programs');
const actualDays = jest.requireActual<typeof import('@/data/plan/days')>('@/data/plan/days');
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { back: jest.fn() },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useLocalSearchParams: jest.fn(),
  };
});

const text = strings.plan;
const NOW = new Date(2026, 11, 1, 9, 5);
const NAME = 'Torso / Pierna — 4 días';

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  let counter = 0;
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `seed${++counter}` });
  (useLocalSearchParams as jest.Mock).mockReturnValue({ programId: programId() });
  (router.back as jest.Mock).mockClear();
  (addDay as jest.Mock).mockReset();
  (addDay as jest.Mock).mockImplementation(actualDays.addDay);
  (duplicateDay as jest.Mock).mockReset();
  (duplicateDay as jest.Mock).mockImplementation(actualDays.duplicateDay);
  (saveBlock as jest.Mock).mockReset();
  (saveBlock as jest.Mock).mockImplementation(actualPrograms.saveBlock);
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  expect(Alert.alert).not.toHaveBeenCalled();
  testDb.close();
  jest.restoreAllMocks();
});

function programId(): string {
  return testDb.db.select({ id: programs.id }).from(programs).get()?.id ?? 'none';
}

let ids = 0;

function renderScreen() {
  return render(
    <ProgramScreen
      database={() => Promise.resolve(testDb.db as never)}
      now={() => NOW}
      newId={() => `new${String(++ids).padStart(6, '0')}`}
    />,
  );
}

function button(name: string) {
  return screen.getByRole('button', { name });
}

async function press(name: string) {
  await fireEvent.press(button(name));
}

/** The scroll view around an element, as the renderer has it. */
function scrollViewOf(element: TestInstance): TestInstance | null {
  for (let node = element.parent; node; node = node.parent) {
    if (node.type === 'RCTScrollView') return node;
  }
  return null;
}

/** The days of the seeded program, in order. */
function dayRows() {
  return testDb.db
    .select()
    .from(days)
    .all()
    .sort((a, b) => a.position - b.position);
}

it('shows the name, the block and the days in order', async () => {
  await renderScreen();
  expect(await screen.findByRole('header', { name: NAME })).toBeTruthy();
  expect(screen.getByRole('header', { name: text.blockTitle })).toBeTruthy();
  expect(screen.getByText('Bloque 1')).toBeTruthy();
  expect(screen.getByText('Semanas: 4')).toBeTruthy();
  expect(screen.getByText('Descarga en la semana 4')).toBeTruthy();
  expect(screen.getByText('RIR por semana: 3 · 2 · 1–2 · control')).toBeTruthy();
  const names = ['Pierna A', 'Torso A', 'Pierna B', 'Torso B'];
  const weekdays = ['Lunes', 'Martes', 'Jueves', 'Viernes'];
  const texts = screen.getAllByText(new RegExp(`^(${[...names, ...weekdays].join('|')})$`));
  expect(texts.map((node) => node.props.children)).toEqual(
    names.flatMap((name, i) => [name, weekdays[i]]),
  );
  expect(screen.getAllByText('Ejercicios: 7')).toHaveLength(4);
});

it('says the program has no days', async () => {
  testDb.db.delete(days).run();
  await renderScreen();
  expect(await screen.findByText(text.noDays)).toBeTruthy();
});

it('says the program has no block', async () => {
  testDb.db.delete(blocks).run();
  await renderScreen();
  expect(await screen.findByText(text.noBlock)).toBeTruthy();
  expect(screen.getByRole('header', { name: text.blockTitle })).toBeTruthy();
  expect(screen.queryByText(/^Semanas:/)).toBeNull();
});

it('says the program is gone and goes back', async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ programId: 'missing' });
  await renderScreen();
  expect(await screen.findByText(text.notFound)).toBeTruthy();
  expect(screen.getByRole('header', { name: text.title })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: text.back }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('says so when the database fails', async () => {
  await render(<ProgramScreen database={() => Promise.reject(new Error('no database'))} />);
  expect(await screen.findByRole('alert', { name: text.loadFailed })).toBeTruthy();
  expect(screen.getByRole('header', { name: text.title })).toBeTruthy();
});

it('paints the theme background while it loads', async () => {
  jest.spyOn(theme, 'useThemeColors').mockReturnValue({
    background: '#010203',
    text: '#000000',
    muted: '#000000',
    primary: '#000000',
    danger: '#000000',
  });
  await render(<ProgramScreen database={() => new Promise(() => undefined)} />);
  expect(screen.root).toHaveStyle({ backgroundColor: '#010203' });
});

describe('adding and editing days', () => {
  const nameField = () => screen.getByLabelText(text.dayNameLabel);

  it('lets the first tap reach Save while the keyboard is open', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(text.addDay);
    expect(scrollViewOf(button(text.save))?.props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('adds a day last, with the proposed name and the chosen weekday', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(text.addDay);
    expect(nameField().props.value).toBe('Día 5');
    expect(screen.getByRole('radio', { name: 'Sin día', checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Sábado' }));
    await press(text.save);
    expect(await screen.findByText(text.dayAdded)).toBeTruthy();
    const rows = dayRows();
    expect(rows).toHaveLength(5);
    expect(rows[4]).toMatchObject({ name: 'Día 5', weekday: 6, position: 4 });
    expect(screen.getByText('Día 5')).toBeTruthy();
    expect(screen.getByText('Sábado')).toBeTruthy();
  });

  it('refuses an empty name next to its field and writes nothing', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(text.addDay);
    await fireEvent.changeText(nameField(), '   ');
    const before = dumpTables(testDb.sqlite);
    await press(text.save);
    expect(await screen.findByText(strings.plan.errors.nameEmpty)).toBeTruthy();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });

  it('says when the program already has the most days', async () => {
    (addDay as jest.Mock).mockImplementation(() => {
      throw new PlanEditError('tooManyDays');
    });
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(text.addDay);
    await press(text.save);
    expect(
      await screen.findByRole('alert', { name: fill(text.errors.tooManyDays, { max: 30 }) }),
    ).toBeTruthy();
    expect(dayRows()).toHaveLength(4);
  });

  it('edits the name and clears the weekday with "Sin día"', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(fill(text.dayOptions, { name: 'Pierna A' }));
    expect(
      screen.getByRole('button', {
        name: fill(text.dayOptions, { name: 'Pierna A' }),
        expanded: true,
      }),
    ).toBeTruthy();
    await press(fill(text.editDay, { name: 'Pierna A' }));
    expect(nameField().props.value).toBe('Pierna A');
    expect(screen.getByRole('radio', { name: 'Lunes', checked: true })).toBeTruthy();
    await fireEvent.changeText(nameField(), 'Piernas');
    await fireEvent.press(screen.getByRole('radio', { name: 'Sin día' }));
    await press(text.save);
    expect(await screen.findByText(text.dayUpdated)).toBeTruthy();
    expect(dayRows()[0]).toMatchObject({ name: 'Piernas', weekday: null });
    expect(screen.getByText('Piernas')).toBeTruthy();
  });
});

describe('reordering and duplicating days', () => {
  const order = () => dayRows().map((day) => day.name);

  async function openOptions(name: string) {
    await screen.findByRole('header', { name: NAME });
    await press(fill(text.dayOptions, { name }));
  }

  it('disables "up" on the first day and "down" on the last', async () => {
    await renderScreen();
    await openOptions('Pierna A');
    expect(
      screen.getByRole('button', { name: fill(text.moveUp, { name: 'Pierna A' }) }),
    ).toBeDisabled();
    await press(fill(text.dayOptions, { name: 'Torso B' }));
    expect(
      screen.getByRole('button', { name: fill(text.moveDown, { name: 'Torso B' }) }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: fill(text.moveUp, { name: 'Torso B' }) }),
    ).toBeEnabled();
  });

  it('moves a day down, announces its new place and keeps its options open', async () => {
    await renderScreen();
    await openOptions('Pierna A');
    await press(fill(text.moveDown, { name: 'Pierna A' }));
    expect(
      await screen.findByText(fill(text.moved, { name: 'Pierna A', n: 2, total: 4 })),
    ).toBeTruthy();
    expect(order()).toEqual(['Torso A', 'Pierna A', 'Pierna B', 'Torso B']);
    expect(
      screen.getByRole('button', { name: fill(text.moveUp, { name: 'Pierna A' }) }),
    ).toBeEnabled();
  });

  it('moves a day up', async () => {
    await renderScreen();
    await openOptions('Pierna B');
    await press(fill(text.moveUp, { name: 'Pierna B' }));
    await screen.findByText(fill(text.moved, { name: 'Pierna B', n: 2, total: 4 }));
    expect(order()).toEqual(['Pierna A', 'Pierna B', 'Torso A', 'Torso B']);
  });

  it('duplicates a day right after it, with no weekday and the same exercises', async () => {
    await renderScreen();
    await openOptions('Pierna A');
    await press(fill(text.duplicate, { name: 'Pierna A' }));
    await screen.findByText(fill(text.duplicated, { name: 'Pierna A' }));
    expect(order()).toEqual(['Pierna A', 'Pierna A (copia)', 'Torso A', 'Pierna B', 'Torso B']);
    expect(dayRows()[1]!.weekday).toBeNull();
    expect(screen.getByText('Pierna A (copia)')).toBeTruthy();
    expect(screen.getAllByText('Sin día')).toHaveLength(1);
    expect(screen.getAllByText('Ejercicios: 7')).toHaveLength(5);
  });

  it.each(['tooManyDays', 'tooManySlots'] as const)('says why a copy fails: %s', async (code) => {
    (duplicateDay as jest.Mock).mockImplementation(() => {
      throw new PlanEditError(code);
    });
    await renderScreen();
    await openOptions('Pierna A');
    await press(fill(text.duplicate, { name: 'Pierna A' }));
    const expected =
      code === 'tooManyDays'
        ? fill(text.errors.tooManyDays, { max: 30 })
        : fill(text.errors.tooManySlots, { max: 300 });
    expect(await screen.findByRole('alert', { name: expected })).toBeTruthy();
    expect(order()).toHaveLength(4);
  });
});

describe('deleting a day', () => {
  async function askToDelete(name: string) {
    await screen.findByRole('header', { name: NAME });
    await press(fill(text.dayOptions, { name }));
    await press(fill(text.deleteDay, { name }));
  }

  it('deletes nothing when it is canceled', async () => {
    await renderScreen();
    await askToDelete('Torso A');
    expect(screen.getByText(fill(text.deleteDayMessage, { name: 'Torso A' }))).toBeTruthy();
    const before = dumpTables(testDb.sqlite);
    await press(text.cancel);
    expect(dumpTables(testDb.sqlite)).toEqual(before);
    expect(screen.queryByText(fill(text.deleteDayMessage, { name: 'Torso A' }))).toBeNull();
  });

  it('deletes the day and leaves the positions in 0..2 once confirmed', async () => {
    await renderScreen();
    await askToDelete('Torso A');
    expect(dayRows()).toHaveLength(4);
    await press(fill(text.deleteDayConfirm, { name: 'Torso A' }));
    expect(await screen.findByText(fill(text.dayDeleted, { name: 'Torso A' }))).toBeTruthy();
    expect(dayRows().map((day) => [day.name, day.position])).toEqual([
      ['Pierna A', 0],
      ['Pierna B', 1],
      ['Torso B', 2],
    ]);
    expect(screen.queryByText('Torso A')).toBeNull();
  });

  it.each([text.addDay, text.editBlock])(
    'closes the delete confirmation when %s opens',
    async (opener) => {
      await renderScreen();
      await askToDelete('Torso A');
      await press(opener);
      expect(screen.queryByText(fill(text.deleteDayMessage, { name: 'Torso A' }))).toBeNull();
      expect(button(text.save)).toBeTruthy();
    },
  );

  it('does not touch the sessions already logged', async () => {
    const day = readProgramPlan(testDb.db, programId())!.days[1]!;
    expect(day.name).toBe('Torso A');
    const slot = day.slots[0]!;
    insertSession(testDb.db, {
      id: 'logged',
      createdAt: '2026-11-30T09:00:00.000-03:00',
      programId: programId(),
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
    await askToDelete('Torso A');
    await press(fill(text.deleteDayConfirm, { name: 'Torso A' }));
    expect(await screen.findByText(fill(text.dayDeleted, { name: 'Torso A' }))).toBeTruthy();
    expect(logged()).toEqual(before);
  });
});

describe('editing the block', () => {
  const block = () => testDb.db.select().from(blocks).get()!;

  it('changes the weeks of the block and keeps its start and its reference maxes', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    const before = block();
    await press(text.editBlock);
    await fireEvent.press(screen.getByRole('radio', { name: fill(text.weeksMany, { n: 5 }) }));
    await press(text.save);
    expect(await screen.findByText(text.blockSaved)).toBeTruthy();
    const after = block();
    expect(after.weeks).toBe(5);
    expect(after.rirByWeek).toEqual(['3', '2', '1–2', 'control', '2']);
    expect(after.startAt).toBe(before.startAt);
    expect(after.refOneRm).toEqual(before.refOneRm);
    expect(screen.getByText('Semanas: 5')).toBeTruthy();
  });

  it('creates a block when the program has none', async () => {
    testDb.db.delete(blocks).run();
    await renderScreen();
    await screen.findByText(text.noBlock);
    await press(text.createBlock);
    expect(screen.getByLabelText(text.blockNameLabel).props.value).toBe('Bloque 1');
    await press(text.save);
    expect(await screen.findByText(text.blockSaved)).toBeTruthy();
    expect(block()).toMatchObject({ name: 'Bloque 1', weeks: 4, deloadWeek: 3, endAt: null });
    expect(screen.queryByText(text.noBlock)).toBeNull();
  });

  it('shows an empty RIR next to its field and writes nothing', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    await press(text.editBlock);
    await fireEvent.changeText(screen.getByLabelText(fill(text.rirLabel, { n: 2 })), '');
    const before = dumpTables(testDb.sqlite);
    await press(text.save);
    expect(await screen.findByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeTruthy();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
    await fireEvent.changeText(screen.getByLabelText(fill(text.rirLabel, { n: 2 })), '1');
    expect(screen.queryByText(fill(text.errors.rirEmpty, { n: 2 }))).toBeNull();
  });

  it('says when the block cannot be saved for a reason with no field', async () => {
    (saveBlock as jest.Mock).mockImplementation(() => {
      throw new PlanEditError('invalid', [{ path: ['weeks'], code: 'too_big' }]);
    });
    await renderScreen();
    await screen.findByRole('header', { name: NAME });
    const before = dumpTables(testDb.sqlite);
    await press(text.editBlock);
    await press(text.save);
    expect(await screen.findByRole('alert', { name: text.errors.saveFailed })).toBeTruthy();
    expect(dumpTables(testDb.sqlite)).toEqual(before);
  });
});
