import Constants from 'expo-constants';
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.more;

export interface MoreScreenProps {
  /** The version of the app; the one in the app config by default. */
  version?: string;
}

/** The last tab: the backups and the about section. */
export function MoreScreen({ version = Constants.expoConfig?.version ?? '' }: MoreScreenProps) {
  const colors = useThemeColors();
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {text.title}
      </Text>
      <Button variant="plain" label={text.backup} onPress={() => router.push('/backup')} />
      <View style={styles.about}>
        <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
          {text.about}
        </Text>
        <Text style={{ color: colors.text }}>{text.appName}</Text>
        {version === '' ? null : (
          <Text style={{ color: colors.text }}>{fill(text.version, { version })}</Text>
        )}
        <Text style={{ color: colors.muted }}>{text.privacy}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 18, fontWeight: '600' },
  about: { gap: 4, marginTop: 16 },
});
