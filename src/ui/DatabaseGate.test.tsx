import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { DatabaseGate } from './DatabaseGate';

import { ForeignKeyViolationError } from '@/data/startup';
import { strings } from '@/i18n';

// The gate takes the starter as a prop; this keeps the real database out of the test.
jest.mock('@/data/db', () => ({ startDatabase: jest.fn() }));

function child() {
  return <Text>contenido</Text>;
}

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

it('starts only once and ignores a result that arrives after unmounting', async () => {
  let resolve: () => void = () => undefined;
  const start = jest.fn(() => new Promise<void>((done) => (resolve = done)));
  const view = await render(<DatabaseGate start={start}>{child()}</DatabaseGate>);
  await view.unmount();
  resolve();
  expect(start).toHaveBeenCalledTimes(1);
});
