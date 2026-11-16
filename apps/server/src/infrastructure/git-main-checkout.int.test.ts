import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { GitMainCheckout } from './git-main-checkout.js';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const commit = (cwd: string, file: string, text: string) => {
  writeFileSync(join(cwd, file), text);
  git(cwd, 'add', '.');
  git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', file);
};
const checkouts = () => new GitMainCheckout(join(mkdtempSync(join(tmpdir(), 'analysis-')), 'analysis'));

/** A second clone of the remote that pushes a commit to main, as another machine would, so origin is ahead. */
function pushFromElsewhere(remote: string): string {
  const other = join(mkdtempSync(join(tmpdir(), 'other-')), 'clone');
  execFileSync('git', ['clone', '-q', remote, other]);
  commit(other, 'NEW.md', 'on origin only\n');
  git(other, 'push', '-q', 'origin', 'main');
  return git(other, 'rev-parse', 'HEAD');
}

describe(GitMainCheckout.name, () => {
  it("checks out origin's main after a fetch, not the local branch, and removes it on close", async () => {
    const repo = makeTestRepo();
    const remote = addGitHubLikeOrigin(repo);
    const ahead = pushFromElsewhere(remote);
    git(repo, 'checkout', '-q', '-b', 'task/x');
    commit(repo, 'LOCAL.md', 'only on the task branch\n');

    const checkout = await checkouts().open({ repoPath: repo, analysisId: 'a1' });
    expect(checkout).toMatchObject({ base: 'main', commit: ahead });
    expect(checkout.path.endsWith(join('analysis', 'a1'))).toBe(true);
    expect(readFileSync(join(checkout.path, 'NEW.md'), 'utf8')).toBe('on origin only\n');
    expect(existsSync(join(checkout.path, 'LOCAL.md'))).toBe(false);
    expect(git(checkout.path, 'branch', '--show-current')).toBe('');

    await checkout.close();
    expect(existsSync(checkout.path)).toBe(false);
    expect(git(repo, 'worktree', 'list')).not.toContain('a1');
  });

  it('uses the local default branch when the repo has no origin', async () => {
    const repo = makeTestRepo();
    const checkout = await checkouts().open({ repoPath: repo, analysisId: 'a2' });
    expect(checkout).toMatchObject({ base: 'main', commit: git(repo, 'rev-parse', 'main') });
    await checkout.close();
  });

  it('fails with what git said when the fetch fails, and makes no checkout', async () => {
    const repo = makeTestRepo();
    git(repo, 'remote', 'add', 'origin', join(tmpdir(), 'no-such-remote.git'));
    const at = checkouts();
    await expect(at.open({ repoPath: repo, analysisId: 'a3' })).rejects.toThrow(/Could not fetch main from origin: .+/);
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1);
  });

  it('reads the current commit of a repo on no branch', async () => {
    const repo = makeTestRepo();
    git(repo, 'checkout', '-q', '--detach');
    const checkout = await checkouts().open({ repoPath: repo, analysisId: 'a4' });
    expect(checkout).toMatchObject({ base: 'HEAD', commit: git(repo, 'rev-parse', 'HEAD') });
    await checkout.close();
  });

  it('fails when the branch cannot be checked out', async () => {
    const repo = join(mkdtempSync(join(tmpdir(), 'empty-')), 'repo');
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    await expect(checkouts().open({ repoPath: repo, analysisId: 'a6' })).rejects.toThrow('Could not check out main');
  });

  it('replaces a checkout left behind by an analysis the server was stopped in', async () => {
    const repo = makeTestRepo();
    const at = checkouts();
    await at.open({ repoPath: repo, analysisId: 'a5' });
    const again = await at.open({ repoPath: repo, analysisId: 'a5' });
    await again.close();

    const stray = join(again.path, 'leftover');
    mkdirSync(stray, { recursive: true });
    const third = await at.open({ repoPath: repo, analysisId: 'a5' });
    expect(existsSync(stray)).toBe(false);
    await third.close();
  });
});
