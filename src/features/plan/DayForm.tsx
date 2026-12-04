import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { MAX_NAME_CHARS } from '@/data/validation';
import { strings } from '@/i18n';
import { weekdayOptions } from '@/i18n/plan';
import { Button } from '@/ui/Button';
import { ChoiceChips } from '@/ui/ChoiceChips';
import { useThemeColors } from '@/ui/theme';

const text = strings.plan;

export interface DayFormProps {
  initialName: string;
  /** 1 (Monday) to 7 (Sunday), or null for no day. */
  initialWeekday: number | null;
  busy: boolean;
  /** What is wrong with the name, shown under its field. */
  error: string | null;
  onSave: (input: { name: string; weekday: number | null }) => void;
  onCancel: () => void;
}

/** The name and the day of the week of a day, to add one or to edit one. */
export function DayForm({
  initialName,
  initialWeekday,
  busy,
  error,
  onSave,
  onCancel,
}: DayFormProps) {
  const colors = useThemeColors();
  const [name, setName] = useState(initialName);
  const [weekday, setWeekday] = useState<number | null>(initialWeekday);
  return (
    <View style={styles.form}>
      <Text style={{ color: colors.text }}>{text.dayNameLabel}</Text>
      <TextInput
        accessibilityLabel={text.dayNameLabel}
        value={name}
        onChangeText={setName}
        maxLength={MAX_NAME_CHARS}
        editable={!busy}
        style={[
          styles.input,
          { color: colors.text, borderColor: error ? colors.danger : colors.muted },
        ]}
      />
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      <ChoiceChips
        label={text.weekdayLabel}
        options={weekdayOptions()}
        value={weekday}
        onChange={setWeekday}
        disabled={busy}
      />
      <Button label={text.save} onPress={() => onSave({ name, weekday })} disabled={busy} />
      <Button label={text.cancel} variant="plain" onPress={onCancel} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 8 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 16 },
});
