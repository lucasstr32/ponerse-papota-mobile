import { Tabs } from 'expo-router/js-tabs';

import { strings } from '@/i18n';
import { useThemeColors } from '@/ui/theme';

/** The bottom bar with the three main screens. It has no icons: the labels are enough. */
export function TabsLayout() {
  const colors = useThemeColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarIcon: () => null,
        tabBarIconStyle: { display: 'none' },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.background },
        sceneStyle: { backgroundColor: colors.background },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: strings.tabs.train }} />
      <Tabs.Screen name="routine" options={{ title: strings.tabs.routine }} />
      <Tabs.Screen name="more" options={{ title: strings.tabs.more }} />
    </Tabs>
  );
}
