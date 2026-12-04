import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Pure core: every line and branch is tested by fast unit tests.
const CORE = ['apps/server/src/domain/**', 'apps/server/src/application/**', 'apps/board/lib/**', 'apps/mcp/lib/**'];
// Adapters: tested against real SQLite and a fake `claude` by integration and e2e tests.
const ADAPTERS = ['apps/server/src/infrastructure/**', 'apps/server/src/interface/**'];
// Wiring only, no logic. Adding to this list is the user's decision.
const WIRING = [
  'apps/server/src/main.ts',
  'apps/server/src/**/*.module.ts',
  'apps/board/app/**',
  'apps/mcp/src/main.ts',
  'packages/events/**',
];

const FULL = process.env['COVERAGE_SCOPE'] === 'full';
const ALL = { lines: 100, branches: 100, functions: 100, statements: 100 };
const MOST = { lines: 90, branches: 90, functions: 90, statements: 90 };

// SWC emits decorator metadata, which Nest's dependency injection needs.
const nest = swc.vite({ module: { type: 'es6' } });

export default defineConfig({
  test: {
    projects: [
      { plugins: [nest], test: { name: 'unit', include: ['**/*.unit.test.ts'], exclude: ['**/node_modules/**'] } },
      { plugins: [nest], test: { name: 'int', include: ['**/*.int.test.ts'], exclude: ['**/node_modules/**'] } },
      { plugins: [nest], test: { name: 'e2e', include: ['**/*.e2e.test.ts'], exclude: ['**/node_modules/**'] } },
    ],
    coverage: {
      provider: 'v8',
      include: FULL ? [...CORE, ...ADAPTERS] : CORE,
      exclude: [...WIRING, '**/*.test.ts'],
      reporter: ['text-summary', 'text'],
      skipFull: true,
      thresholds: FULL
        ? { ...Object.fromEntries(CORE.map((g) => [g, ALL])), ...Object.fromEntries(ADAPTERS.map((g) => [g, MOST])) }
        : Object.fromEntries(CORE.map((g) => [g, ALL])),
    },
  },
});
