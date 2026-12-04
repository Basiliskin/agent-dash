// Import rules: DDD layers, cycles, and which packages each layer may use.
// Server layers, inside out: domain -> application -> infrastructure | interface. Composition root: main.ts, *.module.ts.
const SERVER = '^apps/server/src/';
const NODE_BUILTINS_AND_IO =
  '^(node:|fs|path|child_process|os|net|http|https|crypto|worker_threads|better-sqlite3|sqlite)';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'domain-is-innermost',
      comment: 'Domain depends on nothing in the app except itself and the shared event types.',
      severity: 'error',
      from: { path: `${SERVER}domain/` },
      to: { path: `${SERVER}(application|infrastructure|interface)/|${SERVER}[^/]+\\.ts$` },
    },
    {
      name: 'domain-has-no-frameworks-or-io',
      comment: 'Domain is pure TypeScript: no Nest, no Node built-ins, no database.',
      severity: 'error',
      from: { path: `${SERVER}domain/` },
      to: { dependencyTypes: ['npm', 'npm-dev', 'core'], pathNot: 'packages/events/' },
    },
    {
      name: 'application-not-to-adapters',
      comment: 'Application talks to the outside only through ports it defines.',
      severity: 'error',
      from: { path: `${SERVER}application/` },
      to: { path: `${SERVER}(infrastructure|interface)/|${SERVER}[^/]+\\.ts$` },
    },
    {
      name: 'application-has-no-io',
      comment: 'Application may use @nestjs/common and @nestjs/cqrs decorators, never I/O.',
      severity: 'error',
      from: { path: `${SERVER}application/` },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'application-allowed-packages',
      severity: 'error',
      from: { path: `${SERVER}application/` },
      to: { dependencyTypes: ['npm'], pathNot: 'node_modules/@nestjs/(common|cqrs)/|packages/events/' },
    },
    {
      name: 'interface-not-to-infrastructure',
      comment: 'Controllers send commands and queries; they never reach adapters directly.',
      severity: 'error',
      from: { path: `${SERVER}interface/` },
      to: { path: `${SERVER}infrastructure/` },
    },
    {
      name: 'board-lib-is-pure',
      comment: 'Board display logic is plain TypeScript: no React, no Next, no I/O.',
      severity: 'error',
      from: { path: '^apps/board/lib/' },
      to: { dependencyTypes: ['npm', 'core'], pathNot: 'packages/events/' },
    },
    {
      name: 'mcp-lib-is-pure',
      comment: 'What the Board MCP tools do is plain TypeScript: the protocol and fetch are wired in src/main.ts.',
      severity: 'error',
      from: { path: '^apps/mcp/lib/' },
      to: { dependencyTypes: ['npm', 'core'], pathNot: 'packages/events/' },
    },
    {
      name: 'apps-share-only-events',
      comment: 'Server, board and Board MCP meet only through packages/events.',
      severity: 'error',
      from: { path: '^apps/(server|board|mcp)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },
    {
      name: 'events-is-types-only',
      severity: 'error',
      from: { path: '^packages/events/' },
      to: { pathNot: '^packages/events/' },
    },
    {
      name: 'no-test-imports-in-source',
      severity: 'error',
      from: { pathNot: '\\.test\\.ts$' },
      to: { path: '\\.test\\.ts$' },
    },
    {
      name: 'no-io-in-core',
      severity: 'error',
      from: { path: `${SERVER}(domain|application)/|^apps/(board|mcp)/lib/` },
      to: { path: NODE_BUILTINS_AND_IO },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(dist|\\.next|coverage)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['types', 'import', 'require', 'default'],
      extensions: ['.ts', '.tsx', '.js'],
    },
    combinedDependencies: true,
  },
};
