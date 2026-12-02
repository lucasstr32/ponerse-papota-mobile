import type { ExpoConfig } from 'expo/config';
import {
  AndroidConfig,
  XML,
  withAndroidManifest,
  withDangerousMod,
  type ConfigPlugin,
} from 'expo/config-plugins';

type Variant = 'development' | 'preview' | 'production';

const VARIANTS: Record<Variant, { name: string; applicationId: string }> = {
  development: { name: 'Gym Tracker (dev)', applicationId: 'app.papota.gymtracker.dev' },
  preview: { name: 'Gym Tracker (preview)', applicationId: 'app.papota.gymtracker.preview' },
  production: { name: 'Gym Tracker', applicationId: 'app.papota.gymtracker' },
};

function isVariant(value: string): value is Variant {
  return Object.hasOwn(VARIANTS, value);
}

function resolveVariant(): Variant {
  // Defaults to production so a missing variable never grants network access.
  const value = process.env.APP_VARIANT ?? 'production';
  if (!isVariant(value)) throw new Error(`Unknown APP_VARIANT: ${value}`);
  return value;
}

const variant = resolveVariant();
const { name, applicationId } = VARIANTS[variant];

// Font and display size changes are handled in place instead of relaunching the activity.
export const EXTRA_CONFIG_CHANGES = ['fontScale', 'density'] as const;

export function addConfigChanges(current: string | undefined): string {
  const values = current ? current.split('|').filter((value) => value !== '') : [];
  for (const extra of EXTRA_CONFIG_CHANGES) {
    if (!values.includes(extra)) values.push(extra);
  }
  return values.join('|');
}

const EXCLUDED_DOMAINS = [
  'root',
  'file',
  'database',
  'sharedpref',
  'external',
  'device_root',
  'device_file',
  'device_database',
  'device_sharedpref',
] as const;

function excludeAll(section: string): string {
  const rules = EXCLUDED_DOMAINS.map((domain) => `    <exclude domain="${domain}" path="." />`);
  return [`  <${section}>`, ...rules, `  </${section}>`].join('\n');
}

// Nothing leaves the device through Auto Backup or a device-to-device transfer.
export const DATA_EXTRACTION_RULES_XML = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<data-extraction-rules>',
  excludeAll('cloud-backup'),
  excludeAll('device-transfer'),
  '</data-extraction-rules>',
  '',
].join('\n');

const withAndroidHardening: ConfigPlugin = (expoConfig) => {
  const withManifest = withAndroidManifest(expoConfig, (modConfig) => {
    const manifest = modConfig.modResults;
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
    activity.$['android:configChanges'] = addConfigChanges(activity.$['android:configChanges']);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    application.$['android:dataExtractionRules'] = '@xml/data_extraction_rules';
    return modConfig;
  });
  return withDangerousMod(withManifest, [
    'android',
    async (modConfig) => {
      const root = modConfig.modRequest.platformProjectRoot;
      await XML.writeXMLAsync({
        path: `${root}/app/src/main/res/xml/data_extraction_rules.xml`,
        xml: await XML.parseXMLAsync(DATA_EXTRACTION_RULES_XML),
      });
      return modConfig;
    },
  ]);
};

const config: ExpoConfig = {
  name,
  slug: 'gym-tracker',
  version: '0.1.0',
  scheme: variant === 'production' ? 'gymtracker' : `gymtracker-${variant}`,
  platforms: ['android'],
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  android: {
    package: applicationId,
    versionCode: 1,
    // Keep the local database out of Android Auto Backup (cloud); the app has its own file backup.
    allowBackup: false,
    // The dev client needs the network to reach Metro; other builds are offline.
    blockedPermissions: variant === 'development' ? [] : ['android.permission.INTERNET'],
    // Opens a routine file that another app shares (WhatsApp, Drive, the file manager).
    intentFilters: [
      {
        action: 'VIEW',
        category: ['DEFAULT'],
        data: [
          { scheme: 'content', mimeType: 'application/octet-stream' },
          { scheme: 'content', mimeType: 'application/json' },
        ],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-localization',
    'expo-splash-screen',
    ['expo-build-properties', { android: { minSdkVersion: 26 } }],
  ],
  experiments: { typedRoutes: true },
};

// ExpoConfig's `plugins` type only accepts names, so the inline plugin is applied here.
export default withAndroidHardening(config);
