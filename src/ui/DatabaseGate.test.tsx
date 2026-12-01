import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { DatabaseGate } from './DatabaseGate';

import { ForeignKeyViolationError } from '@/data/startup';
import type { SaveResult } from '@/features/backup/files';
import { strings } from '@/i18n';
import * as buttonModule from '@/ui/Button';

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

function insideScrollView(element: TestInstance): boolean {
  let node: TestInstance | null = element.parent;
  while (node) {
    if (node.type === 'RCTScrollView') return true;
    node = node.parent;
  }
  return false;
}

it('keeps every state inside a scroll view, for large fonts', async () => {
  const loading = await render(
    <DatabaseGate start={() => new Promise(() => undefined)}>{child()}</DatabaseGate>,
  );
  expect(insideScrollView(screen.getByText(strings.startup.loading))).toBe(true);
  await loading.unmount();

  const rescue = jest.fn();
  const integrity = await render(
    <DatabaseGate start={() => Promise.reject(new ForeignKeyViolationError(1))} rescue={rescue}>
      {child()}
    </DatabaseGate>,
  );
  expect(insideScrollView(await screen.findByText(strings.startup.integrityError))).toBe(true);
  expect(insideScrollView(screen.getByRole('button', { name: strings.startup.rescue }))).toBe(true);
  await integrity.unmount();

  await render(
    <DatabaseGate start={() => Promise.reject(new Error('disk full'))}>{child()}</DatabaseGate>,
  );
  expect(insideScrollView(await screen.findByRole('alert'))).toBe(true);
});

describe('rescue copy', () => {
  const integrityStart = () => Promise.reject(new ForeignKeyViolationError(1));
  const rescueLabel = strings.startup.rescue;

  it('offers the copy when the integrity check fails, and shows the name once saved', async () => {
    let finish: (result: SaveResult) => void = () => undefined;
    const rescue = jest.fn(() => new Promise<SaveResult>((done) => (finish = done)));
    await render(
      <DatabaseGate start={integrityStart} rescue={rescue}>
        {child()}
      </DatabaseGate>,
    );
    const button = await screen.findByRole('button', { name: rescueLabel });
    await fireEvent.press(button);
    expect(rescue).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: rescueLabel })).toBeDisabled();
    expect(screen.getByRole('button', { name: rescueLabel })).toBeBusy();

    await act(async () => finish({ status: 'saved', name: 'copia.gymbackup' }));
    expect(
      screen.getByText(strings.startup.rescueSaved.replace('{name}', 'copia.gymbackup')),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: rescueLabel })).toBeEnabled();
  });

  it('runs one rescue at a time even if a press beats the update', async () => {
    // A button that fires twice per press and ignores `disabled`: the second call arrives
    // before any re-render, so only the guard in the gate can stop it.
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
    const rescue = jest.fn(() => new Promise<SaveResult>((done) => (finish = done)));
    await render(
      <DatabaseGate start={integrityStart} rescue={rescue}>
        {child()}
      </DatabaseGate>,
    );
    await fireEvent.press(await screen.findByRole('button', { name: rescueLabel }));
    expect(rescue).toHaveBeenCalledTimes(1);

    await act(async () => finish({ status: 'saved', name: 'copia.gymbackup' }));
    await fireEvent.press(screen.getByRole('button', { name: rescueLabel }));
    expect(rescue).toHaveBeenCalledTimes(2);
  });

  it('shows nothing and enables the button again when the folder picker is canceled', async () => {
    const rescue = jest.fn().mockResolvedValue({ status: 'canceled' });
    await render(
      <DatabaseGate start={integrityStart} rescue={rescue}>
        {child()}
      </DatabaseGate>,
    );
    await fireEvent.press(await screen.findByRole('button', { name: rescueLabel }));
    expect(screen.getByRole('button', { name: rescueLabel })).toBeEnabled();
    expect(screen.queryByText(strings.startup.rescueFailed)).toBeNull();
    expect(screen.queryByText(/Copia guardada/)).toBeNull();
  });

  it('shows the error when saving fails', async () => {
    const rescue = jest.fn().mockResolvedValue({ status: 'failed' });
    await render(
      <DatabaseGate start={integrityStart} rescue={rescue}>
        {child()}
      </DatabaseGate>,
    );
    await fireEvent.press(await screen.findByRole('button', { name: rescueLabel }));
    expect(await screen.findByText(strings.startup.rescueFailed)).toBeTruthy();
  });

  it('has no button without a rescue function', async () => {
    await render(<DatabaseGate start={integrityStart}>{child()}</DatabaseGate>);
    expect(await screen.findByText(strings.startup.integrityError)).toBeTruthy();
    expect(screen.queryByRole('button', { name: rescueLabel })).toBeNull();
  });

  it('has no button for another startup error', async () => {
    const rescue = jest.fn();
    await render(
      <DatabaseGate start={() => Promise.reject(new Error('disk full'))} rescue={rescue}>
        {child()}
      </DatabaseGate>,
    );
    expect(await screen.findByText(strings.startup.error)).toBeTruthy();
    expect(screen.queryByRole('button', { name: rescueLabel })).toBeNull();
  });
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
