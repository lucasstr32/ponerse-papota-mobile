import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { listPrograms, type ProgramListItem } from '@/data/routine/export';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.train;

export interface TrainScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
}

/** The first tab. Until the sessions arrive, it shows the active routine and a way to change it. */
export function TrainScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
}: TrainScreenProps) {
  const colors = useThemeColors();
  const [items, setItems] = useState<ProgramListItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  // The provider of the latest render, read on focus without refreshing on every render.
  const latestDatabase = useRef(database);
  useEffect(() => {
    latestDatabase.current = database;
  }, [database]);

  const refresh = useCallback(async () => {
    try {
      setItems(listPrograms(await latestDatabase.current()));
      setFailed(false);
    } catch (error) {
      if (__DEV__) console.warn('[train]', error);
      setItems([]);
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const active = items?.find((program) => program.active);

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {text.title}
      </Text>
      {failed ? (
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>
          {strings.routine.listFailed}
        </Text>
      ) : null}
      {items !== null && !failed ? (
        <Text style={{ color: colors.text }}>
          {items.length === 0
            ? text.empty
            : active
              ? fill(text.active, { name: active.name })
              : text.noActive}
        </Text>
      ) : null}
      <Button
        variant="plain"
        label={text.goToRoutine}
        onPress={() => router.navigate('/routine')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: '700' },
});
