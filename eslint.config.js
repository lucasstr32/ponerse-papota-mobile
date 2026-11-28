const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [
      'node_modules/',
      'dist/',
      'coverage/',
      '.expo/',
      'android/',
      'ios/',
      'src/data/migrations/',
    ],
  },
  {
    // Data files import through the alias. The files drizzle-kit loads directly
    // cannot resolve it, so they keep relative imports.
    files: ['src/data/**/*.{ts,tsx}'],
    ignores: ['src/data/schema.ts', 'src/data/enums.ts', 'src/data/schema-sql.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^\\.\\.?/',
              message: 'Import through the @/ alias instead of a relative path.',
            },
          ],
        },
      ],
    },
  },
  {
    // The domain layer is pure TypeScript: no UI, platform or storage imports.
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(react|react-native|expo|drizzle-orm|zustand)([-/].*)?$|^@(expo|react-native|react-navigation)/',
              message: 'src/domain must not depend on React, Expo or storage libraries.',
            },
            {
              regex: '^(@/|(\\.\\.?/)+)(data|features|ui|i18n)(/|$)',
              message: 'src/domain must not depend on other layers.',
            },
          ],
        },
      ],
    },
  },
]);
