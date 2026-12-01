import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { exportBackup } from '@/data/backup/export';
import { parseBackup, serializeBackup, type ValidBackup } from '@/data/backup/format';
import { mergeSessions, previewImport, replaceAll, type ImportPreview } from '@/data/backup/import';
import { wipeAllData } from '@/data/backup/wipe';
import { startDatabase, type AppDatabase } from '@/data/db';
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

  const working = phase === 'working';
  const locked = phase !== 'idle';

  function show(value: string, error = false) {
    setMessage({ text: value, error });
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
    } finally {
      running.current = false;
      setPhase(next);
    }
  }

  function exportCopy() {
    return run(async () => {
      let content: string;
      let name: string;
      try {
        const date = now();
        content = serializeBackup(exportBackup(await database(), { now: date }));
        name = backupFileName(date);
      } catch {
        show(text.saveFailed, true);
        return;
      }
      const result = await files.saveBackupText(content, name);
      if (result.status === 'saved') show(fill(text.saved, { name: result.name }));
      else if (result.status === 'failed') show(text.saveFailed, true);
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
      const parsed = parseBackup(opened.text);
      if (!parsed.ok) {
        show(importErrorText(parsed.error), true);
        return;
      }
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
      try {
        show(mergeResultText(mergeSessions(await database(), pending.backup)));
      } catch {
        show(text.importFailed, true);
      }
      setPending(null);
    });
  }

  function replace() {
    if (!pending) return;
    return run(async () => {
      try {
        replaceAll(await database(), pending.backup);
        show(text.restored);
      } catch {
        show(text.importFailed, true);
      }
      setPending(null);
    });
  }

  function wipe() {
    return run(async () => {
      try {
        wipeAllData(await database());
        show(text.wipe.done);
      } catch {
        show(text.wipe.failed, true);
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
            onPress={() => setPhase('confirmWipe')}
            disabled={locked}
          />
        </View>

        {working ? <Text style={{ color: colors.muted }}>{text.working}</Text> : null}

        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={message?.error ? 'alert' : undefined}
          style={{ color: message?.error ? colors.danger : colors.text }}
        >
          {message?.text ?? ''}
        </Text>

        {pending && phase === 'preview' ? (
          <View style={styles.section}>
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
              onPress={() => setPhase('confirmReplace')}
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
