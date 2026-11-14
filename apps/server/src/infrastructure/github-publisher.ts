import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Publisher, type PublishInput } from '../application/ports.js';

const run = promisify(execFile);

/**
 * Publishes an approved card: pushes its branch to `origin` and opens a draft pull request with `gh`.
 * The server does this, never an agent. A repo whose `origin` is not on GitHub is left alone, and so is a branch
 * with no commits beyond the base, or one that no longer exists: there is nothing to review.
 */
export class GitHubPublisher extends Publisher {
  constructor(private readonly ghBin: string) {
    super();
  }

  async publish(input: PublishInput): Promise<{ pullRequestUrl?: string }> {
    const origin = await git(input.repoPath, ['remote', 'get-url', 'origin']).catch(() => '');
    if (!/github\.com[:/]/.test(origin)) return {};
    const base = await defaultBranch(input.repoPath);
    const ahead = await git(input.repoPath, ['rev-list', '--count', `${base}..refs/heads/${input.branch}`]).catch(
      () => '0',
    );
    if (ahead === '0') return {};
    await git(input.repoPath, ['push', 'origin', `${input.branch}:${input.branch}`]);
    const { stdout } = await run(
      this.ghBin,
      ['pr', 'create', '--draft', '--head', input.branch, '--base', base, '--title', input.title, '--body', input.body],
      { cwd: input.repoPath },
    );
    return { pullRequestUrl: stdout.trim().split('\n').at(-1) ?? '' };
  }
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
