/*
 * ESLint for the SDK: TypeScript's recommended rules, all of them errors.
 * (`npm run lint` runs with --max-warnings 0, so a warning fails it too.)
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
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
    ],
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
