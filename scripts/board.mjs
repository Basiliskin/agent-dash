#!/usr/bin/env node
// Builds the server and the Board MCP, then runs the server and the board together, with each line prefixed by where it came from.
// Ctrl-C or SIGTERM stops both; the server stops its sessions so they resume at the next start.
//
//   node scripts/board.mjs dev    (npm run dev)    the board in Next's dev mode, rebuilt as its files change
//   node scripts/board.mjs serve  (npm run serve)  the board built first, then run as built: for a board that stays up,
//                                                  such as one launchd starts at login (docs/help/phone.md). Run it again
//                                                  to pick up new code.
//
// Environment (everything else the server reads is in apps/server/src/infrastructure/config.ts):
//   PORT        the server's port, default 4311
//   BOARD_PORT  the board's port, default 4310
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'serve') {
  console.error('Say which: node scripts/board.mjs dev, or node scripts/board.mjs serve.');
  process.exit(1);
}
const root = new URL('..', import.meta.url).pathname;
const serverPort = process.env.PORT ?? '4311';
const boardPort = process.env.BOARD_PORT ?? '4310';
// Next fixes where /api goes when the board is built (docs/adr/0006), so the board is always given the server's port.
// Serve builds into its own folder, `.next/serve`, beside the `.next/dev` that `next dev` uses, so dev and serve can run
// from the same checkout and neither cleans away the other's build. Under `.next` it is ignored by git, lint, format and
// the duplication check. `next start` must be given the same folder.
const boardEnv =
  mode === 'serve'
    ? { AGENT_BOARD_SERVER_PORT: serverPort, AGENT_BOARD_BOARD_DIST: '.next/serve' }
    : { AGENT_BOARD_SERVER_PORT: serverPort };
const boardDir = join(root, 'apps/board');

execFileSync('npm', ['run', 'build', '-w', 'apps/server'], { cwd: root, stdio: 'inherit' });
// The Board MCP, which Claude starts on its own, runs from its build: keep it as fresh as the server.
execFileSync('npm', ['run', 'build', '-w', 'apps/mcp'], { cwd: root, stdio: 'inherit' });
if (mode === 'serve') {
  execFileSync('npx', ['next', 'build'], { cwd: boardDir, stdio: 'inherit', env: { ...process.env, ...boardEnv } });
}

const children = [
  start('server', ['node', 'apps/server/dist/main.js'], { PORT: serverPort }),
  // The board forwards /api to the server (docs/adr/0006), and listens on this machine only: through /api it would
  // otherwise hand the server, which leaves this machine's requests open, to every device on the network.
  // Next resolves next.config.ts's own imports from the folder it runs in, so it runs in the board's.
  start(
    'board',
    ['npx', 'next', mode === 'serve' ? 'start' : 'dev', '-H', '127.0.0.1', '-p', boardPort],
    boardEnv,
    boardDir,
  ),
];
console.log(`Board: http://localhost:${boardPort}   Server: http://localhost:${serverPort}`);

function start(name, [command, ...args], env, cwd = root) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => {
      console.log(`[${name}] ${line}`);
    });
  }
  // When one side stops, stop the other too, so nothing is left running half-way.
  child.on('exit', (code) => {
    console.log(`[${name}] exited with ${String(code)}`);
    stopAll();
    process.exitCode = code ?? 1;
  });
  return child;
}

function stopAll() {
  for (const child of children) if (child.exitCode === null) child.kill('SIGINT');
}

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);
