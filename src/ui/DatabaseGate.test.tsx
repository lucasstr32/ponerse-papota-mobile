import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { DatabaseGate } from './DatabaseGate';

import { ForeignKeyViolationError } from '@/data/startup';
import { strings } from '@/i18n';

// The gate takes the starter as a prop; this keeps the real database out of the test.
jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));

function child() {
  return <Text>contenido</Text>;
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('shows the loading text and no children while the database starts', async () => {
  await render(<DatabaseGate start={() => new Promise(() => undefined)}>{child()}</DatabaseGate>);
  expect(screen.getByText(strings.startup.loading)).toBeTruthy();
  expect(screen.queryByText('contenido')).toBeNull();
});

it('shows the children once the database is ready', async () => {
  await render(<DatabaseGate start={() => Promise.resolve()}>{child()}</DatabaseGate>);
  expect(await screen.findByText('contenido')).toBeTruthy();
  expect(screen.queryByText(strings.startup.loading)).toBeNull();
});

it('shows the error and no children when it fails', async () => {
  await render(
    <DatabaseGate start={() => Promise.reject(new Error('disk full'))}>{child()}</DatabaseGate>,
  );
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByText(strings.startup.error)).toBeTruthy();
  expect(screen.queryByText('contenido')).toBeNull();
  expect(screen.queryByText(strings.startup.loading)).toBeNull();
});

it('logs the startup error in development only', async () => {
  const log = jest.mocked(console.error);
  const err = new Error('disk full');
  const first = await render(
    <DatabaseGate start={() => Promise.reject(err)}>{child()}</DatabaseGate>,
  );
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(log).toHaveBeenCalledWith('[database]', err);

  await first.unmount();
  log.mockClear();
  const flags = globalThis as unknown as { __DEV__: boolean };
  const previous = flags.__DEV__;
  flags.__DEV__ = false;
  try {
    await render(<DatabaseGate start={() => Promise.reject(err)}>{child()}</DatabaseGate>);
    expect(await screen.findByRole('alert')).toBeTruthy();
  } finally {
    flags.__DEV__ = previous;
  }
  expect(log).not.toHaveBeenCalled();
});

it('explains that reopening will not fix a broken database', async () => {
  await render(
    <DatabaseGate start={() => Promise.reject(new ForeignKeyViolationError(1))}>
      {child()}
    </DatabaseGate>,
  );
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByText(strings.startup.integrityError)).toBeTruthy();
  expect(screen.queryByText(strings.startup.error)).toBeNull();
  expect(screen.queryByText('contenido')).toBeNull();
  expect(screen.queryByText(strings.startup.loading)).toBeNull();
});

it('ignores a late failure from a previous start', async () => {
  let reject1: (error: Error) => void = () => undefined;
  const start1 = jest.fn(() => new Promise<void>((_, fail) => (reject1 = fail)));
  const start2 = jest.fn(() => Promise.resolve());
  const view = await render(<DatabaseGate start={start1}>{child()}</DatabaseGate>);
  await view.rerender(<DatabaseGate start={start2}>{child()}</DatabaseGate>);
  expect(await screen.findByText('contenido')).toBeTruthy();

  const lateError = new Error('late');
  const log = jest.mocked(console.error);
  await act(async () => reject1(lateError));

  expect(log).toHaveBeenCalledWith('[database]', lateError);
  expect(screen.getByText('contenido')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(start1).toHaveBeenCalledTimes(1);
  expect(start2).toHaveBeenCalledTimes(1);
});

it('ignores a late success from a previous start', async () => {
  let resolve1: () => void = () => undefined;
  const start1 = jest.fn(() => new Promise<void>((done) => (resolve1 = done)));
  const start2 = jest.fn(() => Promise.reject(new Error('disk full')));
  const view = await render(<DatabaseGate start={start1}>{child()}</DatabaseGate>);
  await view.rerender(<DatabaseGate start={start2}>{child()}</DatabaseGate>);
  expect(await screen.findByRole('alert')).toBeTruthy();

  await act(async () => resolve1());

  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.queryByText('contenido')).toBeNull();
  expect(start1).toHaveBeenCalledTimes(1);
  expect(start2).toHaveBeenCalledTimes(1);
});
