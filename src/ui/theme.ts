import { useColorScheme } from 'react-native';

export interface ThemeColors {
  background: string;
  text: string;
  muted: string;
  primary: string;
  danger: string;
}

// Every text color has a contrast of at least 4.5:1 over its theme's background.
const LIGHT: ThemeColors = {
  background: '#FFFFFF',
  text: '#1A1A1A',
  muted: '#595959',
  primary: '#0B57D0',
  danger: '#B3261E',
};

const DARK: ThemeColors = {
  background: '#121212',
  text: '#F2F2F2',
  muted: '#B0B0B0',
  primary: '#A8C7FA',
  danger: '#F2B8B5',
};

/** The colors of the current light or dark appearance. */
export function useThemeColors(): ThemeColors {
  return useColorScheme() === 'dark' ? DARK : LIGHT;
}
