import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'dist/**'] },
  js.configs.recommended,
  {
    // Code that runs on the TV: webOS 3/4 ship node 0.12, so ES5 syntax only.
    files: ['src/**/*.js', 'adapters/**/*.js'],
    languageOptions: { ecmaVersion: 5, sourceType: 'script', globals: { ...globals.node, Uint8Array: 'readonly' } },
    rules: {
      strict: ['error', 'global'],
      // ES5 has no optional catch binding; module names may shadow newer Node globals such as `crypto`
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      'no-redeclare': ['error', { builtinGlobals: false }]
    }
  },
  {
    files: ['test/**/*.js', 'tools/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } }
  }
];
