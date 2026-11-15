import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  GitHubError,
  MergeRefusedError,
  Publisher,
  PushFailedError,
  type BranchUpdate,
  type PublishInput,
  type PullRequestRef,
  type PullRequestStatus,
} from '../application/ports.js';
import { worktreesDirFor } from './git-workspaces.js';

const run = promisify(execFile);

/**
 * Publishes an approved card: pushes its branch to `origin` and opens a draft pull request with `gh`.
 * The server does this, never an agent. A repo whose `origin` is not on GitHub is left alone, and so is a branch
 * with no commits beyond the base, or one that no longer exists: there is nothing to review.
 *
 * Pushes skip the repo's own pre-push hook (`--no-verify`): it would check the user's checkout, not the branch
 * being pushed, so it slows every push and can fail it without guarding the agent's work.
 */
export class GitHubPublisher extends Publisher {
  constructor(private readonly ghBin: string) {
    super();
  }

  async publish(input: PublishInput): Promise<{ pullRequestUrl?: string }> {
    if (input.pullRequestUrl !== undefined) {
      const { head } = await this.status({ repoPath: input.repoPath, pullRequestUrl: input.pullRequestUrl });
      await push(input.repoPath, input.branch, head);
      return { pullRequestUrl: input.pullRequestUrl };
    }
    const base = await pushed(input);
    if (base === undefined) return {};
    const { stdout } = await run(
      this.ghBin,
      ['pr', 'create', '--draft', '--head', input.branch, '--base', base, '--title', input.title, '--body', input.body],
      { cwd: input.repoPath },
    );
    return { pullRequestUrl: stdout.trim().split('\n').at(-1) ?? '' };
  }

  /**
   * Marks the draft ready, then squash-merges it and deletes its branch, from the card's repo. A pull request that
   * conflicts with its base, or was closed, is refused before anything changes on GitHub.
   */
  async merge(input: PullRequestRef): Promise<void> {
    const status = await this.status(input);
    if (status.state === 'merged') return;
    if (status.state === 'closed') throw new MergeRefusedError(input.pullRequestUrl, 'it was closed on GitHub');
    if (status.mergeable === 'conflicts') {
      throw new MergeRefusedError(
        input.pullRequestUrl,
        `it conflicts with ${status.base}. Update it from ${status.base} first`,
      );
    }
    const gh = (args: string[]) => run(this.ghBin, ['pr', ...args, input.pullRequestUrl], { cwd: input.repoPath });
    // Already ready, or ready by hand, is fine: the merge below says what is really wrong.
    await gh(['ready']).catch(() => undefined);
    await gh(['merge', '--squash', '--delete-branch']).catch((error: unknown) => {
      const reason = lastLines(error);
      if (!/already merged/i.test(reason)) throw new MergeRefusedError(input.pullRequestUrl, reason);
    });
  }

  async status(input: PullRequestRef): Promise<PullRequestStatus> {
    const fields = 'state,mergeable,baseRefName,headRefName';
    const { stdout } = await run(this.ghBin, ['pr', 'view', input.pullRequestUrl, '--json', fields], {
      cwd: input.repoPath,
    }).catch((error: unknown) => {
      throw new GitHubError(`Could not read ${input.pullRequestUrl}: ${lastLines(error)}`);
    });
    const pr = readJson(stdout, input.pullRequestUrl);
    return {
      state: STATES[pr.state] ?? 'open',
      mergeable: MERGEABLE[pr.mergeable] ?? 'unknown',
      base: pr.baseRefName,
      head: pr.headRefName,
    };
  }

  /**
   * Fetches the base, merges it into the branch in a worktree of its own, and pushes the merge to the pull request's
   * branch. A merge with conflicts is abandoned, leaving the branch as it was.
   */
  async update(input: PullRequestRef & { branch: string }): Promise<BranchUpdate> {
    const { base, head } = await this.status(input);
    const { repoPath, branch } = input;
    await git(repoPath, ['fetch', '--no-tags', 'origin', base]).catch((error: unknown) => {
      throw new GitHubError(`Could not fetch ${base}: ${lastLines(error)}`);
    });
    const behind = await git(repoPath, ['rev-list', '--count', `refs/heads/${branch}..refs/remotes/origin/${base}`]);
    if (behind === '0') return { base, outcome: 'up_to_date' };
    if (!(await mergedCleanly(repoPath, branch, `origin/${base}`))) return { base, outcome: 'conflicts' };
    await push(repoPath, branch, head);
    return { base, outcome: 'updated' };
  }

  /** Pushes a checkpoint's branch with no pull request; its page on GitHub, when it was pushed. */
  async keep(input: { repoPath: string; branch: string }): Promise<{ recordUrl?: string }> {
    if ((await pushed(input)) === undefined) return {};
    const { stdout } = await run(this.ghBin, ['repo', 'view', '--json', 'url', '--jq', '.url'], {
      cwd: input.repoPath,
    });
    return { recordUrl: `${stdout.trim()}/tree/${input.branch}` };
  }
}

/**
 * Pushes the branch to `origin` when the repo is on GitHub and the branch has commits beyond the default branch:
 * the default branch's name, once pushed.
 */
async function pushed(input: { repoPath: string; branch: string }): Promise<string | undefined> {
  const origin = await git(input.repoPath, ['remote', 'get-url', 'origin']).catch(() => '');
  if (!/github\.com[:/]/.test(origin)) return undefined;
  const base = await defaultBranch(input.repoPath);
  const ahead = await git(input.repoPath, ['rev-list', '--count', `${base}..refs/heads/${input.branch}`]).catch(
    () => '0',
  );
  if (ahead === '0') return undefined;
  await push(input.repoPath, input.branch, input.branch);
  return base;
}

/** Pushes the local branch to the branch of that name on `origin`. */
async function push(repoPath: string, branch: string, remoteBranch: string): Promise<void> {
  await git(repoPath, ['push', '--no-verify', 'origin', `${branch}:${remoteBranch}`]).catch((error: unknown) => {
    throw new PushFailedError(branch, lastLines(error));
  });
}

/** What `gh pr view --json` printed, or a GitHubError when it printed something else. */
function readJson(
  stdout: string,
  pullRequestUrl: string,
): { state: string; mergeable: string; baseRefName: string; headRefName: string } {
  try {
    return JSON.parse(stdout) as ReturnType<typeof readJson>;
  } catch {
    throw new GitHubError(`Could not read ${pullRequestUrl}: gh answered ${stdout.trim().slice(0, 200)}`);
  }
}

const STATES: Partial<Record<string, PullRequestStatus['state']>> = {
  OPEN: 'open',
  MERGED: 'merged',
  CLOSED: 'closed',
};

const MERGEABLE: Partial<Record<string, PullRequestStatus['mergeable']>> = {
  MERGEABLE: 'clean',
  CONFLICTING: 'conflicts',
};

/**
 * Merges `from` into the branch in a worktree of its own, committing the merge: false, with nothing changed, when
 * git finds conflicts. The worktree goes either way.
 */
async function mergedCleanly(repoPath: string, branch: string, from: string): Promise<boolean> {
  const path = join(worktreesDirFor(repoPath), `update-${branch.replace(/[^\w.-]/g, '-')}`);
  if (existsSync(path)) await git(repoPath, ['worktree', 'remove', '--force', path]);
  await git(repoPath, ['worktree', 'add', path, branch]).catch((error: unknown) => {
    throw new GitHubError(`Could not check out ${branch}: ${lastLines(error)}`);
  });
  try {
    return await git(path, ['merge', '--no-edit', '--no-verify', from]).then(
      () => true,
      async (error: unknown) => {
        const conflicted = await git(path, ['diff', '--name-only', '--diff-filter=U']);
        if (conflicted === '') throw new GitHubError(`Could not merge ${from} into ${branch}: ${lastLines(error)}`);
        await git(path, ['merge', '--abort']);
        return false;
      },
    );
  } finally {
    await git(repoPath, ['worktree', 'remove', '--force', path]);
  }
}

/** Terminal colour codes, which hooks and git write around their output. */
const COLOUR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/**
 * What git or gh said went wrong, such as "! [rejected] … (fetch first) error: failed to push some refs": its "!", "error:"
 * and "fatal:" lines, or its last lines when it wrote none. Hints and hook output are left out.
 */
function lastLines(error: unknown): string {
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

async function git(repoPath: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', repoPath, ...args]);
  return stdout.trim();
}

/** The branch `origin/HEAD` points at, such as "main"; the repo's current branch when origin has none. */
async function defaultBranch(repoPath: string): Promise<string> {
  const head = await git(repoPath, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  return head ? head.replace(/^origin\//, '') : git(repoPath, ['branch', '--show-current']);
}
