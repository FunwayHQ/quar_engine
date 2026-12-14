/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  setupFilesAfterEnv: ['<rootDir>/src/__tests__/setup.ts'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: 'tsconfig.json',
    }],
    // Three.js is published as ES modules only (from r187 its CommonJS entry
    // hands the ES module on through Node's require, which Jest's own loader
    // cannot follow): its files are compiled to CommonJS for the tests, as
    // the SDK's own are.
    '/node_modules/three/.+\\.js$': ['ts-jest', {
      tsconfig: { allowJs: true, isolatedModules: true, target: 'ES2020' },
    }],
  },
  transformIgnorePatterns: ['/node_modules/(?!three/)'],
  moduleNameMapper: {
    '^three$': '<rootDir>/node_modules/three/build/three.module.js',
  },
};
