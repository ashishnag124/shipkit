import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'node_modules/', 'legacy/'] },
  js.configs.recommended,
  { files: ['src/main/**', 'resources/scripts/**', 'test/**', 'build/**', '*.js'], languageOptions: { globals: globals.node } },
  { files: ['src/preload/**'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['src/renderer/**'], languageOptions: { globals: globals.browser } },
];
