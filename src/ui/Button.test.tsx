import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from './Button';

it('has the role of a button and its label as the name', async () => {
  await render(<Button label="Exportar" onPress={() => undefined} />);
  expect(screen.getByRole('button', { name: 'Exportar' })).toBeTruthy();
});

it('says whether the panel it opens is expanded', async () => {
  const { rerender } = await render(<Button label="Opciones" expanded />);
  expect(screen.getByRole('button', { name: 'Opciones', expanded: true })).toBeTruthy();
  await rerender(<Button label="Opciones" expanded={false} />);
  expect(screen.getByRole('button', { name: 'Opciones', expanded: false })).toBeTruthy();
});

it('calls onPress when pressed', async () => {
  const onPress = jest.fn();
  await render(<Button label="Exportar" onPress={onPress} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Exportar' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('does not call onPress when disabled, and says it is disabled', async () => {
  const onPress = jest.fn();
  await render(<Button label="Exportar" onPress={onPress} disabled />);
  const button = screen.getByRole('button', { name: 'Exportar' });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(button).toBeDisabled();
});

it('does not call onPress while busy, and says it is busy', async () => {
  const onPress = jest.fn();
  await render(<Button label="Exportar" onPress={onPress} busy />);
  const button = screen.getByRole('button', { name: 'Exportar' });
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(button).toBeBusy();
});

it('is not busy or disabled by default', async () => {
  await render(<Button label="Exportar" onPress={() => undefined} variant="danger" />);
  const button = screen.getByRole('button', { name: 'Exportar' });
  expect(button).toBeEnabled();
  expect(button).not.toBeBusy();
});
