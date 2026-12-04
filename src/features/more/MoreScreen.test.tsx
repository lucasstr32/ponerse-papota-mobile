import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { MoreScreen } from '@/features/more/MoreScreen';
import { strings } from '@/i18n';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const text = strings.more;

beforeEach(() => {
  (router.push as jest.Mock).mockClear();
});

it('has the title as a header', async () => {
  await render(<MoreScreen version="9.9.9" />);
  expect(screen.getByRole('header', { name: text.title })).toBeTruthy();
});

it('opens the backups from a button', async () => {
  await render(<MoreScreen version="9.9.9" />);
  expect(screen.queryByRole('link', { name: text.backup })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: text.backup }));
  expect(router.push).toHaveBeenCalledWith('/backup');
});

it('shows the name, the version and the privacy line in the about section', async () => {
  await render(<MoreScreen version="9.9.9" />);
  expect(screen.getByRole('header', { name: text.about })).toBeTruthy();
  expect(screen.getByText(text.appName)).toBeTruthy();
  expect(screen.getByText('Versión 9.9.9')).toBeTruthy();
  expect(screen.getByText(text.privacy)).toBeTruthy();
});
