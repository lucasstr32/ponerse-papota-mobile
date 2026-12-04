import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { ConfirmPanel } from './ConfirmPanel';

let focus: jest.SpyInstance;

beforeEach(() => {
  focus = jest
    .spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

function panel(props: Partial<React.ComponentProps<typeof ConfirmPanel>> = {}) {
  const onConfirm = jest.fn();
  const onCancel = jest.fn();
  const element = (
    <ConfirmPanel
      message="Se borra todo."
      confirmLabel="Sí, borrar"
      cancelLabel="Cancelar"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />
  );
  return { element, onConfirm, onCancel };
}

it('shows the message and the two named buttons', async () => {
  await render(panel().element);
  expect(screen.getByText('Se borra todo.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Sí, borrar' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
});

it('calls each callback once', async () => {
  const { element, onConfirm, onCancel } = panel();
  await render(element);
  await fireEvent.press(screen.getByRole('button', { name: 'Sí, borrar' }));
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onConfirm).toHaveBeenCalledTimes(1);
});

it('disables both buttons while busy', async () => {
  const { element, onConfirm, onCancel } = panel({ busy: true });
  await render(element);
  await fireEvent.press(screen.getByRole('button', { name: 'Sí, borrar' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Sí, borrar', disabled: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancelar', disabled: true })).toBeTruthy();
});

it('sends the accessibility focus to the message when it mounts', async () => {
  await render(panel().element);
  // The test renderer may mount the effect more than once; every call must target the message.
  expect(focus).toHaveBeenCalled();
  for (const [node, event] of focus.mock.calls as [{ props: { children: string } }, string][]) {
    expect(node.props.children).toBe('Se borra todo.');
    expect(event).toBe('focus');
  }
});
