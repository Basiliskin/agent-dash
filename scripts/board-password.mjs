#!/usr/bin/env node
// Asks for the board's password twice, without showing it, and prints its scrypt hash for AGENT_BOARD_PASSWORD_HASH.
// The board keeps only the hash; with AGENT_BOARD_REMOTE_HOST also set, requests for that host need the password.
// Builds the server first, so the hash is made by the same code that checks it.
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;

execFileSync('npm', ['run', 'build', '-w', 'apps/server'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const { hashPassword } = await import(new URL('../apps/server/dist/infrastructure/password.js', import.meta.url).href);

/** Reads one line from the terminal with nothing echoed; Ctrl-C stops. */
function askHidden(question) {
  if (!process.stdin.isTTY) throw new Error('Run npm run board:password in a terminal, so the password is not shown.');
  process.stdout.write(question);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let typed = '';
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        } else if (char === '\r' || char === '\n') {
          process.stdin.off('data', onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          resolve(typed);
          return;
        } else if (char === '\u007f' || char === '\b') {
          typed = [...typed].slice(0, -1).join('');
        } else {
          typed += char;
        }
      }
    };
    process.stdin.on('data', onData);
  });
}

const password = await askHidden('Password for the board: ');
if (password === '') {
  console.error('The password is empty: nothing was made.');
  process.exit(1);
}
if ((await askHidden('The same password again: ')) !== password) {
  console.error('The two passwords differ: nothing was made.');
  process.exit(1);
}
const hash = hashPassword(password);
console.log(`\nAGENT_BOARD_PASSWORD_HASH=${hash}\n`);
console.log(
  'Set it where the server starts: in its shell, its launchd file, or ~/.config/agent-board/env, and restart the server.',
);
