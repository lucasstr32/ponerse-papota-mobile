module.exports = {
  preset: 'jest-expo/android',
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  // CI starts with an empty transform cache, so the first render of a screen also pays for
  // loading and transforming React Native; locally the default 5 s still applies.
  testTimeout: process.env.CI ? 20_000 : 5_000,
  collectCoverageFrom: [
    'app/**/*.{ts,tsx}',
    'src/**/*.{ts,tsx}',
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.fixtures.ts',
    '!src/data/migrations/**',
  ],
  coverageThreshold: {
    './src/domain/': { branches: 90, functions: 90, lines: 90, statements: 90 },
  },
};
