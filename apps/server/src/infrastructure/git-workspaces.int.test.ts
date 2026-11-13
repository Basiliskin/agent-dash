import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestRepo } from '../test-support/test-repo.test.js';
import { GitWorkspaces, withoutNpmSettings, worktreesDirFor } from './git-workspaces.js';

const cache = mkdtempSync(join(tmpdir(), 'npm-cache-'));

function planned(repo: string) {
  const workspaces = new GitWorkspaces(cache);
  return { workspaces, spec: { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) } };
}

describe(GitWorkspaces.name, () => {
  it('plans a worktree beside the repo on the task’s own branch', () => {
    expect(new GitWorkspaces(cache).plan({ repoPath: '/a/repo', taskId: 't1' })).toEqual({
      worktreePath: '/a/repo-worktrees/t1',
      branch: 'task/t1',
    });
    expect(worktreesDirFor('/a/repo')).toBe('/a/repo-worktrees');
  });

  it('creates the planned worktree on its branch, and removes it while keeping the branch', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);

    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'README.md'))).toBe(true);
    const current = execFileSync('git', ['branch', '--show-current'], { cwd: spec.worktreePath, encoding: 'utf8' });
    expect(current.trim()).toBe('task/t1');
    expect(existsSync(join(spec.worktreePath, 'node_modules'))).toBe(false);

    await workspaces.remove(spec);
    expect(existsSync(spec.worktreePath)).toBe(false);
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: repo, encoding: 'utf8' })).toContain('task/t1');
  });

  it('installs the dependencies of a Node project before the agent starts', async () => {
    const repo = makeTestRepo({
      'package.json': JSON.stringify({ name: 'x', version: '1.0.0', dependencies: { dep: 'file:dep' } }),
      'package-lock.json': JSON.stringify({
        name: 'x',
        version: '1.0.0',
        lockfileVersion: 3,
        requires: true,
        packages: {
          '': { name: 'x', version: '1.0.0', dependencies: { dep: 'file:dep' } },
          dep: { version: '1.0.0' },
          'node_modules/dep': { resolved: 'dep', link: true },
        },
      }),
      'dep/package.json': JSON.stringify({ name: 'dep', version: '1.0.0' }),
    });
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'node_modules', 'dep', 'package.json'))).toBe(true);
  });

  it('keeps the settings of the npm that started the server out of the install', () => {
    expect(withoutNpmSettings({ PATH: '/bin', npm_config_allow_scripts: 'x', NPM_TOKEN: 't' })).toEqual({
      PATH: '/bin',
    });
  });

  it('fails when the task’s branch already exists', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    await expect(workspaces.prepare({ ...spec, worktreePath: `${spec.worktreePath}-2` })).rejects.toThrow();
  });
});
