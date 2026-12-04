import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { readProgramPlan, type ProgramPlan } from '@/data/plan/read';
import { strings } from '@/i18n';
import { blockLines, weekdayName } from '@/i18n/plan';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.plan;

export interface ProgramScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
}

type State =
  { status: 'loading' } | { status: 'failed' } | { status: 'ready'; plan: ProgramPlan | null };

/** A routine with its block and its days. */
export function ProgramScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
}: ProgramScreenProps) {
  const colors = useThemeColors();
  const { programId } = useLocalSearchParams<{ programId: string }>();
  const [state, setState] = useState<State>({ status: 'loading' });

  // The provider of the latest render, read on focus without refreshing on every render.
  const latestDatabase = useRef(database);
  useEffect(() => {
    latestDatabase.current = database;
  }, [database]);

  const refresh = useCallback(async () => {
    try {
      setState({
        status: 'ready',
        plan: readProgramPlan(await latestDatabase.current(), programId),
      });
    } catch (error) {
      if (__DEV__) console.warn('[plan]', error);
      setState({ status: 'failed' });
    }
  }, [programId]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const back = <Button variant="plain" label={text.back} onPress={() => router.back()} />;

  if (state.status === 'loading') return <SafeAreaView style={styles.container} />;

  if (state.status === 'failed') {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.content}>
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>
            {text.loadFailed}
          </Text>
          {back}
        </View>
      </SafeAreaView>
    );
  }

  const plan = state.plan;
  if (plan === null) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.content}>
          <Text style={{ color: colors.text }}>{text.notFound}</Text>
          {back}
        </View>
      </SafeAreaView>
    );
  }

  const lines = plan.block === null ? null : blockLines(plan.block);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {plan.program.name}
        </Text>

        <View style={styles.section}>
          {plan.block === null || lines === null ? (
            <Text style={{ color: colors.text }}>{text.noBlock}</Text>
          ) : (
            <>
              <Text style={[styles.subtitle, { color: colors.text }]}>{plan.block.name}</Text>
              <Text style={{ color: colors.text }}>{lines.weeks}</Text>
              <Text style={{ color: colors.text }}>{lines.deload}</Text>
              <Text style={{ color: colors.text }}>{lines.rir}</Text>
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
            {text.daysTitle}
          </Text>
          {plan.days.length === 0 ? (
            <Text style={{ color: colors.text }}>{text.noDays}</Text>
          ) : (
            plan.days.map((day) => (
              <View key={day.id} style={styles.day}>
                <Text style={[styles.dayName, { color: colors.text }]}>{day.name}</Text>
                <Text style={{ color: colors.muted }}>{weekdayName(day.weekday)}</Text>
                <Text style={{ color: colors.muted }}>
                  {fill(text.exercises, { count: day.slots.length })}
                </Text>
              </View>
            ))
          )}
        </View>

        {back}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 18, fontWeight: '600' },
  section: { gap: 8 },
  day: { gap: 2, minHeight: 48 },
  dayName: { fontSize: 16, fontWeight: '600' },
});
