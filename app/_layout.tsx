import { Stack } from 'expo-router';

import { exportRescueBackup } from '@/features/backup/rescue';
import { DatabaseGate } from '@/ui/DatabaseGate';

export default function RootLayout() {
  return (
    <DatabaseGate rescue={exportRescueBackup}>
      <Stack screenOptions={{ headerShown: false }} />
    </DatabaseGate>
  );
}
