import type { ExpoConfig } from 'expo/config';

const INTERNET = 'android.permission.INTERNET';
const originalVariant = process.env.APP_VARIANT;

type ConfigModule = {
  default: ExpoConfig;
  addConfigChanges: (current: string | undefined) => string;
  DATA_EXTRACTION_RULES_XML: string;
};

function loadModule(variant?: string): ConfigModule {
  if (variant === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = variant;
  let loaded: ConfigModule | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<ConfigModule>('../app.config');
  });
  if (!loaded) throw new Error('app.config did not load');
  return loaded;
}

function loadConfig(variant?: string): ExpoConfig {
  return loadModule(variant).default;
}

afterEach(() => {
  if (originalVariant === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = originalVariant;
});

describe('app config', () => {
  it.each([
    [undefined, 'app.papota.gymtracker'],
    ['production', 'app.papota.gymtracker'],
    ['preview', 'app.papota.gymtracker.preview'],
  ])('blocks INTERNET in variant %s', (variant, applicationId) => {
    const { android } = loadConfig(variant);
    expect(android?.package).toBe(applicationId);
    expect(android?.blockedPermissions).toContain(INTERNET);
  });

  it('allows INTERNET only in development', () => {
    const { android } = loadConfig('development');
    expect(android?.package).toBe('app.papota.gymtracker.dev');
    expect(android?.blockedPermissions).not.toContain(INTERNET);
  });

  it.each([undefined, 'development', 'preview', 'production'])(
    'disables Android Auto Backup in variant %s',
    (variant) => {
      expect(loadConfig(variant).android?.allowBackup).toBe(false);
    },
  );

  it('targets Android only, API 26 or later', () => {
    const config = loadConfig();
    expect(config.platforms).toEqual(['android']);
    expect(config.plugins).toContainEqual([
      'expo-build-properties',
      { android: { minSdkVersion: 26 } },
    ]);
  });

  it.each([undefined, 'development', 'preview', 'production'])(
    'opens shared routine files with a content filter in variant %s',
    (variant) => {
      const filters = loadConfig(variant).android?.intentFilters;
      expect(filters).toEqual([
        {
          action: 'VIEW',
          category: ['DEFAULT'],
          data: [
            { scheme: 'content', mimeType: 'application/octet-stream' },
            { scheme: 'content', mimeType: 'application/json' },
          ],
        },
      ]);
      const text = JSON.stringify(filters);
      expect(text).not.toMatch(/https?"/);
      expect(text).not.toContain('autoVerify');
    },
  );

  describe('addConfigChanges', () => {
    const expoDefault = 'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode';
    const { addConfigChanges } = loadModule();

    it('appends fontScale and density after what Expo sets', () => {
      expect(addConfigChanges(expoDefault)).toBe(`${expoDefault}|fontScale|density`);
    });

    it('is idempotent', () => {
      const once = addConfigChanges(expoDefault);
      expect(addConfigChanges(once)).toBe(once);
    });

    it('handles a missing value', () => {
      expect(addConfigChanges(undefined)).toBe('fontScale|density');
    });

    it('does not duplicate a value that is already there', () => {
      expect(addConfigChanges('density|uiMode')).toBe('density|uiMode|fontScale');
    });
  });

  it.each([undefined, 'development', 'preview', 'production'])(
    'applies the Android hardening plugin in variant %s',
    (variant) => {
      const { plugins, android } = loadConfig(variant);
      expect(plugins?.some((plugin) => typeof plugin === 'function')).toBe(false);
      expect(loadConfig(variant)).toHaveProperty('mods.android.manifest');
      expect(android?.allowBackup).toBe(false);
      const blocked = android?.blockedPermissions ?? [];
      expect(blocked.includes(INTERNET)).toBe(variant !== 'development');
    },
  );

  describe('data extraction rules', () => {
    const DOMAINS = [
      'root',
      'file',
      'database',
      'sharedpref',
      'external',
      'device_root',
      'device_file',
      'device_database',
      'device_sharedpref',
    ];
    const { DATA_EXTRACTION_RULES_XML: xml } = loadModule();

    it.each(['cloud-backup', 'device-transfer'])('excludes every domain in %s', (section) => {
      const match = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(xml);
      expect(match).not.toBeNull();
      const body = match?.[1] ?? '';
      for (const domain of DOMAINS) {
        expect(body).toContain(`<exclude domain="${domain}" path="." />`);
      }
      expect(body).not.toContain('<include');
    });

    it('keeps every rule after the round trip used to write the file', async () => {
      const { XML } =
        jest.requireActual<typeof import('expo/config-plugins')>('expo/config-plugins');
      const written = XML.format(await XML.parseXMLAsync(xml));
      expect(written.match(/<exclude /g)).toHaveLength(DOMAINS.length * 2);
      expect(written).toContain('<device-transfer>');
    });

    it('has no other sections', () => {
      expect(xml).toContain('<data-extraction-rules>');
      expect(xml).not.toContain('cross-platform-transfer');
    });
  });

  it('rejects an unknown variant', () => {
    expect(() => loadConfig('staging')).toThrow('Unknown APP_VARIANT');
  });
});
