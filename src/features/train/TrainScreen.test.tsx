import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { programs } from '@/data/schema';
import { seedStarterProgram } from '@/data/seed/starter-program';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import { TrainScreen } from '@/features/train/TrainScreen';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { navigate: jest.fn() },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});

const text = strings.train;
const NOW = new Date(2026, 11, 1, 9, 5);
const NAME = 'Torso / Pierna — 4 días';

let testDb: TestDatabase;

beforeEach(async () => {
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  (router.navigate as jest.Mock).mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  testDb.close();
  jest.restoreAllMocks();
});

function renderScreen() {
  return render(<TrainScreen database={() => Promise.resolve(testDb.db as never)} />);
}

it('shows the empty state and a way to the routine tab when there are no routines', async () => {
  await renderScreen();
  expect(await screen.findByText(text.empty)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: text.goToRoutine }));
  expect(router.navigate).toHaveBeenCalledWith('/routine');
});

function seed() {
  let counter = 0;
  seedStarterProgram(testDb.db, { now: NOW, newId: () => `seed${++counter}` });
}

it('shows the active routine', async () => {
  seed();
  await renderScreen();
  expect(await screen.findByText(fill(text.active, { name: NAME }))).toBeTruthy();
  expect(screen.getByRole('header', { name: text.title })).toBeTruthy();
  expect(screen.getByRole('button', { name: text.goToRoutine })).toBeTruthy();
});

it('says there is no active routine when the only one is inactive', async () => {
  seed();
  testDb.db.update(programs).set({ active: false }).run();
  await renderScreen();
  expect(await screen.findByText(text.noActive)).toBeTruthy();
  expect(screen.queryByText(text.empty)).toBeNull();
  expect(screen.getByRole('button', { name: text.goToRoutine })).toBeTruthy();
});

it('says so when the database fails', async () => {
  await render(<TrainScreen database={() => Promise.reject(new Error('no database'))} />);
  expect(await screen.findByRole('alert', { name: strings.routine.listFailed })).toBeTruthy();
  expect(screen.queryByText(text.empty)).toBeNull();
});
