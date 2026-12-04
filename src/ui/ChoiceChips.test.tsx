import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ChoiceChips } from './ChoiceChips';

const options = [
  { value: null, label: 'Sin día' },
  { value: 1, label: 'Lun', accessibilityLabel: 'Lunes' },
  { value: 2, label: 'Mar', accessibilityLabel: 'Martes' },
];

it('shows each option as a radio, with the chosen one checked', async () => {
  await render(<ChoiceChips label="Día" options={options} value={1} onChange={jest.fn()} />);
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  expect(screen.getByRole('radio', { name: 'Lunes', checked: true })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Martes', checked: false })).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'Sin día', checked: false })).toBeTruthy();
});

it('tells the value of the option that is pressed, null included', async () => {
  const onChange = jest.fn();
  await render(<ChoiceChips label="Día" options={options} value={1} onChange={onChange} />);
  await fireEvent.press(screen.getByRole('radio', { name: 'Martes' }));
  expect(onChange).toHaveBeenLastCalledWith(2);
  await fireEvent.press(screen.getByRole('radio', { name: 'Sin día' }));
  expect(onChange).toHaveBeenLastCalledWith(null);
});

it('changes nothing when disabled', async () => {
  const onChange = jest.fn();
  await render(
    <ChoiceChips label="Día" options={options} value={1} onChange={onChange} disabled />,
  );
  await fireEvent.press(screen.getByRole('radio', { name: 'Martes' }));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: 'Martes', disabled: true })).toBeTruthy();
});

it('is at least 48 dp and wraps onto the next line', async () => {
  await render(<ChoiceChips label="Día" options={options} value={1} onChange={jest.fn()} />);
  const style = StyleSheet.flatten(screen.getByRole('radio', { name: 'Lunes' }).props.style);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
  expect(style.minWidth).toBeGreaterThanOrEqual(48);
  const row = screen.getByRole('radio', { name: 'Lunes' }).parent;
  expect(StyleSheet.flatten(row?.props.style).flexWrap).toBe('wrap');
});
