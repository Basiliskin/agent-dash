import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Runs git in the repo: what it printed, trimmed. Rejects when git fails. */
export async function git(repoPath: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', repoPath, ...args]);
  return stdout.trim();
}

/** The branch `origin/HEAD` points at, such as "main"; the repo's current branch when origin has none. */
export async function defaultBranch(repoPath: string): Promise<string> {
  const head = await git(repoPath, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  return head ? head.replace(/^origin\//, '') : git(repoPath, ['branch', '--show-current']);
}

/** Terminal colour codes, which hooks and git write around their output. */
const COLOUR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/**
 * What git or gh said went wrong, such as "! [rejected] … (fetch first) error: failed to push some refs": its "!", "error:"
 * and "fatal:" lines, or its last lines when it wrote none. Hints and hook output are left out.
 */
export function lastLines(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  const text = typeof stderr === 'string' && stderr.trim() !== '' ? stderr : String(error);
  const lines = text
    .replace(COLOUR_CODES, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const said = lines.filter((line) => /^(!|error:|fatal:|X )/.test(line));
  return (said.length > 0 ? said : lines.slice(-3)).join(' ');
}
