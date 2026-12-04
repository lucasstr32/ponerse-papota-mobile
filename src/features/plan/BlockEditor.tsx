import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import type { PlanEditIssue } from '@/data/plan/inputs';
import { MAX_LABEL_CHARS, MAX_NAME_CHARS } from '@/data/validation';
import { MAX_BLOCK_WEEKS, resizeBlock } from '@/domain/plan-edit';
import { strings } from '@/i18n';
import { planIssueText } from '@/i18n/plan';
import { fill } from '@/i18n/target-message';
import { Button } from '@/ui/Button';
import { ChoiceChips } from '@/ui/ChoiceChips';
import { useThemeColors } from '@/ui/theme';

const text = strings.plan;

export interface BlockDraft {
  name: string;
  weeks: number;
  /** Counted from 0, or null if the block has no deload week. */
  deloadWeek: number | null;
  rirByWeek: string[];
}

export interface BlockEditorProps {
  initial: BlockDraft;
  busy: boolean;
  /** What is wrong with the last attempt, shown next to each field. */
  issues: PlanEditIssue[];
  onSave: (draft: BlockDraft) => void;
  onCancel: () => void;
}

const WEEK_NUMBERS = Array.from({ length: MAX_BLOCK_WEEKS }, (_, i) => i + 1);

/** The field of the editor an issue is shown next to, or null if the editor has none for it. */
export function issueField(issue: PlanEditIssue): string | null {
  const [field, index] = issue.path;
  if (field === 'name') return 'name';
  if (field === 'rirByWeek' && typeof index === 'number') return `rirByWeek.${index}`;
  return null;
}

function issueFor(issues: PlanEditIssue[], key: string, edited: string[]): string | null {
  if (edited.includes(key)) return null;
  const issue = issues.find((item) => issueField(item) === key);
  return issue ? planIssueText(issue) : null;
}

/** The name, the weeks, the deload week and the RIR of each week of a block. */
export function BlockEditor({ initial, busy, issues, onSave, onCancel }: BlockEditorProps) {
  const colors = useThemeColors();
  const [draft, setDraft] = useState<BlockDraft>(initial);

  function setWeeks(weeks: number) {
    // The RIR that were written stay, the new weeks start at "2" and a deload week that falls
    // outside the block is cleared.
    setDraft((current) => {
      const resized = resizeBlock(current, weeks);
      return { name: current.name, ...resized, rirByWeek: [...resized.rirByWeek] };
    });
  }

  // The fields edited since the last failed attempt hide their issue; each failure brings a new
  // array, so the next attempt shows them all again.
  const [edited, setEdited] = useState<{ after: PlanEditIssue[]; fields: string[] }>({
    after: issues,
    fields: [],
  });
  const editedFields = edited.after === issues ? edited.fields : [];

  function touch(key: string) {
    setEdited((current) => {
      const fields = current.after === issues ? current.fields : [];
      return { after: issues, fields: fields.includes(key) ? fields : [...fields, key] };
    });
  }

  function setRir(index: number, value: string) {
    touch(`rirByWeek.${index}`);
    setDraft((current) => ({
      ...current,
      rirByWeek: current.rirByWeek.map((rir, i) => (i === index ? value : rir)),
    }));
  }

  const nameError = issueFor(issues, 'name', editedFields);
  return (
    <View style={styles.form}>
      <Text style={{ color: colors.text }}>{text.blockNameLabel}</Text>
      <TextInput
        accessibilityLabel={text.blockNameLabel}
        value={draft.name}
        onChangeText={(name) => {
          touch('name');
          setDraft((current) => ({ ...current, name }));
        }}
        maxLength={MAX_NAME_CHARS}
        editable={!busy}
        style={[
          styles.input,
          { color: colors.text, borderColor: nameError ? colors.danger : colors.muted },
        ]}
      />
      {nameError ? <Text style={{ color: colors.danger }}>{nameError}</Text> : null}

      <ChoiceChips
        label={text.weeksLabel}
        options={WEEK_NUMBERS.map((n) => ({
          value: n,
          label: String(n),
          accessibilityLabel: n === 1 ? text.weeksOne : fill(text.weeksMany, { n }),
        }))}
        value={draft.weeks}
        onChange={setWeeks}
        disabled={busy}
      />

      <ChoiceChips
        label={text.deloadLabel}
        options={[
          { value: null, label: text.noDeloadOption },
          ...WEEK_NUMBERS.slice(0, draft.weeks).map((n) => ({
            value: n - 1,
            label: String(n),
            accessibilityLabel: fill(text.deloadOption, { n }),
          })),
        ]}
        value={draft.deloadWeek}
        onChange={(deloadWeek) => setDraft((current) => ({ ...current, deloadWeek }))}
        disabled={busy}
      />

      {draft.rirByWeek.map((rir, index) => {
        const error = issueFor(issues, `rirByWeek.${index}`, editedFields);
        return (
          <View key={index} style={styles.form}>
            <Text style={{ color: colors.text }}>{fill(text.rirLabel, { n: index + 1 })}</Text>
            <TextInput
              accessibilityLabel={fill(text.rirLabel, { n: index + 1 })}
              value={rir}
              onChangeText={(value) => setRir(index, value)}
              maxLength={MAX_LABEL_CHARS}
              editable={!busy}
              style={[
                styles.input,
                { color: colors.text, borderColor: error ? colors.danger : colors.muted },
              ]}
            />
            {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
          </View>
        );
      })}

      <Button label={text.save} onPress={() => onSave(draft)} disabled={busy} />
      <Button label={text.cancel} variant="plain" onPress={onCancel} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
