import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { MainCheckout, type Checkout } from '../application/sessions/ports.js';
import { defaultBranch, git, lastLines } from './git-base.js';

/**
 * A fresh, detached checkout of a repo's default branch for one failure analysis, in the board's own data folder
 * (`<dir>/<analysisId>`). With an `origin`, the branch is fetched first and `origin/<base>` checked out, so the
 * analysis reads main as it is now, not the user's local copy. Without one, the local branch is used. Nothing is
 * installed: the analysis only reads.
 */
export class GitMainCheckout extends MainCheckout {
  constructor(private readonly dir: string) {
    super();
  }

  async open(input: { readonly repoPath: string; readonly analysisId: string }): Promise<Checkout> {
    const { repoPath } = input;
    const path = join(this.dir, input.analysisId);
    const base = (await defaultBranch(repoPath)) || 'HEAD';
    const ref = (await hasOrigin(repoPath)) ? await fetched(repoPath, base) : base;
    // A checkout left by an analysis the server was stopped in goes first.
    if (existsSync(path)) {
      await remove(repoPath, path).catch(() => rm(path, { recursive: true, force: true }));
      await git(repoPath, ['worktree', 'prune']);
    }
    await mkdir(this.dir, { recursive: true });
    await git(repoPath, ['worktree', 'add', '--detach', path, ref]).catch((error: unknown) => {
      throw new Error(`Could not check out ${ref}: ${lastLines(error)}`);
    });
    const commit = await git(path, ['rev-parse', 'HEAD']);
    return { path, base, commit, close: () => remove(repoPath, path) };
  }
}

async function hasOrigin(repoPath: string): Promise<boolean> {
  return git(repoPath, ['remote', 'get-url', 'origin']).then(
    () => true,
    () => false,
  );
}

/** Fetches the base from origin: the ref to check out. */
async function fetched(repoPath: string, base: string): Promise<string> {
  await git(repoPath, ['fetch', '--no-tags', 'origin', base]).catch((error: unknown) => {
    throw new Error(`Could not fetch ${base} from origin: ${lastLines(error)}`);
  });
  return `origin/${base}`;
}

async function remove(repoPath: string, path: string): Promise<void> {
  await git(repoPath, ['worktree', 'remove', '--force', path]);
}
