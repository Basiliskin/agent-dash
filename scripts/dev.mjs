#!/usr/bin/env node
// Builds the server and the Board MCP, then runs the server and the board together, with each line prefixed by where it came from.
// Ctrl-C stops both; the server stops its sessions so they resume at the next start.
//
// Environment (everything else the server reads is in apps/server/src/infrastructure/config.ts):
//   PORT        the server's port, default 4311
//   BOARD_PORT  the board's port, default 4310
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const root = new URL('..', import.meta.url).pathname;
const serverPort = process.env.PORT ?? '4311';
const boardPort = process.env.BOARD_PORT ?? '4310';

execFileSync('npm', ['run', 'build', '-w', 'apps/server'], { cwd: root, stdio: 'inherit' });
// The Board MCP, which Claude starts on its own, runs from its build: keep it as fresh as the server.
execFileSync('npm', ['run', 'build', '-w', 'apps/mcp'], { cwd: root, stdio: 'inherit' });

const children = [
  start('server', ['node', 'apps/server/dist/main.js'], { PORT: serverPort }),
  // The board forwards /api to the server (docs/adr/0006), and listens on this machine only: through /api it would
  // otherwise hand the server, which leaves this machine's requests open, to every device on the network.
  // Next resolves next.config.ts's own imports from the folder it runs in, so it runs in the board's.
  start(
    'board',
    ['npx', 'next', 'dev', '-H', '127.0.0.1', '-p', boardPort],
    { AGENT_BOARD_SERVER_PORT: serverPort },
    'apps/board',
  ),
];
console.log(`Board: http://localhost:${boardPort}   Server: http://localhost:${serverPort}`);

function start(name, [command, ...args], env, dir = '.') {
  const child = spawn(command, args, {
    cwd: join(root, dir),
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
