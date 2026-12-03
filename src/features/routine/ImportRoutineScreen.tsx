import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { newId as createId } from '@/data/ids';
import { parseRoutine, type ValidRoutine } from '@/data/routine/format';
import {
  importRoutine,
  previewRoutineImport,
  RoutineImportError,
  type RoutinePreview,
  type StartWeight,
} from '@/data/routine/import';
import { MAX_KG } from '@/data/validation';
import { formatDecimal } from '@/domain/num';
import type { OpenResult } from '@/features/backup/files';
import { pickRoutineFile, readRoutineFile } from '@/features/routine/files';
import { isContentUri } from '@/features/routine/intent';
import { strings } from '@/i18n';
import {
  parseStartKg,
  routineErrorText,
  routineSummaryLines,
  startWeightLabel,
  type RoutineErrorCode,
} from '@/i18n/routine';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.routine;
const t = text.import;

type Phase = 'idle' | 'working' | 'error' | 'review' | 'done';

interface Review {
  routine: ValidRoutine;
  preview: RoutinePreview;
}

export interface ImportRoutineScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
  files?: {
    readRoutineFile: (uri: string) => Promise<OpenResult>;
    pickRoutineFile: () => Promise<OpenResult>;
  };
  now?: () => Date;
  newId?: () => string;
}

/** Lets the screen paint "working" before a long synchronous job starts. */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const refuse = (): Promise<OpenResult> => Promise.resolve({ status: 'failed' });

function initialValues(preview: RoutinePreview): Record<number, string> {
  const values: Record<number, string> = {};
  for (const item of preview.startWeights) {
    values[item.slot] = item.suggestedKg === null ? '' : formatDecimal(item.suggestedKg);
  }
  return values;
}

/** Reads a routine file, shows what it holds, asks for the starting weights and imports it. */
export function ImportRoutineScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
  files = { readRoutineFile, pickRoutineFile },
  now = () => new Date(),
  newId = createId,
}: ImportRoutineScreenProps) {
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ uri?: string | string[]; at?: string | string[] }>();
  const uri = typeof params.uri === 'string' ? params.uri : null;
  // The same file opened again comes with a new `at`, and is read again.
  const key = uri === null ? null : `${uri}#${typeof params.at === 'string' ? params.at : ''}`;

  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<number, string>>({});
  const [doneText, setDoneText] = useState('');
  const running = useRef(false);
  const readKey = useRef<string | null>(null);
  const title = useRef<ComponentRef<typeof Text>>(null);

  const announced = useRef<Review | null>(null);

  const reviewing = phase === 'review';
  useEffect(() => {
    // Once per file read: a new read makes a new `review` object.
    if (!reviewing || !review || announced.current === review) return;
    announced.current = review;
    AccessibilityInfo.announceForAccessibility(fill(t.ready, { name: review.preview.programName }));
    if (title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
  }, [reviewing, review]);

  const inputs = useRef(new Map<number, ComponentRef<typeof TextInput>>());
  useEffect(() => {
    if (!review) return;
    const first = review.preview.startWeights.find((item) => fieldErrors[item.slot] !== undefined);
    const input = first ? inputs.current.get(first.slot) : undefined;
    if (input) AccessibilityInfo.sendAccessibilityEvent(input, 'focus');
  }, [fieldErrors, review]);

  function fail(code: RoutineErrorCode) {
    setError(routineErrorText(code));
    setPhase('error');
  }

  /** Runs one action at a time. */
  async function run(action: () => Promise<Phase>) {
    if (running.current) return;
    running.current = true;
    setPhase('working');
    setError(null);
    let next: Phase = 'idle';
    try {
      await yieldToUi();
      next = await action();
    } catch (cause) {
      if (__DEV__) console.warn('[routine]', cause);
      setError(routineErrorText('failed'));
      next = 'error';
    } finally {
      running.current = false;
      setPhase(next);
    }
  }

  async function open(source: () => Promise<OpenResult>): Promise<Phase> {
    const opened = await source();
    if (opened.status === 'canceled') return 'idle';
    if (opened.status === 'tooLarge' || opened.status === 'failed') {
      fail(opened.status === 'failed' ? 'readFailed' : 'tooLarge');
      return 'error';
    }
    const start = performance.now();
    const parsed = parseRoutine(opened.text);
    if (!parsed.ok) {
      fail(parsed.error);
      return 'error';
    }
    const preview = previewRoutineImport(await database(), parsed.routine);
    if (preview.exercises.unknown.length > 0) {
      fail('unknownExercise');
      return 'error';
    }
    if (__DEV__) {
      console.info('[routine]', {
        action: 'parse',
        weights: preview.weights,
        days: preview.days,
        slots: preview.slots,
        chars: opened.text.length,
        ms: Math.round(performance.now() - start),
      });
    }
    setReview({ routine: parsed.routine, preview });
    setValues(initialValues(preview));
    setFieldErrors({});
    return 'review';
  }

  /** Reads a file that came by intent, with the helpers of the latest render. */
  const readArrived = useEffectEvent((target: string) => {
    // Only a file another app hands over is read; any other address fails without reading.
    const read = isContentUri(target) ? files.readRoutineFile : refuse;
    void run(() => open(() => read(target)));
  });

  // Once per file: the same key is not read again, also when the effects run twice.
  useEffect(() => {
    // A file that arrives during an action waits: the end of the action changes `phase` and this
    // runs again.
    if (uri === null || key === readKey.current || phase === 'working') return;
    readKey.current = key;
    setReview(null);
    setFieldErrors({});
    setError(null);
    readArrived(uri);
  }, [uri, key, phase]);

  function describe(item: StartWeight) {
    return { exercise: item.exercise, day: item.day };
  }

  function confirm(activate: boolean) {
    if (!review) return;
    const { routine, preview } = review;
    const problems: Record<number, string> = {};
    const startKg: (number | null)[] = routine.slots.map(() => null);
    for (const item of preview.startWeights) {
      const parsed = parseStartKg(values[item.slot] ?? '');
      if (!parsed.ok) problems[item.slot] = fill(t.invalidKg, describe(item));
      else if (parsed.kg === null && item.required) {
        problems[item.slot] = fill(t.required, describe(item));
      } else startKg[item.slot] = parsed.kg;
    }
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;

    return run(async () => {
      const start = performance.now();
      try {
        importRoutine(await database(), routine, { startKg, activate, now: now(), newId });
      } catch (cause) {
        if (cause instanceof RoutineImportError) {
          const item = preview.startWeights.find((one) => one.slot === cause.slot);
          const slot = cause.slot === null ? undefined : routine.slots[cause.slot];
          if (cause.code === 'unknownExercise') {
            fail('unknownExercise');
            return 'review';
          }
          // The field of the weights only explains a cycle; any other slot has none to blame.
          const weeksCode = cause.code === 'weeksTooLong' || cause.code === 'weeksOutOfRange';
          if (item && cause.slot !== null && (!weeksCode || slot?.mode === 'wave')) {
            const message =
              cause.code === 'invalidStartWeight'
                ? fill(t.invalidKg, describe(item))
                : cause.code === 'missingStartWeight'
                  ? fill(t.required, describe(item))
                  : cause.code === 'weeksOutOfRange'
                    ? fill(t.weeksOutOfRangeField, { max: MAX_KG })
                    : t.weeksTooLongField;
            setFieldErrors({ [cause.slot]: message });
            return 'review';
          }
          if (cause.code === 'weeksTooLong' && slot) {
            const exercise = preview.slotExercises[cause.slot ?? -1] ?? slot.exerciseId;
            setError(fill(text.errors.weeksTooLongImport, { exercise }));
            return 'review';
          }
          if (cause.code === 'weeksOutOfRange' && slot) {
            const exercise = preview.slotExercises[cause.slot ?? -1] ?? slot.exerciseId;
            setError(fill(text.errors.weeksOutOfRangeImport, { exercise, max: MAX_KG }));
            return 'review';
          }
        }
        if (__DEV__) console.warn('[routine]', cause);
        // Anything else keeps the review and the weights typed, so the import can be tried again.
        setError(routineErrorText('failed'));
        return 'review';
      }
      if (__DEV__) {
        console.info('[routine]', {
          action: 'import',
          weights: preview.weights,
          days: preview.days,
          slots: preview.slots,
          activate,
          ms: Math.round(performance.now() - start),
        });
      }
      setDoneText(fill(activate ? t.doneActive : t.doneInactive, { name: preview.programName }));
      return 'done';
    });
  }

  function firstSession() {
    if (!review) return;
    const next = { ...values };
    for (const item of review.preview.startWeights) if (!item.required) next[item.slot] = '';
    setValues(next);
  }

  const working = phase === 'working';
  const hasActive = review?.preview.activeProgramName != null;
  const failure = error ?? (Object.keys(fieldErrors).length > 0 ? t.fieldsSummary : null);
  const showsFailure = !working && phase !== 'done' && failure !== null;
  const statusText = working
    ? strings.backup.working
    : phase === 'done'
      ? doneText
      : (failure ?? '');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text
          ref={title}
          accessible
          accessibilityRole="header"
          style={[styles.title, { color: colors.text }]}
        >
          {t.title}
        </Text>

        {(phase === 'idle' || phase === 'error') && uri === null ? (
          <Button label={t.pick} onPress={() => void run(() => open(files.pickRoutineFile))} />
        ) : null}

        <Text
          testID="import-status"
          accessibilityLiveRegion="polite"
          accessibilityRole={showsFailure ? 'alert' : undefined}
          style={{ color: working ? colors.muted : showsFailure ? colors.danger : colors.text }}
        >
          {statusText}
        </Text>

        {phase === 'error' && uri !== null ? (
          <Button label={t.goHome} variant="plain" onPress={() => router.replace('/')} />
        ) : null}

        {(phase === 'review' || (working && review)) && review ? (
          <View style={styles.section}>
            {routineSummaryLines(review.preview).map((line) => (
              <Text key={line} style={{ color: colors.text }}>
                {line}
              </Text>
            ))}

            {review.preview.startWeights.length > 0 ? (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
                  {t.weightsTitle}
                </Text>
                <Text style={{ color: colors.muted }}>{t.weightsHint}</Text>
                {review.preview.startWeights.some((item) => item.required) ? (
                  <Text style={{ color: colors.muted }}>{t.waveHint}</Text>
                ) : null}
                {review.preview.startWeights.map((item) => (
                  <View key={item.slot} style={styles.field}>
                    <Text style={{ color: colors.text }}>{`${item.exercise} (${item.day})`}</Text>
                    <TextInput
                      ref={(input) => {
                        if (input) inputs.current.set(item.slot, input);
                        else inputs.current.delete(item.slot);
                      }}
                      accessibilityLabel={startWeightLabel(item)}
                      keyboardType="decimal-pad"
                      value={values[item.slot] ?? ''}
                      onChangeText={(value) => setValues((old) => ({ ...old, [item.slot]: value }))}
                      editable={!working}
                      style={[
                        styles.input,
                        {
                          color: colors.text,
                          borderColor: fieldErrors[item.slot] ? colors.danger : colors.muted,
                        },
                      ]}
                    />
                    {fieldErrors[item.slot] ? (
                      <Text style={{ color: colors.danger }}>{fieldErrors[item.slot]}</Text>
                    ) : null}
                  </View>
                ))}
                <Button
                  label={t.firstSession}
                  variant="plain"
                  onPress={firstSession}
                  disabled={working}
                />
              </View>
            ) : null}

            {hasActive ? (
              <View style={styles.section}>
                <Text style={{ color: colors.text }}>
                  {fill(t.hasActive, { name: review.preview.activeProgramName ?? '' })}
                </Text>
                <Button label={t.activate} onPress={() => void confirm(true)} disabled={working} />
                <Button
                  label={t.keep}
                  variant="plain"
                  onPress={() => void confirm(false)}
                  disabled={working}
                />
              </View>
            ) : (
              <Button
                label={t.importButton}
                onPress={() => void confirm(true)}
                disabled={working}
              />
            )}
            <Button
              label={t.cancel}
              variant="plain"
              onPress={() => router.replace('/')}
              disabled={working}
            />
          </View>
        ) : null}

        {phase === 'done' ? <Button label={t.goHome} onPress={() => router.replace('/')} /> : null}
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
  field: { gap: 4 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
