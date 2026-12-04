import { StyleSheet, Pressable, Text, View } from 'react-native';

import { useThemeColors } from '@/ui/theme';

export interface ChoiceOption<T extends string | number | null> {
  value: T;
  label: string;
  /** What a screen reader says when the label alone is not enough. */
  accessibilityLabel?: string;
}

export interface ChoiceChipsProps<T extends string | number | null> {
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

/** A group of options of which one is chosen. They wrap onto the next line with a large font. */
export function ChoiceChips<T extends string | number | null>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: ChoiceChipsProps<T>) {
  const colors = useThemeColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
      <Text style={{ color: colors.text }}>{label}</Text>
      <View style={styles.row}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => onChange(option.value)}
              style={[
                styles.chip,
                { borderColor: checked ? colors.primary : colors.muted },
                checked ? { borderWidth: 2 } : null,
                disabled ? styles.disabled : null,
              ]}
            >
              <Text style={{ color: checked ? colors.primary : colors.text, fontSize: 16 }}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
});
