// Stop hook: Claude cannot finish while `npm run check` is red on uncommitted code changes.
// Blocks up to MAX_BLOCKS times in a row per session, then lets Claude stop with a warning,
// so an unfixable failure reaches the user instead of looping forever.
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_BLOCKS = 3;
const CODE = /^(apps|packages)\/.*\.(ts|tsx)$|^[^/]+\.(json|mjs|cjs|ts)$/;

const input = JSON.parse(readFileSync(0, 'utf8'));
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const counterFile = path.join(os.tmpdir(), `agent-board-stop-gate-${String(input.session_id)}`);

const changed = execSync('git status --porcelain --untracked-files=all', { cwd: root, encoding: 'utf8' })
  .split('\n')
  .map((line) => line.slice(3).trim())
  .filter((file) => CODE.test(file));
if (changed.length === 0) process.exit(0);

const check = spawnSync('npm', ['run', 'check', '--silent'], { cwd: root, encoding: 'utf8' });
if (check.status === 0) {
  rmSync(counterFile, { force: true });
  process.exit(0);
}

const blocks = existsSync(counterFile) ? Number(readFileSync(counterFile, 'utf8')) : 0;
const tail = `${check.stdout}${check.stderr}`.trim().split('\n').slice(-60).join('\n');

if (blocks >= MAX_BLOCKS) {
  rmSync(counterFile, { force: true });
  process.stdout.write(
    JSON.stringify({
      systemMessage: `npm run check is still failing after ${MAX_BLOCKS} attempts. Tell the user what is red and why.`,
    }),
  );
  process.exit(0);
}

writeFileSync(counterFile, String(blocks + 1));
process.stdout.write(
  JSON.stringify({
    decision: 'block',
    reason: `npm run check failed (attempt ${blocks + 1} of ${MAX_BLOCKS}). Fix the cause, do not weaken the rule:\n${tail}`,
  }),
);
