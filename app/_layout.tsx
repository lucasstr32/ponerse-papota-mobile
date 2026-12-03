import { Stack } from 'expo-router';

import { exportRescueBackup } from '@/features/backup/rescue';
import { DatabaseGate } from '@/ui/DatabaseGate';

// A route opened from outside (a shared file) has the home screen under it.
export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  return (
    <DatabaseGate rescue={exportRescueBackup}>
      <Stack screenOptions={{ headerShown: false }} />
    </DatabaseGate>
  );
}
