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
  type MergedPullRequest,
  type PublishInput,
  type PullRequestRef,
  type PullRequestStatus,
} from '../application/ports.js';
import { defaultBranch, git, lastKnownStart, lastLines } from './git-base.js';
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
  async merge(input: PullRequestRef): Promise<MergedPullRequest> {
    const pr = await this.view(input, ',files');
    const status = toStatus(pr);
    const merged = { files: (pr.files ?? []).map((f) => f.path) };
    if (status.state === 'merged') return merged;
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
    return merged;
  }

  async status(input: PullRequestRef): Promise<PullRequestStatus> {
    return toStatus(await this.view(input));
  }

  /** What `gh pr view --json` says of the pull request: its state, branches and checks, and any `more` fields. */
  private async view(input: PullRequestRef, more = ''): Promise<PullRequestJson> {
    const fields = `state,mergeable,baseRefName,headRefName,statusCheckRollup${more}`;
    const { stdout } = await run(this.ghBin, ['pr', 'view', input.pullRequestUrl, '--json', fields], {
      cwd: input.repoPath,
    }).catch((error: unknown) => {
      throw new GitHubError(`Could not read ${input.pullRequestUrl}: ${lastLines(error)}`);
    });
    return readJson(stdout, input.pullRequestUrl);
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
 * Pushes the branch to `origin` when the repo is on GitHub and the branch has commits beyond the default branch as last
 * fetched from origin, whatever the user's own copy of it holds: the default branch's name, once pushed.
 */
async function pushed(input: { repoPath: string; branch: string }): Promise<string | undefined> {
  const origin = await git(input.repoPath, ['remote', 'get-url', 'origin']).catch(() => '');
  if (!/github\.com[:/]/.test(origin)) return undefined;
  const base = await defaultBranch(input.repoPath);
  const start = await lastKnownStart(input.repoPath);
  const ahead = await git(input.repoPath, ['rev-list', '--count', `${start}..refs/heads/${input.branch}`]).catch(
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

interface PullRequestJson {
  state: string;
  mergeable: string;
  baseRefName: string;
  headRefName: string;
  /** Check runs (`status`, `conclusion`) and commit statuses (`state`), as GitHub lists them. */
  statusCheckRollup?: CheckJson[];
  files?: { path: string }[];
}

interface CheckJson {
  status?: string;
  conclusion?: string;
  state?: string;
}

/** What `gh pr view --json` printed, or a GitHubError when it printed something else. */
function readJson(stdout: string, pullRequestUrl: string): PullRequestJson {
  try {
    return JSON.parse(stdout) as PullRequestJson;
  } catch {
    throw new GitHubError(`Could not read ${pullRequestUrl}: gh answered ${stdout.trim().slice(0, 200)}`);
  }
}

function toStatus(pr: PullRequestJson): PullRequestStatus {
  return {
    state: STATES[pr.state] ?? 'open',
    mergeable: MERGEABLE[pr.mergeable] ?? 'unknown',
    base: pr.baseRefName,
    head: pr.headRefName,
    checks: checksOf(pr.statusCheckRollup ?? []),
  };
}

/** Check run conclusions and commit status states that count as passed. */
const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
/** Commit status states that mean the check has not finished. */
const UNFINISHED = new Set(['PENDING', 'EXPECTED']);

/** The pull request's checks added up: one failed, else one still running, else all passed (or there are none). */
function checksOf(rollup: readonly CheckJson[]): PullRequestStatus['checks'] {
  const each = rollup.map(checkOf);
  if (each.includes('failing')) return 'failing';
  return each.includes('pending') ? 'pending' : 'passing';
}

function checkOf(check: CheckJson): PullRequestStatus['checks'] {
  const result = check.state ?? (check.status === 'COMPLETED' ? check.conclusion : 'PENDING') ?? '';
  if (PASSED.has(result)) return 'passing';
  return UNFINISHED.has(result) ? 'pending' : 'failing';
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
