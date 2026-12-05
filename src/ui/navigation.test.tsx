import { act } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Stack } from 'expo-router/stack';
import {
  fireEvent as routerFireEvent,
  renderRouter,
  screen as routerScreen,
} from 'expo-router/testing-library';
import { Linking, Text } from 'react-native';

import { unstable_settings } from '../../app/_layout';
import { redirectSystemPath } from '../../app/+native-intent';

import { minimalRoutine } from '@/data/routine/routine.fixtures';
import { prepareDatabase } from '@/data/startup';
import { applyMigrations, createTestDatabase, type TestDatabase } from '@/data/test-db.fixtures';
import type { OpenResult } from '@/features/backup/files';
import { ImportRoutineScreen } from '@/features/routine/ImportRoutineScreen';
import { strings } from '@/i18n';
import { TabsLayout } from '@/ui/TabsLayout';

jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));
jest.mock('expo-file-system', () => ({ Directory: {}, File: {}, Paths: {} }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

const t = strings.routine.import;
const URL = 'content://x/a.gymroutine';
const NOW = new Date(2026, 11, 1, 9, 5);

let testDb: TestDatabase;
let read: jest.Mock<Promise<OpenResult>, [string]>;
let counter: number;

beforeEach(async () => {
  counter = 0;
  testDb = await createTestDatabase({ migrate: false });
  await prepareDatabase(testDb.db, () => applyMigrations(testDb.db));
  read = jest.fn();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  testDb.close();
  jest.restoreAllMocks();
});

function validFile() {
  read.mockResolvedValue({ status: 'opened', text: JSON.stringify(minimalRoutine()) });
}

let app: Awaited<ReturnType<typeof renderRouter>>;

async function renderApp(initialUrl: string | null) {
  app = await renderRouter(
    {
      _layout: {
        default: () => <Stack screenOptions={{ headerShown: false }} />,
        unstable_settings,
      },
      '+native-intent': { redirectSystemPath },
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': () => <Text>entrenar</Text>,
      '(tabs)/routine': () => <Text>rutina</Text>,
      '(tabs)/more': () => <Text>mas</Text>,
      import: () => (
        <ImportRoutineScreen
          database={() => Promise.resolve(testDb.db as never)}
          files={{ readRoutineFile: read, pickRoutineFile: jest.fn() }}
          now={() => NOW}
          newId={() => `n${String(++counter).padStart(6, '0')}`}
        />
      ),
    },
    // `null`, not `undefined`: without a URL the router asks the system for the one that opened
    // the app, while `undefined` takes the default `/`.
    { initialUrl },
  );
}

/** Starts the app as the system does when another app opens a file with it. */
function openFile() {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(URL);
  return renderApp(null);
}

function rootRoutes() {
  return app.getRouterState()?.routes.length;
}

function trainSelected() {
  return routerScreen.getByRole('tab', {
    name: new RegExp(strings.tabs.train),
    selected: true,
  });
}

it('opens a shared file over the tabs and goes back to them', async () => {
  validFile();
  await openFile();
  expect(routerScreen).toHavePathname('/import');
  await routerScreen.findByText(t.importButton);
  await act(() => router.back());
  expect(routerScreen).toHavePathname('/');
  expect(trainSelected()).toBeTruthy();
});

it('goes home from a file that cannot be read, leaving one route', async () => {
  read.mockResolvedValue({ status: 'failed' });
  await openFile();
  await routerFireEvent.press(await routerScreen.findByRole('button', { name: t.goHome }));
  expect(routerScreen).toHavePathname('/');
  expect(trainSelected()).toBeTruthy();
  expect(rootRoutes()).toBe(1);
});

it('cancels an import started from the Routine tab, leaving one route', async () => {
  validFile();
  await renderApp('/routine');
  await act(() => router.push(`/import?uri=${encodeURIComponent(URL)}&at=1`));
  await routerFireEvent.press(await routerScreen.findByRole('button', { name: t.cancel }));
  expect(routerScreen).toHavePathname('/');
  expect(trainSelected()).toBeTruthy();
  expect(rootRoutes()).toBe(1);
});

it('goes home after importing, leaving one route', async () => {
  validFile();
  await openFile();
  await routerFireEvent.press(await routerScreen.findByRole('button', { name: t.importButton }));
  await routerFireEvent.press(await routerScreen.findByRole('button', { name: t.goHome }));
  expect(routerScreen).toHavePathname('/');
  expect(trainSelected()).toBeTruthy();
  expect(rootRoutes()).toBe(1);
});
