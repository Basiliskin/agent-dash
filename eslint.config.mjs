// Code-level rules. Import rules (layers, cycles, banned packages) live in .dependency-cruiser.cjs.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/** Folders whose code must be pure: same input, same output, no I/O, no clock, no randomness. */
const PURE_CORE = [
  'apps/server/src/domain/**/*.ts',
  'apps/server/src/application/**/*.ts',
  'apps/board/lib/**/*.ts',
  'apps/mcp/lib/**/*.ts',
];

/** Core code reads the time from a Clock port. */
const NO_NEW_DATE = {
  selector: "NewExpression[callee.name='Date'][arguments.length=0]",
  message: 'Pass a Clock port in.',
};

/**
 * Auto (milestone 31) answers a stop only through the command the user's own button sends (`auto-sender.ts`), so it
 * keeps that command's checks and events, and never merges a pull request itself. Its code may read cards and record
 * its own events (`domain/auto.ts`), and nothing that changes a card for the user. Auto merge (milestone 36), a card's
 * own switch, is the one exception: only `auto-sender.ts` may send the Merge PR command, and only for it.
 */
const AUTO_ONLY_THROUGH_COMMANDS = 'Auto acts only through the user’s own command: send it from auto-sender.ts.';
const AUTO_IMPORTS = [
  { regex: '/domain/(?!(auto|card|merge|domain-error|types)\\.js$)', message: AUTO_ONLY_THROUGH_COMMANDS },
  { regex: '/domain/card\\.js$', allowImportNames: ['Card', 'DomainError'], message: AUTO_ONLY_THROUGH_COMMANDS },
  { regex: '/domain/merge\\.js$', allowImportNames: ['pullRequestToMerge'], message: AUTO_ONLY_THROUGH_COMMANDS },
  // Merge PR waits for the user unless the card's Auto merge is on (GLOSSARY: Auto merge): only auto-sender.ts sends it.
  { regex: '/merge-pull-request\\.js$', message: 'Only auto-sender.ts sends Merge PR, for a card with Auto merge on.' },
];
/** What `auto-sender.ts` may not import: as the rest of Auto, but it may send Merge PR for Auto merge. */
const AUTO_SENDER_IMPORTS = AUTO_IMPORTS.filter((rule) => !rule.regex.includes('merge-pull-request'));
const AUTO_NO_PUBLISHING = {
  selector:
    "CallExpression > MemberExpression.callee:matches([object.property.name='publisher'], [object.name='publisher'])[property.name=/^(publish|merge|update|keep)$/]",
  message: 'Auto only asks GitHub about a pull request; pushing, merging and updating go through the user’s command.',
};

const IMPURE_GLOBALS = ['process', 'console', 'fetch', 'setTimeout', 'setInterval', 'setImmediate', 'crypto'].map(
  (name) => ({ name, message: 'Core code is pure: pass this in through a port or a parameter.' }),
);

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/coverage/**', 'spike/**', '**/next-env.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.mjs', '*.cjs', '*.ts', '.claude/hooks/*.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // KISS: small, flat, few inputs.
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'max-nested-callbacks': ['error', 3],
      'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'no-console': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // Nest modules are classes that only carry a decorator.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      // Named event types extend a generic base without adding members.
      '@typescript-eslint/no-empty-object-type': ['error', { allowInterfaces: 'with-single-extends' }],
    },
  },
  {
    files: PURE_CORE,
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': ['error', ...IMPURE_GLOBALS],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'Pass a Clock port in.' },
        { object: 'Math', property: 'random', message: 'Pass an id or random source in.' },
      ],
      'no-restricted-syntax': ['error', NO_NEW_DATE],
    },
  },
  {
    files: ['apps/server/src/application/auto/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: AUTO_IMPORTS }],
      // Repeats the core's rule: a later block's options replace an earlier one's.
      'no-restricted-syntax': ['error', NO_NEW_DATE, AUTO_NO_PUBLISHING],
    },
  },
  {
    files: ['apps/server/src/application/auto/auto-sender.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: AUTO_SENDER_IMPORTS }],
    },
  },
  {
    files: ['**/*.test.ts'],
    rules: { 'max-lines-per-function': 'off', 'max-nested-callbacks': 'off', 'max-lines': 'off' },
  },
  {
    files: ['**/*.mjs', '**/*.cjs', '**/*.config.ts'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: { ...tseslint.configs.disableTypeChecked.languageOptions, globals: globals.node },
    rules: { ...tseslint.configs.disableTypeChecked.rules, 'no-console': 'off' },
  },
  {
    // Vendored from the user's test-coverage-guard skill; tooling, kept close to upstream.
    files: ['.claude/hooks/check-tests.mjs'],
    rules: { complexity: 'off', 'max-depth': 'off', 'max-lines-per-function': 'off' },
  },
);
