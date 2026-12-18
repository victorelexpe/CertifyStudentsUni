'use strict';
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['.fabric/', '**/node_modules/'] },
  js.configs.recommended,
  {
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: { 'no-unused-vars': ['error', { args: 'none' }], eqeqeq: 'error', 'prefer-const': 'error' },
  },
  { files: ['public/*.js'], languageOptions: { globals: globals.browser } },
];
