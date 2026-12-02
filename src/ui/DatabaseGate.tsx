import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase } from '@/data/db';
import { isForeignKeyViolation } from '@/data/startup';
import type { SaveResult } from '@/features/backup/files';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

type Status = 'loading' | 'ready' | 'error' | 'integrity';

interface DatabaseGateProps {
  /** Starts the database; the app one by default. */
  start?: () => Promise<unknown>;
  /** Saves a copy of the data; offered only when the database fails its integrity check. */
  rescue?: () => Promise<SaveResult>;
  children: ReactNode;
}

/** Shows its children only once the database is migrated and seeded. */
export function DatabaseGate({ start = startDatabase, rescue, children }: DatabaseGateProps) {
  const [status, setStatus] = useState<Status>('loading');
  const [saving, setSaving] = useState(false);
  const [rescueMessage, setRescueMessage] = useState('');
  const running = useRef(false);
  const colors = useThemeColors();

  useEffect(() => {
    let cancelled = false;
    start().then(
      () => {
        if (!cancelled) setStatus('ready');
      },
      (error: unknown) => {
        if (__DEV__) console.error('[database]', error);
        if (!cancelled) setStatus(isForeignKeyViolation(error) ? 'integrity' : 'error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [start]);

  if (status === 'ready') return <>{children}</>;

  async function exportRescue() {
    if (!rescue || running.current) return;
    running.current = true;
    setSaving(true);
    setRescueMessage('');
    let message: string = strings.startup.rescueFailed;
    try {
      const result = await rescue();
      if (result.status === 'saved') {
        message = fill(strings.startup.rescueSaved, { name: result.name });
      } else if (result.status === 'canceled') {
        message = '';
      }
    } catch {
      // The failure message stays.
    }
    setRescueMessage(message);
    running.current = false;
    setSaving(false);
  }

  const color = colors.text;
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {status === 'error' || status === 'integrity' ? (
          <Text accessibilityRole="alert" style={[styles.message, { color }]}>
            {status === 'integrity' ? strings.startup.integrityError : strings.startup.error}
          </Text>
        ) : (
          <Text style={[styles.message, { color }]}>{strings.startup.loading}</Text>
        )}
        {status === 'integrity' && rescue ? (
          <>
            <Button
              label={strings.startup.rescue}
              onPress={() => void exportRescue()}
              disabled={saving}
              busy={saving}
            />
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.message, styles.result, { color }]}
            >
              {rescueMessage}
            </Text>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  message: { fontSize: 16, textAlign: 'center' },
  result: { minHeight: 24 },
});
