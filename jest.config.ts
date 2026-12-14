import type { Config } from 'jest';

const config: Config = {
    displayName: { name: 'root', color: 'blue' },
    projects: ['<rootDir>/packages/*/jest.config.ts'],
    collectCoverage: false, // Only collect when explicitly requested
    collectCoverageFrom: ['<rootDir>/packages/*/src/**/*.{js,jsx,ts,tsx}'],
    coveragePathIgnorePatterns: [
        '/node_modules/',
        '<rootDir>/packages/*/src/__tests__/',
    ],
    coverageDirectory: 'coverage',
    testResultsProcessor: 'jest-sonar-reporter',
    // All cores in CI; half locally, to leave room for the rest of the machine.
    maxWorkers: process.env.CI ? '100%' : '50%',
    cacheDirectory: '<rootDir>/node_modules/.cache/jest',
};

export default config;
