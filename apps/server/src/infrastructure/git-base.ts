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

/** Whether the repo has a remote named `origin`. */
export async function hasOrigin(repoPath: string): Promise<boolean> {
  return git(repoPath, ['remote', 'get-url', 'origin']).then(
    () => true,
    () => false,
  );
}

/**
 * Where new work starts when it follows no other task: with an `origin`, its default branch fetched afresh, so work
 * merged on GitHub is in it whatever the local copy holds; when the fetch fails, as offline, origin's branch as last
 * fetched. Without an `origin`, or a default branch it has, the repo's HEAD.
 */
export async function freshStart(repoPath: string): Promise<string> {
  const base = (await hasOrigin(repoPath)) ? await defaultBranch(repoPath) : '';
  if (base === '') return 'HEAD';
  // The name comes from origin and could read as an option, such as "--upload-pack=<program>": never let it.
  await git(repoPath, ['fetch', '--no-tags', '--end-of-options', 'origin', base]).catch(() => undefined);
  const known = await git(repoPath, ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${base}`]).then(
    () => true,
    () => false,
  );
  return known ? `origin/${base}` : 'HEAD';
}

/**
 * Where a chain's first task started from, without fetching: origin's default branch as last fetched, or the repo's
 * current branch when it has no origin, or none that git knows; the commit the repo's checkout is on when it is on no
 * branch, since "HEAD" in a task's worktree would name the task's own last commit.
 */
export async function lastKnownStart(repoPath: string): Promise<string> {
  const branch = await defaultBranch(repoPath);
  if (branch === '') return git(repoPath, ['rev-parse', 'HEAD']);
  const remote = `refs/remotes/origin/${branch}`;
  const known = await git(repoPath, ['rev-parse', '--verify', '--quiet', remote]).then(
    () => true,
    () => false,
  );
  return known ? `origin/${branch}` : branch;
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
