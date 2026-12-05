import { useEffect, useRef, type ComponentRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/ui/Button';
import { useThemeColors } from '@/ui/theme';

export interface ConfirmPanelProps {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}

/** A confirmation inside the screen, with no native dialog. The screen reader lands on its message. */
export function ConfirmPanel({
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  busy = false,
}: ConfirmPanelProps) {
  const colors = useThemeColors();
  const messageRef = useRef<ComponentRef<typeof Text>>(null);

  useEffect(() => {
    if (messageRef.current) AccessibilityInfo.sendAccessibilityEvent(messageRef.current, 'focus');
  }, []);

  return (
    <View style={[styles.panel, { borderColor: colors.danger }]}>
      <Text ref={messageRef} accessible style={{ color: colors.text }}>
        {message}
      </Text>
      <Button variant="danger" label={confirmLabel} onPress={onConfirm} disabled={busy} />
      <Button variant="plain" label={cancelLabel} onPress={onCancel} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 8 },
});
