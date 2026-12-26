import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { GitHubError, MergeRefusedError, PushFailedError } from '../application/ports.js';
import { GitHubPublisher } from './github-publisher.js';

const FAKE_GH = join(import.meta.dirname, '../test-support/fake-gh.mjs');
chmodSync(FAKE_GH, 0o755);

/** A repo with branch task/t1, which has one commit beyond main unless `empty`. */
function repoWithBranch(empty = false): string {
  const repo = makeTestRepo();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('checkout', '-q', '-b', 'task/t1');
  if (!empty) git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'work');
  git('checkout', '-q', 'main');
  return repo;
}

const input = (repoPath: string) => ({ repoPath, branch: 'task/t1', title: 'Add route', body: '## Goal\n\nG' });

afterEach(() => {
  vi.unstubAllEnvs();
});

const PR = 'https://github.com/owner/repo/pull/7';

/** What `gh pr view --json` prints for the pull request, with its changed files when asked for. */
function prJson(fields: { state?: string; mergeable?: string; files?: string[]; checks?: object[] } = {}): string {
  return JSON.stringify({
    state: fields.state ?? 'OPEN',
    mergeable: fields.mergeable ?? 'MERGEABLE',
    baseRefName: 'main',
    headRefName: 'task/t1',
    ...(fields.checks ? { statusCheckRollup: fields.checks } : {}),
    ...(fields.files ? { files: fields.files.map((path) => ({ path, additions: 1, deletions: 0 })) } : {}),
  });
}

const OPEN = prJson();

/** Makes the fake gh answer as given; returns a reader for every call's arguments. */
function ghAnswers(answers: Record<string, unknown>): () => string[][] {
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers));
  vi.stubEnv('FAKE_GH_ANSWERS', join(dir, 'answers.json'));
  vi.stubEnv('FAKE_GH_LOG', join(dir, 'log'));
  return () =>
    readFileSync(join(dir, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[]);
}

const AS_TESTER = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];

/**
 * A repo whose branch task/t1, pushed to its GitHub-like origin, changed a.txt, while main on GitHub moved on in
 * `file`: a.txt makes the two conflict.
 */
function diverged(file: 'a.txt' | 'b.txt'): { repo: string; remote: string } {
  const repo = makeTestRepo({ 'a.txt': 'one\n' });
  const remote = addGitHubLikeOrigin(repo);
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', [...AS_TESTER, ...args], { cwd, stdio: 'ignore' });
  git(repo, 'checkout', '-q', '-b', 'task/t1');
  writeFileSync(join(repo, 'a.txt'), 'branch\n');
  git(repo, 'commit', '-qam', 'work');
  git(repo, 'push', '-q', 'origin', 'task/t1');
  git(repo, 'checkout', '-q', 'main');
  const clone = join(mkdtempSync(join(tmpdir(), 'clone-')), 'c');
  git(tmpdir(), 'clone', '-q', remote, clone);
  writeFileSync(join(clone, file), 'main\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-qm', 'main moved on');
  git(clone, 'push', '-q', 'origin', 'main');
  return { repo, remote };
}

/** The commit a branch points at. */
function tip(cwd: string, ref: string): string {
  return execFileSync('git', ['rev-parse', ref], { cwd, encoding: 'utf8' }).trim();
}

/** Who git says made the merge commits the publisher writes. */
function asTester(): void {
  for (const who of ['AUTHOR', 'COMMITTER']) {
    vi.stubEnv(`GIT_${who}_NAME`, 't');
    vi.stubEnv(`GIT_${who}_EMAIL`, 't@example.com');
  }
}

describe(GitHubPublisher.name, () => {
  it('pushes the branch to a GitHub origin and opens a draft pull request against the default branch', async () => {
    const repo = repoWithBranch();
    const remote = addGitHubLikeOrigin(repo);
    const record = join(mkdtempSync(join(tmpdir(), 'gh-')), 'record.json');
    vi.stubEnv('FAKE_GH_RECORD', record);

    const result = await new GitHubPublisher(FAKE_GH).publish(input(repo));

    expect(result).toEqual({ pullRequestUrl: 'https://github.com/owner/repo/pull/7' });
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: remote, encoding: 'utf8' })).toContain(
      'task/t1',
    );
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; cwd: string };
    expect(seen.cwd).toBe(repo);
    expect(seen.args).toEqual([
      'pr',
      'create',
      '--draft',
      '--head',
      'task/t1',
      '--base',
      'main',
      '--title',
      'Add route',
      '--body',
      '## Goal\n\nG',
    ]);
  });

  it('uses the current branch as the base when origin names no default branch', async () => {
    const repo = repoWithBranch();
    addGitHubLikeOrigin(repo);
    execFileSync('git', ['remote', 'set-head', 'origin', '--delete'], { cwd: repo });
    const record = join(mkdtempSync(join(tmpdir(), 'gh-')), 'record.json');
    vi.stubEnv('FAKE_GH_RECORD', record);
    await new GitHubPublisher(FAKE_GH).publish(input(repo));
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[] };
    expect(seen.args[seen.args.indexOf('--base') + 1]).toBe('main');
  });

  it('publishes nothing when the branch has no commits beyond the base', async () => {
    const repo = repoWithBranch(true);
    const remote = addGitHubLikeOrigin(repo);
    expect(await new GitHubPublisher(FAKE_GH).publish(input(repo))).toEqual({});
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: remote, encoding: 'utf8' })).toBe('');
  });

  it('publishes nothing for an empty branch when the local main is behind origin', async () => {
    const { repo, remote } = diverged('b.txt');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    git('fetch', '-q', 'origin');
    git('branch', '-q', 'task/empty', 'origin/main');
    const published = await new GitHubPublisher(FAKE_GH).publish({ ...input(repo), branch: 'task/empty' });
    expect(published).toEqual({});
    expect(execFileSync('git', ['branch', '--list', 'task/empty'], { cwd: remote, encoding: 'utf8' })).toBe('');
  });

  it('publishes nothing when the branch no longer exists, as when its work already reached main', async () => {
    const repo = repoWithBranch();
    const remote = addGitHubLikeOrigin(repo);
    execFileSync('git', ['branch', '-q', '-D', 'task/t1'], { cwd: repo });
    expect(await new GitHubPublisher(FAKE_GH).publish(input(repo))).toEqual({});
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: remote, encoding: 'utf8' })).toBe('');
  });

  it('publishes nothing for a repo without a GitHub origin', async () => {
    expect(await new GitHubPublisher(FAKE_GH).publish(input(repoWithBranch()))).toEqual({});
    const other = repoWithBranch();
    execFileSync('git', ['remote', 'add', 'origin', '/srv/git/repo.git'], { cwd: other });
    expect(await new GitHubPublisher(FAKE_GH).publish(input(other))).toEqual({});
  });

  it('fails when the pull request cannot be opened', async () => {
    const repo = repoWithBranch();
    addGitHubLikeOrigin(repo);
    vi.stubEnv('FAKE_GH_FAIL', '1');
    await expect(new GitHubPublisher(FAKE_GH).publish(input(repo))).rejects.toThrow();
  });

  it('keeps a checkpoint’s branch: pushes it with no pull request and links to it on GitHub', async () => {
    const repo = repoWithBranch();
    const remote = addGitHubLikeOrigin(repo);
    const answers = join(mkdtempSync(join(tmpdir(), 'gh-')), 'answers.json');
    writeFileSync(answers, JSON.stringify({ 'repo view': 'https://github.com/owner/repo' }));
    vi.stubEnv('FAKE_GH_ANSWERS', answers);
    const log = join(mkdtempSync(join(tmpdir(), 'gh-')), 'log');
    vi.stubEnv('FAKE_GH_LOG', log);

    expect(await new GitHubPublisher(FAKE_GH).keep({ repoPath: repo, branch: 'task/t1' })).toEqual({
      recordUrl: 'https://github.com/owner/repo/tree/task/t1',
    });
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: remote, encoding: 'utf8' })).toContain(
      'task/t1',
    );
    expect(readFileSync(log, 'utf8')).not.toContain('pr');
  });

  it('skips the repo’s pre-push hook, which would check the user’s checkout rather than the branch', async () => {
    const repo = repoWithBranch();
    addGitHubLikeOrigin(repo);
    const hook = join(repo, '.git', 'hooks', 'pre-push');
    writeFileSync(hook, '#!/bin/sh\necho checking >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    expect(await new GitHubPublisher(FAKE_GH).publish(input(repo))).toHaveProperty('pullRequestUrl');
  });

  it('fails with only git’s last lines when the push is refused', async () => {
    const repo = repoWithBranch();
    const remote = addGitHubLikeOrigin(repo);
    const other = repoWithBranch();
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'x'],
      {
        cwd: other,
      },
    );
    execFileSync('git', ['push', '-q', remote, 'main:task/t1'], { cwd: other });
    const failure = new GitHubPublisher(FAKE_GH).keep({ repoPath: repo, branch: 'task/t1' });
    await expect(failure).rejects.toThrow(PushFailedError);
    await expect(failure).rejects.toThrow(/^Could not push task\/t1: .*rejected.*error: failed to push some refs/);
    expect(await failure.catch((e: unknown) => String(e))).not.toContain('hint:');
  });

  it('keeps nothing on GitHub for a repo off GitHub, or a branch with no commits', async () => {
    expect(await new GitHubPublisher(FAKE_GH).keep({ repoPath: repoWithBranch(), branch: 'task/t1' })).toEqual({});
    const empty = repoWithBranch(true);
    addGitHubLikeOrigin(empty);
    expect(await new GitHubPublisher(FAKE_GH).keep({ repoPath: empty, branch: 'task/t1' })).toEqual({});
  });

  describe('merge', () => {
    it('marks the draft ready, then squash-merges it and deletes its branch, from the repo', async () => {
      const files = ['README.md', 'src/app.ts'];
      const calls = ghAnswers({ 'pr view': prJson({ files }), 'pr ready': 'ready', 'pr merge': 'merged' });
      const merged = await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      expect(merged).toEqual({ files });
      expect(calls()).toEqual([
        ['pr', 'view', PR, '--json', 'state,mergeable,baseRefName,headRefName,statusCheckRollup,files'],
        ['pr', 'ready', PR],
        ['pr', 'merge', '--squash', '--delete-branch', PR],
      ]);
    });

    it('refuses a pull request that conflicts with its base, or was closed, without touching it', async () => {
      const calls = ghAnswers({ 'pr view': prJson({ mergeable: 'CONFLICTING' }) });
      const refused = new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(refused).rejects.toThrow(MergeRefusedError);
      await expect(refused).rejects.toThrow('it conflicts with main. Update it from main first');
      expect(calls().map((args) => args[1])).toEqual(['view']);

      ghAnswers({ 'pr view': prJson({ state: 'CLOSED' }) });
      const closed = new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(closed).rejects.toThrow('it was closed on GitHub');
    });

    it('does nothing for a pull request merged on GitHub already', async () => {
      const calls = ghAnswers({ 'pr view': prJson({ state: 'MERGED', mergeable: 'UNKNOWN' }) });
      const merged = await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      expect(calls()).toHaveLength(1);
      expect(merged).toEqual({ files: [] });
    });

    it('merges a pull request someone already marked ready', async () => {
      const calls = ghAnswers({
        'pr view': OPEN,
        'pr ready': { fail: 'Pull request #7 is already "ready for review"' },
      });
      await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      expect(calls().at(-1)?.[1]).toBe('merge');
    });

    it('fails with GitHub’s reason when it will not merge, and counts one merged already as merged', async () => {
      ghAnswers({
        'pr view': OPEN,
        'pr merge': { fail: 'X Pull request #7 is not mergeable: required status checks have failed.' },
      });
      const refused = new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(refused).rejects.toThrow(MergeRefusedError);
      await expect(refused).rejects.toThrow('required status checks have failed');

      ghAnswers({ 'pr view': OPEN, 'pr merge': { fail: 'X Pull request #7 was already merged' } });
      await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
    });
  });

  describe('status', () => {
    it('reads the state, whether it can merge, and its branches, from the repo', async () => {
      const calls = ghAnswers({ 'pr view': prJson({ mergeable: 'CONFLICTING' }) });
      expect(await new GitHubPublisher(FAKE_GH).status({ repoPath: makeTestRepo(), pullRequestUrl: PR })).toEqual({
        state: 'open',
        mergeable: 'conflicts',
        base: 'main',
        head: 'task/t1',
        checks: 'passing',
      });
      expect(calls()).toEqual([
        ['pr', 'view', PR, '--json', 'state,mergeable,baseRefName,headRefName,statusCheckRollup'],
      ]);
      ghAnswers({ 'pr view': prJson({ state: 'DRAFT?', mergeable: 'UNKNOWN' }) });
      expect(await new GitHubPublisher(FAKE_GH).status({ repoPath: makeTestRepo(), pullRequestUrl: PR })).toMatchObject(
        {
          state: 'open',
          mergeable: 'unknown',
        },
      );
    });

    it('adds up its checks: one failed, else one still running, else all passed', async () => {
      const checksOf = async (checks: object[]) => {
        ghAnswers({ 'pr view': prJson({ checks }) });
        return (await new GitHubPublisher(FAKE_GH).status({ repoPath: makeTestRepo(), pullRequestUrl: PR })).checks;
      };
      const passed = { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' };
      const skipped = { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED' };
      const running = { __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: '' };
      const failed = { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' };
      const statusPending = { __typename: 'StatusContext', state: 'PENDING' };
      const statusError = { __typename: 'StatusContext', state: 'ERROR' };
      expect(await checksOf([])).toBe('passing');
      expect(await checksOf([passed, skipped, { __typename: 'StatusContext', state: 'SUCCESS' }])).toBe('passing');
      expect(await checksOf([passed, running])).toBe('pending');
      expect(await checksOf([passed, statusPending])).toBe('pending');
      expect(await checksOf([running, failed])).toBe('failing');
      expect(await checksOf([statusError])).toBe('failing');
    });

    it('fails with a GitHubError when gh fails or answers something else', async () => {
      ghAnswers({ 'pr view': null });
      const failed = new GitHubPublisher(FAKE_GH).status({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(failed).rejects.toThrow(GitHubError);
      ghAnswers({ 'pr view': 'not json' });
      const odd = new GitHubPublisher(FAKE_GH).status({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(odd).rejects.toThrow('gh answered not json');
    });
  });

  describe('update', () => {
    const update = (repo: string) =>
      new GitHubPublisher(FAKE_GH).update({ repoPath: repo, pullRequestUrl: PR, branch: 'task/t1' });

    it('merges the base in and pushes the merge to the pull request, when it merges cleanly', async () => {
      const { repo, remote } = diverged('b.txt');
      ghAnswers({ 'pr view': OPEN });
      asTester();
      expect(await update(repo)).toEqual({ base: 'main', outcome: 'updated' });
      expect(tip(remote, 'task/t1')).toBe(tip(repo, 'task/t1'));
      execFileSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'task/t1'], { cwd: repo });
      expect(await update(repo)).toEqual({ base: 'main', outcome: 'up_to_date' });
    });

    it('leaves the branch as it was when the base conflicts with it', async () => {
      const { repo, remote } = diverged('a.txt');
      ghAnswers({ 'pr view': OPEN });
      asTester();
      const before = tip(repo, 'task/t1');
      expect(await update(repo)).toEqual({ base: 'main', outcome: 'conflicts' });
      expect(tip(repo, 'task/t1')).toBe(before);
      expect(tip(remote, 'task/t1')).toBe(before);
      expect(
        execFileSync('git', ['worktree', 'list'], { cwd: repo, encoding: 'utf8' }).trim().split('\n'),
      ).toHaveLength(1);
    });

    it('fails with a GitHubError when the base cannot be fetched or the branch checked out', async () => {
      const { repo } = diverged('b.txt');
      ghAnswers({ 'pr view': prJson().replace('"main"', '"gone"') });
      await expect(update(repo)).rejects.toThrow('Could not fetch gone');
      ghAnswers({ 'pr view': OPEN });
      execFileSync('git', ['checkout', '-q', 'task/t1'], { cwd: repo });
      await expect(update(repo)).rejects.toThrow('Could not check out task/t1');
    });

    it('fails with a GitHubError when git cannot merge for another reason than conflicts', async () => {
      const { repo } = diverged('b.txt');
      ghAnswers({ 'pr view': OPEN });
      const hook = join(repo, '.git', 'hooks', 'post-checkout');
      // A worktree whose checkout leaves an untracked b.txt makes git refuse the merge before it starts.
      writeFileSync(hook, '#!/bin/sh\necho stray > b.txt\n');
      chmodSync(hook, 0o755);
      asTester();
      await expect(update(repo)).rejects.toThrow(/Could not merge origin\/main into task\/t1/);
    });
  });

  it('pushes an approved-again branch to the pull request it opened before, opening none', async () => {
    const { repo, remote } = diverged('b.txt');
    const calls = ghAnswers({ 'pr view': OPEN });
    execFileSync('git', [...AS_TESTER, 'branch', 'task/t2', 'task/t1'], { cwd: repo });
    const result = await new GitHubPublisher(FAKE_GH).publish({
      ...input(repo),
      branch: 'task/t2',
      pullRequestUrl: PR,
    });
    expect(result).toEqual({ pullRequestUrl: PR });
    expect(tip(remote, 'task/t1')).toBe(tip(repo, 'task/t2'));
    expect(calls().map((args) => args[1])).toEqual(['view']);
  });
});
