import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { exportBackup } from '@/data/backup/export';
import { backupCounts, backupFingerprint } from '@/data/backup/fingerprint';
import {
  parseBackup,
  serializeBackup,
  type BackupDocument,
  type ValidBackup,
} from '@/data/backup/format';
import { mergeSessions, previewImport, replaceAll, type ImportPreview } from '@/data/backup/import';
import { wipeAllData } from '@/data/backup/wipe';
import { startDatabase, type AppDatabase } from '@/data/db';
import { newId } from '@/data/ids';
import { loadDevSample, probeRollback } from '@/features/backup/dev-tools';
import {
  backupFileName,
  openBackupText,
  saveBackupText,
  type OpenResult,
  type SaveResult,
} from '@/features/backup/files';
import { strings } from '@/i18n';
import { importErrorText, mergeLines, mergeResultText, previewLines } from '@/i18n/backup';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

const text = strings.backup;

type Phase = 'idle' | 'working' | 'preview' | 'confirmReplace' | 'confirmWipe';

interface Message {
  text: string;
  error: boolean;
}

interface Pending {
  backup: ValidBackup;
  preview: ImportPreview;
}

export interface BackupScreenProps {
  /** The app database, already started behind the gate. */
  database?: () => Promise<AppDatabase<unknown>>;
  files?: {
    saveBackupText: (text: string, name: string) => Promise<SaveResult>;
    openBackupText: () => Promise<OpenResult>;
  };
  now?: () => Date;
}

function since(start: number): number {
  return Math.round(performance.now() - start);
}

/** In development, logs what a backup holds (fingerprint and row counts) and how long it took. */
function logBackup(action: string, doc: BackupDocument, ms: number, extra: object = {}) {
  if (!__DEV__) return;
  console.info('[backup]', {
    action,
    fingerprint: backupFingerprint(doc),
    counts: backupCounts(doc),
    ms,
    ...extra,
  });
}

/** Like `logBackup`, for the state the database is in now. It never throws. */
function logState(
  db: AppDatabase<unknown>,
  at: Date,
  action: string,
  start: number,
  extra: object = {},
) {
  if (!__DEV__) return;
  const ms = since(start);
  try {
    logBackup(action, exportBackup(db, { now: at }), ms, extra);
  } catch (error) {
    console.warn('[backup] could not log', error);
  }
}

/** Lets the screen paint "working" before a long synchronous job starts. */
function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function BackupScreen({
  database = startDatabase as () => Promise<AppDatabase<unknown>>,
  files = { saveBackupText, openBackupText },
  now = () => new Date(),
}: BackupScreenProps) {
  const colors = useThemeColors();
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const running = useRef(false);
  const previewTitle = useRef<ComponentRef<typeof Text>>(null);

  const previewing = phase === 'preview';
  useEffect(() => {
    if (!previewing) return;
    AccessibilityInfo.announceForAccessibility(text.previewReady);
    if (previewTitle.current) {
      AccessibilityInfo.sendAccessibilityEvent(previewTitle.current, 'focus');
    }
  }, [previewing]);

  const working = phase === 'working';
  const locked = phase !== 'idle';

  function show(value: string, error = false) {
    setMessage({ text: value, error });
  }

  /** Opens a confirmation panel and reads its warning aloud, since a new alert is not announced. */
  function confirm(next: 'confirmWipe' | 'confirmReplace', warning: string) {
    setPhase(next);
    AccessibilityInfo.announceForAccessibility(warning);
  }

  /** Runs one action at a time; the buttons are disabled while it runs. */
  async function run(action: () => Promise<Phase | void>) {
    if (running.current) return;
    running.current = true;
    setPhase('working');
    setMessage(null);
    let next: Phase = 'idle';
    try {
      await yieldToUi();
      next = (await action()) ?? 'idle';
    } catch (error) {
      if (__DEV__) console.warn('[backup]', error);
      show(text.unexpected, true);
    } finally {
      running.current = false;
      setPhase(next);
    }
  }

  function exportCopy() {
    return run(async () => {
      let doc: BackupDocument;
      let content: string;
      let name: string;
      const start = performance.now();
      try {
        const date = now();
        doc = exportBackup(await database(), { now: date });
        content = serializeBackup(doc);
        name = backupFileName(date);
      } catch {
        show(text.saveFailed, true);
        return;
      }
      const ms = since(start);
      const result = await files.saveBackupText(content, name);
      if (result.status === 'saved') {
        show(fill(text.saved, { name: result.name }));
        logBackup('export', doc, ms);
      } else if (result.status === 'failed') show(text.saveFailed, true);
    });
  }

  function importCopy() {
    return run(async () => {
      const opened = await files.openBackupText();
      if (opened.status === 'canceled') return;
      if (opened.status === 'tooLarge' || opened.status === 'failed') {
        show(importErrorText(opened.status === 'failed' ? 'readFailed' : 'tooLarge'), true);
        return;
      }
      const start = performance.now();
      const parsed = parseBackup(opened.text);
      if (!parsed.ok) {
        show(importErrorText(parsed.error), true);
        return;
      }
      logBackup('parse', parsed.backup, since(start), { chars: opened.text.length });
      try {
        const preview = previewImport(await database(), parsed.backup);
        setPending({ backup: parsed.backup, preview });
      } catch {
        show(text.importFailed, true);
        return;
      }
      return 'preview';
    });
  }

  function merge() {
    if (!pending) return;
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        const result = mergeSessions(db, pending.backup);
        show(mergeResultText(result));
        logState(db, now(), 'merge', start, result);
      } catch {
        show(text.importFailed, true);
      }
      setPending(null);
    });
  }

  function replace() {
    if (!pending) return;
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        replaceAll(db, pending.backup);
        show(text.restored);
        logState(db, now(), 'replace', start);
      } catch {
        show(text.importFailed, true);
      }
      setPending(null);
    });
  }

  function wipe() {
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        wipeAllData(db);
        show(text.wipe.done);
        logState(db, now(), 'wipe', start);
      } catch {
        show(text.wipe.failed, true);
      }
    });
  }

  function loadSample(sessions: number) {
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        loadDevSample(db, { now: now(), newId: () => newId(), sessions });
        show(text.dev.loaded);
        logState(db, now(), 'load', start);
      } catch (error) {
        console.warn('[backup]', error);
        show(text.dev.failed, true);
      }
    });
  }

  function probe() {
    return run(async () => {
      const start = performance.now();
      try {
        const db = await database();
        const result = probeRollback(db, now());
        show(text.dev.probed);
        logState(db, now(), 'probe', start, result);
      } catch (error) {
        console.warn('[backup]', error);
        show(text.dev.failed, true);
      }
    });
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {text.title}
        </Text>

        <View style={styles.section}>
          <Button label={text.export} onPress={() => void exportCopy()} disabled={locked} />
          <Button label={text.import} onPress={() => void importCopy()} disabled={locked} />
          <Button
            label={text.wipe.title}
            variant="danger"
            onPress={() => {
              setMessage(null);
              confirm('confirmWipe', text.wipe.warning);
            }}
            disabled={locked}
          />
        </View>

        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={message?.error ? 'alert' : undefined}
          style={{ color: working ? colors.muted : message?.error ? colors.danger : colors.text }}
        >
          {working ? text.working : (message?.text ?? '')}
        </Text>

        {pending && phase === 'preview' ? (
          <View style={styles.section}>
            <Text
              ref={previewTitle}
              accessible
              accessibilityRole="header"
              style={[styles.subtitle, { color: colors.text }]}
            >
              {text.preview.title}
            </Text>
            {previewLines(pending.preview).map((line) => (
              <Text key={line} style={{ color: colors.text }}>
                {line}
              </Text>
            ))}
            <Text style={[styles.subtitle, { color: colors.text }]}>{text.merge.title}</Text>
            <Text style={{ color: colors.muted }}>{text.merge.hint}</Text>
            {mergeLines(pending.preview).map((line) => (
              <Text key={line} style={{ color: colors.text }}>
                {line}
              </Text>
            ))}
            <Button label={text.merge.title} onPress={() => void merge()} />
            <Button
              label={text.replace.title}
              variant="danger"
              onPress={() => confirm('confirmReplace', text.replace.warning)}
            />
            <Button
              label={text.cancel}
              variant="plain"
              onPress={() => {
                setPending(null);
                setPhase('idle');
              }}
            />
          </View>
        ) : null}

        {pending && phase === 'confirmReplace' ? (
          <View style={styles.section}>
            <Text accessibilityRole="alert" style={{ color: colors.danger }}>
              {text.replace.warning}
            </Text>
            <Button label={text.replace.confirm} variant="danger" onPress={() => void replace()} />
            <Button label={text.cancel} variant="plain" onPress={() => setPhase('preview')} />
          </View>
        ) : null}

        {phase === 'confirmWipe' ? (
          <View style={styles.section}>
            <Text accessibilityRole="alert" style={{ color: colors.danger }}>
              {text.wipe.warning}
            </Text>
            <Button label={text.wipe.confirm} variant="danger" onPress={() => void wipe()} />
            <Button label={text.cancel} variant="plain" onPress={() => setPhase('idle')} />
          </View>
        ) : null}

        {__DEV__ ? (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[styles.subtitle, { color: colors.text }]}>
              {text.dev.title}
            </Text>
            <Button
              label={text.dev.loadSample}
              variant="danger"
              onPress={() => void loadSample(6)}
              disabled={locked}
            />
            <Button
              label={text.dev.loadLarge}
              variant="danger"
              onPress={() => void loadSample(600)}
              disabled={locked}
            />
            <Button
              label={text.dev.probe}
              variant="danger"
              onPress={() => void probe()}
              disabled={locked}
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
});
