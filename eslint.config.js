'use strict';
const fs = require('fs');
const path = require('path');
const js = require('@eslint/js');
const globals = require('globals');

// De app gebruikt gewone scripts die elkaars functies delen. ESLint leest daarom alle globale namen
// uit pwa/js, zodat een typfout of een verwijderde functie meteen opvalt.
const dir = path.join(__dirname, 'pwa', 'js');
const shared = {};
for (const f of fs.readdirSync(dir)) {
  for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^(?:async )?(?:function|var) ([A-Za-z_$][\w$]*)/gm)) shared[m[1]] = 'writable';
}

const strict = { 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error', 'no-empty': ['error', { allowEmptyCatch: true }] };

module.exports = [
  { ignores: ['dist/', 'coverage/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    files: ['pwa/js/**/*.js'],
    languageOptions: { sourceType: 'script', ecmaVersion: 2022, globals: { ...globals.browser, module: 'writable', ...shared } },
    rules: { ...strict, 'no-redeclare': 'off', 'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }] },
  },
  {
    files: ['pwa/sw.js'],
    languageOptions: { sourceType: 'script', ecmaVersion: 2022, globals: globals.serviceworker },
    rules: { ...strict, 'no-unused-vars': ['error', { caughtErrors: 'none' }] },
  },
  {
    files: ['scripts/**/*.js', 'tests/**/*.js', 'e2e/**/*.js', '*.config.js'],
    languageOptions: { sourceType: 'commonjs', ecmaVersion: 2022, globals: { ...globals.node, ...globals.jest } },
    rules: { ...strict, 'no-empty-pattern': 'off', 'no-unused-vars': ['error', { caughtErrors: 'none' }] },
  },
  { files: ['e2e/**/*.js'], languageOptions: { globals: { ...globals.browser, ...shared } }, rules: { 'no-redeclare': 'off' } },
];
