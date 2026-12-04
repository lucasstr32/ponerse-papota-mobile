module.exports = {
  preset: 'jest-expo/android',
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  // Without a warm transform cache, the first render of a screen also loads and transforms
  // React Native: about 5 s locally and more on CI, which always starts cold (CI=true).
  testTimeout: process.env.CI === 'true' ? 20_000 : 10_000,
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
