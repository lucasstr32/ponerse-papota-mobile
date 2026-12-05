import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { newId as createId } from '@/data/ids';
import { addDay, deleteDay, duplicateDay, moveDay, renameDay } from '@/data/plan/days';
import { PlanEditError, type PlanEditIssue } from '@/data/plan/inputs';
import { saveBlock } from '@/data/plan/programs';
import { readProgramPlan, type ProgramPlan } from '@/data/plan/read';
import { DEFAULT_BLOCK } from '@/domain/plan-edit';
import { BlockEditor, issueField } from '@/features/plan/BlockEditor';
import { DayForm } from '@/features/plan/DayForm';
import { strings } from '@/i18n';
import { blockLines, copyName, planErrorText, weekdayName } from '@/i18n/plan';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { ConfirmPanel } from '@/ui/ConfirmPanel';
import { useThemeColors } from '@/ui/theme';

const text = strings.plan;

export interface ProgramScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
  now?: () => Date;
  newId?: () => string;
}

type State =
  { status: 'loading' } | { status: 'failed' } | { status: 'ready'; plan: ProgramPlan | null };

interface Message {
  text: string;
  error: boolean;
}

/** A routine with its block and its days. */
export function ProgramScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
  now = () => new Date(),
  newId = createId,
}: ProgramScreenProps) {
  const colors = useThemeColors();
  const { programId } = useLocalSearchParams<{ programId: string }>();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  // The day whose options are open, and the form that is open, if any: one panel at a time.
  const [optionsId, setOptionsId] = useState<string | null>(null);
  const [form, setForm] = useState<
    { kind: 'add' } | { kind: 'edit'; dayId: string } | { kind: 'block' } | null
  >(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [blockIssues, setBlockIssues] = useState<PlanEditIssue[]>([]);
  // The day waiting for the confirmation to be deleted, if any.
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const running = useRef(false);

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

  /** Runs one edit at a time; a failure of the input goes under the field, the rest in a message. */
  async function edit(action: (db: AppDatabase<unknown>) => string | void) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const db = await database();
      const done = action(db);
      setForm(null);
      setFormError(null);
      await refresh();
      if (done) setMessage({ text: done, error: false });
    } catch (error) {
      if (__DEV__) console.warn('[plan]', error);
      const onField = error instanceof PlanEditError && error.code === 'invalid';
      if (onField && form?.kind === 'block') {
        setBlockIssues(error.issues);
        // An issue the editor has no field for would leave the failure unexplained.
        if (!error.issues.some((issue) => issueField(issue) !== null)) {
          setMessage({ text: planErrorText(error), error: true });
        }
      } else if (onField && form !== null) setFormError(planErrorText(error));
      else setMessage({ text: planErrorText(error), error: true });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  /** Moves a day to another place; its options stay open so that it can be moved again. */
  function move(day: { id: string; name: string }, to: number, total: number) {
    return edit((db) => {
      moveDay(db, day.id, to);
      return fill(text.moved, { name: day.name, n: to + 1, total });
    });
  }

  function openForm(next: NonNullable<typeof form>) {
    setOptionsId(null);
    setDeletingId(null);
    setForm(next);
    setFormError(null);
    setBlockIssues([]);
    setMessage(null);
  }

  function toggleOptions(id: string) {
    setForm(null);
    setDeletingId(null);
    setOptionsId((current) => (current === id ? null : id));
  }

  const back = <Button variant="plain" label={text.back} onPress={() => router.back()} />;

  if (state.status === 'loading') {
    return <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} />;
  }

  if (state.status === 'failed') {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {text.title}
          </Text>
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
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {text.title}
          </Text>
          <Text style={{ color: colors.text }}>{text.notFound}</Text>
          {back}
        </View>
      </SafeAreaView>
    );
  }

  const lines = plan.block === null ? null : blockLines(plan.block);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {plan.program.name}
        </Text>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
            {text.blockTitle}
          </Text>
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
          {form?.kind === 'block' ? (
            <BlockEditor
              initial={
                plan.block === null
                  ? {
                      name: text.defaultBlockName,
                      ...DEFAULT_BLOCK,
                      rirByWeek: [...DEFAULT_BLOCK.rirByWeek],
                    }
                  : {
                      name: plan.block.name,
                      weeks: plan.block.weeks,
                      deloadWeek: plan.block.deloadWeek,
                      rirByWeek: [...plan.block.rirByWeek],
                    }
              }
              busy={busy}
              issues={blockIssues}
              onSave={(draft) =>
                void edit((db) => {
                  saveBlock(db, plan.program.id, draft, { now: now(), newId });
                  return text.blockSaved;
                })
              }
              onCancel={() => setForm(null)}
            />
          ) : (
            <Button
              label={plan.block === null ? text.createBlock : text.editBlock}
              variant="plain"
              onPress={() => openForm({ kind: 'block' })}
              disabled={busy}
            />
          )}
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
            {text.daysTitle}
          </Text>
          {plan.days.length === 0 ? (
            <Text style={{ color: colors.text }}>{text.noDays}</Text>
          ) : (
            plan.days.map((day, index) => (
              <View key={day.id} style={styles.day}>
                <Text style={[styles.dayName, { color: colors.text }]}>{day.name}</Text>
                <Text style={{ color: colors.muted }}>{weekdayName(day.weekday)}</Text>
                <Text style={{ color: colors.muted }}>
                  {fill(text.exercises, { count: day.slots.length })}
                </Text>
                <Button
                  label={fill(text.dayOptions, { name: day.name })}
                  variant="plain"
                  expanded={optionsId === day.id}
                  onPress={() => toggleOptions(day.id)}
                  disabled={busy}
                />
                {form?.kind === 'edit' && form.dayId === day.id ? (
                  <DayForm
                    initialName={day.name}
                    initialWeekday={day.weekday}
                    busy={busy}
                    error={formError}
                    onSave={(input) =>
                      void edit((db) => {
                        renameDay(db, day.id, input);
                        return text.dayUpdated;
                      })
                    }
                    onCancel={() => setForm(null)}
                  />
                ) : deletingId === day.id ? (
                  <ConfirmPanel
                    message={fill(text.deleteDayMessage, { name: day.name })}
                    confirmLabel={fill(text.deleteDayConfirm, { name: day.name })}
                    cancelLabel={text.cancel}
                    busy={busy}
                    onConfirm={() =>
                      void edit((db) => {
                        deleteDay(db, day.id);
                        setDeletingId(null);
                        setOptionsId(null);
                        return fill(text.dayDeleted, { name: day.name });
                      })
                    }
                    onCancel={() => setDeletingId(null)}
                  />
                ) : optionsId === day.id ? (
                  <View style={styles.section}>
                    <Button
                      label={fill(text.editDay, { name: day.name })}
                      variant="plain"
                      onPress={() => openForm({ kind: 'edit', dayId: day.id })}
                      disabled={busy}
                    />
                    <Button
                      label={fill(text.moveUp, { name: day.name })}
                      variant="plain"
                      onPress={() => void move(day, index - 1, plan.days.length)}
                      disabled={busy || index === 0}
                    />
                    <Button
                      label={fill(text.moveDown, { name: day.name })}
                      variant="plain"
                      onPress={() => void move(day, index + 1, plan.days.length)}
                      disabled={busy || index === plan.days.length - 1}
                    />
                    <Button
                      label={fill(text.duplicate, { name: day.name })}
                      variant="plain"
                      onPress={() =>
                        void edit((db) => {
                          duplicateDay(db, day.id, { name: copyName(day.name), newId });
                          return fill(text.duplicated, { name: day.name });
                        })
                      }
                      disabled={busy}
                    />
                    <Button
                      label={fill(text.deleteDay, { name: day.name })}
                      variant="danger"
                      onPress={() => setDeletingId(day.id)}
                      disabled={busy}
                    />
                  </View>
                ) : null}
              </View>
            ))
          )}

          {form?.kind === 'add' ? (
            <DayForm
              initialName={fill(text.defaultDayName, { n: plan.days.length + 1 })}
              initialWeekday={null}
              busy={busy}
              error={formError}
              onSave={(input) =>
                void edit((db) => {
                  addDay(db, plan.program.id, input, { newId });
                  return text.dayAdded;
                })
              }
              onCancel={() => setForm(null)}
            />
          ) : (
            <Button
              label={text.addDay}
              variant="plain"
              onPress={() => openForm({ kind: 'add' })}
              disabled={busy}
            />
          )}
        </View>

        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={message?.error ? 'alert' : undefined}
          style={{ color: message?.error ? colors.danger : colors.text }}
        >
          {message?.text ?? ''}
        </Text>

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
