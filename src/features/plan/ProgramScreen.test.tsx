import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { blocks, days, programs } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { ProgramScreen } from '@/features/plan/ProgramScreen';
import { strings } from '@/i18n';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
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
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  testDb.close();
  jest.restoreAllMocks();
});

function programId(): string {
  return testDb.db.select({ id: programs.id }).from(programs).get()?.id ?? 'none';
}

function renderScreen() {
  return render(<ProgramScreen database={() => Promise.resolve(testDb.db as never)} />);
}

it('shows the name, the block and the days in order', async () => {
  await renderScreen();
  expect(await screen.findByRole('header', { name: NAME })).toBeTruthy();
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
  expect(screen.queryByText(/^Semanas:/)).toBeNull();
});

it('says the program is gone and goes back', async () => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ programId: 'missing' });
  await renderScreen();
  expect(await screen.findByText(text.notFound)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: text.back }));
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('says so when the database fails', async () => {
  await render(<ProgramScreen database={() => Promise.reject(new Error('no database'))} />);
  expect(await screen.findByRole('alert', { name: text.loadFailed })).toBeTruthy();
});
