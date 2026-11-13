import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { GitWorkspaces, worktreesDirFor } from './git-workspaces.js';
import { makeTestRepo } from '../test-support/test-repo.test.js';

describe(GitWorkspaces.name, () => {
  it('creates a worktree for the task on its own branch, beside the repo', async () => {
    const repo = makeTestRepo();
    const { worktreePath, branch } = await new GitWorkspaces().prepare({ repoPath: repo, taskId: 't1' });

    expect(worktreePath).toBe(join(worktreesDirFor(repo), 't1'));
    expect(worktreesDirFor('/a/repo')).toBe('/a/repo-worktrees');
    expect(branch).toBe('task/t1');
    expect(existsSync(join(worktreePath, 'README.md'))).toBe(true);
    const current = execFileSync('git', ['branch', '--show-current'], { cwd: worktreePath, encoding: 'utf8' });
    expect(current.trim()).toBe('task/t1');
  });

  it('fails when the task already has a branch', async () => {
    const repo = makeTestRepo();
    await new GitWorkspaces().prepare({ repoPath: repo, taskId: 't1' });
    await expect(new GitWorkspaces().prepare({ repoPath: repo, taskId: 't1' })).rejects.toThrow();
  });
});
