import { Link } from 'expo-router';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { strings } from '@/i18n';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

export function HomeScreen() {
  const colors = useThemeColors();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {strings.home.title}
      </Text>
      <Text style={{ color: colors.text }}>{strings.home.empty}</Text>
      <Link href="/routines" asChild>
        <Button variant="plain" label={strings.home.routinesLink} />
      </Link>
      <Link href="/backup" asChild>
        <Button variant="plain" label={strings.home.backupLink} />
      </Link>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8 },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 8 },
});
