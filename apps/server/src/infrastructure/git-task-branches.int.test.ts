import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { GitTaskBranches } from './git-task-branches.js';

const branches = new GitTaskBranches();

function gitIn(repo: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {
    cwd: repo,
    encoding: 'utf8',
  }).trim();
}

/** A commit on the current branch that writes `file`. */
function commit(repo: string, file: string, content = file): void {
  writeFileSync(join(repo, file), content);
  gitIn(repo, 'add', file);
  gitIn(repo, 'commit', '-q', '-m', file);
}

/** A new branch from `from` with one commit writing `file`; the repo goes back to main. */
function branchWith(repo: string, name: string, file: string, from = 'main'): void {
  gitIn(repo, 'checkout', '-q', '-b', name, from);
  commit(repo, file);
  gitIn(repo, 'checkout', '-q', 'main');
}

const byName = async (repo: string) => new Map((await branches.read(repo)).branches.map((b) => [b.name, b]));

describe(GitTaskBranches.name, () => {
  it('lists only task branches, with their tip, last commit, and how far beyond main they are', async () => {
    const repo = makeTestRepo();
    gitIn(repo, 'branch', 'task/empty');
    gitIn(repo, 'branch', 'feature');
    branchWith(repo, 'task/one', 'one.txt');
    const read = await branches.read(repo);
    expect(read.base).toBe('main');
    expect(read.branches.map((b) => b.name)).toEqual(['task/empty', 'task/one']);
    const one = read.branches.find((b) => b.name === 'task/one');
    expect(one).toEqual({
      name: 'task/one',
      sha: gitIn(repo, 'rev-parse', 'task/one'),
      lastCommitAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string,
      checkedOut: false,
      ahead: 1,
      inBase: false,
      onOrigin: false,
      containedBy: [],
    });
    expect(read.branches[0]).toMatchObject({ ahead: 0, inBase: true });
  });

  it('counts a squash-merged branch as in the base, by patch id', async () => {
    const repo = makeTestRepo();
    branchWith(repo, 'task/squashed', 'squashed.txt');
    gitIn(repo, 'merge', '-q', '--squash', 'task/squashed');
    gitIn(repo, 'commit', '-q', '-m', 'squash');
    const facts = (await byName(repo)).get('task/squashed');
    expect(facts).toMatchObject({ ahead: 1, inBase: true });
  });

  it('sees a branch checked out in a worktree, and later task branches that contain one', async () => {
    const repo = makeTestRepo();
    branchWith(repo, 'task/first', 'first.txt');
    branchWith(repo, 'task/second', 'second.txt', 'task/first');
    gitIn(repo, 'worktree', 'add', '-q', join(repo, '..', 'wt'), 'task/second');
    const facts = await byName(repo);
    expect(facts.get('task/first')).toMatchObject({ checkedOut: false, containedBy: ['task/second'] });
    expect(facts.get('task/second')).toMatchObject({ checkedOut: true, containedBy: [] });
  });

  it('compares with origin’s main, and counts a branch as on origin only when origin holds its tip', async () => {
    const repo = makeTestRepo();
    addGitHubLikeOrigin(repo);
    branchWith(repo, 'task/pushed', 'pushed.txt');
    branchWith(repo, 'task/same', 'same.txt');
    branchWith(repo, 'task/moved', 'moved.txt');
    gitIn(repo, 'push', '-q', 'origin', 'task/pushed', 'task/same', 'task/moved');
    gitIn(repo, 'checkout', '-q', 'task/moved');
    commit(repo, 'more.txt');
    gitIn(repo, 'checkout', '-q', 'main');
    gitIn(repo, 'fetch', '-q', 'origin');
    gitIn(repo, 'checkout', '-q', 'task/pushed');
    gitIn(repo, 'reset', '-q', '--hard', 'HEAD~1');
    gitIn(repo, 'checkout', '-q', 'main');
    // Local main moves on; origin's main does not, so the base is origin's.
    commit(repo, 'local.txt');
    gitIn(repo, 'branch', 'task/at-local-main');
    const facts = await byName(repo);
    expect(facts.get('task/same')?.onOrigin).toBe(true);
    expect(facts.get('task/pushed')).toMatchObject({ onOrigin: true, ahead: 0 });
    expect(facts.get('task/moved')?.onOrigin).toBe(false);
    expect(facts.get('task/at-local-main')).toMatchObject({ ahead: 1, inBase: false });
  });

  it('compares with main, not the checked-out feature branch, when origin has no HEAD', async () => {
    const repo = makeTestRepo();
    branchWith(repo, 'task/on-feature', 'feature.txt');
    gitIn(repo, 'checkout', '-q', '-b', 'feature');
    gitIn(repo, 'merge', '-q', '--squash', 'task/on-feature');
    gitIn(repo, 'commit', '-q', '-m', 'squash into feature');
    const read = await branches.read(repo);
    expect(read.base).toBe('main');
    expect(read.branches[0]).toMatchObject({ name: 'task/on-feature', ahead: 1, inBase: false });
  });

  it('compares with main on a detached HEAD, and with master when there is no main', async () => {
    const repo = makeTestRepo();
    branchWith(repo, 'task/one', 'one.txt');
    gitIn(repo, 'checkout', '-q', '--detach', 'task/one');
    const read = await branches.read(repo);
    expect(read.base).toBe('main');
    expect(read.branches[0]).toMatchObject({ name: 'task/one', ahead: 1, inBase: false });
    gitIn(repo, 'branch', '-m', 'main', 'master');
    expect((await branches.read(repo)).base).toBe('master');
  });

  it('refuses in plain words when origin has no HEAD and there is no main or master', async () => {
    const repo = makeTestRepo();
    gitIn(repo, 'checkout', '-q', '-b', 'trunk');
    gitIn(repo, 'branch', '-D', 'main');
    gitIn(repo, 'branch', 'task/one');
    await expect(branches.read(repo)).rejects.toThrow(/no main or master branch/);
  });

  it('says how much the task branches alone take, and the whole object store', async () => {
    const repo = makeTestRepo();
    const empty = await branches.read(repo);
    expect(empty).toMatchObject({ branches: [], branchesBytes: 0 });
    expect(empty.gitBytes).toBeGreaterThan(0);
    branchWith(repo, 'task/big', 'big.txt', 'main');
    gitIn(repo, 'checkout', '-q', 'task/big');
    commit(repo, 'big.txt', 'x'.repeat(50_000));
    gitIn(repo, 'checkout', '-q', 'main');
    const read = await branches.read(repo);
    expect(read.branchesBytes).toBeGreaterThan(0);
    expect(read.gitBytes).toBeGreaterThanOrEqual(empty.gitBytes);
  });

  it('deletes a local task branch only, and refuses other branches and checked-out ones', async () => {
    const repo = makeTestRepo();
    const remote = addGitHubLikeOrigin(repo);
    branchWith(repo, 'task/gone', 'gone.txt');
    gitIn(repo, 'push', '-q', 'origin', 'task/gone');
    await branches.delete(repo, 'task/gone');
    expect(gitIn(repo, 'branch', '--list', 'task/gone')).toBe('');
    expect(execFileSync('git', ['branch', '--list', 'task/gone'], { cwd: remote, encoding: 'utf8' })).toContain(
      'task/gone',
    );

    await expect(branches.delete(repo, 'main')).rejects.toThrow('Only task branches can be deleted, not main');
    branchWith(repo, 'task/busy', 'busy.txt');
    gitIn(repo, 'worktree', 'add', '-q', join(repo, '..', 'busy'), 'task/busy');
    await expect(branches.delete(repo, 'task/busy')).rejects.toThrow(/^Could not delete task\/busy: /);
  });
});
