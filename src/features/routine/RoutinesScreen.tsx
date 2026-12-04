import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { newId as createId } from '@/data/ids';
import {
  exportRoutine,
  listPrograms,
  RoutineExportError,
  type ProgramListItem,
} from '@/data/routine/export';
import { parseRoutine, serializeRoutine } from '@/data/routine/format';
import { loadDevRoutineSample } from '@/features/routine/dev-tools';
import { routineFileName, shareRoutineText, type ShareResult } from '@/features/routine/files';
import { strings } from '@/i18n';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.routine;

interface Message {
  text: string;
  error: boolean;
}

export interface RoutinesScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
  files?: {
    shareRoutineText: (text: string, name: string, dialogTitle: string) => Promise<ShareResult>;
  };
  now?: () => Date;
  newId?: () => string;
}

/** Lists the programs and shares one of them as a routine file. */
export function RoutinesScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
  files = { shareRoutineText },
  now = () => new Date(),
  newId = createId,
}: RoutinesScreenProps) {
  const colors = useThemeColors();
  const [items, setItems] = useState<ProgramListItem[] | null>(null);
  const [includeWeights, setIncludeWeights] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  function show(value: string, error = false) {
    setMessage({ text: value, error });
  }

  // The provider of the latest render, read on focus without refreshing on every render.
  const latestDatabase = useRef(database);
  useEffect(() => {
    latestDatabase.current = database;
  }, [database]);

  const refresh = useCallback(async () => {
    try {
      setItems(listPrograms(await latestDatabase.current()));
    } catch (error) {
      if (__DEV__) console.warn('[routine]', error);
      setItems([]);
      setMessage({ text: text.listFailed, error: true });
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  /** Runs one action at a time; the buttons are disabled while it runs. */
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function share(program: ProgramListItem) {
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        const doc = exportRoutine(db, program.id, { includeWeights });
        const content = serializeRoutine(doc);
        // The file must read back as a valid routine before anyone gets it.
        if (!parseRoutine(content).ok) {
          show(text.shareFailed, true);
          return;
        }
        const result = await files.shareRoutineText(
          content,
          routineFileName(program.name),
          text.shareTitle,
        );
        if (result.status === 'failed') {
          show(text.shareFailed, true);
          return;
        }
        show(fill(text.shared, { name: result.name }));
        if (__DEV__) {
          console.info('[routine]', {
            action: 'share',
            weights: includeWeights,
            days: doc.days.length,
            slots: doc.slots.length,
            customExercises: doc.customExercises.length,
            chars: content.length,
            ms: Math.round(performance.now() - start),
          });
        }
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        const tooLong = error instanceof RoutineExportError && error.code === 'weeksTooLong';
        show(tooLong ? text.weeksTooLongShare : text.shareFailed, true);
      }
    });
  }

  function loadSample() {
    return run(async () => {
      try {
        const db = await database();
        loadDevRoutineSample(db, { now: now(), newId });
        setItems(listPrograms(db));
        show(text.dev.loaded);
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        show(text.dev.failed, true);
      }
    });
  }

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {text.title}
        </Text>

        <View style={styles.section}>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: colors.text }]}>{text.includeWeights}</Text>
            <Switch
              accessibilityLabel={text.includeWeights}
              accessibilityHint={text.includeWeightsHint}
              value={includeWeights}
              onValueChange={setIncludeWeights}
              disabled={busy}
            />
          </View>
          <Text importantForAccessibility="no" style={{ color: colors.muted }}>
            {text.includeWeightsHint}
          </Text>
        </View>

        {items !== null && items.length === 0 ? (
          <Text style={{ color: colors.text }}>{text.empty}</Text>
        ) : null}

        {(items ?? []).map((program) => (
          <View key={program.id} style={styles.section}>
            <Text style={[styles.subtitle, { color: colors.text }]}>
              {program.active ? fill(text.active, { name: program.name }) : program.name}
            </Text>
            <Button
              label={fill(text.share, { name: program.name })}
              onPress={() => void share(program)}
              disabled={busy || program.days === 0}
            />
            {program.days === 0 ? <Text style={{ color: colors.muted }}>{text.noDays}</Text> : null}
          </View>
        ))}

        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={message?.error ? 'alert' : undefined}
          style={{ color: message?.error ? colors.danger : colors.text }}
        >
          {message?.text ?? ''}
        </Text>

        <Button
          label={text.importFromFile}
          variant="plain"
          onPress={() => router.push('/import')}
          disabled={busy}
        />

        {__DEV__ ? (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
              {text.dev.title}
            </Text>
            <Button
              label={text.dev.loadSample}
              variant="danger"
              onPress={() => void loadSample()}
              disabled={busy}
            />
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  subtitle: { fontSize: 18, fontWeight: '600' },
  section: { gap: 12 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: 12,
  },
  switchLabel: { flex: 1, fontSize: 16 },
});
