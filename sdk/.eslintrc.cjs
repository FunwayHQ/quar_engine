/*
 * ESLint for the SDK: TypeScript's recommended rules.
 *
 * A few rules report as warnings rather than errors because the existing
 * code trips them (mostly unused imports). They are worth cleaning up; until
 * then the lint run stays useful for catching new problems.
 */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: { browser: true, es2022: true, worker: true },
  ignorePatterns: ['dist/', 'node_modules/', '*.cjs', '*.js'],
  rules: {
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    '@typescript-eslint/ban-types': 'warn',
    '@typescript-eslint/no-explicit-any': 'warn',
    '@typescript-eslint/no-misused-new': 'warn',
  },
  overrides: [
    {
      // Tests build partial mocks of browser and Three.js objects.
      files: ['src/__tests__/**/*.ts'],
      env: { jest: true, node: true },
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
      },
    },
  ],
};
