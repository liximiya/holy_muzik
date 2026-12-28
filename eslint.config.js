const { defineConfig } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expo,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
    },
  },
  {
    files: ['desktop/*.js', 'desktop/main/**'],
    languageOptions: { globals: { __dirname: 'readonly', Buffer: 'readonly' } },
    // They stand in desktop/node_modules, which a check of the code does not need.
    rules: { 'import/no-unresolved': ['error', { commonjs: true, ignore: ['^(electron|music-metadata)$'] }] },
  },
  // A file of the computer version repeats that of a phone and changes a name or two in it.
  { files: ['desktop/ui/**'], rules: { 'import/export': 'off' } },
  {
    ignores: [
      'android/**',
      'dist/**',
      'src/db/migrations/**',
      '.expo/**',
      'desktop/{app,release,node_modules}/**',
    ],
  },
]);
