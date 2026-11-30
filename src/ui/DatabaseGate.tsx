import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase } from '@/data/db';
import { isForeignKeyViolation } from '@/data/startup';
import { strings } from '@/i18n';

type Status = 'loading' | 'ready' | 'error' | 'integrity';

interface DatabaseGateProps {
  /** Starts the database; the app one by default. */
  start?: () => Promise<unknown>;
  children: ReactNode;
}

/** Shows its children only once the database is migrated and seeded. */
export function DatabaseGate({ start = startDatabase, children }: DatabaseGateProps) {
  const [status, setStatus] = useState<Status>('loading');
  const dark = useColorScheme() === 'dark';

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

  const color = dark ? '#F2F2F2' : '#1A1A1A';
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: dark ? '#121212' : '#FFFFFF' }]}>
      {status === 'error' || status === 'integrity' ? (
        <Text accessibilityRole="alert" style={[styles.message, { color }]}>
          {status === 'integrity' ? strings.startup.integrityError : strings.startup.error}
        </Text>
      ) : (
        <Text style={[styles.message, { color }]}>{strings.startup.loading}</Text>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  message: { fontSize: 16, textAlign: 'center' },
});
