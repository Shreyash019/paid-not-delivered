/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '\\.spec\\.ts$',
  // NestJS 12 ships only ES modules, so tests run as ES modules too.
  extensionsToTreatAsEsm: ['.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { useESM: true }] },
  // Source files import './x.js'; map that back to './x.ts' for Jest.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  // Starting real PostgreSQL and Redis containers takes a few seconds.
  testTimeout: 60_000,
};
