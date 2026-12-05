import {
  fireEvent as routerFireEvent,
  renderRouter,
  screen as routerScreen,
} from 'expo-router/testing-library';
import { Text } from 'react-native';

import { TabsLayout } from './TabsLayout';

import { strings } from '@/i18n';

function renderTabs() {
  return renderRouter(
    {
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': () => <Text>entrenar</Text>,
      '(tabs)/routine': () => <Text>rutina</Text>,
      '(tabs)/more': () => <Text>mas</Text>,
    },
    { initialUrl: '/' },
  );
}

it('shows the three tabs in order, with Train selected', async () => {
  await renderTabs();
  const tabs = routerScreen.getAllByRole('tab');
  expect(tabs).toHaveLength(3);
  [strings.tabs.train, strings.tabs.routine, strings.tabs.more].forEach((name, i) => {
    expect(tabs[i]).toHaveTextContent(name);
  });
  expect(
    routerScreen.getByRole('tab', { name: new RegExp(strings.tabs.train), selected: true }),
  ).toBe(tabs[0]);
  expect(
    routerScreen.getByRole('tab', { name: new RegExp(strings.tabs.routine), selected: false }),
  ).toBe(tabs[1]);
});

it('moves to the Routine tab', async () => {
  await renderTabs();
  await routerFireEvent.press(
    routerScreen.getByRole('tab', { name: new RegExp(strings.tabs.routine) }),
  );
  expect(routerScreen).toHavePathname('/routine');
  expect(
    routerScreen.getByRole('tab', { name: new RegExp(strings.tabs.routine), selected: true }),
  ).toBeTruthy();
});

it('draws no placeholder icon', async () => {
  await renderTabs();
  expect(routerScreen.queryByText('⏷')).toBeNull();
});
