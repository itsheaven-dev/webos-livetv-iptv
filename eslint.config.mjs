import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'dist/**'] },
  js.configs.recommended,
  {
    // Code that runs on the TV: webOS 3/4 ship node 0.12, so ES5 syntax only.
    files: ['src/**/*.js', 'adapters/**/*.js'],
    languageOptions: { ecmaVersion: 5, sourceType: 'script', globals: { ...globals.node } },
    rules: { strict: ['error', 'global'], 'no-var': 'off' }
  },
  {
    files: ['test/**/*.js', 'tools/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node } }
  }
];
