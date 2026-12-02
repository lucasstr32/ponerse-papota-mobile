import { render, screen } from '@testing-library/react-native';
import {
  fireEvent as routerFireEvent,
  renderRouter,
  screen as routerScreen,
} from 'expo-router/testing-library';
import { Text } from 'react-native';

import { HomeScreen } from './HomeScreen';

import { strings } from '@/i18n';

it('renders the title and the empty state', async () => {
  await render(<HomeScreen />);
  expect(screen.getByRole('header', { name: strings.home.title })).toBeTruthy();
  expect(screen.getByText(strings.home.empty)).toBeTruthy();
});

it('opens the routines screen from the home link', async () => {
  await renderRouter(
    { index: HomeScreen, routines: () => <Text>rutinas</Text> },
    { initialUrl: '/' },
  );
  await routerFireEvent.press(routerScreen.getByRole('link', { name: strings.home.routinesLink }));
  expect(routerScreen).toHavePathname('/routines');
  expect(routerScreen.getByText('rutinas')).toBeTruthy();
});

it('opens the backup screen from the home link', async () => {
  await renderRouter({ index: HomeScreen, backup: () => <Text>copias</Text> }, { initialUrl: '/' });
  expect(routerScreen).toHavePathname('/');
  await routerFireEvent.press(routerScreen.getByRole('link', { name: strings.home.backupLink }));
  expect(routerScreen).toHavePathname('/backup');
  expect(routerScreen.getByText('copias')).toBeTruthy();
});
