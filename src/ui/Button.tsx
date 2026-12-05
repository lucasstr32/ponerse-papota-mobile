import type { ComponentRef, Ref } from 'react';
import { Pressable, StyleSheet, Text, type PressableProps } from 'react-native';

import { useThemeColors } from '@/ui/theme';

export type ButtonVariant = 'primary' | 'danger' | 'plain';

interface ButtonProps extends Omit<PressableProps, 'children' | 'style' | 'disabled'> {
  label: string;
  onPress?: PressableProps['onPress'];
  variant?: ButtonVariant;
  disabled?: boolean;
  /** True while the action it starts is running; the button does nothing meanwhile. */
  busy?: boolean;
  /** For a button that opens and closes a panel: whether the panel is open. */
  expanded?: boolean;
  ref?: Ref<ComponentRef<typeof Pressable>>;
}

/** A text button of at least 48 dp, with its role, its name and its disabled and busy states. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  busy = false,
  expanded,
  ref,
  ...rest
}: ButtonProps) {
  const colors = useThemeColors();
  const color = variant === 'danger' ? colors.danger : colors.primary;
  const inactive = disabled || busy;
  return (
    <Pressable
      {...rest}
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={
        expanded === undefined
          ? { disabled: inactive, busy }
          : { disabled: inactive, busy, expanded }
      }
      disabled={inactive}
      onPress={inactive ? undefined : onPress}
      style={[
        styles.button,
        variant === 'plain' ? null : { borderColor: color, borderWidth: 1 },
        inactive ? styles.inactive : null,
      ]}
    >
      <Text style={[styles.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  inactive: { opacity: 0.5 },
});
