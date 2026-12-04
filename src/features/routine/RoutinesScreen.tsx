import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startDatabase, type AppDatabase } from '@/data/db';
import { newId as createId } from '@/data/ids';
import {
  createProgram,
  deleteProgram,
  renameProgram,
  setActiveProgram,
} from '@/data/plan/programs';
import { MAX_NAME_CHARS } from '@/data/validation';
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
import { planErrorText } from '@/i18n/plan';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { ConfirmPanel } from '@/ui/ConfirmPanel';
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

interface NameFormProps {
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  busy: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** The name field with its error and its two buttons, for creating and for renaming. */
function NameForm({
  value,
  onChange,
  error,
  busy,
  confirmLabel,
  onConfirm,
  onCancel,
}: NameFormProps) {
  const colors = useThemeColors();
  return (
    <View style={styles.section}>
      <Text style={{ color: colors.text }}>{text.nameLabel}</Text>
      <TextInput
        accessibilityLabel={text.nameLabel}
        value={value}
        onChangeText={onChange}
        maxLength={MAX_NAME_CHARS}
        editable={!busy}
        style={[
          styles.input,
          { color: colors.text, borderColor: error ? colors.danger : colors.muted },
        ]}
      />
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      <Button label={confirmLabel} onPress={onConfirm} disabled={busy} />
      <Button label={text.cancel} variant="plain" onPress={onCancel} disabled={busy} />
    </View>
  );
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
  const [listFailed, setListFailed] = useState(false);
  // The form that is open, if any: one at a time, in the list or at its top.
  const [form, setForm] = useState<{ kind: 'create' } | { kind: 'rename'; id: string } | null>(
    null,
  );
  // The program whose options are open, if any.
  const [optionsId, setOptionsId] = useState<string | null>(null);
  // The program waiting for the confirmation to be deleted, if any.
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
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
      setListFailed(false);
    } catch (error) {
      if (__DEV__) console.warn('[routine]', error);
      setItems([]);
      setListFailed(true);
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

  function openForm(next: NonNullable<typeof form>, initial: string) {
    setDeletingId(null);
    setForm(next);
    setDraft(initial);
    setFieldError(null);
    setMessage(null);
  }

  function remove(program: ProgramListItem) {
    return run(async () => {
      try {
        const db = await database();
        deleteProgram(db, program.id);
        setDeletingId(null);
        setOptionsId(null);
        setItems(listPrograms(db));
        show(fill(text.deleted, { name: program.name }));
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        setDeletingId(null);
        show(planErrorText(error), true);
      }
    });
  }

  function toggleOptions(id: string) {
    setForm(null);
    setDeletingId(null);
    setOptionsId((current) => (current === id ? null : id));
  }

  function rename(program: ProgramListItem) {
    return run(async () => {
      try {
        const db = await database();
        renameProgram(db, program.id, { name: draft });
        setForm(null);
        setItems(listPrograms(db));
        show(text.renamed);
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        setFieldError(planErrorText(error));
      }
    });
  }

  function activate(program: ProgramListItem) {
    return run(async () => {
      try {
        const db = await database();
        setActiveProgram(db, program.id);
        setItems(listPrograms(db));
        show(fill(text.nowActive, { name: program.name }));
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        show(planErrorText(error), true);
      }
    });
  }

  function create() {
    return run(async () => {
      try {
        const db = await database();
        // It becomes the active one only if there is none, so that a new routine never takes over.
        const { programId } = createProgram(
          db,
          { name: draft, blockName: strings.plan.defaultBlockName },
          { activate: !listPrograms(db).some((program) => program.active), now: now(), newId },
        );
        setForm(null);
        setFieldError(null);
        setItems(listPrograms(db));
        router.push({ pathname: '/program/[programId]', params: { programId } });
      } catch (error) {
        if (__DEV__) console.warn('[routine]', error);
        setFieldError(planErrorText(error));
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
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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

        {listFailed ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>
            {text.listFailed}
          </Text>
        ) : null}

        {items !== null && items.length === 0 && !listFailed ? (
          <Text style={{ color: colors.text }}>{text.empty}</Text>
        ) : null}

        {form?.kind === 'create' ? (
          <NameForm
            value={draft}
            onChange={setDraft}
            error={fieldError}
            busy={busy}
            confirmLabel={text.createConfirm}
            onConfirm={() => void create()}
            onCancel={() => setForm(null)}
          />
        ) : (
          <Button
            label={text.create}
            onPress={() => {
              setOptionsId(null);
              openForm({ kind: 'create' }, '');
            }}
            disabled={busy}
          />
        )}

        {items !== null && items.length > 0 && !items.some((program) => program.active) ? (
          <Text style={{ color: colors.muted }}>{text.noActive}</Text>
        ) : null}

        {(items ?? []).map((program) => (
          <View key={program.id} style={styles.section}>
            <Text style={[styles.subtitle, { color: colors.text }]}>
              {program.active ? fill(text.active, { name: program.name }) : program.name}
            </Text>
            <Text style={{ color: colors.muted }}>{fill(text.days, { count: program.days })}</Text>
            <Button
              label={fill(text.open, { name: program.name })}
              variant="plain"
              onPress={() =>
                router.push({
                  pathname: '/program/[programId]',
                  params: { programId: program.id },
                })
              }
              disabled={busy}
            />
            <Button
              label={fill(text.share, { name: program.name })}
              onPress={() => void share(program)}
              disabled={busy || program.days === 0}
            />
            {program.days === 0 ? <Text style={{ color: colors.muted }}>{text.noDays}</Text> : null}
            <Button
              label={fill(text.options, { name: program.name })}
              variant="plain"
              expanded={optionsId === program.id}
              onPress={() => toggleOptions(program.id)}
              disabled={busy}
            />
            {form?.kind === 'rename' && form.id === program.id ? (
              <NameForm
                value={draft}
                onChange={setDraft}
                error={fieldError}
                busy={busy}
                confirmLabel={text.save}
                onConfirm={() => void rename(program)}
                onCancel={() => setForm(null)}
              />
            ) : deletingId === program.id ? (
              <ConfirmPanel
                message={fill(text.deleteMessage, { name: program.name })}
                confirmLabel={fill(text.deleteConfirm, { name: program.name })}
                cancelLabel={text.cancel}
                busy={busy}
                onConfirm={() => void remove(program)}
                onCancel={() => setDeletingId(null)}
              />
            ) : optionsId === program.id ? (
              <View style={styles.section}>
                <Button
                  label={fill(text.rename, { name: program.name })}
                  variant="plain"
                  onPress={() => openForm({ kind: 'rename', id: program.id }, program.name)}
                  disabled={busy}
                />
                {program.active ? null : (
                  <Button
                    label={fill(text.useActive, { name: program.name })}
                    variant="plain"
                    onPress={() => void activate(program)}
                    disabled={busy}
                  />
                )}
                <Button
                  label={fill(text.delete, { name: program.name })}
                  variant="danger"
                  onPress={() => setDeletingId(program.id)}
                  disabled={busy}
                />
              </View>
            ) : null}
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
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
