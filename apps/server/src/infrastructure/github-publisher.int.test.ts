import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { MergeRefusedError, PushFailedError } from '../application/ports.js';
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
    const PR = 'https://github.com/owner/repo/pull/7';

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

    it('marks the draft ready, then squash-merges it and deletes its branch, from the repo', async () => {
      const calls = ghAnswers({ 'pr ready': 'ready', 'pr merge': 'merged' });
      await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      expect(calls()).toEqual([
        ['pr', 'ready', PR],
        ['pr', 'merge', '--squash', '--delete-branch', PR],
      ]);
    });

    it('merges a pull request someone already marked ready', async () => {
      const calls = ghAnswers({ 'pr ready': { fail: 'Pull request #7 is already "ready for review"' } });
      await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      expect(calls().at(-1)?.[1]).toBe('merge');
    });

    it('fails with GitHub’s reason when it will not merge, and counts one merged already as merged', async () => {
      ghAnswers({ 'pr merge': { fail: 'X Pull request #7 is not mergeable: required status checks have failed.' } });
      const refused = new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
      await expect(refused).rejects.toThrow(MergeRefusedError);
      await expect(refused).rejects.toThrow('required status checks have failed');

      ghAnswers({ 'pr merge': { fail: 'X Pull request #7 was already merged' } });
      await new GitHubPublisher(FAKE_GH).merge({ repoPath: makeTestRepo(), pullRequestUrl: PR });
    });
  });
});
